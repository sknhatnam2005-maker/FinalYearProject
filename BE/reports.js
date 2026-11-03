import mongoose from "mongoose";
import Report, { REPORT_REASONS } from "./models/Report.js";
import Post from "./models/Post.js";
import Comment from "./models/Comment.js";
import User from "./models/User.js";
import Notification from "./models/Notification.js";
import { HIDDEN_STATUSES } from "./models/Moderation.js";
import { refreshReputation, answererPairs } from "./reputation.js";

// Báo cáo vi phạm + kiểm duyệt.
// - Ai xem được bài viết / bình luận thì báo cáo được (trừ nội dung của chính mình), mỗi người một báo cáo đang chờ cho mỗi nội dung.
// - Đủ AUTO_HIDE_REPORTS người báo cáo → nội dung tự ẩn (moderation.status = "hidden") chờ kiểm duyệt viên xem.
// - Kiểm duyệt viên: "remove" (gỡ, tác giả vẫn thấy kèm lý do) hoặc "keep" (giữ lại / khôi phục).
//   Nội dung không bị xoá thật nên luôn khôi phục được.
// - Kiểm duyệt viên = User.isModerator; các email trong MODERATOR_EMAILS (cách nhau dấu phẩy) được cấp lúc khởi động.

const AUTO_HIDE_REPORTS = 3;
const DAILY_REPORT_LIMIT = 30;
const QUEUE_SIZE = 50;
const AUTHOR_PUBLIC = "name handle avatarColor avatarUrl role";

export const REASON_LABELS = {
  spam: "Spam / quảng cáo",
  harassment: "Quấy rối, xúc phạm",
  inappropriate: "Nội dung phản cảm",
  misinformation: "Thông tin sai lệch",
  cheating: "Gian lận thi cử / lộ đề",
  copyright: "Vi phạm bản quyền",
  other: "Lý do khác",
};

export async function seedModerators() {
  const emails = (process.env.MODERATOR_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (emails.length) await User.updateMany({ email: { $in: emails } }, { $set: { isModerator: true } });
}

const kindLabel = (type) => (type === "post" ? "Bài viết" : "Bình luận");
const snippet = (text, n = 50) => (text.length > n ? `${text.slice(0, n)}…` : text);

// Thông báo từ hệ thống (không có actorId → FE hiện "Ban kiểm duyệt")
const systemNotify = (userIds, { type, postId, commentId, text }) =>
  Notification.insertMany([...new Set(userIds.map(String))].map((userId) => ({ userId, postId, commentId, type, text })));

// Nội dung bị ẩn / gỡ không được tính điểm uy tín → tính lại khi trạng thái kiểm duyệt đổi
async function refreshModeratedReputation(type, { doc, post }) {
  if (post.type !== "question") return;
  await refreshReputation(type === "comment" ? [{ userId: doc.authorId, subject: post.subject }] : await answererPairs(post._id, [post.subject]));
}

export function registerReportRoutes(app, { requireAuth, findVisiblePost }) {
  async function requireModerator(req, res, next) {
    const me = await User.findById(req.userId).select("isModerator");
    if (!me?.isModerator) return res.status(403).json({ message: "Chỉ kiểm duyệt viên mới dùng được chức năng này" });
    next();
  }

  // Tìm nội dung được báo cáo, trả cả bài viết chứa nó
  async function loadTarget(type, id) {
    if (!mongoose.isValidObjectId(id)) return null;
    if (type === "post") {
      const post = await Post.findById(id);
      return post && { doc: post, post };
    }
    if (type === "comment") {
      const comment = await Comment.findById(id);
      const post = comment && (await Post.findById(comment.postId));
      return post && { doc: comment, post };
    }
    return null;
  }

  // body: { targetType: "post" | "comment", targetId, reason, note }
  app.post("/api/reports", requireAuth, async (req, res) => {
    const { targetType, targetId } = req.body;
    const reason = REPORT_REASONS.includes(req.body.reason) ? req.body.reason : null;
    const note = String(req.body.note || "").trim();
    if (!reason) return res.status(400).json({ message: "Vui lòng chọn lý do báo cáo" });
    if (reason === "other" && !note) return res.status(400).json({ message: "Vui lòng mô tả vi phạm" });
    if (note.length > 500) return res.status(400).json({ message: "Mô tả tối đa 500 ký tự" });

    const target = await loadTarget(targetType, targetId);
    // Phải xem được bài viết; bình luận đã bị ẩn thì người khác không còn thấy để báo cáo
    const hidden = HIDDEN_STATUSES.includes(target?.doc.moderation?.status);
    if (!target || hidden || !(await findVisiblePost(req.userId, target.post._id))) {
      return res.status(404).json({ message: "Nội dung không tồn tại hoặc đã bị ẩn" });
    }
    if (target.doc.authorId.equals(req.userId)) return res.status(400).json({ message: "Bạn không thể báo cáo nội dung của chính mình" });

    const existing = await Report.findOne({ reporterId: req.userId, targetId: target.doc._id, status: "pending" });
    if (existing) {
      // Báo cáo lại khi đang chờ → cập nhật lý do thay vì tính thêm một lượt
      existing.set({ reason, note });
      await existing.save();
      return res.json({ reported: true, updated: true });
    }
    const today = await Report.countDocuments({ reporterId: req.userId, createdAt: { $gte: new Date(Date.now() - 86400_000) } });
    if (today >= DAILY_REPORT_LIMIT) return res.status(429).json({ message: "Bạn đã báo cáo quá nhiều trong hôm nay, vui lòng thử lại sau" });

    await Report.create({
      reporterId: req.userId,
      targetType,
      targetId: target.doc._id,
      postId: target.post._id,
      targetAuthorId: target.doc.authorId,
      reason,
      note,
    });

    // Tự ẩn khi đủ người báo cáo — trừ khi kiểm duyệt viên đã xem và giữ lại trước đó
    const reporters = await Report.distinct("reporterId", { targetId: target.doc._id, status: "pending" });
    if (reporters.length >= AUTO_HIDE_REPORTS && !target.doc.moderation) {
      const Model = targetType === "post" ? Post : Comment;
      const r = await Model.updateOne({ _id: target.doc._id, moderation: null }, { $set: { moderation: { status: "hidden", reason, at: new Date() } } });
      if (r.modifiedCount) await refreshModeratedReputation(targetType, target);
    }
    res.status(201).json({ reported: true });
  });

  // Số nội dung đang chờ xử lý (badge trên menu của kiểm duyệt viên)
  app.get("/api/moderation/count", requireAuth, requireModerator, async (req, res) => {
    const ids = await Report.distinct("targetId", { status: "pending" });
    res.json({ count: ids.length });
  });

  // Hàng đợi: ?status=pending (mặc định) | closed. Mỗi dòng là một nội dung, gộp mọi báo cáo về nó
  app.get("/api/moderation/queue", requireAuth, requireModerator, async (req, res) => {
    const closed = req.query.status === "closed";
    const groups = await Report.aggregate([
      { $match: { status: closed ? { $in: ["resolved", "dismissed"] } : "pending" } },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: { type: "$targetType", id: "$targetId" },
          postId: { $first: "$postId" },
          count: { $sum: 1 },
          reasons: { $push: "$reason" },
          reports: { $push: { reporterId: "$reporterId", reason: "$reason", note: "$note", at: "$createdAt" } },
          lastAt: { $max: "$createdAt" },
          status: { $first: "$status" },
          resolvedAt: { $max: "$resolvedAt" },
          resolvedBy: { $first: "$resolvedBy" },
          moderatorNote: { $first: "$moderatorNote" },
        },
      },
      { $sort: closed ? { resolvedAt: -1 } : { count: -1, lastAt: -1 } },
      { $limit: QUEUE_SIZE },
    ]);

    const idsOf = (type) => groups.filter((g) => g._id.type === type).map((g) => g._id.id);
    const [posts, comments] = await Promise.all([
      Post.find({ _id: { $in: [...idsOf("post"), ...groups.map((g) => g.postId)] } }).populate("authorId", AUTHOR_PUBLIC),
      Comment.find({ _id: { $in: idsOf("comment") } }).populate("authorId", AUTHOR_PUBLIC),
    ]);
    const userIds = groups.flatMap((g) => [...g.reports.map((r) => r.reporterId), g.resolvedBy]).filter(Boolean);
    const users = await User.find({ _id: { $in: userIds } }).select(AUTHOR_PUBLIC);
    const byId = new Map([...posts, ...comments, ...users].map((d) => [String(d._id), d]));

    res.json(
      groups.map((g) => {
        const reasonCounts = {};
        g.reasons.forEach((r) => (reasonCounts[r] = (reasonCounts[r] || 0) + 1));
        const post = byId.get(String(g.postId));
        return {
          targetType: g._id.type,
          targetId: g._id.id,
          target: byId.get(String(g._id.id)) || null, // null = tác giả đã tự xoá
          post: g._id.type === "comment" && post ? { _id: post._id, content: post.content, subject: post.subject, authorId: post.authorId } : null,
          count: g.count,
          reasonCounts,
          reports: g.reports.slice(0, 20).map((r) => ({ ...r, reporter: byId.get(String(r.reporterId)) || null })),
          lastAt: g.lastAt,
          ...(closed && { status: g.status, resolvedAt: g.resolvedAt, resolvedBy: byId.get(String(g.resolvedBy)) || null, moderatorNote: g.moderatorNote }),
        };
      })
    );
  });

  // body: { action: "remove" | "keep", reason?, note? }
  app.post("/api/moderation/:type/:id", requireAuth, requireModerator, async (req, res) => {
    const { type, id } = req.params;
    const action = req.body.action;
    if (!["post", "comment"].includes(type) || !["remove", "keep"].includes(action)) {
      return res.status(400).json({ message: "Thao tác không hợp lệ" });
    }
    const note = String(req.body.note || "").trim().slice(0, 500);
    const target = await loadTarget(type, id);
    const pending = await Report.find({ targetId: id, status: "pending" });
    if (!target && !pending.length) return res.status(404).json({ message: "Không tìm thấy nội dung" });
    if (!target && action === "remove") return res.status(400).json({ message: "Nội dung đã bị tác giả xoá, chỉ có thể đóng báo cáo" });

    const now = new Date();
    const wasHidden = HIDDEN_STATUSES.includes(target?.doc.moderation?.status);
    const wasRemoved = target?.doc.moderation?.status === "removed";
    // Lý do gỡ: theo kiểm duyệt viên chọn, không thì lấy lý do bị báo cáo nhiều nhất
    const counts = {};
    pending.forEach((r) => (counts[r.reason] = (counts[r.reason] || 0) + 1));
    const topReason = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || target?.doc.moderation?.reason || "other";
    const reason = REPORT_REASONS.includes(req.body.reason) ? req.body.reason : topReason;

    if (target) {
      const Model = type === "post" ? Post : Comment;
      await Model.updateOne(
        { _id: id },
        { $set: { moderation: { status: action === "remove" ? "removed" : "kept", reason, note, at: now, by: req.userId } } }
      );
    }
    if (target) await refreshModeratedReputation(type, target);
    await Report.updateMany(
      { targetId: id, status: "pending" },
      { $set: { status: action === "remove" ? "resolved" : "dismissed", resolvedBy: req.userId, resolvedAt: now, moderatorNote: note } }
    );

    const postId = target?.post._id || pending[0]?.postId;
    const commentId = type === "comment" ? id : undefined;
    const reporters = pending.map((r) => r.reporterId);
    const label = kindLabel(type);
    const preview = target ? snippet(target.doc.content || "") : "";
    if (action === "remove") {
      if (!wasRemoved) {
        await systemNotify([target.doc.authorId], {
          type: "content_removed",
          postId,
          commentId,
          text: `${label} của bạn${preview && ` "${preview}"`} đã bị gỡ vì vi phạm: ${REASON_LABELS[reason]}.${note ? ` Ghi chú: ${note}` : ""}`,
        });
      }
      if (reporters.length) await systemNotify(reporters, { type: "report_resolved", postId, commentId, text: `${label} bạn báo cáo đã bị gỡ. Cảm ơn bạn đã giúp cộng đồng!` });
    } else {
      if (wasHidden) {
        await systemNotify([target.doc.authorId], {
          type: "content_restored",
          postId,
          commentId,
          text: `${label} của bạn${preview && ` "${preview}"`} đã được hiển thị lại sau khi xem xét.`,
        });
      }
      if (reporters.length) {
        await systemNotify(reporters, { type: "report_resolved", postId, commentId, text: `${label} bạn báo cáo đã được xem xét và không vi phạm tiêu chuẩn cộng đồng.` });
      }
    }
    res.json({ status: action === "remove" ? "removed" : "kept", closedReports: pending.length });
  });
}
