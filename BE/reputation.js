import mongoose from "mongoose";
import Comment from "./models/Comment.js";
import Reputation from "./models/Reputation.js";
import User from "./models/User.js";
import { HIDDEN_STATUSES } from "./models/Moderation.js";

// Điểm uy tín theo môn (kiểu StackOverflow), chỉ tính từ câu trả lời trong bài câu hỏi:
//   được chấp nhận +15, mỗi phiếu ▲ +5, mỗi phiếu ▼ −1 (điểm một môn không âm).
// Hệ thống còn ít người bình chọn nên có thêm điểm khởi động: mỗi câu trả lời không bị chê (▲ ≥ ▼) +2,
// tối đa 5 câu / môn (10 điểm) — đủ để người chịu trả lời hiện trong "Người giỏi môn này", nhưng
// trả lời ồ ạt không thể tự lên danh hiệu "Khá" nếu chưa được chấp nhận / bình chọn.
// Không tính: tự trả lời câu hỏi của mình, câu trả lời / câu hỏi bị ẩn hoặc gỡ do vi phạm.
// Bảng Reputation là bản tổng hợp: mỗi khi có thay đổi (chấp nhận, bình chọn, xoá, đổi môn, kiểm duyệt)
// thì tính lại từ đầu cho đúng các cặp (người, môn) bị ảnh hưởng — không cộng dồn nên không bao giờ lệch.

export const POINTS = { accepted: 15, upvote: 5, downvote: -1, answer: 2, answerCap: 5 };
const AUTHOR_PUBLIC = "name handle avatarColor avatarUrl role";

// Gom điểm theo (người trả lời, môn) cho các bình luận khớp commentMatch, có thể lọc thêm theo môn
function aggregateRows(commentMatch = {}, subject = null) {
  return Comment.aggregate([
    { $match: { ...commentMatch, parentId: null, "moderation.status": { $nin: HIDDEN_STATUSES } } },
    {
      $lookup: {
        from: "posts",
        localField: "postId",
        foreignField: "_id",
        as: "post",
        pipeline: [{ $project: { type: 1, subject: 1, authorId: 1, acceptedCommentId: 1, moderation: 1 } }],
      },
    },
    { $unwind: "$post" },
    {
      $match: {
        "post.type": "question",
        "post.moderation.status": { $nin: HIDDEN_STATUSES },
        ...(subject && { "post.subject": subject }),
        $expr: { $ne: ["$authorId", "$post.authorId"] },
      },
    },
    {
      $lookup: {
        from: "commentvotes",
        localField: "_id",
        foreignField: "commentId",
        as: "votes",
        pipeline: [
          {
            $group: {
              _id: null,
              up: { $sum: { $cond: [{ $eq: ["$value", 1] }, 1, 0] } },
              down: { $sum: { $cond: [{ $eq: ["$value", -1] }, 1, 0] } },
            },
          },
        ],
      },
    },
    {
      $set: {
        up: { $ifNull: [{ $arrayElemAt: ["$votes.up", 0] }, 0] },
        down: { $ifNull: [{ $arrayElemAt: ["$votes.down", 0] }, 0] },
      },
    },
    {
      $group: {
        _id: { userId: "$authorId", subject: "$post.subject" },
        answers: { $sum: 1 },
        goodAnswers: { $sum: { $cond: [{ $gte: ["$up", "$down"] }, 1, 0] } },
        accepted: { $sum: { $cond: [{ $eq: ["$post.acceptedCommentId", "$_id"] }, 1, 0] } },
        upvotes: { $sum: "$up" },
        downvotes: { $sum: "$down" },
      },
    },
  ]);
}

const toDoc = (r) => ({
  userId: r._id.userId,
  subject: r._id.subject,
  answers: r.answers,
  accepted: r.accepted,
  upvotes: r.upvotes,
  downvotes: r.downvotes,
  points: Math.max(
    0,
    r.accepted * POINTS.accepted +
      r.upvotes * POINTS.upvote +
      r.downvotes * POINTS.downvote +
      Math.min(r.goodAnswers, POINTS.answerCap) * POINTS.answer
  ),
});

// Tính lại các cặp { userId, subject }. Gọi sau mọi thay đổi có thể ảnh hưởng điểm; lỗi chỉ ghi log, không chặn request
export async function refreshReputation(pairs) {
  const unique = new Map();
  for (const p of pairs) if (p?.userId && p?.subject) unique.set(`${p.userId}|${p.subject}`, p);
  try {
    await Promise.all(
      [...unique.values()].map(async ({ userId, subject }) => {
        const uid = new mongoose.Types.ObjectId(String(userId));
        const [row] = await aggregateRows({ authorId: uid }, subject);
        if (row) await Reputation.updateOne({ userId: uid, subject }, { $set: toDoc(row) }, { upsert: true });
        else await Reputation.deleteOne({ userId: uid, subject });
      })
    );
  } catch (err) {
    console.error("Không tính lại được điểm uy tín:", err.message);
  }
}

// Mọi người đã trả lời một câu hỏi × các môn cần tính lại (dùng khi xoá bài / đổi môn / gỡ câu hỏi).
// Gọi TRƯỚC khi xoá bình luận, rồi refreshReputation SAU khi xoá
export async function answererPairs(postId, subjects) {
  const ids = await Comment.distinct("authorId", { postId });
  return ids.flatMap((userId) => subjects.map((subject) => ({ userId, subject })));
}

// Mỗi lần khởi động: tính lại toàn bộ từ dữ liệu gốc — đổi công thức điểm thì bảng cũng tự cập nhật theo
export async function rebuildReputation() {
  const docs = (await aggregateRows()).map(toDoc);
  await Reputation.bulkWrite(
    docs.map((d) => ({ updateOne: { filter: { userId: d.userId, subject: d.subject }, update: { $set: d }, upsert: true } }))
  );
  await Reputation.deleteMany({ $nor: docs.map((d) => ({ userId: d.userId, subject: d.subject })).concat([{ _id: null }]) });
}

// Điểm của các tác giả câu trả lời trong một môn — gắn vào danh sách câu trả lời để hiện chip cạnh tên
export async function repByAuthor(subject, authorIds) {
  const rows = await Reputation.find({ subject, userId: { $in: authorIds } }).select("userId points accepted").lean();
  return new Map(rows.map((r) => [String(r.userId), { points: r.points, accepted: r.accepted }]));
}

export function registerReputationRoutes(app, { optionalAuth }) {
  // Thế mạnh của một người: điểm từng môn (cao trước) + hạng trong môn đó
  app.get("/api/reputation/users/:id", optionalAuth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.json({ total: 0, accepted: 0, subjects: [] });
    const list = await Reputation.find({ userId: req.params.id, points: { $gt: 0 } }).sort({ points: -1 }).lean();
    const subjects = await Promise.all(
      list.map(async (r) => ({
        subject: r.subject,
        points: r.points,
        answers: r.answers,
        accepted: r.accepted,
        upvotes: r.upvotes,
        rank: (await Reputation.countDocuments({ subject: r.subject, points: { $gt: r.points } })) + 1,
      }))
    );
    res.json({
      total: subjects.reduce((s, r) => s + r.points, 0),
      accepted: subjects.reduce((s, r) => s + r.accepted, 0),
      subjects,
    });
  });

  // Người giỏi nhất một môn: ?subject=<label>&limit=
  app.get("/api/reputation/experts", optionalAuth, async (req, res) => {
    const subject = String(req.query.subject || "");
    if (!subject) return res.status(400).json({ message: "Thiếu môn học" });
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 5, 1), 50);
    const rows = await Reputation.find({ subject, points: { $gt: 0 } })
      .sort({ points: -1, accepted: -1 })
      .limit(limit)
      .populate("userId", AUTHOR_PUBLIC)
      .lean();
    res.json(
      rows
        .filter((r) => r.userId)
        .map((r, i) => ({ rank: i + 1, user: r.userId, points: r.points, accepted: r.accepted, answers: r.answers }))
    );
  });

  // Người giỏi nhất của nhiều môn cùng lúc (trang Khám phá): ?subjects=a,b,c → { [môn]: [{ user, points, accepted }] }, tối đa 3 / môn
  app.get("/api/reputation/top-by-subject", optionalAuth, async (req, res) => {
    const subjects = String(req.query.subjects || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 50);
    if (!subjects.length) return res.json({});
    const groups = await Reputation.aggregate([
      { $match: { subject: { $in: subjects }, points: { $gt: 0 } } },
      { $sort: { points: -1, accepted: -1 } },
      { $group: { _id: "$subject", top: { $push: { userId: "$userId", points: "$points", accepted: "$accepted" } } } },
      { $project: { top: { $slice: ["$top", 3] } } },
    ]);
    const users = await User.find({ _id: { $in: groups.flatMap((g) => g.top.map((t) => t.userId)) } }).select(AUTHOR_PUBLIC).lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    res.json(
      Object.fromEntries(
        groups.map((g) => [
          g._id,
          g.top.map((t) => ({ user: byId.get(String(t.userId)), points: t.points, accepted: t.accepted })).filter((t) => t.user),
        ])
      )
    );
  });
}
