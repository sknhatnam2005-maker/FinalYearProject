import mongoose from "mongoose";
import ChatPref from "./models/ChatPref.js";
import ChatGroup from "./models/ChatGroup.js";
import Message from "./models/Message.js";
import User from "./models/User.js";
import { effectivePresence, ONLINE_MS } from "./presence.js";

// Menu của từng đoạn chat (đánh dấu chưa đọc, tắt thông báo, lưu trữ, xoá) + danh sách bạn bè đang online.

const KINDS = ["user", "group"];
const keyOf = (kind, id) => `${kind}:${id}`;
const USER_CARD = "name handle avatarColor avatarUrl role presence lastActiveAt clientIdle";

export async function prefsOf(userId) {
  const prefs = await ChatPref.find({ userId }).lean();
  return new Map(prefs.map((p) => [keyOf(p.kind, p.targetId), p]));
}

// Thời điểm người dùng đã xoá đoạn chat (tin trước đó bị ẩn với họ), null nếu chưa xoá
export async function clearedAtOf(userId, kind, targetId) {
  const p = await ChatPref.findOne({ userId, kind, targetId }).select("clearedAt").lean();
  return p?.clearedAt || null;
}

// Mở đoạn chat → bỏ dấu "chưa đọc" tự đặt
export const clearMarkedUnread = (userId, kind, targetId) =>
  ChatPref.updateOne({ userId, kind, targetId, markedUnread: true }, { $set: { markedUnread: false } });

// Gắn tuỳ chọn vào danh sách hội thoại; bỏ các đoạn đã xoá mà chưa có tin mới
export function applyPrefs(conversations, prefs) {
  return conversations
    .map((c) => {
      const kind = c.group ? "group" : "user";
      const p = prefs.get(keyOf(kind, (c.group || c.user)._id));
      if (!p) return { ...c, muted: false, archived: false, markedUnread: false, spam: false };
      if (p.clearedAt && new Date(c.lastAt) <= p.clearedAt) return null;
      return {
        ...c,
        muted: !!p.muted,
        spam: !!p.spam,
        archived: !!p.archivedAt && new Date(c.lastAt) <= p.archivedAt,
        markedUnread: !!p.markedUnread && !c.unread,
      };
    })
    .filter(Boolean);
}

// Số đoạn chat có tin chưa đọc cho badge: bỏ đoạn đã tắt thông báo, đoạn tự đánh dấu chưa đọc tính là 1
export const unreadBadgeCount = (conversations) =>
  conversations.reduce((n, c) => n + (c.muted || c.spam ? 0 : c.unread || (c.markedUnread ? 1 : 0)), 0);

// Đánh dấu đã đọc thật sự (tin riêng: isRead, nhóm: lastRead)
async function markRead(userId, kind, targetId) {
  if (kind === "user") {
    await Message.updateMany({ senderId: targetId, receiverId: userId, isRead: { $ne: true } }, { isRead: true });
  } else {
    await ChatGroup.updateOne({ _id: targetId, memberIds: userId }, { $set: { [`lastRead.${userId}`]: new Date() } });
  }
}

export function registerChatPrefRoutes(app, { requireAuth, friendIdsOf }) {
  async function target(req, res) {
    const { kind, id } = req.params;
    if (!KINDS.includes(kind) || !mongoose.isValidObjectId(id) || id === req.userId) {
      res.status(400).json({ message: "Đoạn chat không hợp lệ" });
      return null;
    }
    const exists = kind === "user" ? await User.exists({ _id: id }) : await ChatGroup.exists({ _id: id, memberIds: req.userId });
    if (!exists) {
      res.status(404).json({ message: "Không tìm thấy đoạn chat" });
      return null;
    }
    return { userId: new mongoose.Types.ObjectId(req.userId), kind, targetId: new mongoose.Types.ObjectId(id) };
  }

  // body: { muted?: bool, archived?: bool, unread?: bool }
  app.put("/api/conversations/:kind/:id/prefs", requireAuth, async (req, res) => {
    const t = await target(req, res);
    if (!t) return;
    const set = {};
    if (typeof req.body.muted === "boolean") set.muted = req.body.muted;
    if (typeof req.body.archived === "boolean") set.archivedAt = req.body.archived ? new Date() : null;
    if (typeof req.body.spam === "boolean") {
      set.spam = req.body.spam;
      if (req.body.spam) set.archivedAt = null; // spam và lưu trữ là hai mục riêng
    }
    if (typeof req.body.unread === "boolean") {
      set.markedUnread = req.body.unread;
      if (!req.body.unread) await markRead(t.userId, t.kind, t.targetId);
    }
    if (!Object.keys(set).length) return res.status(400).json({ message: "Không có thay đổi nào" });
    const p = await ChatPref.findOneAndUpdate(t, { $set: set }, { upsert: true, new: true }).lean();
    res.json({ muted: p.muted, archived: !!p.archivedAt, markedUnread: p.markedUnread, spam: p.spam });
  });

  // Xoá đoạn chat: chỉ ẩn với mình (người kia vẫn còn tin nhắn), có tin mới thì đoạn chat hiện lại
  app.delete("/api/conversations/:kind/:id", requireAuth, async (req, res) => {
    const t = await target(req, res);
    if (!t) return;
    await markRead(t.userId, t.kind, t.targetId);
    await ChatPref.updateOne(t, { $set: { clearedAt: new Date(), markedUnread: false, archivedAt: null } }, { upsert: true });
    res.json({ ok: true });
  });

  // Bạn bè đang online (không tính người chọn ẩn trạng thái), đang hoạt động lên trước
  app.get("/api/friends/online", requireAuth, async (req, res) => {
    const ids = await friendIdsOf(req.userId);
    if (!ids.length) return res.json([]);
    const since = new Date(Date.now() - ONLINE_MS);
    const users = await User.find({ _id: { $in: ids }, lastActiveAt: { $gte: since }, presence: { $ne: "inactive" } }).select(USER_CARD).limit(200);
    const order = { active: 0, busy: 1, idle: 2 };
    const now = Date.now();
    const list = users
      .map((u) => ({ u, p: effectivePresence(u, now) }))
      .filter(({ p }) => p.status !== "inactive")
      .sort((a, b) => order[a.p.status] - order[b.p.status] || a.u.name.localeCompare(b.u.name, "vi"))
      .map(({ u, p }) => ({ _id: u._id, name: u.name, handle: u.handle, avatarColor: u.avatarColor, avatarUrl: u.avatarUrl, role: u.role, status: p.status }));
    res.json(list);
  });
}

