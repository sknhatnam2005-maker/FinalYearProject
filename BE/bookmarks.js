import mongoose from "mongoose";
import Bookmark from "./models/Bookmark.js";
import NotebookChapter from "./models/NotebookChapter.js";
import Post from "./models/Post.js";
import Subject from "./models/Subject.js";
import { normalizeText } from "./models/Subject.js";

// Sổ tay cá nhân (trước là "Đã lưu"): lưu bài viết / tài liệu kèm ghi chú riêng, xếp theo môn → chương.
// - Bấm "Lưu" vẫn lưu ngay (môn = môn của bài, chưa xếp chương); ghi chú / chương thêm sau.
// - Chương là của từng người, thuộc một môn, có thể để trống và tự sắp thứ tự.
// - Bài bị tác giả đổi sang riêng tư thì không hiện (vẫn giữ mục); bài bị xoá mà mục có ghi chú
//   thì giữ ghi chú kèm trích đoạn bài (postSnapshot) — ghi chú là công sức của người học.

const PAGE = 20;
const MAX_NOTE = 5000;
const AUTHOR_PUBLIC = "name handle avatarColor avatarUrl role";
const isDoc = (p) => p.attachments.some((a) => a.kind !== "photo");
const snippet = (s, n = 300) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

// Mục lưu trước khi có Sổ tay chưa có môn → lấy theo môn của bài
export async function backfillBookmarkSubjects() {
  const old = await Bookmark.find({ subject: "" }).select("postId").lean();
  if (!old.length) return;
  const posts = await Post.find({ _id: { $in: old.map((b) => b.postId) } }).select("subject").lean();
  const subjectOf = new Map(posts.map((p) => [String(p._id), p.subject]));
  await Bookmark.bulkWrite(
    old.filter((b) => subjectOf.has(String(b.postId))).map((b) => ({ updateOne: { filter: { _id: b._id }, update: { $set: { subject: subjectOf.get(String(b.postId)) } }, timestamps: false } }))
  );
}

// Bài sắp bị xoá: mục có ghi chú giữ lại kèm trích đoạn, mục không ghi chú thì xoá
export async function keepNotesOfDeletedPost(post) {
  await Bookmark.updateMany({ postId: post._id, note: { $ne: "" } }, { $set: { postSnapshot: snippet(post.content || "") } });
  await Bookmark.deleteMany({ postId: post._id, note: "" });
}

export function registerBookmarkRoutes(app, { requireAuth, findVisiblePost, visibleFilter, notFoundPost, rejectProfanity }) {
  // Kiểm tra / chuẩn hoá các trường người dùng gửi lên cho một mục
  async function parseEntry(userId, body) {
    const set = {};
    if (body.note !== undefined) {
      const note = String(body.note || "").trim();
      if (note.length > MAX_NOTE) return { error: `Ghi chú tối đa ${MAX_NOTE} ký tự` };
      set.note = note;
      set.noteUpdatedAt = new Date();
    }
    if (body.chapterId !== undefined) {
      if (!body.chapterId) set.chapterId = null;
      else {
        const ch = mongoose.isValidObjectId(body.chapterId) && (await NotebookChapter.findOne({ _id: body.chapterId, userId }));
        if (!ch) return { error: "Không tìm thấy chương" };
        set.chapterId = ch._id;
        set.subject = ch.subject; // chương thuộc môn nào thì mục chuyển sang môn đó
      }
    }
    if (body.subject !== undefined && set.subject === undefined) {
      if (!(await Subject.exists({ label: body.subject }))) return { error: "Môn học không hợp lệ" };
      set.subject = body.subject;
      set.chapterId = null; // đổi môn thì bỏ chương cũ (chương thuộc môn cũ)
    }
    return { set };
  }

  // Các mục mình đã lưu (để tô nút Lưu + hiện ghi chú dưới bài ở mọi nơi)
  app.get("/api/bookmarks/ids", requireAuth, async (req, res) => {
    const marks = await Bookmark.find({ userId: req.userId }).select("postId note subject chapterId").lean();
    res.json(marks.map((b) => ({ postId: String(b.postId), note: b.note, subject: b.subject, chapterId: b.chapterId })));
  });

  // Mục lục sổ tay: môn → chương (kèm số mục), sắp theo thứ tự người dùng đặt
  app.get("/api/notebook/toc", requireAuth, async (req, res) => {
    const uid = new mongoose.Types.ObjectId(req.userId);
    const [counts, chapters] = await Promise.all([
      Bookmark.aggregate([{ $match: { userId: uid } }, { $group: { _id: { subject: "$subject", chapterId: "$chapterId" }, count: { $sum: 1 }, notes: { $sum: { $cond: [{ $ne: ["$note", ""] }, 1, 0] } } } }]),
      NotebookChapter.find({ userId: uid }).sort({ order: 1, createdAt: 1 }).lean(),
    ]);
    const bySubject = new Map();
    const subjectOf = (name) => {
      if (!bySubject.has(name)) bySubject.set(name, { subject: name, count: 0, notes: 0, unsorted: 0, chapters: [] });
      return bySubject.get(name);
    };
    for (const ch of chapters) subjectOf(ch.subject).chapters.push({ _id: ch._id, name: ch.name, count: 0 });
    for (const c of counts) {
      const s = subjectOf(c._id.subject || "Chưa rõ môn");
      s.count += c.count;
      s.notes += c.notes;
      const ch = c._id.chapterId && s.chapters.find((x) => x._id.equals(c._id.chapterId));
      if (ch) ch.count += c.count;
      else s.unsorted += c.count;
    }
    const subjects = [...bySubject.values()].sort((a, b) => b.count - a.count || a.subject.localeCompare(b.subject, "vi"));
    res.json({ total: subjects.reduce((n, s) => n + s.count, 0), subjects });
  });

  // Danh sách mục: ?subject=, ?chapter=<id>|none, ?type=documents|posts|questions|notes, ?q= (cả trong ghi chú), ?sort=newest|oldest, ?before=<ISO>, ?all=1
  app.get("/api/bookmarks", requireAuth, async (req, res) => {
    const filter = { userId: req.userId };
    if (req.query.subject) filter.subject = req.query.subject;
    if (req.query.chapter === "none") filter.chapterId = null;
    else if (mongoose.isValidObjectId(req.query.chapter)) filter.chapterId = req.query.chapter;
    const oldest = req.query.sort === "oldest";
    const marks = await Bookmark.find(filter).sort({ createdAt: oldest ? 1 : -1 }).lean();
    const empty = { posts: [], hasMore: false, counts: { all: 0, documents: 0, questions: 0, notes: 0 } };
    if (!marks.length) return res.json(empty);

    const posts = await Post.find({ $and: [{ _id: { $in: marks.map((b) => b.postId) } }, await visibleFilter(req.userId)] }).populate("authorId", AUTHOR_PUBLIC);
    const postById = new Map(posts.map((p) => [String(p._id), p]));
    // Mỗi mục = bài (nếu còn xem được) + thông tin sổ tay. Bài không còn mà có ghi chú → vẫn hiện ghi chú
    const entries = marks
      .map((b) => {
        const p = postById.get(String(b.postId));
        const notebook = { note: b.note, subject: b.subject, chapterId: b.chapterId, noteUpdatedAt: b.noteUpdatedAt };
        if (p) return { ...p.toObject(), savedAt: b.createdAt, notebook, _post: p };
        return b.note ? { _id: String(b.postId), missing: true, snapshot: b.postSnapshot, subject: b.subject, savedAt: b.createdAt, notebook } : null;
      })
      .filter(Boolean);

    const q = normalizeText(String(req.query.q || "").trim());
    const hay = (e) => normalizeText([e.notebook.note, e.content || e.snapshot || "", e.subject, ...(e.attachments || []).map((a) => a.name)].join(" "));
    const searched = q ? entries.filter((e) => hay(e).includes(q)) : entries;
    const kind = {
      documents: (e) => e._post && isDoc(e._post),
      questions: (e) => e._post?.type === "question",
      posts: (e) => e._post && e._post.type !== "question" && !isDoc(e._post),
      notes: (e) => !!e.notebook.note,
    }[req.query.type] || (() => true);

    let list = searched.filter(kind);
    if (req.query.before) {
      const t = new Date(req.query.before);
      list = list.filter((e) => (oldest ? e.savedAt > t : e.savedAt < t));
    }
    const counts = req.query.before
      ? undefined
      : {
          all: searched.length,
          documents: searched.filter((e) => e._post && isDoc(e._post)).length,
          questions: searched.filter((e) => e._post?.type === "question").length,
          notes: searched.filter((e) => e.notebook.note).length,
        };
    // ?all=1: trả hết (xem một môn để nhóm theo chương ở FE); sổ tay cá nhân nên số mục không lớn
    const limit = req.query.all ? 1000 : PAGE;
    res.json({ posts: list.slice(0, limit).map(({ _post, ...e }) => e), hasMore: list.length > limit, counts });
  });

  // Lưu (idempotent); body tuỳ chọn { note, subject, chapterId }
  app.put("/api/bookmarks/:postId", requireAuth, async (req, res) => {
    const post = await findVisiblePost(req.userId, req.params.postId);
    if (!post) return res.status(404).json({ message: notFoundPost });
    const { set, error } = await parseEntry(req.userId, req.body || {});
    if (error) return res.status(400).json({ message: error });
    if (set.note && rejectProfanity(res, set.note)) return;
    const mark = await Bookmark.findOneAndUpdate(
      { userId: req.userId, postId: post._id },
      { $setOnInsert: { userId: req.userId, postId: post._id, ...(set.subject === undefined && { subject: post.subject }) }, $set: set },
      { upsert: true, new: true }
    );
    res.json({ saved: true, entry: { postId: String(mark.postId), note: mark.note, subject: mark.subject, chapterId: mark.chapterId } });
  });

  // Sửa ghi chú / chuyển môn / chuyển chương của một mục đã lưu (kể cả mục mà bài gốc đã bị xoá)
  app.patch("/api/bookmarks/:postId", requireAuth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.postId)) return res.status(404).json({ message: "Không tìm thấy mục" });
    const { set, error } = await parseEntry(req.userId, req.body || {});
    if (error) return res.status(400).json({ message: error });
    if (set.note && rejectProfanity(res, set.note)) return;
    const mark = await Bookmark.findOneAndUpdate({ userId: req.userId, postId: req.params.postId }, { $set: set }, { new: true });
    if (!mark) return res.status(404).json({ message: "Mục này chưa có trong sổ tay" });
    res.json({ entry: { postId: String(mark.postId), note: mark.note, subject: mark.subject, chapterId: mark.chapterId } });
  });

  app.delete("/api/bookmarks/:postId", requireAuth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.postId)) return res.json({ saved: false });
    await Bookmark.deleteOne({ userId: req.userId, postId: req.params.postId });
    res.json({ saved: false });
  });

  // ---------- Chương ----------
  const parseName = (name) => {
    const n = String(name || "").trim().replace(/\s+/g, " ");
    if (!n) return { error: "Vui lòng đặt tên chương" };
    if (n.length > 80) return { error: "Tên chương tối đa 80 ký tự" };
    return { name: n };
  };

  app.post("/api/notebook/chapters", requireAuth, async (req, res) => {
    const { name, error } = parseName(req.body.name);
    if (error) return res.status(400).json({ message: error });
    if (!(await Subject.exists({ label: req.body.subject }))) return res.status(400).json({ message: "Môn học không hợp lệ" });
    if (await NotebookChapter.exists({ userId: req.userId, subject: req.body.subject, name })) return res.status(409).json({ message: `Môn này đã có chương "${name}"` });
    if ((await NotebookChapter.countDocuments({ userId: req.userId, subject: req.body.subject })) >= 50) return res.status(400).json({ message: "Mỗi môn tối đa 50 chương" });
    const last = await NotebookChapter.findOne({ userId: req.userId, subject: req.body.subject }).sort({ order: -1 });
    const chapter = await NotebookChapter.create({ userId: req.userId, subject: req.body.subject, name, order: (last?.order ?? -1) + 1 });
    res.status(201).json(chapter);
  });

  // body { name } đổi tên, hoặc { move: "up" | "down" } đổi thứ tự trong môn
  app.patch("/api/notebook/chapters/:id", requireAuth, async (req, res) => {
    const ch = mongoose.isValidObjectId(req.params.id) && (await NotebookChapter.findOne({ _id: req.params.id, userId: req.userId }));
    if (!ch) return res.status(404).json({ message: "Không tìm thấy chương" });
    if (req.body.name !== undefined) {
      const { name, error } = parseName(req.body.name);
      if (error) return res.status(400).json({ message: error });
      if (await NotebookChapter.exists({ userId: req.userId, subject: ch.subject, name, _id: { $ne: ch._id } })) return res.status(409).json({ message: `Môn này đã có chương "${name}"` });
      ch.name = name;
      await ch.save();
    }
    if (req.body.move === "up" || req.body.move === "down") {
      const list = await NotebookChapter.find({ userId: req.userId, subject: ch.subject }).sort({ order: 1, createdAt: 1 });
      const i = list.findIndex((x) => x._id.equals(ch._id));
      const j = req.body.move === "up" ? i - 1 : i + 1;
      if (j >= 0 && j < list.length) {
        [list[i], list[j]] = [list[j], list[i]];
        await NotebookChapter.bulkWrite(list.map((x, k) => ({ updateOne: { filter: { _id: x._id }, update: { $set: { order: k } } } })));
      }
    }
    res.json(await NotebookChapter.findById(ch._id));
  });

  // Xoá chương: các mục trong chương về "Chưa xếp chương" (không mất bài / ghi chú)
  app.delete("/api/notebook/chapters/:id", requireAuth, async (req, res) => {
    const ch = mongoose.isValidObjectId(req.params.id) && (await NotebookChapter.findOne({ _id: req.params.id, userId: req.userId }));
    if (!ch) return res.status(404).json({ message: "Không tìm thấy chương" });
    const r = await Bookmark.updateMany({ userId: req.userId, chapterId: ch._id }, { $set: { chapterId: null } });
    await ch.deleteOne();
    res.json({ ok: true, moved: r.modifiedCount });
  });
}
