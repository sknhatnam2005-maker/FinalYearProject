import mongoose from "mongoose";

// Điểm uy tín của một người trong một môn — bản tổng hợp, luôn được tính lại từ dữ liệu gốc (xem reputation.js)
const reputationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    subject: { type: String, required: true }, // label môn
    points: { type: Number, default: 0 },
    answers: { type: Number, default: 0 }, // số câu trả lời trong môn
    accepted: { type: Number, default: 0 }, // số câu được người hỏi chấp nhận
    upvotes: { type: Number, default: 0 },
    downvotes: { type: Number, default: 0 },
  },
  { timestamps: true }
);

reputationSchema.index({ userId: 1, subject: 1 }, { unique: true });
reputationSchema.index({ subject: 1, points: -1 });
reputationSchema.index({ userId: 1, points: -1 });

export default mongoose.model("Reputation", reputationSchema);
