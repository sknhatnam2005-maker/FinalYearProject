import mongoose from "mongoose";
import Comment from "./models/Comment.js";
import CommentVote from "./models/CommentVote.js";
import { refreshReputation } from "./reputation.js";

// Bình chọn câu trả lời kiểu StackOverflow: ▲ +1, ▼ -1, bấm lại để bỏ phiếu.
// Chỉ áp dụng cho bình luận trong bài dạng câu hỏi; không tự bình chọn câu trả lời của mình.

const NOT_FOUND = "Không tìm thấy câu trả lời";

// Gắn myVote cho từng bình luận của người xem
export async function attachMyVotes(comments, userId) {
  if (!userId || !comments.length) return comments.map((c) => ({ ...c, myVote: 0 }));
  const votes = await CommentVote.find({ userId, commentId: { $in: comments.map((c) => c._id) } });
  const mine = new Map(votes.map((v) => [String(v.commentId), v.value]));
  return comments.map((c) => ({ ...c, myVote: mine.get(String(c._id)) || 0 }));
}

// Câu trả lời điểm cao lên trước, bằng điểm thì cái trả lời trước đứng trước
export const byScore = (a, b) => (b.score || 0) - (a.score || 0) || new Date(a.createdAt) - new Date(b.createdAt);

export function registerVoteRoutes(app, { requireAuth, findVisiblePost }) {
  // body: { value: 1 | -1 | 0 } (0 = bỏ phiếu)
  app.post("/api/comments/:id/vote", requireAuth, async (req, res) => {
    const value = Number(req.body.value);
    if (![1, -1, 0].includes(value)) return res.status(400).json({ message: "Phiếu bình chọn không hợp lệ" });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: NOT_FOUND });
    const comment = await Comment.findById(req.params.id);
    const post = comment && (await findVisiblePost(req.userId, comment.postId));
    if (!post) return res.status(404).json({ message: NOT_FOUND });
    if (post.type !== "question" || comment.parentId) return res.status(400).json({ message: "Chỉ bình chọn được câu trả lời trong bài hỏi đáp" });
    if (comment.authorId.equals(req.userId)) return res.status(400).json({ message: "Bạn không thể bình chọn câu trả lời của chính mình" });

    // Đổi phiếu một cách nguyên tử rồi cộng phần chênh lệch vào điểm, bấm nhanh nhiều lần vẫn đúng tổng
    const key = { commentId: comment._id, userId: req.userId };
    const old =
      value === 0
        ? await CommentVote.findOneAndDelete(key)
        : await CommentVote.findOneAndUpdate(key, { $set: { value }, $setOnInsert: { postId: post._id } }, { upsert: true, new: false });
    const delta = value - (old?.value || 0);
    const updated = delta
      ? await Comment.findByIdAndUpdate(comment._id, { $inc: { score: delta } }, { new: true }).select("score")
      : comment;
    if (delta) await refreshReputation([{ userId: comment.authorId, subject: post.subject }]);
    res.json({ score: updated.score || 0, myVote: value });
  });
}
