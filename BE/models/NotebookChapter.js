import mongoose from "mongoose";

// Chương trong Sổ tay của một người, thuộc một môn. Lưu riêng để có chương trống và tự sắp thứ tự
const notebookChapterSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    subject: { type: String, required: true },
    name: { type: String, required: true },
    order: { type: Number, default: 0 },
  },
  { timestamps: true }
);

notebookChapterSchema.index({ userId: 1, subject: 1, order: 1 });

export default mongoose.model("NotebookChapter", notebookChapterSchema);
