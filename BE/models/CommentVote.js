import mongoose from "mongoose";

// Bình chọn câu trả lời (bình luận trong bài dạng câu hỏi): +1 / -1, mỗi người một phiếu cho mỗi câu trả lời.
// Tổng điểm lưu sẵn ở Comment.score để sắp xếp nhanh
const commentVoteSchema = new mongoose.Schema(
  {
    commentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", required: true },
    postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true }, // để xoá bài thì xoá luôn phiếu
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    value: { type: Number, enum: [1, -1], required: true },
  },
  { timestamps: true }
);

commentVoteSchema.index({ commentId: 1, userId: 1 }, { unique: true });
commentVoteSchema.index({ postId: 1 });

export default mongoose.model("CommentVote", commentVoteSchema);
