import mongoose from "mongoose";

// Mã xác nhận gửi về email. Chỉ lưu bản băm của mã; tự xoá khi hết hạn.
// purpose: "register" (xác nhận email lúc đăng ký) | "reset" (quên mật khẩu) — mã của việc này không dùng được cho việc kia.
const emailCodeSchema = new mongoose.Schema({
  email: { type: String, required: true },
  purpose: { type: String, enum: ["register", "reset"], default: "register" },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  lastSentAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, expires: 0 },
});

emailCodeSchema.index({ email: 1, purpose: 1 }, { unique: true });

export default mongoose.model("EmailCode", emailCodeSchema);
