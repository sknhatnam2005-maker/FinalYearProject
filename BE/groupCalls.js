import mongoose from "mongoose";
import GroupCall from "./models/GroupCall.js";
import ChatGroup from "./models/ChatGroup.js";
import CallSignal from "./models/CallSignal.js";
import Message from "./models/Message.js";
import User from "./models/User.js";

// Gọi nhóm kiểu "mesh": mỗi người kết nối WebRTC trực tiếp với từng người còn lại.
// Người vào SAU gửi offer cho người vào TRƯỚC (mỗi cặp chỉ một bên chủ động, tránh 2 offer chồng nhau).
// Tín hiệu dùng chung collection CallSignal (callId = id cuộc gọi nhóm).

const MAX_PARTICIPANTS = 8; // mesh nặng dần theo số người, 8 là mức laptop còn chịu được với video
const SEEN_TIMEOUT_MS = 15_000;
const RING_WINDOW_MS = 40_000; // thành viên chỉ được đổ chuông trong 40s đầu, sau đó tự vào từ nhóm chat
const USER_PUBLIC = "name handle avatarColor avatarUrl role";

const LABEL = { audio: "Cuộc gọi nhóm", video: "Cuộc gọi video nhóm" };

function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

const activeParticipants = (call) => call.participants.filter((p) => Date.now() - p.lastSeen.getTime() < SEEN_TIMEOUT_MS);
const isParticipant = (call, userId) => activeParticipants(call).some((p) => String(p.userId) === String(userId));

async function groupMessage(groupId, senderId, content) {
  const msg = await Message.create({ senderId, groupId, content, system: true });
  await ChatGroup.updateOne({ _id: groupId }, { $set: { lastMessageAt: msg.createdAt } });
}

// Hết người trong cuộc gọi → kết thúc (một lần) và ghi vào nhóm chat
async function refresh(call) {
  if (call.status !== "active" || activeParticipants(call).length) return call;
  const updated = await GroupCall.findOneAndUpdate(
    { _id: call._id, status: "active" },
    { $set: { status: "ended", endedAt: new Date() } },
    { new: true }
  );
  if (!updated) return GroupCall.findById(call._id);
  await groupMessage(updated.groupId, updated.startedBy, `${LABEL[updated.type]} đã kết thúc · ${duration(updated.endedAt - updated.createdAt)}`);
  return updated;
}

async function activeCallOf(groupId) {
  const call = await GroupCall.findOne({ groupId, status: "active" }).sort({ createdAt: -1 });
  if (!call) return null;
  const fresh = await refresh(call);
  return fresh.status === "active" ? fresh : null;
}

async function callView(call) {
  const active = activeParticipants(call);
  const users = await User.find({ _id: { $in: active.map((p) => p.userId) } }).select(USER_PUBLIC);
  const byId = Object.fromEntries(users.map((u) => [String(u._id), u]));
  const group = await ChatGroup.findById(call.groupId).select("name avatarUrl memberIds");
  return {
    _id: call._id,
    kind: "group",
    type: call.type,
    status: call.status,
    startedAt: call.createdAt,
    group: group && { _id: group._id, name: group.name, avatarUrl: group.avatarUrl, isGroup: true },
    participants: active
      .filter((p) => byId[String(p.userId)])
      .map((p) => ({ user: byId[String(p.userId)], session: p.session, joinedAt: p.joinedAt })),
  };
}

// Cuộc gọi nhóm đang đổ chuông tới người này (dùng chung với /api/calls/incoming)
export async function incomingGroupCall(userId) {
  const groups = await ChatGroup.find({ memberIds: userId }).select("_id");
  if (!groups.length) return null;
  const calls = await GroupCall.find({
    groupId: { $in: groups.map((g) => g._id) },
    status: "active",
    declined: { $ne: userId },
    createdAt: { $gt: new Date(Date.now() - RING_WINDOW_MS) },
  }).sort({ createdAt: -1 });
  for (const c of calls) {
    const fresh = await refresh(c);
    if (fresh.status !== "active" || fresh.participants.some((p) => String(p.userId) === String(userId))) continue;
    const view = await callView(fresh);
    view.peer = await User.findById(fresh.startedBy).select(USER_PUBLIC);
    return view;
  }
  return null;
}

export function registerGroupCallRoutes(app, { requireAuth }) {
  async function loadGroup(req, res) {
    const group = mongoose.isValidObjectId(req.params.id) && (await ChatGroup.findById(req.params.id));
    if (!group || !group.memberIds.some((m) => String(m) === req.userId)) {
      res.status(404).json({ message: "Không tìm thấy nhóm" });
      return null;
    }
    return group;
  }

  async function loadCall(req, res) {
    const call = mongoose.isValidObjectId(req.params.id) && (await GroupCall.findById(req.params.id));
    const group = call && (await ChatGroup.findById(call.groupId).select("memberIds"));
    if (!call || !group || !group.memberIds.some((m) => String(m) === req.userId)) {
      res.status(404).json({ message: "Không tìm thấy cuộc gọi" });
      return null;
    }
    return refresh(call);
  }

  // Vào cuộc gọi: thêm mới hoặc cập nhật phiên (vào lại sau khi tải lại trang)
  async function join(call, userId, session) {
    const now = new Date();
    const others = activeParticipants(call).filter((p) => String(p.userId) !== String(userId));
    if (others.length >= MAX_PARTICIPANTS) return { error: `Cuộc gọi đã đủ ${MAX_PARTICIPANTS} người` };
    await GroupCall.updateOne(
      { _id: call._id },
      {
        $pull: { participants: { userId: new mongoose.Types.ObjectId(userId) }, declined: new mongoose.Types.ObjectId(userId) },
      }
    );
    await GroupCall.updateOne(
      { _id: call._id },
      { $push: { participants: { userId, session, joinedAt: now, lastSeen: now } } }
    );
    return { call: await GroupCall.findById(call._id) };
  }

  const validSession = (s) => typeof s === "string" && /^[a-z0-9]{6,40}$/i.test(s);

  // Cuộc gọi đang diễn ra của nhóm (để hiện "Tham gia")
  app.get("/api/chat-groups/:id/call", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (!group) return;
    const call = await activeCallOf(group._id);
    res.json(call ? await callView(call) : null);
  });

  // Bắt đầu gọi nhóm; nhóm đang có cuộc gọi thì vào luôn cuộc gọi đó
  app.post("/api/chat-groups/:id/call", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (!group) return;
    if (!validSession(req.body.session)) return res.status(400).json({ message: "Phiên không hợp lệ" });

    let call = await activeCallOf(group._id);
    if (!call) {
      const type = req.body.type === "video" ? "video" : "audio";
      call = await GroupCall.create({ groupId: group._id, startedBy: req.userId, type });
      const me = await User.findById(req.userId).select("name");
      await groupMessage(group._id, req.userId, `${type === "video" ? "🎥" : "📞"} ${me.name} đã bắt đầu ${LABEL[type].toLowerCase()}`);
    }
    const { call: joined, error } = await join(call, req.userId, req.body.session);
    if (error) return res.status(409).json({ message: error });
    res.status(201).json(await callView(joined));
  });

  app.post("/api/group-calls/:id/join", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    if (call.status !== "active") return res.status(410).json({ message: "Cuộc gọi nhóm đã kết thúc" });
    if (!validSession(req.body.session)) return res.status(400).json({ message: "Phiên không hợp lệ" });
    const { call: joined, error } = await join(call, req.userId, req.body.session);
    if (error) return res.status(409).json({ message: error });
    res.json(await callView(joined));
  });

  app.post("/api/group-calls/:id/decline", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    await GroupCall.updateOne({ _id: call._id }, { $addToSet: { declined: req.userId } });
    res.json({ success: true });
  });

  app.post("/api/group-calls/:id/leave", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    await GroupCall.updateOne({ _id: call._id }, { $pull: { participants: { userId: new mongoose.Types.ObjectId(req.userId) } } });
    const fresh = await refresh(await GroupCall.findById(call._id));
    res.json({ status: fresh.status });
  });

  // Báo còn trong cuộc gọi + nhận danh sách người đang gọi và tín hiệu mới.
  // Đọc tín hiệu TRƯỚC rồi mới đọc danh sách: ai đã gửi offer chắc chắn có trong danh sách trả về.
  app.post("/api/group-calls/:id/poll", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    await GroupCall.updateOne(
      { _id: call._id, "participants.userId": req.userId },
      { $set: { "participants.$.lastSeen": new Date() } }
    );
    const query = { callId: call._id, to: req.userId };
    if (mongoose.isValidObjectId(req.body.signalAfter)) query._id = { $gt: req.body.signalAfter };
    const signals = await CallSignal.find(query).sort({ _id: 1 }).limit(300);
    const fresh = await refresh(await GroupCall.findById(call._id));
    res.json({
      ...(await callView(fresh)),
      inCall: isParticipant(fresh, req.userId),
      signals: signals.map((s) => ({ _id: s._id, from: String(s.from), type: s.type, data: s.data })),
    });
  });

  app.post("/api/group-calls/:id/signal", requireAuth, async (req, res) => {
    const call = await loadCall(req, res);
    if (!call) return;
    const { to, type, data } = req.body;
    if (!["offer", "answer", "ice", "media"].includes(type) || !mongoose.isValidObjectId(to) || to === req.userId) {
      return res.status(400).json({ message: "Tín hiệu không hợp lệ" });
    }
    if (call.status !== "active" || !isParticipant(call, req.userId) || !isParticipant(call, to)) {
      return res.status(410).json({ message: "Người này không còn trong cuộc gọi" });
    }
    if (JSON.stringify(data || null).length > 20_000) return res.status(400).json({ message: "Tín hiệu quá lớn" });
    await CallSignal.create({ callId: call._id, from: req.userId, to, type, data });
    res.json({ success: true });
  });
}
