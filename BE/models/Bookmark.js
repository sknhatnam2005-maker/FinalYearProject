import mongoose from "mongoose";

// Mục trong Sổ tay: bài viết đã lưu + ghi chú riêng, xếp theo môn / chương. Chỉ chủ sổ tay thấy
const bookmarkSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", required: true },
    note: { type: String, default: "" }, // ghi chú của riêng mình (hỗ trợ $công thức$ và code)
    subject: { type: String, default: "" }, // môn trong sổ tay; mặc định là môn của bài, có thể chuyển
    chapterId: { type: mongoose.Schema.Types.ObjectId, ref: "NotebookChapter", default: null }, // null = chưa xếp chương
    noteUpdatedAt: { type: Date, default: null },
    // Bài gốc đã bị xoá: giữ lại mục vì còn ghi chú, kèm vài dòng của bài để biết ghi chú nói về gì
    postSnapshot: { type: String, default: "" },
  },
  { timestamps: true }
);

bookmarkSchema.index({ userId: 1, postId: 1 }, { unique: true });
bookmarkSchema.index({ userId: 1, createdAt: -1 });
bookmarkSchema.index({ userId: 1, subject: 1, chapterId: 1 });

export default mongoose.model("Bookmark", bookmarkSchema);
