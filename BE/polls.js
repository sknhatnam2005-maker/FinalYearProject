import mongoose from "mongoose";
import Post from "./models/Post.js";
import { findProfanity, profanityMessage } from "./profanity.js";

// Bình chọn trong bài viết: 2–6 phương án, chọn một hoặc nhiều, có thể đặt thời hạn.
// Mỗi người có một lượt (đổi được lựa chọn tới khi bình chọn kết thúc).

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const DURATIONS = [1, 3, 7, 30]; // số ngày chọn nhanh; không gửi = không hết hạn
// Thời điểm kết thúc tự chọn (endsAt): ít nhất 5 phút nữa, tối đa 1 năm
const MIN_CUSTOM_MS = 5 * 60 * 1000;
const MAX_CUSTOM_MS = 365 * 24 * 3600 * 1000;

// Đọc phần bình chọn FE gửi lúc tạo bài → { poll } (null nếu không có) hoặc { error }
export function parsePoll(raw) {
  if (!raw) return { poll: null };
  const texts = (Array.isArray(raw.options) ? raw.options : []).map((t) => String(t ?? "").trim().replace(/\s+/g, " ")).filter(Boolean);
  if (texts.length < MIN_OPTIONS) return { error: `Bình chọn cần ít nhất ${MIN_OPTIONS} phương án` };
  if (texts.length > MAX_OPTIONS) return { error: `Bình chọn tối đa ${MAX_OPTIONS} phương án` };
  if (texts.some((t) => t.length > 80)) return { error: "Mỗi phương án tối đa 80 ký tự" };
  if (new Set(texts.map((t) => t.toLowerCase())).size !== texts.length) return { error: "Các phương án không được trùng nhau" };
  const bad = findProfanity(texts.join(" "));
  if (bad) return { error: profanityMessage(bad) };

  const days = Number(raw.durationDays);
  if (raw.durationDays && !DURATIONS.includes(days)) return { error: "Thời hạn bình chọn không hợp lệ" };
  let endsAt = days ? new Date(Date.now() + days * 24 * 3600 * 1000) : null;
  if (raw.endsAt) {
    endsAt = new Date(raw.endsAt);
    const left = endsAt - Date.now();
    if (isNaN(left)) return { error: "Thời điểm kết thúc không hợp lệ" };
    if (left < MIN_CUSTOM_MS) return { error: "Thời điểm kết thúc phải sau hiện tại ít nhất 5 phút" };
    if (left > MAX_CUSTOM_MS) return { error: "Bình chọn kéo dài tối đa 1 năm" };
  }
  return {
    poll: {
      options: texts.map((text) => ({ text, votes: [] })),
      multiple: !!raw.multiple,
      endsAt,
    },
  };
}

export function registerPollRoutes(app, { requireAuth, findVisiblePost, notFoundPost }) {
  // Gửi lựa chọn của mình: { optionIds: [...] }. Mảng rỗng = rút lại lượt bình chọn.
  app.post("/api/posts/:id/poll/vote", requireAuth, async (req, res) => {
    const post = await findVisiblePost(req.userId, req.params.id);
    if (!post) return res.status(404).json({ message: notFoundPost });
    if (!post.poll) return res.status(400).json({ message: "Bài viết này không có bình chọn" });
    if (post.poll.endsAt && post.poll.endsAt < new Date()) return res.status(400).json({ message: "Bình chọn đã kết thúc" });

    const ids = [...new Set((Array.isArray(req.body.optionIds) ? req.body.optionIds : []).map(String))];
    const valid = new Set(post.poll.options.map((o) => String(o._id)));
    if (ids.some((id) => !valid.has(id))) return res.status(400).json({ message: "Phương án không hợp lệ" });
    if (!post.poll.multiple && ids.length > 1) return res.status(400).json({ message: "Bình chọn này chỉ được chọn một phương án" });

    // Cập nhật nguyên tử: bỏ lượt cũ ở mọi phương án rồi thêm vào các phương án vừa chọn
    const me = new mongoose.Types.ObjectId(req.userId);
    await Post.updateOne({ _id: post._id }, { $pull: { "poll.options.$[].votes": me } }, { timestamps: false });
    if (ids.length) {
      await Post.updateOne(
        { _id: post._id },
        { $addToSet: { "poll.options.$[o].votes": me } },
        { arrayFilters: [{ "o._id": { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } }], timestamps: false }
      );
    }
    const updated = await Post.findById(post._id).select("poll");
    res.json({ poll: updated.poll });
  });
}
