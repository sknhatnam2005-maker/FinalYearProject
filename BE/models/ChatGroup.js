import mongoose from "mongoose";

// Nhóm chat trong Tin nhắn. Tin nhắn nhóm lưu ở Message với groupId.
const chatGroupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    avatarUrl: { type: String, default: "" }, // data URL như ảnh đại diện người dùng; rỗng = ghép ảnh thành viên
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    memberIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    // userId → lần cuối mở nhóm, để đếm tin chưa đọc
    lastRead: { type: Map, of: Date, default: {} },
    lastMessageAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

chatGroupSchema.index({ memberIds: 1, lastMessageAt: -1 });

export default mongoose.model("ChatGroup", chatGroupSchema);
