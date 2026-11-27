import mongoose from "mongoose";
import { mediaSchema } from "./Media.js";
import { reactionSchema } from "./Reaction.js";
import { moderationSchema } from "./Moderation.js";

const commentSchema = new mongoose.Schema(
  {
    postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Phản hồi: bình luận gốc (chỉ 1 cấp, trả lời một phản hồi thì vẫn gắn vào bình luận gốc) + người được nhắc
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null, index: true },
    replyToUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    content: { type: String, default: "" }, // có thể trống nếu bình luận chỉ có ảnh/GIF
    media: { type: mediaSchema, default: null },
    edited: { type: Boolean, default: false },
    reactions: { type: [reactionSchema], default: [] },
    moderation: { type: moderationSchema, default: null },
    score: { type: Number, default: 0 }, // tổng phiếu bình chọn (chỉ câu trả lời trong bài câu hỏi), xem votes.js
  },
  { timestamps: true }
);

export default mongoose.model("Comment", commentSchema);
