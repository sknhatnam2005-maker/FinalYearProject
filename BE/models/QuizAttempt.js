import mongoose from "mongoose";

// Một lượt làm quiz. Bảng xếp hạng lấy lượt tốt nhất của mỗi người (điểm cao, rồi nhanh hơn)
const quizAttemptSchema = new mongoose.Schema(
  {
    quizId: { type: mongoose.Schema.Types.ObjectId, ref: "Quiz", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    correct: { type: Number, required: true },
    total: { type: Number, required: true },
    score: { type: Number, required: true }, // %
    durationMs: { type: Number, default: null },
  },
  { timestamps: true }
);

quizAttemptSchema.index({ quizId: 1, score: -1, durationMs: 1 });
quizAttemptSchema.index({ quizId: 1, userId: 1 });

export default mongoose.model("QuizAttempt", quizAttemptSchema);
