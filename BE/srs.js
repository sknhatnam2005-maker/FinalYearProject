import mongoose from "mongoose";
import Deck from "./models/Deck.js";
import DeckProgress from "./models/DeckProgress.js";
import Notification from "./models/Notification.js";
import Comment from "./models/Comment.js";
import Subject from "./models/Subject.js";

// Lặp lại ngắt quãng kiểu Anki (thuật toán SM-2 với các tham số mặc định của Anki).
// Mỗi thẻ của một người có trạng thái riêng trong DeckProgress.cards:
//   new        → chưa học lần nào (thẻ không có trong mảng cũng coi là new)
//   learning   → đang học lần đầu, đi qua các bước theo phút (1 phút → 10 phút) rồi "tốt nghiệp"
//   review     → đã thuộc, gặp lại sau interval ngày; mỗi lần nhớ được interval nhân với hệ số dễ (ease)
//   relearning → thẻ review bị quên (bấm "Lại"), học lại vài phút rồi quay về review với interval ngắn hơn
// Chấm điểm 1 = Lại, 2 = Khó, 3 = Tốt, 4 = Dễ.

const MIN = 60_000;
const DAY = 86_400_000;
export const SRS = {
  learnSteps: [1, 10], // phút
  relearnSteps: [10],
  graduatingInterval: 1, // ngày
  easyInterval: 4,
  startEase: 2.5,
  minEase: 1.3,
  hardFactor: 1.2,
  easyBonus: 1.3,
  lapseFactor: 0, // interval sau khi quên = interval cũ × 0 (tối thiểu 1 ngày), như mặc định của Anki
  maxInterval: 3650,
  newPerDay: 20, // thẻ mới tối đa mỗi ngày (tính chung mọi bộ)
  reviewsPerDay: 200,
  learnAhead: 20 * MIN, // thẻ đang học đến hạn trong 20 phút tới cũng đưa vào lượt ôn
  matureDays: 21, // interval ≥ 21 ngày = "đã thuộc" (Anki gọi là mature)
};

// Ngày tính theo giờ Việt Nam (UTC+7): thẻ review đến hạn từ 0h ngày đó
const VN = 7 * 3600_000;
export const vnDayStart = (t = Date.now()) => new Date(Math.floor((+t + VN) / DAY) * DAY - VN); // +t: nhận cả Date lẫn số

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Trạng thái mặc định của một thẻ chưa học
export const freshState = () => ({ state: "new", step: 0, ease: SRS.startEase, interval: 0, due: null, reps: 0, lapses: 0 });

// Lệch ngẫu nhiên ±5% cho interval ≥ 3 ngày để các thẻ học cùng ngày không dồn đến hạn cùng một ngày
function fuzz(days) {
  if (days < 3) return days;
  const delta = Math.max(1, Math.round(days * 0.05));
  return days + Math.round((Math.random() * 2 - 1) * delta);
}

/**
 * Tính trạng thái mới sau khi chấm. Thuần (không đụng DB) để dùng cả cho xem trước 4 nút.
 * @returns trạng thái mới + delayMs (bao lâu nữa gặp lại, dùng cho nhãn nút)
 */
export function schedule(card, rating, now = Date.now(), { random = true } = {}) {
  const c = { ...freshState(), ...card };
  const out = { ...c, reps: c.reps + 1, lastReview: new Date(now) };
  const inMinutes = (m) => ({ ...out, due: new Date(now + m * MIN), delayMs: m * MIN });
  const inDays = (days) => {
    const d = clamp(Math.round(random ? fuzz(days) : days), 1, SRS.maxInterval);
    const due = new Date(vnDayStart(now).getTime() + d * DAY);
    // delayMs = số ngày danh nghĩa (nhãn nút "3 ngày"), còn due là 0h của ngày đó giờ Việt Nam
    return { ...out, state: "review", step: 0, interval: d, due, delayMs: d * DAY };
  };

  if (c.state === "new" || c.state === "learning" || c.state === "relearning") {
    const relearn = c.state === "relearning";
    const steps = relearn ? SRS.relearnSteps : SRS.learnSteps;
    const step = c.state === "new" ? 0 : clamp(c.step, 0, steps.length - 1);
    const stepState = relearn ? "relearning" : "learning";
    // Học xong các bước: thẻ mới lấy interval tốt nghiệp, thẻ học lại quay về interval đã giảm sau khi quên
    const graduate = relearn ? Math.max(1, c.interval) : SRS.graduatingInterval;
    if (rating === 1) return { ...inMinutes(steps[0]), state: stepState, step: 0 };
    if (rating === 2) {
      const m = step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[step];
      return { ...inMinutes(m), state: stepState, step };
    }
    if (rating === 3) {
      if (step + 1 < steps.length) return { ...inMinutes(steps[step + 1]), state: stepState, step: step + 1 };
      return inDays(graduate);
    }
    return inDays(relearn ? graduate + 1 : SRS.easyInterval);
  }

  // review: số ngày trễ so với hạn được tính một phần vào interval mới (nhớ được dù trễ = nhớ tốt hơn dự kiến)
  const ivl = Math.max(1, c.interval);
  const late = Math.max(0, Math.floor((vnDayStart(now) - vnDayStart(c.due ? new Date(c.due).getTime() : now)) / DAY));
  if (rating === 1) {
    const interval = Math.max(1, Math.round(ivl * SRS.lapseFactor));
    return {
      ...inMinutes(SRS.relearnSteps[0]),
      state: "relearning",
      step: 0,
      interval,
      lapses: c.lapses + 1,
      ease: Math.max(SRS.minEase, c.ease - 0.2),
    };
  }
  const hard = Math.max(ivl + 1, ivl * SRS.hardFactor);
  const good = Math.max(hard + 1, (ivl + late / 2) * c.ease);
  const easy = Math.max(good + 1, (ivl + late) * c.ease * SRS.easyBonus);
  if (rating === 2) return { ...inDays(hard), ease: Math.max(SRS.minEase, c.ease - 0.15) };
  if (rating === 3) return inDays(good);
  return { ...inDays(easy), ease: c.ease + 0.15 };
}

// Xem trước 4 nút: { 1: ms, 2: ms, 3: ms, 4: ms } (không lệch ngẫu nhiên để nhãn ổn định)
export const previews = (card, now = Date.now()) =>
  Object.fromEntries([1, 2, 3, 4].map((r) => [r, schedule(card, r, now, { random: false }).delayMs]));

// Trạng thái từ DB → object thuần (bỏ cardId)
const stateOf = (p) =>
  p ? { state: p.state || "new", step: p.step || 0, ease: p.ease || SRS.startEase, interval: p.interval || 0, due: p.due, reps: p.reps || 0, lapses: p.lapses || 0 } : freshState();

// Thẻ đang theo dõi đến hạn chưa (thẻ new không tính — chúng vào theo giới hạn mỗi ngày)
export const isDueState = (s, now = Date.now()) => {
  if (!s || s.state === "new" || !s.due) return false;
  const due = new Date(s.due).getTime();
  // review: đến hạn cả ngày hôm nay; đang học: đến hạn trong vài phút tới
  return s.state === "review" ? due < vnDayStart(now).getTime() + DAY : due <= now + SRS.learnAhead;
};
export const isMature = (s) => s?.state === "review" && s.interval >= SRS.matureDays;

// ---------- Dữ liệu ôn của một người ----------

// Bộ thẻ đang học: bộ đã có tiến độ + bộ của chính mình (tự soạn hoặc tạo từ bài viết)
async function studyDecks(userId) {
  const uid = new mongoose.Types.ObjectId(String(userId));
  const progresses = await DeckProgress.find({ userId: uid }).lean();
  const own = await Deck.find({ ownerId: uid }).select("_id").lean();
  const ids = [...new Set([...progresses.map((p) => String(p.deckId)), ...own.map((d) => String(d._id))])];
  const decks = await Deck.find({ _id: { $in: ids } }).select("title subject cards ownerId").lean();
  const byDeck = new Map(progresses.map((p) => [String(p.deckId), p]));
  return decks.map((deck) => ({ deck, progress: byDeck.get(String(deck._id)) || null }));
}

// Số thẻ mới đã học hôm nay (giới hạn newPerDay tính chung)
const newLearnedToday = (entries, now) => {
  const start = vnDayStart(now);
  return entries.reduce((n, { progress }) => n + (progress?.cards || []).filter((c) => c.firstReview && c.firstReview >= start).length, 0);
};

function buildQueue(entries, { deckId = null, now = Date.now() } = {}) {
  const learning = [];
  const review = [];
  const fresh = [];
  const perDeck = [];
  for (const { deck, progress } of entries) {
    const states = new Map((progress?.cards || []).map((c) => [String(c.cardId), c]));
    let due = 0;
    let newCount = 0;
    for (const card of deck.cards) {
      const s = stateOf(states.get(String(card._id)));
      const item = { deckId: deck._id, deckTitle: deck.title, subject: deck.subject, cardId: card._id, front: card.front, back: card.back, source: card.source || null, ...s };
      if (s.state === "new") {
        newCount++;
        if (!deckId || String(deck._id) === String(deckId)) fresh.push(item);
      } else if (isDueState(s, now)) {
        due++;
        if (!deckId || String(deck._id) === String(deckId)) (s.state === "review" ? review : learning).push(item);
      }
    }
    perDeck.push({ deckId: deck._id, title: deck.title, subject: deck.subject, due, new: newCount, total: deck.cards.length });
  }
  const newLeft = Math.max(0, SRS.newPerDay - newLearnedToday(entries, now));
  learning.sort((a, b) => new Date(a.due) - new Date(b.due));
  review.sort((a, b) => new Date(a.due) - new Date(b.due)); // trễ lâu nhất trước
  const reviewToday = review.slice(0, SRS.reviewsPerDay);
  const newToday = fresh.slice(0, newLeft);
  // Xen thẻ mới vào giữa thẻ ôn (như Anki) để lượt ôn không dồn toàn thẻ lạ ở cuối
  const mixed = [];
  const gap = newToday.length ? Math.max(1, Math.floor(reviewToday.length / newToday.length)) : 0;
  let ni = 0;
  reviewToday.forEach((c, i) => {
    mixed.push(c);
    if (gap && (i + 1) % gap === 0 && ni < newToday.length) mixed.push(newToday[ni++]);
  });
  mixed.push(...newToday.slice(ni));

  // Lần đến hạn kế tiếp (để FE nói "thẻ tiếp theo vào lúc ...")
  let nextDue = null;
  for (const { progress } of entries)
    for (const c of progress?.cards || [])
      if (c.state !== "new" && c.due && new Date(c.due) > now && (!nextDue || c.due < nextDue)) nextDue = c.due;

  return {
    cards: [...learning, ...mixed].map((c) => ({ ...c, previews: previews(c, now) })),
    summary: {
      due: learning.length + reviewToday.length,
      learning: learning.length,
      review: reviewToday.length,
      newToday: Math.min(newLeft, perDeck.reduce((n, d) => n + d.new, 0)),
      newLeft,
      nextDue,
      decks: perDeck.filter((d) => d.due || d.new).sort((a, b) => b.due - a.due),
    },
  };
}

export async function srsSummary(userId) {
  return buildQueue(await studyDecks(userId)).summary;
}

// ---------- Nhắc ôn: mỗi ngày tối đa 1 thông báo, trong khung 8h–21h giờ Việt Nam ----------
export async function sendDailyReminders() {
  const now = Date.now();
  const hour = new Date(now + VN).getUTCHours();
  if (hour < 8 || hour >= 21) return;
  const todayStart = vnDayStart(now);
  const endOfToday = new Date(todayStart.getTime() + DAY - 1);
  // Người có thẻ (đã học) đến hạn hôm nay và còn ôn trong 30 ngày qua — không làm phiền người đã bỏ
  const rows = await DeckProgress.aggregate([
    { $match: { lastStudiedAt: { $gte: new Date(now - 30 * DAY) } } },
    { $unwind: "$cards" },
    { $match: { "cards.state": { $in: ["learning", "relearning", "review"] }, "cards.due": { $lte: endOfToday } } },
    { $group: { _id: "$userId", due: { $sum: 1 } } },
  ]);
  if (!rows.length) return;
  const reminded = new Set(
    (await Notification.distinct("userId", { type: "srs_due", createdAt: { $gte: todayStart }, userId: { $in: rows.map((r) => r._id) } })).map(String)
  );
  const docs = rows
    .filter((r) => !reminded.has(String(r._id)))
    .map((r) => ({
      userId: r._id,
      type: "srs_due",
      text: `Bạn có ${r.due} thẻ đến hạn ôn hôm nay — ôn bây giờ (~${Math.max(1, Math.round((r.due * 8) / 60))} phút) để không quên.`,
    }));
  if (docs.length) await Notification.insertMany(docs);
}

export function startSrsReminders() {
  const run = () => sendDailyReminders().catch((err) => console.error("Không gửi được nhắc ôn tập:", err.message));
  setTimeout(run, 10_000);
  setInterval(run, 15 * MIN);
}

// Thẻ cũ (hệ hộp Leitner trước đây) → trạng thái SM-2: hộp 0 = đang học, hộp n = review với interval tương ứng
const LEITNER_DAYS = [0, 1, 2, 4, 7, 15];
export async function migrateLeitner() {
  const old = await DeckProgress.find({ "cards.box": { $exists: true }, "cards.state": { $exists: false } });
  for (const p of old) {
    p.cards = p.cards.map((c) => {
      const box = c.box ?? 0;
      const base = { cardId: c.cardId, due: c.due, ease: SRS.startEase, reps: box, lapses: 0, step: 0 };
      return box > 0 ? { ...base, state: "review", interval: LEITNER_DAYS[box] } : { ...base, state: "learning", interval: 0 };
    });
    await p.save();
  }
  if (old.length) console.log(`Đã chuyển ${old.length} tiến độ ôn sang lặp lại ngắt quãng kiểu Anki`);
}

// ---------- Routes ----------
const MAX_SIDE = 2000;
const MAX_CARDS = 500;

export function registerSrsRoutes(app, { requireAuth, canView, findVisiblePost, rejectProfanity, ensureProgress }) {
  // Tổng quan để hiện số thẻ cần ôn (menu, bảng tin)
  app.get("/api/srs/summary", requireAuth, async (req, res) => {
    res.json(await srsSummary(req.userId));
  });

  // Hàng thẻ cần ôn bây giờ: ?deckId= để ôn một bộ, bỏ trống = ôn tất cả
  app.get("/api/srs/queue", requireAuth, async (req, res) => {
    const deckId = mongoose.isValidObjectId(req.query.deckId) ? req.query.deckId : null;
    let entries = await studyDecks(req.userId);
    if (deckId && !entries.some((e) => String(e.deck._id) === deckId)) {
      // Bộ của người khác chưa ôn lần nào → thêm vào (lần chấm đầu tiên mới tạo tiến độ)
      const deck = await Deck.findById(deckId).select("title subject cards ownerId visibility").lean();
      if (!deck || !(await canView(req.userId, deck, "ownerId"))) return res.status(404).json({ message: "Không tìm thấy bộ thẻ" });
      entries = [...entries, { deck, progress: null }];
    }
    res.json(buildQueue(entries, { deckId }));
  });

  // Chấm một thẻ: body { deckId, cardId, rating: 1..4 } → trạng thái mới + xem trước cho lần sau
  app.post("/api/srs/review", requireAuth, async (req, res) => {
    const { deckId, cardId } = req.body;
    const rating = Number(req.body.rating);
    if (![1, 2, 3, 4].includes(rating)) return res.status(400).json({ message: "Mức đánh giá không hợp lệ" });
    if (!mongoose.isValidObjectId(deckId) || !mongoose.isValidObjectId(cardId)) return res.status(400).json({ message: "Thẻ không hợp lệ" });
    const deck = await Deck.findById(deckId);
    if (!deck || !(await canView(req.userId, deck, "ownerId"))) return res.status(404).json({ message: "Không tìm thấy bộ thẻ" });
    if (!deck.cards.some((c) => c._id.equals(cardId))) return res.status(400).json({ message: "Thẻ không thuộc bộ này" });

    await ensureProgress(req.userId, deck);
    const progress = await DeckProgress.findOne({ userId: req.userId, deckId });
    const current = progress.cards.find((c) => c.cardId.equals(cardId));
    const now = Date.now();
    const { delayMs, ...next } = schedule(stateOf(current), rating, now);
    const fields = { state: next.state, step: next.step, ease: next.ease, interval: next.interval, due: next.due, reps: next.reps, lapses: next.lapses, lastReview: next.lastReview };
    // Cập nhật đúng phần tử trong mảng: bấm nhanh liên tiếp không ghi đè lẫn nhau
    if (current) {
      await DeckProgress.updateOne(
        { _id: progress._id, "cards.cardId": cardId },
        { $set: { ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [`cards.$.${k}`, v])), lastStudiedAt: new Date(now) } }
      );
    } else {
      await DeckProgress.updateOne(
        { _id: progress._id, "cards.cardId": { $ne: cardId } },
        { $push: { cards: { cardId, ...fields, firstReview: new Date(now) } }, $set: { lastStudiedAt: new Date(now) } }
      );
    }
    res.json({ card: { deckId, cardId, ...next, previews: previews(next, now) } });
  });

  // Tạo thẻ từ bài viết / câu trả lời: body { front, back, postId, commentId?, deckId? | subject? }
  // Không có deckId → bỏ vào bộ "Ôn tập <môn>" riêng tư của mình (chưa có thì tạo)
  app.post("/api/srs/cards", requireAuth, async (req, res) => {
    const front = String(req.body.front || "").trim();
    const back = String(req.body.back || "").trim();
    if (!front || !back) return res.status(400).json({ message: `Thẻ cần có cả ${front ? "mặt sau" : "mặt trước"}` });
    if (front.length > MAX_SIDE || back.length > MAX_SIDE) return res.status(400).json({ message: `Mỗi mặt thẻ tối đa ${MAX_SIDE} ký tự` });
    if (rejectProfanity(res, front, back)) return;

    // Nguồn: phải xem được bài viết; bình luận phải thuộc đúng bài đó
    const post = req.body.postId ? await findVisiblePost(req.userId, req.body.postId) : null;
    if (req.body.postId && !post) return res.status(404).json({ message: "Không tìm thấy bài viết" });
    let commentId = null;
    if (req.body.commentId) {
      const comment = mongoose.isValidObjectId(req.body.commentId) && (await Comment.findOne({ _id: req.body.commentId, postId: post?._id }).select("_id"));
      if (!comment) return res.status(404).json({ message: "Không tìm thấy câu trả lời" });
      commentId = comment._id;
    }

    let deck;
    if (req.body.deckId) {
      deck = mongoose.isValidObjectId(req.body.deckId) && (await Deck.findOne({ _id: req.body.deckId, ownerId: req.userId }));
      if (!deck) return res.status(404).json({ message: "Chỉ thêm được thẻ vào bộ của chính bạn" });
    } else {
      const subject = String(req.body.subject || post?.subject || "");
      if (!(await Subject.exists({ label: subject }))) return res.status(400).json({ message: "Vui lòng chọn môn học" });
      const title = `Ôn tập ${subject}`;
      deck =
        (await Deck.findOne({ ownerId: req.userId, title, subject })) ||
        new Deck({ ownerId: req.userId, title, subject, visibility: "private", description: "Thẻ tạo từ bài viết và câu trả lời hay." });
    }
    if (deck.cards.length >= MAX_CARDS) return res.status(400).json({ message: `Bộ "${deck.title}" đã đủ ${MAX_CARDS} thẻ` });
    const source = post ? { postId: post._id, commentId } : undefined;
    const dup = source && deck.cards.find((c) => c.source?.postId?.equals(post._id) && String(c.source.commentId || "") === String(commentId || ""));
    if (dup) return res.status(409).json({ message: `Bộ "${deck.title}" đã có thẻ từ ${commentId ? "câu trả lời" : "bài viết"} này` });

    deck.cards.push({ front, back, source });
    deck.cardCount = deck.cards.length;
    await deck.save();
    await ensureProgress(req.userId, deck);
    res.status(201).json({ deck: { _id: deck._id, title: deck.title, subject: deck.subject, cardCount: deck.cardCount }, card: deck.cards[deck.cards.length - 1] });
  });
}

