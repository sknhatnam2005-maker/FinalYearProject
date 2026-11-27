import Post from "./models/Post.js";
import Comment from "./models/Comment.js";
import { HIDDEN_STATUSES } from "./models/Moderation.js";
import { prepare, domainPhrases } from "./subjectClassifier.js";

// Phát hiện câu hỏi trùng khi đang gõ: tìm các câu hỏi đã có lời giải (được chấp nhận, hoặc có câu trả lời được ▲)
// có nội dung gần giống. So khớp theo từ (không dấu): cụm chuyên môn của checkSubject nặng nhất, rồi cặp từ liền nhau
// (tiếng Việt ghép âm tiết: "đạo hàm", "hàm số"), rồi từ đơn. Bỏ các từ "giúp", "bài", "mình"... vì câu hỏi nào cũng có.

const STOPWORDS = new Set(
  (
    "la cua va cho toi minh ban cac nhung mot nay do day kia thi ma co khong ko k duoc dc voi trong ve nhu the nao gi " +
    "sao lam giup hoi oi a nhe nha de khi neu vay roi da dang se cung hay hoac tu den ra vao len xuong o tai theo bai " +
    "cau em anh chi moi nguoi cai con nhieu it rat qua lai vi nen can phai biet hieu xin cam on chao ai dau bao giai " +
    "ra sao tinh tim hai ba bon nam sau bay tam chin muoi mn moi nguoi mng thay co oi help pls please cach the nao " +
    "vd vi du sau day duoi tren nhat hon bang khac nhau gium dum voi"
  ).split(" ")
);
const W = { phrase: 3, bigram: 2, word: 1 };
const MIN_SIMILARITY = 0.3;
const MAX_RESULTS = 3;
const CANDIDATES = 300;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Đặc trưng có trọng số của một đoạn văn: Map<token, trọng số>
function features(text) {
  const t = prepare(String(text).slice(0, 3000));
  const words = t.trim().split(" ");
  const f = new Map();
  for (const p of domainPhrases(t)) f.set(`#${p}`, W.phrase);
  words.forEach((w, i) => {
    if (w.length < 2 || STOPWORDS.has(w)) return;
    f.set(w, W.word);
    const next = words[i + 1];
    if (next && next.length >= 2 && !STOPWORDS.has(next)) f.set(`${w} ${next}`, W.bigram);
  });
  return f;
}

const weight = (f) => [...f.values()].reduce((s, v) => s + v, 0);

// Giống nhau kiểu cosine trên tập token có trọng số: câu dài không tự nhiên "khớp" nhiều hơn câu ngắn.
// ideas = số ý khác nhau cùng có (cụm / cặp từ, từ đơn nằm ngoài các cụm đó) — trùng mỗi "giới hạn" thì chưa đủ
function similarity(q, c) {
  let shared = 0;
  const phrases = new Set();
  const words = [];
  for (const [k, v] of q) {
    if (!c.has(k)) continue;
    shared += v;
    if (v > W.word) phrases.add(k.replace(/^#/, ""));
    else words.push(k);
  }
  const covered = new Set([...phrases].flatMap((p) => p.split(" ")));
  const ideas = phrases.size + words.filter((w) => !covered.has(w)).length;
  return { score: shared / Math.sqrt(weight(q) * weight(c) || 1), ideas, hits: [...phrases] };
}

const snippet = (s, n) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/**
 * @param visible điều kiện quyền xem của người đang gõ (visibleFilter)
 * @returns [{ _id, subject, content, createdAt, commentCount, author, solved: "accepted"|"voted", answer, similarity, hits }]
 */
export async function findSimilarQuestions({ content, subject, visible }) {
  const q = features(content);
  // Cần đủ "chất", tránh gợi ý bừa khi mới gõ "cho mình hỏi bài này" (toàn từ bị bỏ qua)
  if (weight(q) < 4) return [];
  // Lọc thô theo cụm / cặp từ trước, câu quá ngắn chưa có thì theo từ đơn
  const keys = [...q].sort((x, y) => y[1] - x[1]).map(([k]) => k.replace(/^#/, ""));
  const strong = [...new Set(keys)].slice(0, 12);

  // Lọc thô bằng chỉ mục văn bản không dấu (searchText), rồi chấm điểm chi tiết trong JS
  const candidates = await Post.find({
    $and: [
      visible,
      { type: "question", $or: [{ acceptedCommentId: { $ne: null } }, { commentCount: { $gt: 0 } }] },
      { $or: strong.map((k) => ({ searchText: new RegExp(`(^|[^a-z0-9])${escapeRegex(k)}($|[^a-z0-9])`) })) },
    ],
  })
    .sort({ createdAt: -1 })
    .limit(CANDIDATES)
    .select("subject content createdAt commentCount acceptedCommentId authorId")
    .lean();

  const scored = candidates
    .map((p) => {
      const { score, ideas, hits } = similarity(q, features(p.content));
      // Cùng môn thì ưu tiên hơn một chút; đã có câu được chấp nhận cũng vậy
      return { p, hits, ideas, score: score + (p.subject === subject ? 0.05 : 0) + (p.acceptedCommentId ? 0.05 : 0) };
    })
    .filter((x) => x.score >= MIN_SIMILARITY && x.ideas >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_RESULTS * 3);
  if (!scored.length) return [];

  // Lời giải: câu được chấp nhận, không có thì câu được ▲ nhiều nhất (score ≥ 1). Không có lời giải thì bỏ qua
  const notHidden = { "moderation.status": { $nin: HIDDEN_STATUSES } };
  const ids = scored.map((x) => x.p._id);
  const answers = await Comment.find({
    ...notHidden,
    parentId: null,
    postId: { $in: ids },
    $or: [{ _id: { $in: scored.map((x) => x.p.acceptedCommentId).filter(Boolean) } }, { score: { $gte: 1 } }],
  })
    .sort({ score: -1 })
    .select("postId content score authorId")
    .populate("authorId", "name")
    .lean();

  const out = [];
  for (const { p, hits, score } of scored) {
    const accepted = p.acceptedCommentId && answers.find((a) => a._id.equals(p.acceptedCommentId));
    const best = accepted || answers.find((a) => a.postId.equals(p._id) && !a.authorId?._id?.equals(p.authorId));
    if (!best) continue;
    out.push({
      _id: p._id,
      subject: p.subject,
      content: snippet(p.content, 220),
      createdAt: p.createdAt,
      commentCount: p.commentCount,
      solved: accepted ? "accepted" : "voted",
      answer: { content: snippet(best.content, 180), score: best.score, authorName: best.authorId?.name || "Người dùng" },
      similarity: Math.min(1, Math.round(score * 100) / 100),
      hits: hits.slice(0, 4),
    });
    if (out.length === MAX_RESULTS) break;
  }
  return out;
}
