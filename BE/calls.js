import mongoose from "mongoose";
import Call from "./models/Call.js";
import CallSignal from "./models/CallSignal.js";
import Message from "./models/Message.js";
import User from "./models/User.js";
import { incomingGroupCall } from "./groupCalls.js";

// Gọi thoại / video 1-1 bằng WebRTC. Server chỉ giữ trạng thái cuộc gọi và chuyển tín hiệu bắt tay;
// âm thanh / hình đi thẳng giữa 2 trình duyệt. FE poll khoảng 1 giây/lần trong lúc gọi,
// và 2–3 giây/lần ở mọi trang để biết có cuộc gọi đến.

const RING_TIMEOUT_MS = 40_000; // không ai bắt máy sau 40s → cuộc gọi nhỡ
const SEEN_TIMEOUT_MS = 15_000; // một bên không poll 15s (đóng tab, mất mạng) → kết thúc
const USER_PUBLIC = "name handle avatarColor avatarUrl role";
const LIVE = ["ringing", "active"];

const LABEL = { audio: "Cuộc gọi thoại", video: "Cuộc gọi video" };

function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// Kết thúc cuộc gọi (chỉ một lần, kể cả khi 2 bên cùng gác máy) và ghi lại vào cuộc trò chuyện
async function finish(call, status) {
  const endedAt = new Date();
  const updated = await Call.findOneAndUpdate(
    { _id: call._id, status: { $in: LIVE } },
    { $set: { status, endedAt } },
    { new: true }
  );
  if (!updated) return Call.findById(call._id);

  const label = LABEL[updated.type];
  const content =
    status === "ended" && updated.answeredAt
      ? `${updated.type === "video" ? "🎥" : "📞"} ${label} · ${duration(endedAt - updated.answeredAt)}`
      : status === "declined"
      ? `📵 ${label} bị từ chối`
      : `📵 ${label} nhỡ`;
  await Message.create({
    senderId: updated.callerId,
    receiverId: updated.calleeId,
    content,
    system: true,
    // Cuộc gọi nhỡ tính là tin chưa đọc của người được gọi
    isRead: !(status === "missed" || status === "canceled"),
  });
  return updated;
}

// Cập nhật trạng thái theo thời gian (hết giờ đổ chuông, một bên biến mất)
async function refresh(call) {
  if (!LIVE.includes(call.status)) return call;
  const now = Date.now();
  if (call.status === "ringing") {
    if (now - call.createdAt.getTime() > RING_TIMEOUT_MS) return finish(call, "missed");
    if (now - call.callerSeen.getTime() > SEEN_TIMEOUT_MS) return finish(call, "canceled");
  } else {
    const gone = [call.callerSeen, call.calleeSeen].some((t) => !t || now - t.getTime() > SEEN_TIMEOUT_MS);
    if (gone) return finish(call, "ended");
  }
  return call;
}

// Còn cuộc gọi nào đang đổ chuông / đang nói chuyện của người này không
async function busyCall(userId) {
  const calls = await Call.find({ status: { $in: LIVE }, $or: [{ callerId: userId }, { calleeId: userId }] });
  for (const c of calls) {
    if (LIVE.includes((await refresh(c)).status)) return true;
  }
  return false;
}

const isCaller = (call, userId) => String(call.callerId) === String(userId);
const otherParty = (call, userId) => (isCaller(call, userId) ? call.calleeId : call.callerId);

async function callView(call, userId) {
  const peer = await User.findById(otherParty(call, userId)).select(USER_PUBLIC);
  return {
    _id: call._id,
    kind: "direct",
    type: call.type,
    status: call.status,
    role: isCaller(call, userId) ? "caller" : "callee",
    peer,
    answeredAt: call.answeredAt,
    createdAt: call.createdAt,
  };
}

export function registerCallRoutes(app, { requireAuth }) {
  async function loadCall(req, res) {
    if (!mongoose.isValidObjectId(req.params.id)) {
      res.status(404).json({ message: "Không tìm thấy cuộc gọi" });
      return null;
    }
    const call = await Call.findById(req.params.id);
    if (!call || ![String(call.callerId), String(call.calleeId)].includes(req.userId)) {
      res.status(404).json({ message: "Không tìm thấy cuộc gọi" });
      return null;
    }
    return refresh(call);
  }

  app.post("/api/calls", requireAuth, async (req, res) => {
    const { calleeId } = req.body;
    const type = req.body.type === "video" ? "video" : "audio";
    if (!mongoose.isValidObjectId(calleeId) || calleeId === req.userId) {
      return res.status(400).json({ message: "Người nhận không hợp lệ" });
    }
    if (!(await User.exists({ _id: calleeId }))) return res.status(404).json({ message: "Không tìm thấy người nhận" });
    if (await busyCall(req.userId)) return res.status(409).json({ message: "Bạn đang trong một cuộc gọi khác" });
    if (await busyCall(calleeId)) return res.status(409).json({ message: "Người này đang bận cuộc gọi khác, thử lại sau nhé" });

    const call = await Call.create({ callerId: req.userId, calleeId, type });
    res.status(201).json(await callView(call, req.userId));
  });

  // Cuộc gọi đang đổ chuông tới mình (FE hỏi định kỳ ở mọi trang): gọi riêng trước, rồi tới gọi nhóm
  app.get("/api/calls/incoming", requireAuth, async (req, res) => {
    const calls = await Call.find({ calleeId: req.userId, status: "ringing" }).sort({ createdAt: -1 });
    for (const c of calls) {
      const fresh = await refresh(c);
      if (fresh.status === "ringing") return res.json(await callView(fresh, req.userId));
    }
    res.json(await incomingGroupCall(req.userId));
  });

  app.post("/api/calls/:id/accept", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    if (isCaller(call, req.userId)) return res.status(403).json({ message: "Không thể tự nhận cuộc gọi của mình" });
    const now = new Date();
    const updated = await Call.findOneAndUpdate(
      { _id: call._id, status: "ringing" },
      { $set: { status: "active", answeredAt: now, calleeSeen: now } },
      { new: true }
    );
    if (!updated) return res.status(410).json({ message: "Cuộc gọi đã kết thúc" });
    res.json(await callView(updated, req.userId));
  });

  app.post("/api/calls/:id/decline", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    if (isCaller(call, req.userId)) return res.status(403).json({ message: "Người gọi hãy dùng nút kết thúc" });
    const updated = call.status === "ringing" ? await finish(call, "declined") : call;
    res.json({ status: updated.status });
  });

  // Gác máy: đang đổ chuông thì là huỷ cuộc gọi, đang nói chuyện thì kết thúc
  app.post("/api/calls/:id/end", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    let updated = call;
    if (call.status === "ringing") updated = await finish(call, isCaller(call, req.userId) ? "canceled" : "declined");
    else if (call.status === "active") updated = await finish(call, "ended");
    res.json({ status: updated.status });
  });

  // Báo "tôi còn trong cuộc gọi", nhận trạng thái + tín hiệu mới
  app.post("/api/calls/:id/poll", requireAuth, async (req, res) => {
    let call = await loadCall(req, res);
    if (!call) return;
    if (LIVE.includes(call.status)) {
      const field = isCaller(call, req.userId) ? "callerSeen" : "calleeSeen";
      await Call.updateOne({ _id: call._id }, { $set: { [field]: new Date() } });
    }
    const query = { callId: call._id, to: req.userId };
    if (mongoose.isValidObjectId(req.body.signalAfter)) query._id = { $gt: req.body.signalAfter };
    const signals = await CallSignal.find(query).sort({ _id: 1 }).limit(200);
    res.json({
      status: call.status,
      answeredAt: call.answeredAt,
      signals: signals.map((s) => ({ _id: s._id, type: s.type, data: s.data })),
    });
  });

  app.post("/api/calls/:id/signal", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    const { type, data } = req.body;
    if (!["offer", "answer", "ice", "media"].includes(type)) return res.status(400).json({ message: "Tín hiệu không hợp lệ" });
    if (!LIVE.includes(call.status)) return res.status(410).json({ message: "Cuộc gọi đã kết thúc" });
    if (JSON.stringify(data || null).length > 20_000) return res.status(400).json({ message: "Tín hiệu quá lớn" });
    await CallSignal.create({ callId: call._id, from: req.userId, to: otherParty(call, req.userId), type, data });
    res.json({ success: true });
  });
}
