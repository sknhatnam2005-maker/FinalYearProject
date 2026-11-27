import mongoose from "mongoose";

// Tuỳ chọn RIÊNG của một người với một đoạn chat (người kia / thành viên nhóm khác không bị ảnh hưởng):
// tắt thông báo, lưu trữ, đánh dấu chưa đọc, xoá đoạn chat (ẩn tin cũ hơn clearedAt).
const chatPrefSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["user", "group"], required: true }, // chat riêng / nhóm
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true }, // id người kia hoặc id nhóm
    muted: { type: Boolean, default: false }, // không tính vào số tin chưa đọc trên thanh menu
    // Lưu trữ: ẩn khỏi danh sách chính cho tới khi có tin mới hơn archivedAt (giống Messenger)
    archivedAt: { type: Date, default: null },
    markedUnread: { type: Boolean, default: false }, // tự bỏ khi mở lại đoạn chat
    spam: { type: Boolean, default: false }, // chuyển vào Spam: nằm riêng một mục, có tin mới cũng không quay lại, không tính chưa đọc
    clearedAt: { type: Date, default: null }, // "Xoá đoạn chat": chỉ ẩn với mình các tin trước thời điểm này
  },
  { timestamps: true }
);

chatPrefSchema.index({ userId: 1, kind: 1, targetId: 1 }, { unique: true });

export default mongoose.model("ChatPref", chatPrefSchema);
