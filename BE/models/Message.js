import mongoose from "mongoose";
import { mediaSchema } from "./Media.js";
import { reactionSchema } from "./Reaction.js";

const messageSchema = new mongoose.Schema(
  {
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Tin nhắn riêng có receiverId, tin nhắn nhóm có groupId
    receiverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "ChatGroup", default: null },
    system: { type: Boolean, default: false }, // vd. "A đã thêm B vào nhóm"
    content: { type: String, default: "" }, // có thể trống nếu tin chỉ có ảnh/GIF
    media: { type: mediaSchema, default: null },
    isRead: { type: Boolean, default: false },
    reactions: { type: [reactionSchema], default: [] },
    reactedAt: { type: Date, default: null }, // để polling biết tin cũ vừa có người thả cảm xúc
  },
  { timestamps: true }
);

// Truy vấn hội thoại luôn lọc theo cặp người gửi/nhận và sắp theo thời gian
messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, isRead: 1 });
messageSchema.index({ groupId: 1, createdAt: -1 });

export default mongoose.model("Message", messageSchema);
