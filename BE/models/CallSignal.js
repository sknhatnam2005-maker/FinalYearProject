import mongoose from "mongoose";

// Tin "bắt tay" WebRTC (offer/answer/ICE) giữa 2 người trong cuộc gọi. TTL tự xoá sau 5 phút.
const callSignalSchema = new mongoose.Schema({
  callId: { type: mongoose.Schema.Types.ObjectId, ref: "Call", required: true },
  from: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  to: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  type: { type: String, enum: ["offer", "answer", "ice", "media"], required: true },
  data: { type: mongoose.Schema.Types.Mixed, default: null },
  createdAt: { type: Date, default: Date.now, expires: 300 },
});

callSignalSchema.index({ callId: 1, to: 1, _id: 1 });

export default mongoose.model("CallSignal", callSignalSchema);
