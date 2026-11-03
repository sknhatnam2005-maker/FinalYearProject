import mongoose from "mongoose";

// Cuộc gọi thoại / video 1-1. ringing → active → ended, hoặc ringing → declined / missed / canceled.
const callSchema = new mongoose.Schema(
  {
    callerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    calleeId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["audio", "video"], required: true },
    status: { type: String, enum: ["ringing", "active", "ended", "declined", "missed", "canceled"], default: "ringing" },
    // Lần cuối mỗi bên còn mở cuộc gọi (poll); quá lâu không thấy thì coi như đã rời
    callerSeen: { type: Date, default: Date.now },
    calleeSeen: { type: Date, default: null },
    answeredAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

callSchema.index({ calleeId: 1, status: 1 });
callSchema.index({ callerId: 1, status: 1 });

export default mongoose.model("Call", callSchema);
