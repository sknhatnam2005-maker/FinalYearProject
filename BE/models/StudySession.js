import mongoose from "mongoose";

// Một phiên Pomodoro (chỉ phiên tập trung, giờ nghỉ không lưu).
// active = đang chạy; done = đã kết thúc và được cộng phút; abandoned = bỏ dở / bị phiên mới thay thế
const studySessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    subject: { type: String, default: "" },
    plannedMinutes: { type: Number, required: true },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    minutes: { type: Number, default: 0 }, // số phút được tính (đã giới hạn theo thời gian thật)
    day: { type: String, default: "" }, // ngày theo giờ Việt Nam lúc kết thúc, dạng YYYY-MM-DD
    status: { type: String, enum: ["active", "done", "abandoned"], default: "active" },
  },
  { timestamps: true }
);

studySessionSchema.index({ userId: 1, status: 1 });
studySessionSchema.index({ userId: 1, day: 1 });
studySessionSchema.index({ status: 1, day: 1 });

export default mongoose.model("StudySession", studySessionSchema);
