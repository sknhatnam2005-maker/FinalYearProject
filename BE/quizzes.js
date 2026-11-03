import mongoose from "mongoose";
import Quiz from "./models/Quiz.js";
import QuizAttempt from "./models/QuizAttempt.js";
import Post from "./models/Post.js";
import User from "./models/User.js";
import Subject from "./models/Subject.js";
import Notification from "./models/Notification.js";

// Quiz nhanh do cộng đồng soạn.
// - Quyền xem như bài viết (public / friends / private theo người soạn); quiz gắn vào tài liệu thì phải xem được cả bài đó.
// - Chấm ở server: lúc làm bài FE chỉ nhận câu hỏi + lựa chọn; đáp án và giải thích trả về sau khi chọn (check) / nộp (submit).
// - Gắn vào bài tài liệu (bài có file không phải ảnh thường): ai xem được tài liệu đều soạn được quiz cho nó.

const PAGE = 20;
const MAX_QUESTIONS = 50;
const AUTHOR_PUBLIC = "name handle avatarColor avatarUrl role";
const NOT_FOUND = "Quiz không tồn tại hoặc bạn không có quyền xem";
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isDocPost = (post) => (post?.attachments || []).some((a) => a.kind !== "photo");
const docName = (post) => (post?.attachments || []).find((a) => a.kind !== "photo")?.name || "";

function parseQuiz(body) {
  const title = String(body.title || "").trim();
  const description = String(body.description || "").trim();
  if (!title) return { error: "Vui lòng đặt tên cho quiz" };
  if (title.length > 120) return { error: "Tên quiz tối đa 120 ký tự" };
  if (description.length > 500) return { error: "Mô tả tối đa 500 ký tự" };
  const visibility = ["public", "friends", "private"].includes(body.visibility) ? body.visibility : "public";

  const questions = [];
  for (const [i, q] of (Array.isArray(body.questions) ? body.questions : []).entries()) {
    const text = String(q?.text || "").trim();
    const options = (Array.isArray(q?.options) ? q.options : []).map((o) => String(o || "").trim());
    const explanation = String(q?.explanation || "").trim();
    const n = i + 1;
    if (!text) return { error: `Câu ${n} chưa có nội dung` };
    if (text.length > 1000) return { error: `Câu ${n} dài quá 1000 ký tự` };
    // Bỏ lựa chọn trống ở cuối, nhưng không cho trống ở giữa (lệch vị trí đáp án đúng)
    while (options.length && !options[options.length - 1]) options.pop();
    if (options.length < 2) return { error: `Câu ${n} cần ít nhất 2 lựa chọn` };
    if (options.length > 6) return { error: `Câu ${n} tối đa 6 lựa chọn` };
    if (options.some((o) => !o)) return { error: `Câu ${n} có lựa chọn còn trống` };
    if (options.some((o) => o.length > 300)) return { error: `Mỗi lựa chọn ở câu ${n} tối đa 300 ký tự` };
    if (new Set(options).size < options.length) return { error: `Câu ${n} có hai lựa chọn giống nhau` };
    const correct = Number(q?.correct);
    if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) return { error: `Câu ${n} chưa chọn đáp án đúng` };
    if (explanation.length > 1000) return { error: `Giải thích câu ${n} dài quá 1000 ký tự` };
    questions.push({ ...(mongoose.isValidObjectId(q?._id) && { _id: q._id }), text, options, correct, explanation });
  }
  if (!questions.length) return { error: "Quiz cần ít nhất 1 câu hỏi" };
  if (questions.length > MAX_QUESTIONS) return { error: `Mỗi quiz tối đa ${MAX_QUESTIONS} câu` };
  return { quiz: { title, description, visibility, questions, questionCount: questions.length } };
}

const allTexts = (q) => [q.title, q.description, ...q.questions.flatMap((x) => [x.text, x.explanation, ...x.options])];

// Lượt tốt nhất của mỗi người: điểm cao trước, cùng điểm thì làm nhanh hơn.
// Người soạn biết sẵn đáp án nên không xếp hạng (vẫn làm thử được)
async function leaderboard(quiz, limit = 10) {
  const rows = await QuizAttempt.aggregate([
    { $match: { quizId: quiz._id, userId: { $ne: quiz.authorId._id || quiz.authorId } } },
    { $sort: { score: -1, durationMs: 1, createdAt: 1 } },
    { $group: { _id: "$userId", score: { $first: "$score" }, durationMs: { $first: "$durationMs" }, attempts: { $sum: 1 } } },
    { $sort: { score: -1, durationMs: 1 } },
    { $limit: limit },
  ]);
  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } }).select(AUTHOR_PUBLIC).lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return rows.filter((r) => byId.has(String(r._id))).map((r, i) => ({ rank: i + 1, user: byId.get(String(r._id)), score: r.score, durationMs: r.durationMs, attempts: r.attempts }));
}

const myBest = (quizId, userId) =>
  QuizAttempt.findOne({ quizId, userId }).sort({ score: -1, durationMs: 1 }).select("score durationMs createdAt").lean();

export function registerQuizRoutes(app, { requireAuth, visibleFilter, canView, findVisiblePost, rejectProfanity }) {
  // Xem được quiz: theo người soạn + (nếu gắn tài liệu) xem được bài tài liệu
  async function findVisibleQuiz(userId, id) {
    if (!mongoose.isValidObjectId(id)) return null;
    const quiz = await Quiz.findById(id);
    if (!quiz || !(await canView(userId, quiz, "authorId"))) return null;
    if (quiz.postId && !(await findVisiblePost(userId, quiz.postId))) return null;
    return quiz;
  }

  // Bài tài liệu để gắn quiz (phải xem được + có file tài liệu)
  async function attachablePost(userId, postId) {
    if (!postId) return { post: null };
    const post = await findVisiblePost(userId, postId);
    if (!post) return { error: "Không tìm thấy bài tài liệu" };
    if (!isDocPost(post)) return { error: "Chỉ gắn được quiz vào bài có tài liệu (PDF, slide, đề thi...)" };
    return { post };
  }

  const syncQuizCount = async (postId) => {
    if (postId) await Post.updateOne({ _id: postId }, { $set: { quizCount: await Quiz.countDocuments({ postId }) } }, { timestamps: false });
  };

  // ?scope=all|mine|done, ?subject=, ?q=, ?postId= (quiz của một tài liệu), ?before=<updatedAt ISO>
  app.get("/api/quizzes", requireAuth, async (req, res) => {
    const me = new mongoose.Types.ObjectId(req.userId);
    const and = [];
    if (req.query.scope === "mine") and.push({ authorId: me });
    else {
      and.push(await visibleFilter(req.userId, "authorId"));
      if (req.query.scope === "done") and.push({ _id: { $in: await QuizAttempt.distinct("quizId", { userId: me }) } });
    }
    if (mongoose.isValidObjectId(req.query.postId)) and.push({ postId: new mongoose.Types.ObjectId(req.query.postId) });
    if (req.query.subject) and.push({ subject: req.query.subject });
    const q = String(req.query.q || "").trim();
    if (q) and.push({ $or: [{ title: new RegExp(escapeRegex(q), "i") }, { description: new RegExp(escapeRegex(q), "i") }] });
    if (req.query.before) and.push({ updatedAt: { $lt: new Date(req.query.before) } });

    const found = await Quiz.find({ $and: and }).sort({ updatedAt: -1 }).limit(PAGE + 1).select("-questions").populate("authorId", AUTHOR_PUBLIC).lean();
    // Quiz gắn tài liệu mà người xem không xem được tài liệu thì ẩn
    const postIds = [...new Set(found.filter((x) => x.postId).map((x) => String(x.postId)))];
    const posts = postIds.length
      ? await Post.find({ $and: [{ _id: { $in: postIds } }, await visibleFilter(req.userId)] }).select("attachments subject").lean()
      : [];
    const postById = new Map(posts.map((p) => [String(p._id), p]));
    const visible = found.slice(0, PAGE).filter((x) => !x.postId || postById.has(String(x.postId)));
    const bests = await QuizAttempt.aggregate([
      { $match: { userId: me, quizId: { $in: visible.map((x) => x._id) } } },
      { $group: { _id: "$quizId", best: { $max: "$score" } } },
    ]);
    const bestBy = new Map(bests.map((b) => [String(b._id), b.best]));
    res.json({
      quizzes: visible.map((x) => ({
        ...x,
        avgScore: x.attemptCount ? Math.round(x.scoreSum / x.attemptCount) : null,
        myBest: bestBy.get(String(x._id)) ?? null,
        docName: x.postId ? docName(postById.get(String(x.postId))) : "",
      })),
      hasMore: found.length > PAGE,
    });
  });

  // Chi tiết để làm bài: câu hỏi + lựa chọn, KHÔNG có đáp án. ?edit=1 (người soạn) → đầy đủ để sửa
  app.get("/api/quizzes/:id", requireAuth, async (req, res) => {
    const quiz = await findVisibleQuiz(req.userId, req.params.id);
    if (!quiz) return res.status(404).json({ message: NOT_FOUND });
    await quiz.populate("authorId", AUTHOR_PUBLIC);
    const isAuthor = quiz.authorId._id.equals(req.userId);
    const full = isAuthor && req.query.edit;
    const post = quiz.postId ? await Post.findById(quiz.postId).select("attachments subject content").lean() : null;
    const [best, board] = await Promise.all([myBest(quiz._id, req.userId), leaderboard(quiz)]);
    const { scoreSum, ...rest } = quiz.toObject();
    res.json({
      ...rest,
      questions: quiz.questions.map((q) => (full ? q.toObject() : { _id: q._id, text: q.text, options: q.options })),
      isAuthor,
      avgScore: quiz.attemptCount ? Math.round(scoreSum / quiz.attemptCount) : null,
      myBest: best,
      leaderboard: board,
      doc: post ? { postId: post._id, name: docName(post) } : null,
    });
  });

  app.post("/api/quizzes", requireAuth, async (req, res) => {
    const { quiz, error } = parseQuiz(req.body);
    if (error) return res.status(400).json({ message: error });
    const { post, error: postError } = await attachablePost(req.userId, req.body.postId);
    if (postError) return res.status(400).json({ message: postError });
    const subject = req.body.subject || post?.subject;
    if (!subject || !(await Subject.exists({ label: subject }))) return res.status(400).json({ message: "Vui lòng chọn môn học" });
    if (rejectProfanity(res, ...allTexts(quiz))) return;

    const created = await Quiz.create({ ...quiz, subject, postId: post?._id || null, authorId: req.userId });
    if (post) {
      await syncQuizCount(post._id);
      if (!post.authorId.equals(req.userId)) {
        await Notification.create({
          userId: post.authorId,
          actorId: req.userId,
          postId: post._id,
          type: "quiz_attached",
          text: `đã soạn quiz "${created.title}" (${created.questionCount} câu) cho tài liệu của bạn`,
        });
      }
    }
    res.status(201).json(created);
  });

  app.put("/api/quizzes/:id", requireAuth, async (req, res) => {
    const old = await findVisibleQuiz(req.userId, req.params.id);
    if (!old) return res.status(404).json({ message: NOT_FOUND });
    if (!old.authorId.equals(req.userId)) return res.status(403).json({ message: "Bạn chỉ sửa được quiz của mình" });
    const { quiz, error } = parseQuiz(req.body);
    if (error) return res.status(400).json({ message: error });
    if (req.body.subject && !(await Subject.exists({ label: req.body.subject }))) return res.status(400).json({ message: "Vui lòng chọn môn học" });
    if (rejectProfanity(res, ...allTexts(quiz))) return;
    // Đổi câu hỏi làm điểm cũ không còn so sánh được → giữ lịch sử nhưng không xoá; chỉ cập nhật nội dung
    old.set({ ...quiz, ...(req.body.subject && { subject: req.body.subject }) });
    await old.save();
    res.json(old);
  });

  // Người soạn hoặc kiểm duyệt viên xoá được
  app.delete("/api/quizzes/:id", requireAuth, async (req, res) => {
    const quiz = mongoose.isValidObjectId(req.params.id) ? await Quiz.findById(req.params.id) : null;
    if (!quiz) return res.status(404).json({ message: NOT_FOUND });
    const me = await User.findById(req.userId).select("isModerator");
    if (!quiz.authorId.equals(req.userId) && !me?.isModerator) return res.status(403).json({ message: "Bạn chỉ xoá được quiz của mình" });
    await Promise.all([quiz.deleteOne(), QuizAttempt.deleteMany({ quizId: quiz._id })]);
    await syncQuizCount(quiz.postId);
    res.json({ ok: true });
  });

  // Kiểm tra một câu ngay khi chọn: body { index, choice } → đúng/sai + đáp án + giải thích
  app.post("/api/quizzes/:id/check", requireAuth, async (req, res) => {
    const quiz = await findVisibleQuiz(req.userId, req.params.id);
    if (!quiz) return res.status(404).json({ message: NOT_FOUND });
    const q = quiz.questions[Number(req.body.index)];
    if (!q) return res.status(400).json({ message: "Câu hỏi không hợp lệ" });
    res.json({ correct: Number(req.body.choice) === q.correct, correctIndex: q.correct, explanation: q.explanation });
  });

  // Nộp bài: body { answers: [vị trí lựa chọn | null], durationMs } → chấm lại toàn bộ ở server, lưu lượt làm
  app.post("/api/quizzes/:id/submit", requireAuth, async (req, res) => {
    const quiz = await findVisibleQuiz(req.userId, req.params.id);
    if (!quiz) return res.status(404).json({ message: NOT_FOUND });
    const answers = Array.isArray(req.body.answers) ? req.body.answers : [];
    if (answers.length !== quiz.questions.length) return res.status(400).json({ message: "Bài làm không khớp với quiz (quiz vừa được sửa?) — hãy làm lại" });
    const results = quiz.questions.map((q, i) => ({ picked: answers[i] ?? null, correctIndex: q.correct, explanation: q.explanation }));
    const correct = results.filter((r) => r.picked === r.correctIndex).length;
    const total = quiz.questions.length;
    const score = Math.round((correct / total) * 100);
    const durationMs = Number.isFinite(Number(req.body.durationMs)) ? Math.max(0, Math.min(Number(req.body.durationMs), 6 * 3600_000)) : null;

    const firstTime = !(await QuizAttempt.exists({ quizId: quiz._id, userId: req.userId }));
    await QuizAttempt.create({ quizId: quiz._id, userId: req.userId, correct, total, score, durationMs });
    // Lượt làm thử của người soạn không tính vào số người làm / điểm trung bình
    if (!quiz.authorId.equals(req.userId)) {
      await Quiz.updateOne({ _id: quiz._id }, { $inc: { attemptCount: 1, scoreSum: score, playerCount: firstTime ? 1 : 0 } }, { timestamps: false });
    }
    const [best, board] = await Promise.all([myBest(quiz._id, req.userId), leaderboard(quiz)]);
    res.json({ correct, total, score, results, best, leaderboard: board });
  });
}

// Bài bị xoá: quiz gắn vào vẫn giữ (thành quiz độc lập) để không mất công người soạn
export const detachQuizzes = (postId) => Quiz.updateMany({ postId }, { $set: { postId: null } });
