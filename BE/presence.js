import mongoose from "mongoose";
import User from "./models/User.js";

// Trạng thái trực tuyến.
// - Người dùng tự chọn: active (đang hoạt động) | idle (vắng mặt) | busy (bận) | inactive (ẩn — hiện như không hoạt động).
// - FE gửi nhịp (heartbeat) mỗi phút kèm cờ idle khi không đụng chuột / bàn phím một lúc.
// - Trạng thái người khác thấy = lựa chọn của người đó, nhưng quá ONLINE_MS không có nhịp thì là inactive
//   (kèm lần hoạt động cuối, trừ khi người đó chọn ẩn).

export const PRESENCE = ["active", "idle", "busy", "inactive"];
export const ONLINE_MS = 150 * 1000; // FE gửi nhịp 60 giây/lần → lỡ 1 nhịp vẫn coi là còn online
const MAX_IDS = 100;

export function effectivePresence(user, now = Date.now()) {
  const chosen = user.presence || "active";
  if (chosen === "inactive") return { status: "inactive", lastActiveAt: null };
  const lastActiveAt = user.lastActiveAt || null;
  if (!lastActiveAt || now - lastActiveAt.getTime() > ONLINE_MS) return { status: "inactive", lastActiveAt };
  if (chosen === "busy") return { status: "busy", lastActiveAt };
  if (chosen === "idle" || user.clientIdle) return { status: "idle", lastActiveAt };
  return { status: "active", lastActiveAt };
}

const mine = (user) => ({ chosen: user.presence || "active", ...effectivePresence(user) });

export function registerPresenceRoutes(app, { requireAuth, friendIdsOf }) {
  app.post("/api/presence/heartbeat", requireAuth, async (req, res) => {
    const user = await User.findByIdAndUpdate(
      req.userId,
      { lastActiveAt: new Date(), clientIdle: !!req.body.idle },
      { new: true }
    ).select("presence lastActiveAt clientIdle");
    if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
    res.json(mine(user));
  });

  app.put("/api/presence", requireAuth, async (req, res) => {
    const status = req.body.status;
    if (!PRESENCE.includes(status)) return res.status(400).json({ message: "Trạng thái không hợp lệ" });
    const user = await User.findByIdAndUpdate(req.userId, { presence: status, lastActiveAt: new Date() }, { new: true }).select("presence lastActiveAt clientIdle");
    if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
    res.json(mine(user));
  });

  // ?ids=a,b,c → { [id]: { status, lastActiveAt } }
  // Chỉ trả trạng thái của bạn bè (và chính mình); người chưa kết bạn không có trong kết quả → FE không hiện chấm trạng thái
  app.get("/api/presence", requireAuth, async (req, res) => {
    const friends = new Set((await friendIdsOf(req.userId)).map(String));
    friends.add(String(req.userId));
    const ids = [...new Set(String(req.query.ids || "").split(","))]
      .filter((id) => mongoose.isValidObjectId(id) && friends.has(id))
      .slice(0, MAX_IDS);
    if (!ids.length) return res.json({});
    const users = await User.find({ _id: { $in: ids } }).select("presence lastActiveAt clientIdle");
    const now = Date.now();
    res.json(Object.fromEntries(users.map((u) => [String(u._id), effectivePresence(u, now)])));
  });
}
