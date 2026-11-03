import mongoose from "mongoose";

// Cảm xúc trên bình luận / tin nhắn. Mỗi người một cảm xúc cho mỗi mục (chọn cái khác thì thay).
// emoji là một emoji bất kỳ, được kiểm tra trong reactions.js
export const reactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    emoji: { type: String, required: true, maxlength: 16 },
  },
  { _id: false }
);
