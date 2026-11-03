import mongoose from "mongoose";

// Tiến độ ôn một bộ thẻ của một người — lặp lại ngắt quãng kiểu Anki (SM-2), xem BE/srs.js
const deckProgressSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    deckId: { type: mongoose.Schema.Types.ObjectId, ref: "Deck", required: true },
    cards: {
      type: [
        {
          _id: false,
          cardId: { type: mongoose.Schema.Types.ObjectId, required: true },
          state: { type: String, enum: ["new", "learning", "review", "relearning"], default: "new" },
          step: { type: Number, default: 0 }, // bước học hiện tại (learning / relearning)
          ease: { type: Number, default: 2.5 }, // hệ số dễ: interval tiếp theo = interval × ease
          interval: { type: Number, default: 0 }, // ngày
          due: { type: Date, default: Date.now },
          reps: { type: Number, default: 0 },
          lapses: { type: Number, default: 0 }, // số lần quên
          lastReview: { type: Date, default: null },
          firstReview: { type: Date, default: null }, // để giới hạn số thẻ mới mỗi ngày
          box: { type: Number }, // hệ Leitner cũ — chỉ còn ở dữ liệu chưa chuyển đổi (migrateLeitner)
        },
      ],
      default: [],
    },
    quizBest: { type: Number, default: null }, // % đúng cao nhất
    quizLast: { type: Number, default: null },
    quizAttempts: { type: Number, default: 0 },
    lastStudiedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

deckProgressSchema.index({ userId: 1, deckId: 1 }, { unique: true });
deckProgressSchema.index({ userId: 1, lastStudiedAt: -1 });

export default mongoose.model("DeckProgress", deckProgressSchema);
