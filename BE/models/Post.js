import mongoose from "mongoose";
import { normalizeText } from "./Subject.js";
import { moderationSchema } from "./Moderation.js";

// #hashtag trong nội dung: chữ (có dấu), số, gạch dưới; phải có ít nhất 1 chữ cái (bỏ "#1", "#2024")
const HASHTAG_RE = /(^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]{1,50})/gu;

// Bỏ phần code (```khối``` và `trong dòng`) trước khi tìm hashtag: "#include", "#define" không phải hashtag
const CODE_RE = /```[\s\S]*?```|`[^`\n]+`/g;

export function hashtagsOf(content) {
  const seen = new Map(); // key không dấu → dạng hiển thị đầu tiên
  for (const m of (content || "").replace(CODE_RE, " ").matchAll(HASHTAG_RE)) {
    const tag = m[2].toLowerCase();
    if (!/\p{L}/u.test(tag)) continue;
    const key = tagKey(tag);
    if (!seen.has(key)) seen.set(key, tag);
  }
  return [...seen].slice(0, 20);
}

// "#ĐạoHàm" và "#daoham" là cùng một hashtag
export const tagKey = (tag) => normalizeText(String(tag).replace(/^#/, ""));

// Các trường phục vụ tìm kiếm, tính lại mỗi khi bài thay đổi
export function searchFields(post) {
  const tags = hashtagsOf(post.content);
  return {
    tags: tags.map(([, t]) => t),
    tagKeys: tags.map(([k]) => k),
    searchText: normalizeText(
      [post.content, post.subject, post.lecturer, ...(post.attachments || []).map((a) => a.name), ...(post.poll?.options || []).map((o) => o.text)].join(" ")
    ),
  };
}

const postSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    subject: { type: String, required: true },
    content: { type: String, required: true },
    // Lấy tự động từ #hashtag trong nội dung (xem searchFields)
    tags: { type: [String], default: [] },
    tagKeys: { type: [String], default: [], index: true },
    // Nội dung + môn + tên file, đã bỏ dấu → gõ "dao ham" vẫn tìm ra "đạo hàm"
    searchText: { type: String, default: "", select: false },
    likeCount: { type: Number, default: 0 },
    commentCount: { type: Number, default: 0 },
    quizCount: { type: Number, default: 0 }, // số quiz cộng đồng gắn vào bài tài liệu này (BE/quizzes.js)
    // "question": bình luận là câu trả lời, người hỏi chọn được 1 câu trả lời hay nhất
    type: { type: String, enum: ["post", "question"], default: "post" },
    acceptedCommentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null },
    moderation: { type: moderationSchema, default: null },
    // File đính kèm (nội dung nằm trong GridFS bucket "uploads"); bài có đính kèm sẽ xuất hiện ở Thư viện
    attachments: {
      type: [
        {
          fileId: { type: mongoose.Schema.Types.ObjectId, required: true },
          name: { type: String, required: true },
          mimeType: { type: String, required: true },
          size: { type: Number, required: true },
          // "photo": ảnh thường, không đưa vào Thư viện. Bài cũ không có trường này → coi là tài liệu
          kind: { type: String, enum: ["photo", "document"], default: "document" },
        },
      ],
      default: [],
    },
    // Người đăng đã được cảnh báo nội dung không khớp môn nhưng vẫn chọn đăng
    subjectMismatch: { type: Boolean, default: false },
    // public = mọi người, friends = chỉ bạn bè, private = chỉ mình tôi
    visibility: { type: String, enum: ["public", "friends", "private"], default: "public" },
    lecturer: { type: String, default: "" },
    // Bình chọn kèm bài viết (không có thì null). votes = id những người chọn phương án đó.
    poll: {
      type: new mongoose.Schema(
        {
          // Schema riêng để mỗi phương án có _id (schema cha đặt _id: false sẽ lan xuống mảng khai báo trực tiếp)
          options: [
            new mongoose.Schema({
              text: { type: String, required: true, maxlength: 80 },
              votes: { type: [mongoose.Schema.Types.ObjectId], default: [] },
            }),
          ],
          multiple: { type: Boolean, default: false }, // cho chọn nhiều phương án
          endsAt: { type: Date, default: null }, // null = không hết hạn
        },
        { _id: false }
      ),
      default: null,
    },
  },
  { timestamps: true }
);

postSchema.pre("save", function () {
  Object.assign(this, searchFields(this));
});

postSchema.index({ "attachments.0": 1, subject: 1, lecturer: 1, createdAt: -1 });

export default mongoose.model("Post", postSchema);
