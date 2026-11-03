import mongoose from "mongoose";

export const REPORT_REASONS = ["spam", "harassment", "inappropriate", "misinformation", "cheating", "copyright", "other"];

// Một lượt báo cáo của một người với một bài viết / bình luận.
// pending = chờ xử lý; resolved = kiểm duyệt viên đã gỡ nội dung; dismissed = xem xét và giữ lại
const reportSchema = new mongoose.Schema(
  {
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    targetType: { type: String, enum: ["post", "comment"], required: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
    postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true }, // bài chứa bình luận (hoặc chính bài viết)
    targetAuthorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    note: { type: String, default: "" },
    status: { type: String, enum: ["pending", "resolved", "dismissed"], default: "pending" },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    resolvedAt: { type: Date, default: null },
    moderatorNote: { type: String, default: "" },
  },
  { timestamps: true }
);

reportSchema.index({ reporterId: 1, targetId: 1, status: 1 });
reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ targetId: 1, status: 1 });

export default mongoose.model("Report", reportSchema);
