import mongoose from "mongoose";

// Hội thoại với Trợ lý AI (BE/assistant.js). Mỗi người có nhiều hội thoại; chỉ chủ nhân xem được.
// Chỉ lưu phần văn bản (câu hỏi / câu trả lời cuối) + ngữ cảnh trang lúc hỏi + các "sản phẩm" (bộ thẻ, quiz đề xuất)
const assistantMessageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, default: "" },
    // Ngữ cảnh trang FE gửi kèm câu hỏi (bài viết đang xem, môn, tài liệu...) — xem describeContext trong assistant.js
    context: { type: mongoose.Schema.Types.Mixed, default: null },
    // Bộ thẻ / quiz trợ lý đề xuất (người dùng bấm Lưu ở FE), dạng { kind: "deck" | "quiz", ... }
    artifacts: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    tools: { type: [String], default: undefined }, // công cụ đã dùng để trả lời
    stopReason: { type: String, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const assistantConversationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, default: "" },
    lang: { type: String, default: "vi" },
    messages: { type: [assistantMessageSchema], default: [] },
  },
  { timestamps: true }
);

assistantConversationSchema.index({ userId: 1, updatedAt: -1 });

export default mongoose.model("AssistantConversation", assistantConversationSchema);
