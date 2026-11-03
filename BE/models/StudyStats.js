import mongoose from "mongoose";

// Tổng hợp chuỗi ngày học của mỗi người, cập nhật mỗi khi xong một phiên.
// Chuỗi chỉ còn hiệu lực nếu lastStreakDay là hôm nay hoặc hôm qua (xem focus.js)
const studyStatsSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    currentStreak: { type: Number, default: 0 },
    longestStreak: { type: Number, default: 0 },
    lastStreakDay: { type: String, default: "" }, // ngày gần nhất đạt đủ phút tối thiểu, YYYY-MM-DD
    totalMinutes: { type: Number, default: 0 },
    totalSessions: { type: Number, default: 0 },
  },
  { timestamps: true }
);

studyStatsSchema.index({ currentStreak: -1 });

export default mongoose.model("StudyStats", studyStatsSchema);
