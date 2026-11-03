import mongoose from "mongoose";

// Trạng thái kiểm duyệt gắn vào bài viết / bình luận (không có = bình thường).
// hidden = tự ẩn vì bị nhiều người báo cáo, chờ duyệt; removed = kiểm duyệt viên đã gỡ;
// kept = đã xem xét và giữ lại (không tự ẩn lại nữa)
export const HIDDEN_STATUSES = ["hidden", "removed"];

export const moderationSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["hidden", "removed", "kept"], required: true },
    reason: { type: String, default: "" }, // lý do báo cáo chính (REPORT_REASONS)
    note: { type: String, default: "" }, // ghi chú của kiểm duyệt viên, tác giả xem được
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { _id: false }
);
