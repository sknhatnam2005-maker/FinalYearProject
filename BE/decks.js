import mongoose from "mongoose";
import Deck from "./models/Deck.js";
import DeckProgress from "./models/DeckProgress.js";
import Subject from "./models/Subject.js";
import { isDueState, isMature } from "./srs.js";

// Bộ thẻ ôn tập (flashcard) + quiz.
// - Quyền xem giống bài viết: public / friends / private (visibleFilter, canView với ownerField "ownerId").
// - Ôn thẻ theo lặp lại ngắt quãng kiểu Anki: lịch ôn + route chấm thẻ ở srs.js.
// - Quiz trắc nghiệm do FE tạo từ chính các thẻ; BE chỉ lưu điểm.

const PAGE = 20;
const MAX_CARDS = 500;
const MIN_CARDS = 1;
const MAX_SIDE = 2000; // đủ cho thẻ tạo từ câu trả lời có công thức / code
const OWNER_PUBLIC = "name handle avatarColor avatarUrl role";
const NOT_FOUND = "Bộ thẻ không tồn tại hoặc bạn không có quyền xem";

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Kiểm tra dữ liệu bộ thẻ từ FE. oldCards: thẻ cũ khi sửa, để giữ nguyên _id (không mất tiến độ ôn)
async function parseDeck(body, oldCards = []) {
  const title = String(body.title || "").trim();
  const description = String(body.description || "").trim();
  if (!title) return { error: "Vui lòng đặt tên cho bộ thẻ" };
  if (title.length > 120) return { error: "Tên bộ thẻ tối đa 120 ký tự" };
  if (description.length > 500) return { error: "Mô tả tối đa 500 ký tự" };
  if (!body.subject || !(await Subject.exists({ label: body.subject }))) return { error: "Vui lòng chọn môn học" };
  const visibility = ["public", "friends", "private"].includes(body.visibility) ? body.visibility : "public";

  const oldById = new Map(oldCards.map((c) => [String(c._id), c]));
  const cards = [];
  for (const [i, c] of (Array.isArray(body.cards) ? body.cards : []).entries()) {
    const front = String(c?.front || "").trim();
    const back = String(c?.back || "").trim();
    if (!front && !back) continue; // dòng trống thì bỏ qua
    if (!front || !back) return { error: `Thẻ ${i + 1} còn thiếu ${front ? "mặt sau" : "mặt trước"}` };
    if (front.length > MAX_SIDE || back.length > MAX_SIDE) return { error: `Thẻ ${i + 1} dài quá ${MAX_SIDE} ký tự` };
    // Thẻ cũ giữ _id (không mất tiến độ ôn) và nguồn bài viết
    const old = oldById.get(String(c?._id));
    cards.push({ ...(old && { _id: old._id, source: old.source }), front, back });
  }
  if (cards.length < MIN_CARDS) return { error: `Bộ thẻ cần ít nhất ${MIN_CARDS} thẻ` };
  if (cards.length > MAX_CARDS) return { error: `Mỗi bộ tối đa ${MAX_CARDS} thẻ` };
  return { deck: { title, description, subject: body.subject, visibility, cards, cardCount: cards.length } };
}

// Tóm tắt tiến độ. Không có danh sách thẻ (trang danh sách) thì ước lượng theo cardCount
function summarize(progress, deck, now = new Date()) {
  const total = deck.cardCount;
  const valid = deck.cards ? new Set(deck.cards.map((c) => String(c._id))) : null;
  const tracked = (progress?.cards || []).filter((c) => !valid || valid.has(String(c.cardId)));
  const started = tracked.filter((c) => c.state && c.state !== "new");
  const mastered = started.filter(isMature).length;
  return {
    total,
    mastered: Math.min(mastered, total),
    learning: Math.min(started.length - mastered, total),
    due: started.filter((c) => isDueState(c, now)).length,
    new: Math.max(0, total - started.length),
    started: !!progress?.lastStudiedAt || !!progress?.quizAttempts,
    quizBest: progress?.quizBest ?? null,
    quizLast: progress?.quizLast ?? null,
    lastStudiedAt: progress?.lastStudiedAt || null,
  };
}

// Lần đầu ôn / làm quiz một bộ → tạo tiến độ và tăng studyCount
export async function ensureProgress(userId, deck) {
  const r = await DeckProgress.updateOne({ userId, deckId: deck._id }, { $setOnInsert: { userId, deckId: deck._id } }, { upsert: true });
  if (r.upsertedCount && !deck.ownerId.equals(userId)) await Deck.updateOne({ _id: deck._id }, { $inc: { studyCount: 1 } });
}

export function registerDeckRoutes(app, { requireAuth, visibleFilter, canView, rejectProfanity }) {
  async function findVisibleDeck(userId, deckId) {
    if (!mongoose.isValidObjectId(deckId)) return null;
    const deck = await Deck.findById(deckId);
    return deck && (await canView(userId, deck, "ownerId")) ? deck : null;
  }

  // ?scope=all|mine|studied, ?subject=, ?q= tìm theo tên, ?before=<updatedAt ISO> trang tiếp
  app.get("/api/decks", requireAuth, async (req, res) => {
    const me = new mongoose.Types.ObjectId(req.userId);
    const and = [];
    if (req.query.scope === "mine") and.push({ ownerId: me });
    else {
      and.push(await visibleFilter(req.userId, "ownerId"));
      if (req.query.scope === "studied") {
        and.push({ _id: { $in: await DeckProgress.find({ userId: me }).distinct("deckId") }, ownerId: { $ne: me } });
      }
    }
    if (req.query.subject) and.push({ subject: req.query.subject });
    const q = String(req.query.q || "").trim();
    if (q) and.push({ $or: [{ title: new RegExp(escapeRegex(q), "i") }, { description: new RegExp(escapeRegex(q), "i") }] });
    if (req.query.before) and.push({ updatedAt: { $lt: new Date(req.query.before) } });

    const decks = await Deck.find({ $and: and })
      .sort({ updatedAt: -1 })
      .limit(PAGE + 1)
      .select("-cards")
      .populate("ownerId", OWNER_PUBLIC);
    const page = decks.slice(0, PAGE);
    const progress = await DeckProgress.find({ userId: me, deckId: { $in: page.map((d) => d._id) } });
    const byDeck = new Map(progress.map((p) => [String(p.deckId), p]));
    res.json({
      decks: page.map((d) => ({ ...d.toObject(), progress: summarize(byDeck.get(String(d._id)), d) })),
      hasMore: decks.length > PAGE,
    });
  });

  // Chi tiết + toàn bộ thẻ + tiến độ từng thẻ của mình (cardProgress: { cardId: { state, interval, due, lapses } })
  app.get("/api/decks/:id", requireAuth, async (req, res) => {
    const deck = await findVisibleDeck(req.userId, req.params.id);
    if (!deck) return res.status(404).json({ message: NOT_FOUND });
    await deck.populate("ownerId", OWNER_PUBLIC);
    const progress = await DeckProgress.findOne({ userId: req.userId, deckId: deck._id });
    res.json({
      ...deck.toObject(),
      isOwner: deck.ownerId._id.equals(req.userId),
      progress: summarize(progress, deck),
      cardProgress: Object.fromEntries(
        (progress?.cards || []).map((c) => [String(c.cardId), { state: c.state, interval: c.interval, due: c.due, lapses: c.lapses }])
      ),
    });
  });

  app.post("/api/decks", requireAuth, async (req, res) => {
    const { deck, error } = await parseDeck(req.body);
    if (error) return res.status(400).json({ message: error });
    if (rejectProfanity(res, deck.title, deck.description, ...deck.cards.flatMap((c) => [c.front, c.back]))) return;
    const created = await Deck.create({ ...deck, ownerId: req.userId });
    await ensureProgress(req.userId, created); // bộ tự soạn được đưa vào lịch ôn luôn
    res.status(201).json(created);
  });

  app.put("/api/decks/:id", requireAuth, async (req, res) => {
    const old = await findVisibleDeck(req.userId, req.params.id);
    if (!old) return res.status(404).json({ message: NOT_FOUND });
    if (!old.ownerId.equals(req.userId)) return res.status(403).json({ message: "Bạn chỉ sửa được bộ thẻ của mình" });
    const { deck, error } = await parseDeck(req.body, old.cards);
    if (error) return res.status(400).json({ message: error });
    if (rejectProfanity(res, deck.title, deck.description, ...deck.cards.flatMap((c) => [c.front, c.back]))) return;
    old.set(deck);
    await old.save();
    res.json(old);
  });

  app.delete("/api/decks/:id", requireAuth, async (req, res) => {
    const deck = await findVisibleDeck(req.userId, req.params.id);
    if (!deck) return res.status(404).json({ message: NOT_FOUND });
    if (!deck.ownerId.equals(req.userId)) return res.status(403).json({ message: "Bạn chỉ xoá được bộ thẻ của mình" });
    await Promise.all([deck.deleteOne(), DeckProgress.deleteMany({ deckId: deck._id })]);
    res.json({ deleted: true });
  });

  // Lưu bản sao bộ thẻ của người khác về để tự chỉnh sửa (mặc định chỉ mình tôi)
  app.post("/api/decks/:id/copy", requireAuth, async (req, res) => {
    const deck = await findVisibleDeck(req.userId, req.params.id);
    if (!deck) return res.status(404).json({ message: NOT_FOUND });
    const copy = await Deck.create({
      ownerId: req.userId,
      title: deck.title,
      description: deck.description,
      subject: deck.subject,
      visibility: "private",
      cards: deck.cards.map(({ front, back }) => ({ front, back })),
      cardCount: deck.cardCount,
      copiedFrom: deck._id,
    });
    res.status(201).json(copy);
  });

  // Lưu điểm quiz: body { correct, total }
  app.post("/api/decks/:id/quiz", requireAuth, async (req, res) => {
    const deck = await findVisibleDeck(req.userId, req.params.id);
    if (!deck) return res.status(404).json({ message: NOT_FOUND });
    const total = Math.round(Number(req.body.total));
    const correct = Math.round(Number(req.body.correct));
    if (!(total >= 1 && total <= deck.cardCount && correct >= 0 && correct <= total)) {
      return res.status(400).json({ message: "Kết quả quiz không hợp lệ" });
    }
    const score = Math.round((correct / total) * 100);
    await ensureProgress(req.userId, deck);
    const progress = await DeckProgress.findOneAndUpdate(
      { userId: req.userId, deckId: deck._id },
      { $set: { quizLast: score }, $max: { quizBest: score }, $inc: { quizAttempts: 1 } },
      { new: true }
    );
    res.json({ score, best: progress.quizBest, attempts: progress.quizAttempts });
  });
}
