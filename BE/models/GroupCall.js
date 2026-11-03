import mongoose from "mongoose";

// Cuộc gọi nhóm (thoại / video) trong một nhóm chat. Còn người trong cuộc gọi thì còn "active".
const participantSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    session: { type: String, required: true }, // đổi mỗi lần vào lại (tải lại trang) để bỏ kết nối cũ
    joinedAt: { type: Date, default: Date.now },
    lastSeen: { type: Date, default: Date.now },
  },
  { _id: false }
);

const groupCallSchema = new mongoose.Schema(
  {
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: "ChatGroup", required: true },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["audio", "video"], required: true },
    status: { type: String, enum: ["active", "ended"], default: "active" },
    participants: { type: [participantSchema], default: [] },
    declined: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }], // đã bấm từ chối → không đổ chuông nữa
    endedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

groupCallSchema.index({ groupId: 1, status: 1 });

export default mongoose.model("GroupCall", groupCallSchema);
