import mongoose from "mongoose";

const chatSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    role: { type: String, default: null },
    text: { type: String, required: true },
    // Trả lời một tin khác (hiện "@tên" + trích đoạn)
    replyTo: {
      type: new mongoose.Schema({ messageId: mongoose.Schema.Types.ObjectId, userId: mongoose.Schema.Types.ObjectId, name: String, text: String }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Người trong danh sách kiểm duyệt / cấm bình luận / chặn (lưu tên để khỏi tra lại mỗi lần poll)
const personSchema = new mongoose.Schema(
  { userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, name: String, at: { type: Date, default: Date.now } },
  { _id: false }
);

const livestreamSchema = new mongoose.Schema(
  {
    hostId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    subject: { type: String, default: "" },
    visibility: { type: String, enum: ["public", "friends", "private"], default: "public" },
    status: { type: String, enum: ["live", "ended"], default: "live" },
    hostLastSeen: { type: Date, default: Date.now }, // host ngừng poll quá lâu → coi như đã tắt
    endedAt: { type: Date, default: null },
    viewers: { type: [{ userId: mongoose.Schema.Types.ObjectId, lastSeen: Date }], default: [] },
    peakViewers: { type: Number, default: 0 },
    chat: { type: [chatSchema], default: [] }, // chỉ giữ 300 tin gần nhất
    moderators: { type: [personSchema], default: [] }, // chủ live chỉ định: xoá tin, cấm bình luận, chặn người xem
    muted: { type: [personSchema], default: [] }, // bị cấm bình luận: vẫn xem được, không chat được
    banned: { type: [personSchema], default: [] }, // bị chặn: không xem, không chat được buổi này
    recording: { type: Boolean, default: false }, // chủ live đang ghi hình (ghi trên máy chủ live) → người xem thấy nhãn
    removedChat: { type: [mongoose.Schema.Types.ObjectId], default: [] }, // id tin đã xoá → báo người đang xem gỡ khỏi khung chat
  },
  { timestamps: true }
);

livestreamSchema.index({ status: 1, hostLastSeen: -1 });

export default mongoose.model("Livestream", livestreamSchema);
