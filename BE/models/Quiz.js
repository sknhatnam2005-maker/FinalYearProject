import mongoose from "mongoose";

// Quiz trắc nghiệm do cộng đồng soạn, theo môn. Có thể gắn vào một bài tài liệu trong Thư viện (postId).
// Đáp án đúng (correct) và giải thích không bao giờ gửi về FE trước khi người làm chọn đáp án — xem BE/quizzes.js
const questionSchema = new mongoose.Schema({
  text: { type: String, required: true },
  options: { type: [String], required: true }, // 2–6 lựa chọn
  correct: { type: Number, required: true }, // vị trí lựa chọn đúng
  explanation: { type: String, default: "" },
});

const quizSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    subject: { type: String, required: true },
    visibility: { type: String, enum: ["public", "friends", "private"], default: "public" },
    // Bài tài liệu được gắn quiz (null = quiz độc lập). Người xem phải xem được cả bài này
    postId: { type: mongoose.Schema.Types.ObjectId, ref: "Post", default: null, index: true },
    questions: { type: [questionSchema], default: [] },
    questionCount: { type: Number, default: 0 },
    attemptCount: { type: Number, default: 0 },
    playerCount: { type: Number, default: 0 },
    scoreSum: { type: Number, default: 0 }, // tổng % của các lượt làm → điểm trung bình
  },
  { timestamps: true }
);

quizSchema.index({ subject: 1, updatedAt: -1 });
quizSchema.index({ authorId: 1, updatedAt: -1 });

export default mongoose.model("Quiz", quizSchema);
