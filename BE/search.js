import Post, { searchFields, tagKey } from "./models/Post.js";
import { normalizeText } from "./models/Subject.js";

// Tìm bài viết theo nội dung / môn / tên file (không cần gõ dấu) và theo #hashtag.
// Chỉ trả những bài người xem có quyền xem (visibleFilter).

const PAGE = 20;
const AUTHOR_PUBLIC = "name handle avatarColor avatarUrl role";
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Bài đăng trước khi có tính năng tìm kiếm chưa có tagKeys / searchText → tính bù một lần lúc khởi động
export async function backfillPostSearch() {
  const old = await Post.find({ searchText: { $exists: false } }).select("+searchText content subject lecturer attachments");
  if (!old.length) return;
  await Post.bulkWrite(
    old.map((p) => ({ updateOne: { filter: { _id: p._id }, update: { $set: searchFields(p) }, timestamps: false } }))
  );
  console.log(`Đã cập nhật dữ liệu tìm kiếm cho ${old.length} bài viết cũ`);
}

// Trang theo thời gian: ?before=<ISO createdAt của bài cuối>
async function page(filter, before) {
  const f = before ? { $and: [filter, { createdAt: { $lt: new Date(before) } }] } : filter;
  const posts = await Post.find(f).sort({ createdAt: -1 }).limit(PAGE + 1).populate("authorId", AUTHOR_PUBLIC);
  return { posts: posts.slice(0, PAGE), hasMore: posts.length > PAGE };
}

// Hashtag (kèm số bài) khớp điều kiện, nhiều bài nhất lên đầu
async function tagCounts(match, keyFilter, limit) {
  return Post.aggregate([
    { $match: match },
    { $project: { tagKeys: 1, tags: 1 } },
    { $unwind: { path: "$tagKeys", includeArrayIndex: "i" } },
    ...(keyFilter ? [{ $match: { tagKeys: keyFilter } }] : []),
    { $group: { _id: "$tagKeys", tag: { $first: { $arrayElemAt: ["$tags", "$i"] } }, count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: limit },
    { $project: { _id: 0, key: "$_id", tag: 1, count: 1 } },
  ]);
}

export function registerSearchRoutes(app, { optionalAuth, visibleFilter }) {
  // ?q=... → { posts, hasMore, tags }. q bắt đầu bằng "#" → tìm theo hashtag.
  // ?preview=1 → chỉ vài kết quả cho ô gợi ý trên thanh header
  app.get("/api/search", optionalAuth, async (req, res) => {
    const raw = String(req.query.q || "").trim().slice(0, 100);
    const preview = !!req.query.preview;
    const visible = await visibleFilter(req.userId);

    if (raw.startsWith("#")) {
      const key = tagKey(raw);
      if (!key) return res.json({ posts: [], hasMore: false, tags: [] });
      const tags = await tagCounts(visible, new RegExp(`^${escapeRegex(key)}`), preview ? 5 : 20);
      const result = await page({ $and: [visible, { tagKeys: key }] }, req.query.before);
      return res.json({ ...result, posts: preview ? result.posts.slice(0, 3) : result.posts, tags });
    }

    const words = normalizeText(raw).split(/\s+/).filter(Boolean).slice(0, 8);
    if (!words.length) return res.json({ posts: [], hasMore: false, tags: [] });
    const match = { $and: [visible, ...words.map((w) => ({ searchText: new RegExp(escapeRegex(w)) }))] };
    const [result, tags] = await Promise.all([
      page(match, req.query.before),
      // Hashtag có chứa từ khoá (gõ "dao" → #daoham)
      // Gõ "dao ham" vẫn khớp #daoham / #dao_ham
      req.query.before ? [] : tagCounts(visible, new RegExp(words.map(escapeRegex).join("_?")), preview ? 3 : 10),
    ]);
    res.json({ ...result, posts: preview ? result.posts.slice(0, 3) : result.posts, tags });
  });

  // Trang của một hashtag: các bài có hashtag này + tổng số bài
  app.get("/api/hashtags/:tag", optionalAuth, async (req, res) => {
    const key = tagKey(req.params.tag);
    if (!key) return res.status(404).json({ message: "Hashtag không hợp lệ" });
    const filter = { $and: [await visibleFilter(req.userId), { tagKeys: key }] };
    const [result, total, [named]] = await Promise.all([
      page(filter, req.query.before),
      req.query.before ? undefined : Post.countDocuments(filter),
      tagCounts(filter, key, 1),
    ]);
    res.json({ tag: named?.tag || key, key, total, ...result });
  });

  // Hashtag nổi bật 30 ngày gần đây (cột bên phải Bảng tin)
  app.get("/api/hashtags", optionalAuth, async (req, res) => {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const match = { $and: [await visibleFilter(req.userId), { createdAt: { $gte: since }, "tagKeys.0": { $exists: true } }] };
    res.json(await tagCounts(match, null, Math.min(20, parseInt(req.query.limit) || 8)));
  });
}
