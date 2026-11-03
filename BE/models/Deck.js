import mongoose from "mongoose";

// Bộ thẻ ôn tập (flashcard) theo môn. Thẻ lưu ngay trong bộ vì mỗi bộ chỉ vài trăm thẻ
const cardSchema = new mongoose.Schema({
  front: { type: String, required: true }, // thuật ngữ / câu hỏi
  back: { type: String, required: true }, // định nghĩa / đáp án
  // Thẻ tạo từ bài viết / câu trả lời: để mở lại bài gốc khi ôn
  source: {
    type: new mongoose.Schema(
      {
        postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post" },
        commentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null },
      },
      { _id: false }
    ),
    default: undefined,
  },
});

const deckSchema = new mongoose.Schema(
  {
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    subject: { type: String, required: true }, // label môn
    visibility: { type: String, enum: ["public", "friends", "private"], default: "public" },
    cards: { type: [cardSchema], default: [] },
    cardCount: { type: Number, default: 0 }, // để danh sách không phải tải cả mảng thẻ
    studyCount: { type: Number, default: 0 }, // số người đã từng ôn bộ này
    copiedFrom: { type: mongoose.Schema.Types.ObjectId, ref: "Deck", default: null },
  },
  { timestamps: true }
);

deckSchema.index({ ownerId: 1, updatedAt: -1 });
deckSchema.index({ subject: 1, updatedAt: -1 });
deckSchema.index({ visibility: 1, updatedAt: -1 });

export default mongoose.model("Deck", deckSchema);
