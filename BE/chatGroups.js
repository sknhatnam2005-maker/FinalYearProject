import mongoose from "mongoose";
import ChatGroup from "./models/ChatGroup.js";
import Message from "./models/Message.js";
import User from "./models/User.js";
import { parseMedia, mediaLabel } from "./media.js";
import { findProfanity, profanityMessage, maskProfanity } from "./profanity.js";

// Nhóm chat: mọi thành viên đều đổi tên / thêm người được; trưởng nhóm (người tạo) mới mời người khác ra.
// Trưởng nhóm rời nhóm thì quyền chuyển cho thành viên vào sớm nhất; nhóm hết người thì bị xoá.
// Chỉ thêm được người đã là bạn bè của chính người thêm (lúc tạo nhóm lẫn lúc thêm sau).

const USER_PUBLIC = "name handle avatarColor avatarUrl role";
const MAX_MEMBERS = 50;
const PAGE = 30;

const isMember = (group, userId) => group.memberIds.some((m) => String(m) === String(userId));

function cleanIds(ids, exclude) {
  return [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter(
    (id) => mongoose.isValidObjectId(id) && id !== String(exclude)
  );
}

// Thông tin nhóm gửi cho FE, kèm danh sách thành viên
async function groupView(group) {
  const members = await User.find({ _id: { $in: group.memberIds } }).select(USER_PUBLIC);
  // Giữ thứ tự vào nhóm
  const order = group.memberIds.map(String);
  members.sort((a, b) => order.indexOf(String(a._id)) - order.indexOf(String(b._id)));
  return { _id: group._id, name: group.name, avatarUrl: group.avatarUrl, ownerId: group.ownerId, members, isGroup: true };
}

// Tin nhắn nhóm kèm người gửi (tên + ảnh) để FE hiện tên trên tin của người khác
function messageView(m) {
  const o = m.toObject ? m.toObject() : m;
  const sender = o.senderId && o.senderId._id ? o.senderId : null;
  return { ...o, senderId: sender ? String(sender._id) : String(o.senderId), sender };
}

async function systemMessage(group, actorId, text) {
  await Message.create({ senderId: actorId, groupId: group._id, content: text, system: true });
  group.lastMessageAt = new Date();
}

// Dòng nhóm trong danh sách hội thoại
export async function groupConversations(userId) {
  const groups = await ChatGroup.find({ memberIds: userId }).sort({ lastMessageAt: -1 }).limit(50);
  const members = await User.find({ _id: { $in: groups.flatMap((g) => g.memberIds.slice(0, 3)) } }).select(USER_PUBLIC);
  const byId = Object.fromEntries(members.map((u) => [String(u._id), u]));

  return Promise.all(
    groups.map(async (g) => {
      const last = await Message.findOne({ groupId: g._id }).sort({ createdAt: -1 }).populate("senderId", "name");
      const since = g.lastRead.get(String(userId)) || new Date(0);
      const unread = await Message.countDocuments({
        groupId: g._id,
        createdAt: { $gt: since },
        senderId: { $ne: userId },
        system: { $ne: true },
      });
      const fromMe = last && String(last.senderId?._id) === String(userId);
      const text = last ? last.content || mediaLabel(last.media) : "";
      return {
        group: {
          _id: g._id,
          name: g.name,
          avatarUrl: g.avatarUrl,
          isGroup: true,
          memberCount: g.memberIds.length,
          preview: g.memberIds.slice(0, 3).map((id) => byId[String(id)]).filter(Boolean),
        },
        lastMessage: !last ? "Nhóm mới tạo" : last.system || fromMe ? text : `${last.senderId?.name || "Ai đó"}: ${text}`,
        lastFromMe: !!fromMe && !last.system,
        lastAt: last?.createdAt || g.createdAt,
        unread,
      };
    })
  );
}

export async function groupUnreadCount(userId) {
  const groups = await ChatGroup.find({ memberIds: userId }).select("lastRead");
  const counts = await Promise.all(
    groups.map((g) =>
      Message.countDocuments({
        groupId: g._id,
        createdAt: { $gt: g.lastRead.get(String(userId)) || new Date(0) },
        senderId: { $ne: userId },
        system: { $ne: true },
      })
    )
  );
  return counts.reduce((a, b) => a + b, 0);
}

export function registerChatGroupRoutes(app, { requireAuth, friendIdsOf }) {
  // Trả true nếu có người chưa kết bạn (đã gửi lỗi cho FE)
  async function rejectNonFriends(res, userId, ids) {
    const friends = new Set((await friendIdsOf(userId)).map(String));
    const strangers = ids.filter((id) => !friends.has(id));
    if (!strangers.length) return false;
    const names = (await User.find({ _id: { $in: strangers } }).select("name")).map((u) => u.name);
    res.status(403).json({
      message: `Chỉ thêm được bạn bè vào nhóm. ${names.length ? `${names.join(", ")} chưa kết bạn với bạn.` : ""}`.trim(),
      code: "NOT_FRIENDS",
    });
    return true;
  }

  // Lấy nhóm và kiểm tra quyền thành viên; trả null nếu đã gửi lỗi
  async function loadGroup(req, res) {
    if (!mongoose.isValidObjectId(req.params.id)) {
      res.status(404).json({ message: "Không tìm thấy nhóm" });
      return null;
    }
    const group = await ChatGroup.findById(req.params.id);
    if (!group || !isMember(group, req.userId)) {
      res.status(404).json({ message: "Không tìm thấy nhóm hoặc bạn không còn trong nhóm" });
      return null;
    }
    return group;
  }

  const nameOf = async (userId) => (await User.findById(userId).select("name"))?.name || "Ai đó";

  app.post("/api/chat-groups", requireAuth, async (req, res) => {
    const ids = cleanIds(req.body.memberIds, req.userId);
    if (ids.length < 2) return res.status(400).json({ message: "Nhóm cần ít nhất 2 người khác ngoài bạn" });
    if (ids.length + 1 > MAX_MEMBERS) return res.status(400).json({ message: `Nhóm tối đa ${MAX_MEMBERS} người` });
    if (await rejectNonFriends(res, req.userId, ids)) return;
    const users = await User.find({ _id: { $in: ids } }).select("name");
    if (users.length !== ids.length) return res.status(400).json({ message: "Có người dùng không tồn tại" });

    const meName = await nameOf(req.userId);
    // Không đặt tên thì ghép tên vài thành viên đầu
    const name = (req.body.name || "").trim().slice(0, 60) || [meName, ...users.map((u) => u.name)].slice(0, 3).join(", ");
    const bad = findProfanity(name);
    if (bad) return res.status(400).json({ message: profanityMessage(bad) });

    const group = new ChatGroup({
      name,
      ownerId: req.userId,
      memberIds: [req.userId, ...ids],
      lastRead: { [req.userId]: new Date() },
    });
    await systemMessage(group, req.userId, `${meName} đã tạo nhóm`);
    await group.save();
    res.status(201).json(await groupView(group));
  });

  app.get("/api/chat-groups/:id", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (group) res.json(await groupView(group));
  });

  // Đổi tên và/hoặc ảnh nhóm (gửi trường nào thì đổi trường đó)
  app.put("/api/chat-groups/:id", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (!group) return;
    const actor = await nameOf(req.userId);

    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim().slice(0, 60);
      if (!name) return res.status(400).json({ message: "Tên nhóm không được để trống" });
      const bad = findProfanity(name);
      if (bad) return res.status(400).json({ message: profanityMessage(bad) });
      if (name !== group.name) {
        group.name = name;
        await systemMessage(group, req.userId, `${actor} đã đổi tên nhóm thành "${name}"`);
      }
    }

    if (req.body.avatarUrl !== undefined) {
      const url = String(req.body.avatarUrl);
      // Chỉ nhận chuỗi rỗng (xoá ảnh) hoặc data URL ảnh, tối đa ~1MB (FE đã thu nhỏ còn 256px)
      if (url && (!/^data:image\/(jpeg|png|webp);base64,/.test(url) || url.length > 1_000_000)) {
        return res.status(400).json({ message: "Ảnh không hợp lệ hoặc quá lớn" });
      }
      if (url !== group.avatarUrl) {
        group.avatarUrl = url;
        await systemMessage(group, req.userId, url ? `${actor} đã đổi ảnh nhóm` : `${actor} đã xoá ảnh nhóm`);
      }
    }

    await group.save();
    res.json(await groupView(group));
  });

  app.post("/api/chat-groups/:id/members", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (!group) return;
    const ids = cleanIds(req.body.userIds, req.userId).filter((id) => !isMember(group, id));
    if (!ids.length) return res.status(400).json({ message: "Chọn ít nhất 1 người chưa có trong nhóm" });
    if (group.memberIds.length + ids.length > MAX_MEMBERS) return res.status(400).json({ message: `Nhóm tối đa ${MAX_MEMBERS} người` });
    if (await rejectNonFriends(res, req.userId, ids)) return;
    const users = await User.find({ _id: { $in: ids } }).select("name");
    if (!users.length) return res.status(400).json({ message: "Người dùng không tồn tại" });

    group.memberIds.push(...users.map((u) => u._id));
    await systemMessage(group, req.userId, `${await nameOf(req.userId)} đã thêm ${users.map((u) => u.name).join(", ")} vào nhóm`);
    await group.save();
    res.json(await groupView(group));
  });

  // Rời nhóm (xoá chính mình) hoặc trưởng nhóm mời người khác ra
  app.delete("/api/chat-groups/:id/members/:userId", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (!group) return;
    const target = req.params.userId;
    const leaving = target === req.userId;
    if (!leaving && String(group.ownerId) !== req.userId) {
      return res.status(403).json({ message: "Chỉ trưởng nhóm mới mời được thành viên ra khỏi nhóm" });
    }
    if (!isMember(group, target)) return res.status(404).json({ message: "Người này không có trong nhóm" });

    group.memberIds = group.memberIds.filter((m) => String(m) !== target);
    group.lastRead.delete(target);
    if (!group.memberIds.length) {
      await Message.deleteMany({ groupId: group._id });
      await group.deleteOne();
      return res.json({ left: true, deleted: true });
    }
    if (String(group.ownerId) === target) group.ownerId = group.memberIds[0];

    const actor = await nameOf(req.userId);
    await systemMessage(group, req.userId, leaving ? `${actor} đã rời nhóm` : `${actor} đã mời ${await nameOf(target)} ra khỏi nhóm`);
    await group.save();
    res.json(leaving ? { left: true } : await groupView(group));
  });

  // Giống tin nhắn riêng: ?after=<ISO> lấy tin mới (polling), ?before=<ISO> lấy trang cũ hơn
  app.get("/api/chat-groups/:id/messages", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (!group) return;
    const filter = { groupId: group._id };
    let messages;
    let hasMore = false;
    if (req.query.after) {
      messages = await Message.find({ ...filter, createdAt: { $gt: new Date(req.query.after) } })
        .sort({ createdAt: 1 })
        .populate("senderId", USER_PUBLIC);
    } else {
      if (req.query.before) filter.createdAt = { $lt: new Date(req.query.before) };
      messages = await Message.find(filter).sort({ createdAt: -1 }).limit(PAGE + 1).populate("senderId", USER_PUBLIC);
      hasMore = messages.length > PAGE;
      messages = messages.slice(0, PAGE).reverse();
    }
    await ChatGroup.updateOne({ _id: group._id }, { $set: { [`lastRead.${req.userId}`]: new Date() } });
    const reacted = req.query.reactedAfter
      ? await Message.find({ groupId: group._id, reactedAt: { $gt: new Date(req.query.reactedAfter) } }).select("reactions")
      : [];
    res.json({ messages: messages.map(messageView), hasMore, reacted, now: new Date() });
  });

  app.post("/api/chat-groups/:id/messages", requireAuth, async (req, res) => {
    const group = await loadGroup(req, res);
    if (!group) return;
    const content = maskProfanity((req.body.content || "").trim());
    const { media, error } = await parseMedia(req.userId, req.body.media);
    if (error) return res.status(400).json({ message: error });
    if (!content && !media) return res.status(400).json({ message: "Tin nhắn không được để trống" });
    if (content.length > 2000) return res.status(400).json({ message: "Tin nhắn tối đa 2000 ký tự" });

    const message = await Message.create({ senderId: req.userId, groupId: group._id, content, media });
    await ChatGroup.updateOne(
      { _id: group._id },
      { $set: { lastMessageAt: message.createdAt, [`lastRead.${req.userId}`]: message.createdAt } }
    );
    await message.populate("senderId", USER_PUBLIC);
    res.status(201).json(messageView(message));
  });
}
