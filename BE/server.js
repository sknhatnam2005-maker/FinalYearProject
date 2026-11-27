import "./env.js";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { connectDB } from "./db.js";
import { requireAuth, optionalAuth } from "./middleware/auth.js";
import { validateRole, validatePersonal, subjectFilterFor, canPostInSubject, levelForNewSubject } from "./roles.js";

import User from "./models/User.js";
import Post from "./models/Post.js";
import Comment from "./models/Comment.js";
import Like from "./models/Like.js";
import Follow from "./models/Follow.js";
import Message from "./models/Message.js";
import Notification from "./models/Notification.js";
import Friendship from "./models/Friendship.js";
import Subject, { normalizeText } from "./models/Subject.js";
import { seedSubjects } from "./seedSubjects.js";
import { checkSubject } from "./subjectClassifier.js";
import { findSimilarQuestions } from "./duplicates.js";
import { registerLiveRoutes } from "./live.js";
import { registerGoogleAuth } from "./googleAuth.js";
import { checkEmailDomain, emailVerificationEnabled, verifiedEmailOf, registerEmailVerifyRoutes } from "./emailVerify.js";
import { parseMedia, mediaLabel, registerGifRoutes } from "./media.js";
import { applyReaction } from "./reactions.js";
import { registerBookmarkRoutes, backfillBookmarkSubjects, keepNotesOfDeletedPost } from "./bookmarks.js";
import { registerSearchRoutes, backfillPostSearch } from "./search.js";
import { parsePoll, registerPollRoutes } from "./polls.js";
import ChatGroup from "./models/ChatGroup.js";
import { registerChatGroupRoutes, groupConversations } from "./chatGroups.js";
import { registerChatPrefRoutes, prefsOf, applyPrefs, unreadBadgeCount, clearedAtOf, clearMarkedUnread } from "./chatPrefs.js";
import { registerCallRoutes } from "./calls.js";
import { registerGroupCallRoutes } from "./groupCalls.js";
import { registerFocusRoutes } from "./focus.js";
import { registerPresenceRoutes } from "./presence.js";
import { registerDeckRoutes, ensureProgress } from "./decks.js";
import { registerSrsRoutes, startSrsReminders, migrateLeitner } from "./srs.js";
import { registerQuizRoutes, detachQuizzes } from "./quizzes.js";
import { registerReportRoutes, seedModerators } from "./reports.js";
import { registerVoteRoutes, attachMyVotes, byScore } from "./votes.js";
import CommentVote from "./models/CommentVote.js";
import { registerReputationRoutes, refreshReputation, answererPairs, rebuildReputation, repByAuthor, POINTS } from "./reputation.js";
import { HIDDEN_STATUSES } from "./models/Moderation.js";
import { findProfanity, profanityMessage, maskProfanity } from "./profanity.js";
import { registerAssistantRoutes } from "./assistant.js";
import { authLimiter, loginIpLimiter, loginEmailLimiter, sensitiveLimiter } from "./rateLimits.js";

const app = express();
// Sau proxy (Render) thì lấy IP thật từ X-Forwarded-For — nếu không, mọi người dùng chung 1 IP và bị rate limit chung
if (process.env.RENDER || process.env.TRUST_PROXY) app.set("trust proxy", parseInt(process.env.TRUST_PROXY) || 1);
app.use(cors());
app.use(express.json({ limit: "5mb" }));

// Rate limit cho /api/auth/* (chống dò mật khẩu, spam mã email) — xem rateLimits.js
app.use("/api/auth", authLimiter);
app.use("/api/auth/login", loginIpLimiter, loginEmailLimiter);
app.use(["/api/auth/register", "/api/auth/email-code", "/api/auth/password-reset", "/api/auth/password"], sensitiveLimiter);

await connectDB();
await seedSubjects();
await seedModerators();
await rebuildReputation();
await backfillPostSearch();
await migrateLeitner();
await backfillBookmarkSubjects();
startSrsReminders();

// ---------- Auth ----------

function generateToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "7d" });
}

// Username lưu chữ thường, không kèm "@" — người dùng gõ "@NhatNam" hay "nhatnam" đều ra cùng một người
const HANDLE_RE = /^[a-z0-9._]{3,30}$/;
const HANDLE_RULE = "Username gồm 3–30 ký tự: chữ không dấu, số, dấu chấm hoặc gạch dưới";

function normalizeHandle(handle) {
  return (handle || "").trim().replace(/^@/, "").toLowerCase();
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// So khớp không phân biệt hoa thường để vẫn tìm được các tài khoản cũ có chữ hoa
function handleQuery(handle) {
  return { handle: new RegExp(`^${escapeRegex(handle)}$`, "i") };
}

// Có từ chửi bậy → trả 400 kèm từ (đã che bớt) để người dùng biết chỗ cần sửa
function rejectProfanity(res, ...texts) {
  const bad = findProfanity(...texts);
  if (bad) res.status(400).json({ message: profanityMessage(bad) });
  return !!bad;
}

// Thông tin trả về cho chính chủ sau khi đăng ký/đăng nhập (không có passwordHash)
function selfUser(user) {
  const { passwordHash, ...rest } = user.toObject();
  // hasPassword = false: tài khoản chỉ đăng nhập bằng Google (Cài đặt cho tạo mật khẩu thay vì đổi)
  return { ...rest, id: user._id, hasPassword: !!passwordHash };
}

// Email so sánh không phân biệt hoa/thường ("Nam@Gmail.com" và "nam@gmail.com" là một)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalizeEmail = (email) => String(email || "").trim().toLowerCase();
const emailQuery = (email) => ({ email: new RegExp(`^${escapeRegex(email)}$`, "i") });

// Kiểm tra trước khi đăng ký (FE gọi khi đang gõ ở bước 1): email / username đã có người dùng chưa
app.get("/api/auth/check", async (req, res) => {
  const result = {};
  if (req.query.email !== undefined) {
    const email = normalizeEmail(req.query.email);
    if (!EMAIL_RE.test(email)) result.email = { valid: false };
    else {
      const user = await User.findOne(emailQuery(email)).select("passwordHash");
      // google: tài khoản chỉ đăng nhập bằng Google → FE gợi ý bấm nút Google
      result.email = { valid: true, taken: !!user, google: !!user && !user.passwordHash };
      // Tên miền không nhận thư / email dùng một lần / gõ nhầm tên miền (chỉ cần kiểm tra khi chưa có ai dùng)
      if (!user) {
        const domain = await checkEmailDomain(email);
        Object.assign(result.email, { domainOk: domain.ok, reason: domain.reason, suggestion: domain.suggestion, mailbox: domain.mailbox });
      }
    }
  }
  if (req.query.handle !== undefined) {
    const handle = normalizeHandle(req.query.handle);
    result.handle = HANDLE_RE.test(handle) ? { valid: true, taken: !!(await User.exists(handleQuery(handle))) } : { valid: false };
  }
  res.json(result);
});

registerEmailVerifyRoutes(app, { normalizeEmail, emailQuery, EMAIL_RE, generateToken, selfUser });

app.post("/api/auth/register", async (req, res) => {
  try {
    const { name, password } = req.body;
    const email = normalizeEmail(req.body.email);
    const handle = normalizeHandle(req.body.handle);
    if (!name || !handle || !email || !password) {
      return res.status(400).json({ message: "Vui lòng điền đầy đủ thông tin" });
    }
    if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Email không hợp lệ" });
    if (String(password).length < 6) return res.status(400).json({ message: "Mật khẩu cần ít nhất 6 ký tự" });
    const domain = await checkEmailDomain(email);
    if (!domain.ok) return res.status(400).json({ message: domain.reason });
    // Đã bật gửi mã thì phải có token chứng minh đã nhập đúng mã gửi về chính email này
    if (emailVerificationEnabled() && verifiedEmailOf(req.body.emailToken) !== email) {
      return res.status(400).json({ message: "Vui lòng xác nhận email bằng mã đã gửi về hộp thư", code: "EMAIL_NOT_VERIFIED" });
    }
    if (!HANDLE_RE.test(handle)) return res.status(400).json({ message: HANDLE_RULE });
    if (rejectProfanity(res, name, handle, req.body.school)) return;
    if (!req.body.birthDate) return res.status(400).json({ message: "Vui lòng nhập ngày sinh" });
    if (!req.body.gender) return res.status(400).json({ message: "Vui lòng chọn giới tính" });
    const roleCheck = await validateRole(req.body);
    if (roleCheck.error) return res.status(400).json({ message: roleCheck.error });
    const personal = validatePersonal(req.body);
    if (personal.error) return res.status(400).json({ message: personal.error });
    if (await User.exists(handleQuery(handle))) {
      return res.status(409).json({ message: `@${handle} đã có người dùng` });
    }
    if (await User.exists(emailQuery(email))) {
      return res.status(409).json({ message: "Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác." });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ name, handle, email, passwordHash, ...roleCheck.value, ...personal.value });
    const token = generateToken(user._id);
    res.status(201).json({ token, user: selfUser(user) });
  } catch (err) {
    res.status(500).json({ message: "Lỗi server, vui lòng thử lại" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { password } = req.body;
    const user = await User.findOne(emailQuery(normalizeEmail(req.body.email)));
    if (!user) return res.status(401).json({ message: "Email hoặc mật khẩu không đúng" });
    if (!user.passwordHash) {
      return res.status(400).json({ message: "Tài khoản này đăng ký bằng Google. Vui lòng bấm \"Tiếp tục với Google\"." });
    }
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) return res.status(401).json({ message: "Email hoặc mật khẩu không đúng" });
    const token = generateToken(user._id);
    res.json({ token, user: selfUser(user) });
  } catch (err) {
    res.status(500).json({ message: "Lỗi server, vui lòng thử lại" });
  }
});

registerGoogleAuth(app, { generateToken, selfUser, handleQuery, escapeRegex });
registerGifRoutes(app, { requireAuth });
registerChatGroupRoutes(app, { requireAuth, friendIdsOf });
registerCallRoutes(app, { requireAuth });
registerGroupCallRoutes(app, { requireAuth });

app.get("/api/auth/me", requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
  res.json(selfUser(user));
});

// ---------- Cài đặt ----------

// Loại thông báo được phép tắt. Thông báo kiểm duyệt (bài bị gỡ / khôi phục / kết quả báo cáo) luôn bật.
const MUTABLE_NOTIFICATIONS = ["like", "comment", "answer_accepted", "follow", "friend_request", "friend_accept", "live", "srs_due", "quiz_attached"];

app.put("/api/auth/settings", requireAuth, async (req, res) => {
  const updates = {};
  if (req.body.mutedNotifications !== undefined) {
    if (!Array.isArray(req.body.mutedNotifications)) return res.status(400).json({ message: "Dữ liệu không hợp lệ" });
    updates.mutedNotifications = [...new Set(req.body.mutedNotifications.filter((t) => MUTABLE_NOTIFICATIONS.includes(t)))];
  }
  const user = await User.findByIdAndUpdate(req.userId, updates, { new: true });
  if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
  res.json(selfUser(user));
});

// Đổi mật khẩu (cần mật khẩu hiện tại). Tài khoản Google chưa có mật khẩu thì tạo mới, không cần mật khẩu cũ.
app.put("/api/auth/password", requireAuth, async (req, res) => {
  const user = await User.findById(req.userId).select("+passwordHash");
  if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
  const next = String(req.body.newPassword || "");
  if (next.length < 6) return res.status(400).json({ message: "Mật khẩu mới cần ít nhất 6 ký tự" });
  if (next.length > 100) return res.status(400).json({ message: "Mật khẩu tối đa 100 ký tự" });
  if (user.passwordHash) {
    if (!(await bcrypt.compare(String(req.body.currentPassword || ""), user.passwordHash))) {
      return res.status(400).json({ message: "Mật khẩu hiện tại không đúng", field: "current" });
    }
    if (await bcrypt.compare(next, user.passwordHash)) return res.status(400).json({ message: "Mật khẩu mới phải khác mật khẩu hiện tại" });
  }
  const created = !user.passwordHash;
  user.passwordHash = await bcrypt.hash(next, 10);
  await user.save();
  res.json({ success: true, created });
});

// Cập nhật hồ sơ cá nhân
app.put("/api/auth/me", requireAuth, async (req, res) => {
  try {
    const updates = {};
    const { name, handle, bio, avatarColor, avatarUrl, coverUrl } = req.body;
    if (rejectProfanity(res, name, handle, bio, req.body.school)) return;

    // Chỉ nhận chuỗi rỗng (xoá ảnh) hoặc data URL ảnh, tối đa ~2MB
    for (const [key, value] of Object.entries({ avatarUrl, coverUrl })) {
      if (value === undefined) continue;
      if (value && (!/^data:image\/(jpeg|png|webp);base64,/.test(value) || value.length > 2_000_000)) {
        return res.status(400).json({ message: "Ảnh không hợp lệ hoặc quá lớn" });
      }
      updates[key] = value;
    }

    if (name !== undefined) {
      if (!name.trim()) return res.status(400).json({ message: "Tên không được để trống" });
      updates.name = name.trim().slice(0, 50);
    }
    if (handle !== undefined) {
      const clean = normalizeHandle(handle);
      if (!HANDLE_RE.test(clean)) return res.status(400).json({ message: HANDLE_RULE });
      const taken = await User.exists({ ...handleQuery(clean), _id: { $ne: req.userId } });
      if (taken) return res.status(409).json({ message: `@${clean} đã có người dùng` });
      updates.handle = clean;
    }
    if (bio !== undefined) updates.bio = bio.trim().slice(0, 160);
    if (avatarColor !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(avatarColor)) return res.status(400).json({ message: "Màu không hợp lệ" });
      updates.avatarColor = avatarColor;
    }
    // Tuổi / vai trò / môn giảng dạy luôn được gửi và kiểm tra cùng nhau
    if (req.body.role !== undefined) {
      const roleCheck = await validateRole(req.body);
      if (roleCheck.error) return res.status(400).json({ message: roleCheck.error });
      Object.assign(updates, roleCheck.value);
    }
    const personal = validatePersonal(req.body);
    if (personal.error) return res.status(400).json({ message: personal.error });
    Object.assign(updates, personal.value);

    const user = await User.findByIdAndUpdate(req.userId, updates, { new: true }).select("-passwordHash");
    if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
    res.json(user);
  } catch (err) {
    res.status(500).json({ message: "Lỗi server, vui lòng thử lại" });
  }
});

// ---------- Privacy ----------
// visibility: "public" | "friends" (chỉ bạn bè) | "private" (chỉ mình tôi).
// Bài đăng trước khi có tính năng này không có trường visibility → coi là công khai.
// Dùng chung cho bài viết và livestream (đều có authorId/hostId + visibility).

const VISIBILITIES = ["public", "friends", "private"];
const NOT_FOUND_POST = "Bài viết không tồn tại hoặc bạn không có quyền xem";

async function friendIdsOf(userId) {
  if (!userId) return [];
  const me = new mongoose.Types.ObjectId(userId);
  const links = await Friendship.find({ status: "accepted", $or: [{ requesterId: me }, { recipientId: me }] });
  return links.map((f) => (f.requesterId.equals(me) ? f.recipientId : f.requesterId));
}

// Điều kiện Mongo: những bản ghi mà viewer được xem.
// Nội dung bị ẩn / gỡ do vi phạm (moderation.status) chỉ chủ nhân còn thấy (kèm nhãn lý do)
async function visibleFilter(viewerId, ownerField = "authorId") {
  const notHidden = { "moderation.status": { $nin: HIDDEN_STATUSES } };
  const isPublic = { visibility: { $nin: ["friends", "private"] }, ...notHidden };
  if (!viewerId) return isPublic;
  const me = new mongoose.Types.ObjectId(viewerId);
  return {
    $or: [
      isPublic,
      { [ownerField]: me },
      { visibility: "friends", [ownerField]: { $in: await friendIdsOf(viewerId) }, ...notHidden },
    ],
  };
}

async function canView(viewerId, doc, ownerField = "authorId") {
  const owner = doc[ownerField]?._id || doc[ownerField];
  if (viewerId && String(owner) === String(viewerId)) return true;
  if (HIDDEN_STATUSES.includes(doc.moderation?.status)) return false;
  if (!doc.visibility || doc.visibility === "public") return true;
  if (!viewerId) return false;
  if (doc.visibility === "private") return false;
  return !!(await Friendship.exists({
    status: "accepted",
    $or: [
      { requesterId: viewerId, recipientId: owner },
      { requesterId: owner, recipientId: viewerId },
    ],
  }));
}

// Lấy bài viết nếu viewer được xem, không thì null (trả 404 chứ không 403 để không lộ bài có tồn tại)
async function findVisiblePost(viewerId, postId) {
  if (!mongoose.isValidObjectId(postId)) return null;
  const post = await Post.findById(postId);
  return post && (await canView(viewerId, post)) ? post : null;
}

registerBookmarkRoutes(app, { requireAuth, findVisiblePost, visibleFilter, notFoundPost: NOT_FOUND_POST, rejectProfanity });
registerSearchRoutes(app, { optionalAuth, visibleFilter });
registerPollRoutes(app, { requireAuth, findVisiblePost, notFoundPost: NOT_FOUND_POST });
registerDeckRoutes(app, { requireAuth, visibleFilter, canView, rejectProfanity });
registerSrsRoutes(app, { requireAuth, canView, findVisiblePost, rejectProfanity, ensureProgress });
registerQuizRoutes(app, { requireAuth, visibleFilter, canView, findVisiblePost, rejectProfanity });
registerReportRoutes(app, { requireAuth, findVisiblePost });
registerVoteRoutes(app, { requireAuth, findVisiblePost });
registerReputationRoutes(app, { optionalAuth });
// Trợ lý AI: chat + tác vụ nhanh, đọc dữ liệu theo đúng quyền xem của người hỏi (BE/assistant.js)
registerAssistantRoutes(app, { requireAuth, visibleFilter, canView });

// ---------- Posts ----------

app.get("/api/posts", optionalAuth, async (req, res) => {
  const filter = req.query.subject ? { subject: req.query.subject } : {};
  if (req.query.authorId && mongoose.isValidObjectId(req.query.authorId)) filter.authorId = req.query.authorId;
  if (req.query.type === "question") filter.type = "question";
  if (req.query.resolved === "false") filter.acceptedCommentId = null;
  if (req.query.resolved === "true") filter.acceptedCommentId = { $ne: null };
  const posts = await Post.find({ $and: [filter, await visibleFilter(req.userId)] })
    .populate("authorId", "name handle avatarColor avatarUrl role")
    .sort({ createdAt: -1 });
  res.json(posts);
});

// Xem một bài viết — dùng cho link chia sẻ
app.get("/api/posts/:id", optionalAuth, async (req, res) => {
  const post = await findVisiblePost(req.userId, req.params.id);
  if (!post) return res.status(404).json({ message: NOT_FOUND_POST });
  await post.populate("authorId", "name handle avatarColor avatarUrl role");
  res.json(post);
});

app.post("/api/posts", requireAuth, async (req, res) => {
  const { subject, content, tags } = req.body;
  const type = req.body.type === "question" ? "question" : "post";
  if (!(content || "").trim()) return res.status(400).json({ message: "Nội dung không được để trống" });
  if (rejectProfanity(res, content, ...(Array.isArray(tags) ? tags : []), req.body.lecturer)) return;
  if (!subject || !(await Subject.exists({ label: subject }))) {
    return res.status(400).json({ message: "Vui lòng chọn môn học" });
  }
  const { poll, error: pollError } = parsePoll(req.body.poll);
  if (pollError) return res.status(400).json({ message: pollError });
  const me = await User.findById(req.userId).select("role teachingSubjects");
  if (!(await canPostInSubject(me, subject))) {
    return res.status(403).json({
      message:
        me.role === "giang_vien"
          ? `Bạn chỉ đăng được trong các môn mình dạy. Thêm "${subject}" vào môn giảng dạy ở trang cá nhân nếu cần.`
          : `Môn "${subject}" không dành cho ${me.role === "hoc_sinh" ? "học sinh" : "sinh viên"}.`,
    });
  }

  // Chỉ nhận file do chính người đăng upload; tên/kích thước lấy từ GridFS chứ không tin dữ liệu FE gửi.
  // kind: "photo" = ảnh thường (không vào Thư viện), "document" = tài liệu
  const requested = (req.body.attachments || []).filter((a) => mongoose.isValidObjectId(a?.fileId)).slice(0, 10);
  const kindOf = Object.fromEntries(requested.map((a) => [String(a.fileId), a.kind === "photo" ? "photo" : "document"]));
  const files = requested.length
    ? await mongoose.connection.db
        .collection("uploads.files")
        .find({
          _id: { $in: requested.map((a) => new mongoose.Types.ObjectId(a.fileId)) },
          "metadata.uploaderId": new mongoose.Types.ObjectId(req.userId),
        })
        .toArray()
    : [];
  const order = requested.map((a) => String(a.fileId));
  files.sort((a, b) => order.indexOf(String(a._id)) - order.indexOf(String(b._id)));
  const attachments = files.map((f) => ({
    fileId: f._id,
    name: f.filename,
    mimeType: f.metadata.mimeType,
    size: f.length,
    // PDF luôn là tài liệu
    kind: f.metadata.mimeType === "application/pdf" ? "document" : kindOf[String(f._id)],
  }));

  // Nội dung (kèm tên file) lệch hẳn sang môn khác → trả 409 để FE hiện cảnh báo.
  // Người dùng xác nhận "vẫn đăng" thì gửi lại kèm ignoreSubjectWarning, bài được đánh dấu subjectMismatch.
  const check = await roleAwareCheck(me, [content, ...attachments.map((a) => a.name)].join(" "), subject);
  if (!check.ok && !req.body.ignoreSubjectWarning) {
    return res.status(409).json({
      code: "SUBJECT_MISMATCH",
      message: `Nội dung có vẻ thuộc nhóm môn ${check.groupName}, không phải ${subject}.`,
      ...check,
    });
  }

  const post = await Post.create({
    authorId: req.userId,
    subject,
    content,
    tags,
    type,
    attachments,
    lecturer: (req.body.lecturer || "").trim().slice(0, 60),
    poll,
    subjectMismatch: !check.ok,
    visibility: VISIBILITIES.includes(req.body.visibility) ? req.body.visibility : "public",
  });
  res.status(201).json(post);
});

// Như checkSubject, nhưng chỉ gợi ý môn mà người dùng được phép đăng (theo vai trò).
// Môn gợi ý không hợp lệ → thử môn mặc định của nhóm, vẫn không được thì bỏ gợi ý (chỉ cảnh báo).
async function roleAwareCheck(user, content, subject) {
  const check = checkSubject(content, subject);
  if (check.ok) return check;
  for (const candidate of [check.suggestion, check.fallback]) {
    if (candidate && (await canPostInSubject(user, candidate))) return { ...check, suggestion: candidate };
  }
  return { ...check, suggestion: null };
}

// Kiểm tra nhanh khi người dùng đang gõ (FE gọi có debounce), không lưu gì.
// type = "question" → kèm similar: các câu hỏi gần giống đã có lời giải (xem duplicates.js)
app.post("/api/subjects/check", requireAuth, async (req, res) => {
  const { content = "", subject = "", type = "post" } = req.body;
  if (content.length > 20000) return res.json({ ok: true, similar: [] });
  const [check, similar] = await Promise.all([
    subject
      ? User.findById(req.userId).select("role teachingSubjects").then((me) => roleAwareCheck(me, content, subject))
      : { ok: true },
    type === "question"
      ? visibleFilter(req.userId).then((visible) => findSimilarQuestions({ content, subject, visible })).catch((err) => {
          console.error("Không tìm được câu hỏi tương tự:", err.message);
          return [];
        })
      : [],
  ]);
  res.json({ ...check, similar });
});

// Chọn / bỏ chọn câu trả lời hay nhất — chỉ người hỏi, chỉ với bài dạng câu hỏi
app.post("/api/posts/:id/accept/:commentId", requireAuth, async (req, res) => {
  const post = await Post.findById(req.params.id).catch(() => null);
  if (!post) return res.status(404).json({ message: "Không tìm thấy bài viết" });
  if (post.type !== "question") return res.status(400).json({ message: "Chỉ câu hỏi mới chọn được câu trả lời hay nhất" });
  if (post.authorId.toString() !== req.userId) {
    return res.status(403).json({ message: "Chỉ người đặt câu hỏi mới được chọn câu trả lời hay nhất" });
  }

  const comment = await Comment.findOne({ _id: req.params.commentId, postId: post._id, parentId: null }).catch(() => null);
  if (!comment) return res.status(404).json({ message: "Không tìm thấy câu trả lời" });

  // Bấm lại vào câu đang được chọn = bỏ chọn
  const unaccept = post.acceptedCommentId?.equals(comment._id);
  const previous = post.acceptedCommentId && !unaccept ? await Comment.findById(post.acceptedCommentId).select("authorId") : null;
  post.acceptedCommentId = unaccept ? null : comment._id;
  await post.save();
  await refreshReputation([comment.authorId, previous?.authorId].map((userId) => ({ userId, subject: post.subject })));

  if (!unaccept) {
    await notify({
      userId: comment.authorId,
      actorId: req.userId,
      postId: post._id,
      commentId: comment._id,
      type: "answer_accepted",
      text: `đã chọn câu trả lời của bạn là hay nhất ✓ (+${POINTS.accepted} điểm uy tín môn ${post.subject})`,
    });
  }
  res.json({ acceptedCommentId: post.acceptedCommentId });
});

// Sửa bài viết — chỉ chủ bài viết mới được sửa
app.put("/api/posts/:id", requireAuth, async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) return res.status(404).json({ message: "Không tìm thấy bài viết" });
  if (post.authorId.toString() !== req.userId) {
    return res.status(403).json({ message: "Bạn không có quyền sửa bài viết này" });
  }

  const { content, subject, tags } = req.body;
  if (rejectProfanity(res, content, ...(Array.isArray(tags) ? tags : []))) return;
  const oldSubject = post.subject;
  if (content !== undefined) post.content = content;
  if (subject !== undefined) post.subject = subject;
  if (tags !== undefined) post.tags = tags;
  if (req.body.visibility !== undefined) {
    if (!VISIBILITIES.includes(req.body.visibility)) return res.status(400).json({ message: "Quyền riêng tư không hợp lệ" });
    post.visibility = req.body.visibility;
  }
  await post.save();
  if (post.type === "question" && post.subject !== oldSubject) {
    await refreshReputation(await answererPairs(post._id, [oldSubject, post.subject]));
  }

  const populated = await post.populate("authorId", "name handle avatarColor avatarUrl role");
  res.json(populated);
});

// Xóa bài viết — chỉ chủ bài viết mới được xóa, kèm xóa comment/like liên quan
app.delete("/api/posts/:id", requireAuth, async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) return res.status(404).json({ message: "Không tìm thấy bài viết" });
  if (post.authorId.toString() !== req.userId) {
    return res.status(403).json({ message: "Bạn không có quyền xóa bài viết này" });
  }

  const repPairs = post.type === "question" ? await answererPairs(post._id, [post.subject]) : [];
  // Ảnh trong bình luận cũng xoá theo
  const commentFiles = await Comment.find({ postId: post._id, "media.fileId": { $ne: null } }).distinct("media.fileId");
  await Promise.all([
    post.deleteOne(),
    Comment.deleteMany({ postId: post._id }),
    CommentVote.deleteMany({ postId: post._id }),
    ...commentFiles.map((id) => uploads().delete(id).catch(() => {})),
    Like.deleteMany({ postId: post._id }),
    keepNotesOfDeletedPost(post), // mục sổ tay có ghi chú được giữ lại
    detachQuizzes(post._id),
    ...post.attachments.map((a) => uploads().delete(a.fileId).catch(() => {})),
  ]);
  await refreshReputation(repPairs);
  res.json({ success: true });
});

// ---------- Subjects ----------

// Không có q: các môn có nhiều bài nhất. Có q: tìm theo tên, không cần gõ dấu,
// tên bắt đầu bằng q (hoặc có một từ bắt đầu bằng q) được xếp lên đầu.
// Đăng nhập rồi thì chỉ trả các môn hợp với vai trò (học sinh: phổ thông, sinh viên: đại học,
// giảng viên: môn mình dạy). ?all=1 để lấy tất cả (vd. lúc giảng viên chọn môn dạy, lọc Thư viện).
app.get("/api/subjects", optionalAuth, async (req, res) => {
  const limit = Math.min(50, parseInt(req.query.limit) || 20);
  const q = normalizeText(req.query.q);

  const me = req.userId && !req.query.all ? await User.findById(req.userId).select("role teachingSubjects") : null;
  const scope = subjectFilterFor(me);

  const counts = await Post.aggregate([{ $group: { _id: "$subject", n: { $sum: 1 } } }]);
  const countOf = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  const shape = (s) => ({ _id: s._id, name: s.name, label: s.label, level: s.level, postCount: countOf[s.label] || 0 });

  if (!q) {
    const all = await Subject.find(scope).lean();
    all.sort((a, b) => (countOf[b.label] || 0) - (countOf[a.label] || 0) || a.label.localeCompare(b.label));
    return res.json(all.slice(0, limit).map(shape));
  }

  const found = await Subject.find({ ...scope, search: new RegExp(escapeRegex(q)) }).limit(100).lean();
  const rank = (s) => (s.search.startsWith(q) ? 0 : s.search.includes(` ${q}`) ? 1 : 2);
  found.sort((a, b) => rank(a) - rank(b) || (countOf[b.label] || 0) - (countOf[a.label] || 0));
  res.json(found.slice(0, limit).map(shape));
});

// Người dùng thêm môn chưa có. Trùng tên (không phân biệt dấu, hoa thường) thì trả về môn sẵn có.
app.post("/api/subjects", requireAuth, async (req, res) => {
  const name = (req.body.name || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) return res.status(400).json({ message: "Tên môn dài 2–80 ký tự" });
  if (rejectProfanity(res, name)) return;

  const me = await User.findById(req.userId).select("role teachingSubjects");
  let subject = await Subject.findOne({ search: normalizeText(name) });
  const existed = !!subject;

  if (!subject) {
    // Viết hoa chữ cái đầu cho đồng đều với danh sách có sẵn ("khoa học" → "Khoa học")
    subject = await Subject.create({
      name: name[0].toUpperCase() + name.slice(1),
      level: levelForNewSubject(me),
      createdBy: req.userId,
    });
  } else if (me?.role !== "giang_vien" && !(await canPostInSubject(me, subject.label))) {
    // Môn đã có nhưng thuộc cấp học khác, mà người dùng cấp này cũng cần → chuyển thành môn dùng chung
    subject.level = "both";
    await subject.save();
  }

  // Giảng viên thêm môn = nhận dạy môn đó luôn
  if (me?.role === "giang_vien" && !me.teachingSubjects.includes(subject.label)) {
    if (me.teachingSubjects.length >= 10) return res.status(400).json({ message: "Giảng viên dạy tối đa 10 môn" });
    me.teachingSubjects.push(subject.label);
    await me.save();
  }

  res.status(existed ? 200 : 201).json({ ...subject.toObject(), existed });
});

// ---------- Files (GridFS) ----------

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif"];
const uploads = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "uploads" });

// FE gửi thẳng nội dung file trong body (không multipart), tên file ở header X-File-Name
app.post(
  "/api/files",
  requireAuth,
  express.raw({ type: () => true, limit: MAX_FILE_SIZE }),
  async (req, res) => {
    const mimeType = (req.headers["content-type"] || "").split(";")[0];
    if (!ALLOWED_TYPES.includes(mimeType)) {
      return res.status(400).json({ message: "Chỉ hỗ trợ file PDF hoặc ảnh (JPG, PNG, WebP, GIF)" });
    }
    if (!req.body?.length) return res.status(400).json({ message: "File rỗng" });

    let name = "tai-lieu";
    try {
      name = decodeURIComponent(req.headers["x-file-name"] || name).slice(0, 200);
    } catch {
      // giữ tên mặc định nếu header không giải mã được
    }

    const stream = uploads().openUploadStream(name, {
      metadata: { uploaderId: new mongoose.Types.ObjectId(req.userId), mimeType },
    });
    stream.end(req.body);
    stream.on("error", () => res.status(500).json({ message: "Không lưu được file" }));
    stream.on("finish", () =>
      res.status(201).json({ fileId: stream.id, name, mimeType, size: req.body.length })
    );
  }
);

// Người xem file: token ở header (fetch) hoặc cookie gochoc_file_token (FE chép vào vì <img src> không gửi header)
function fileViewerId(req) {
  let token = req.headers.authorization?.split(" ")[1];
  if (!token) {
    const m = /(?:^|;\s*)gochoc_file_token=([^;]+)/.exec(req.headers.cookie || "");
    if (m) token = decodeURIComponent(m[1]);
  }
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET).userId;
  } catch {
    return null;
  }
}

// Được xem file khi: là người tải lên, hoặc xem được nơi chứa file — bài viết (đính kèm), bình luận (theo bài của nó),
// tin nhắn (người gửi / người nhận / thành viên nhóm). File chưa gắn vào đâu (vừa tải lên) chỉ người tải lên xem được.
async function canViewFile(viewerId, file) {
  if (viewerId && String(file.metadata?.uploaderId) === String(viewerId)) return true;
  const id = file._id;
  const posts = await Post.find({ "attachments.fileId": id }).select("authorId visibility moderation").lean();
  for (const p of posts) if (await canView(viewerId, p)) return true;
  const comments = await Comment.find({ "media.fileId": id }).select("postId").lean();
  for (const c of comments) if (await findVisiblePost(viewerId, c.postId)) return true;
  if (viewerId) {
    const me = new mongoose.Types.ObjectId(viewerId);
    const msgs = await Message.find({ "media.fileId": id }).select("senderId receiverId groupId").lean();
    for (const m of msgs) {
      if (String(m.senderId) === viewerId || String(m.receiverId) === viewerId) return true;
      if (m.groupId && (await ChatGroup.exists({ _id: m.groupId, memberIds: me }))) return true;
    }
    // Kiểm duyệt viên xem được file trong bài / bình luận (kể cả bài đã bị ẩn) — không áp dụng cho tin nhắn riêng
    if ((posts.length || comments.length) && (await User.exists({ _id: me, isModerator: true }))) return true;
  }
  return false;
}

// Chỉ trả file cho người có quyền xem nơi chứa nó; ?download=1 để tải về thay vì xem trực tiếp
app.get("/api/files/:id", async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).end();
  const id = new mongoose.Types.ObjectId(req.params.id);
  const file = await mongoose.connection.db.collection("uploads.files").findOne({ _id: id });
  // Không có quyền → 404 như file không tồn tại, để không lộ là file có thật
  if (!file || !(await canViewFile(fileViewerId(req), file))) return res.status(404).json({ message: "File không tồn tại hoặc đã bị xoá" });

  const disposition = req.query.download ? "attachment" : "inline";
  res.set({
    "Content-Type": file.metadata?.mimeType || "application/octet-stream",
    "Content-Length": file.length,
    "Content-Disposition": `${disposition}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    // private: proxy / CDN không được lưu rồi trả file riêng tư cho người khác; trình duyệt vẫn cache
    "Cache-Control": "private, max-age=86400",
    Vary: "Cookie, Authorization",
  });
  uploads().openDownloadStream(id).pipe(res);
});

// ---------- Library ----------

// Mỗi file đính kèm là một "tài liệu"; lọc theo môn, giảng viên, loại file, từ khoá
app.get("/api/library", optionalAuth, async (req, res) => {
  const { subject, lecturer, type, q } = req.query;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const PAGE_SIZE = 24;

  // Chỉ tính file là tài liệu; ảnh thường (kind = "photo") không vào Thư viện.
  // Tài liệu trong bài "chỉ bạn bè"/"chỉ mình tôi" chỉ hiện với người được xem bài đó.
  const postMatch = {
    attachments: { $elemMatch: { kind: { $ne: "photo" } } },
    $and: [await visibleFilter(req.userId)],
  };
  if (subject) postMatch.subject = subject;
  if (lecturer) postMatch.lecturer = new RegExp(`^${escapeRegex(lecturer)}$`, "i");

  const fileMatch = {};
  if (type === "pdf") fileMatch["attachments.mimeType"] = "application/pdf";
  if (type === "image") fileMatch["attachments.mimeType"] = { $regex: "^image/" };
  if (q?.trim()) {
    const re = new RegExp(escapeRegex(q.trim()), "i");
    fileMatch.$or = [{ "attachments.name": re }, { content: re }, { lecturer: re }];
  }

  const [result] = await Post.aggregate([
    { $match: postMatch },
    { $unwind: "$attachments" },
    { $match: { "attachments.kind": { $ne: "photo" } } },
    { $match: fileMatch },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        total: [{ $count: "n" }],
        items: [
          { $skip: (page - 1) * PAGE_SIZE },
          { $limit: PAGE_SIZE },
          { $lookup: { from: "users", localField: "authorId", foreignField: "_id", as: "author" } },
          { $addFields: { author: { $arrayElemAt: ["$author", 0] } } },
          {
            $project: {
              _id: "$attachments.fileId",
              name: "$attachments.name",
              mimeType: "$attachments.mimeType",
              size: "$attachments.size",
              postId: "$_id",
              subject: 1,
              lecturer: 1,
              createdAt: 1,
              // Chỉ lấy trường công khai, không để lộ email/passwordHash
              author: { _id: 1, name: 1, handle: 1, avatarUrl: 1, avatarColor: 1, role: 1 },
            },
          },
        ],
      },
    },
  ]);

  const total = result.total[0]?.n || 0;
  res.json({ items: result.items, total, page, hasMore: page * PAGE_SIZE < total });
});

// Danh sách giá trị để đổ vào các ô lọc, kèm số tài liệu mỗi giá trị
app.get("/api/library/facets", optionalAuth, async (req, res) => {
  const countBy = (field) => [
    { $match: { [field]: { $nin: ["", null] } } },
    { $group: { _id: `$${field}`, count: { $sum: { $size: { $filter: { input: "$attachments", cond: { $ne: ["$$this.kind", "photo"] } } } } } } },
    { $sort: { count: -1, _id: 1 } },
  ];
  const [facets] = await Post.aggregate([
    { $match: { attachments: { $elemMatch: { kind: { $ne: "photo" } } }, $and: [await visibleFilter(req.userId)] } },
    { $facet: { subjects: countBy("subject"), lecturers: countBy("lecturer") } },
  ]);
  const shape = (rows) => rows.map((r) => ({ value: r._id, count: r.count }));
  res.json({
    subjects: shape(facets.subjects),
    lecturers: shape(facets.lecturers),
  });
});

app.post("/api/posts/:id/like", requireAuth, async (req, res) => {
  const userId = req.userId;
  const postId = req.params.id;
  if (!(await findVisiblePost(userId, postId))) return res.status(404).json({ message: NOT_FOUND_POST });
  const existing = await Like.findOne({ postId, userId });
  if (existing) {
    await existing.deleteOne();
    await Post.findByIdAndUpdate(postId, { $inc: { likeCount: -1 } });
    return res.json({ liked: false });
  }
  await Like.create({ postId, userId });
  const post = await Post.findByIdAndUpdate(postId, { $inc: { likeCount: 1 } });
  if (post) {
    await notify({ userId: post.authorId, actorId: userId, postId, type: "like", text: "đã thích bài viết của bạn" });
  }
  res.json({ liked: true });
});

// ---------- Comments ----------

app.get("/api/posts/:id/comments", optionalAuth, async (req, res) => {
  const post = await findVisiblePost(req.userId, req.params.id);
  if (!post) return res.status(404).json({ message: NOT_FOUND_POST });
  // Bình luận bị ẩn / gỡ do vi phạm chỉ người viết còn thấy
  const hiddenFilter = { "moderation.status": { $nin: HIDDEN_STATUSES } };
  const comments = await Comment.find({ postId: req.params.id, ...(req.userId ? { $or: [hiddenFilter, { authorId: req.userId }] } : hiddenFilter) })
    .populate("authorId", "name handle avatarColor avatarUrl role")
    .populate("replyToUserId", "name handle")
    .sort({ createdAt: 1 })
    .lean();
  // Bài câu hỏi: câu trả lời điểm bình chọn cao lên trước (câu được chấp nhận FE tự ghim lên đầu)
  if (post.type === "question") {
    comments.sort(byScore);
    const reps = await repByAuthor(post.subject, comments.map((c) => c.authorId?._id).filter(Boolean));
    comments.forEach((c) => (c.authorRep = reps.get(String(c.authorId?._id))?.points || 0));
  }
  res.json(await attachMyVotes(comments, req.userId));
});

app.post("/api/posts/:id/comments", requireAuth, async (req, res) => {
  const content = (req.body.content || "").trim();
  const { media, error } = await parseMedia(req.userId, req.body.media);
  if (error) return res.status(400).json({ message: error });
  if (!content && !media) return res.status(400).json({ message: "Bình luận không được để trống" });
  if (content.length > 1000) return res.status(400).json({ message: "Bình luận tối đa 1000 ký tự" });
  if (rejectProfanity(res, content)) return;

  if (!(await findVisiblePost(req.userId, req.params.id))) return res.status(404).json({ message: NOT_FOUND_POST });

  // Phản hồi: parentId là bình luận đang trả lời. Trả lời một phản hồi → gắn vào bình luận gốc, nhắc người viết phản hồi đó
  let parent = null;
  let replyToUserId = null;
  if (req.body.parentId) {
    const target = mongoose.isValidObjectId(req.body.parentId) && (await Comment.findOne({ _id: req.body.parentId, postId: req.params.id }));
    if (!target || HIDDEN_STATUSES.includes(target.moderation?.status)) return res.status(404).json({ message: "Bình luận bạn trả lời không còn nữa" });
    parent = target.parentId ? await Comment.findById(target.parentId) : target;
    if (!parent) return res.status(404).json({ message: "Bình luận bạn trả lời không còn nữa" });
    replyToUserId = target.authorId;
  }

  const post = await Post.findByIdAndUpdate(req.params.id, { $inc: { commentCount: 1 } });
  if (!post) return res.status(404).json({ message: "Không tìm thấy bài viết" });

  const comment = await Comment.create({ postId: post._id, authorId: req.userId, content, media, parentId: parent?._id || null, replyToUserId });
  const preview = content ? (content.length > 60 ? `${content.slice(0, 60)}…` : content) : mediaLabel(media);
  const base = { actorId: req.userId, postId: post._id, commentId: comment._id, type: "comment" };
  if (parent) {
    // Báo người được trả lời; người viết bình luận gốc (nếu khác) và chủ bài cũng biết có phản hồi mới
    const told = new Set([String(req.userId)]);
    const tell = async (userId, text) => {
      if (!userId || told.has(String(userId))) return;
      told.add(String(userId));
      await notify({ ...base, userId, text });
    };
    await tell(replyToUserId, `đã trả lời bình luận của bạn: "${preview}"`);
    await tell(parent.authorId, `đã phản hồi trong bình luận của bạn: "${preview}"`);
    await tell(post.authorId, `đã phản hồi một bình luận trong bài của bạn: "${preview}"`);
  } else {
    const verb = post.type === "question" ? "đã trả lời câu hỏi của bạn" : "đã bình luận";
    await notify({ ...base, userId: post.authorId, text: `${verb}: "${preview}"` });
  }

  await comment.populate([
    { path: "authorId", select: "name handle avatarColor avatarUrl role" },
    { path: "replyToUserId", select: "name handle" },
  ]);
  res.status(201).json(comment);
});

// Sửa bình luận — chỉ người viết bình luận
app.put("/api/comments/:id", requireAuth, async (req, res) => {
  const content = (req.body.content || "").trim();
  if (content.length > 1000) return res.status(400).json({ message: "Bình luận tối đa 1000 ký tự" });
  if (rejectProfanity(res, content)) return;

  const comment = await Comment.findById(req.params.id);
  if (!comment) return res.status(404).json({ message: "Không tìm thấy bình luận" });
  if (comment.authorId.toString() !== req.userId) {
    return res.status(403).json({ message: "Bạn không có quyền sửa bình luận này" });
  }
  if (!content && !comment.media) return res.status(400).json({ message: "Bình luận không được để trống" });

  comment.content = content;
  comment.edited = true;
  await comment.save();
  await comment.populate([
    { path: "authorId", select: "name handle avatarColor avatarUrl role" },
    { path: "replyToUserId", select: "name handle" },
  ]);
  res.json(comment);
});

// Thả cảm xúc vào bình luận (ai xem được bài viết thì thả được)
app.post("/api/comments/:id/react", requireAuth, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Không tìm thấy bình luận" });
  const comment = await Comment.findById(req.params.id);
  if (!comment || !(await findVisiblePost(req.userId, comment.postId))) {
    return res.status(404).json({ message: "Không tìm thấy bình luận" });
  }
  if (!applyReaction(comment, req.userId, req.body.emoji)) return res.status(400).json({ message: "Cảm xúc không hợp lệ" });
  await comment.save();
  res.json({ reactions: comment.reactions });
});

// Xóa bình luận — người viết bình luận hoặc chủ bài viết mới được xóa
app.delete("/api/comments/:id", requireAuth, async (req, res) => {
  const comment = await Comment.findById(req.params.id);
  if (!comment) return res.status(404).json({ message: "Không tìm thấy bình luận" });
  const post = await Post.findById(comment.postId);
  const canDelete =
    comment.authorId.toString() === req.userId || (post && post.authorId.toString() === req.userId);
  if (!canDelete) return res.status(403).json({ message: "Bạn không có quyền xóa bình luận này" });

  // Xoá bình luận gốc thì xoá luôn các phản hồi của nó
  const replies = comment.parentId ? [] : await Comment.find({ parentId: comment._id }).select("media");
  await Promise.all([
    comment.deleteOne(),
    CommentVote.deleteMany({ commentId: comment._id }),
    replies.length && Comment.deleteMany({ _id: { $in: replies.map((r) => r._id) } }),
  ]);
  if (post?.type === "question") await refreshReputation([{ userId: comment.authorId, subject: post.subject }]);
  for (const c of [comment, ...replies]) if (c.media?.fileId) uploads().delete(c.media.fileId).catch(() => {});
  if (post) {
    // Xoá đúng câu trả lời hay nhất thì câu hỏi quay về trạng thái chưa giải quyết
    const update = { $inc: { commentCount: -(1 + replies.length) } };
    if (post.acceptedCommentId?.equals(comment._id)) update.$set = { acceptedCommentId: null };
    await Post.updateOne({ _id: post._id }, update);
  }
  res.json({ success: true, deleted: 1 + replies.length });
});

// ---------- Users ----------

const USER_CARD = "name handle avatarColor avatarUrl bio role";

// Trạng thái bạn bè giữa mình và từng người trong danh sách:
// "friends" | "outgoing" (mình đã gửi lời mời) | "incoming" (họ gửi cho mình) | "none"
async function friendStatuses(meId, userIds) {
  const links = await Friendship.find({
    $or: [
      { requesterId: meId, recipientId: { $in: userIds } },
      { recipientId: meId, requesterId: { $in: userIds } },
    ],
  });
  const map = {};
  for (const f of links) {
    const iAmRequester = f.requesterId.toString() === meId;
    const other = (iAmRequester ? f.recipientId : f.requesterId).toString();
    map[other] = f.status === "accepted" ? "friends" : iAmRequester ? "outgoing" : "incoming";
  }
  return map;
}

async function withFriendStatus(meId, users) {
  const map = await friendStatuses(meId, users.map((u) => u._id));
  return users.map((u) => ({ ...u.toObject(), friendStatus: map[u._id.toString()] || "none" }));
}

// Tìm người dùng thật. Gõ "@abc" → chỉ tìm theo username bắt đầu bằng "abc";
// gõ "abc" → tìm trong cả tên hiển thị lẫn username. Username khớp đúng được xếp lên đầu.
app.get("/api/users/search", requireAuth, async (req, res) => {
  const raw = (req.query.q || "").trim();
  const byHandleOnly = raw.startsWith("@");
  const q = raw.replace(/^@/, "");
  if (!q) return res.json([]);

  const contains = new RegExp(escapeRegex(q), "i");
  const filter = byHandleOnly
    ? { handle: new RegExp(`^${escapeRegex(q)}`, "i") }
    : { $or: [{ name: contains }, { handle: contains }] };

  const users = await User.find({ ...filter, _id: { $ne: req.userId } }).select(USER_CARD).limit(20);
  const lower = q.toLowerCase();
  const rank = (u) => {
    const h = u.handle.toLowerCase();
    if (h === lower) return 0;
    if (h.startsWith(lower)) return 1;
    if (u.name.toLowerCase().startsWith(lower)) return 2;
    return 3;
  };
  users.sort((a, b) => rank(a) - rank(b));
  res.json(await withFriendStatus(req.userId, users.slice(0, 10)));
});

app.get("/api/users/handle/:handle", async (req, res) => {
  const user = await User.findOne(handleQuery(normalizeHandle(req.params.handle))).select(USER_CARD);
  if (!user) return res.status(404).json({ message: "Người dùng này chưa có tài khoản Góc Học" });
  res.json(user);
});

app.get("/api/users/:id", async (req, res) => {
  const user = await User.findById(req.params.id).select(USER_CARD).catch(() => null);
  if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });
  res.json(user);
});

// Trang cá nhân của người khác: thông tin + số liệu + trạng thái bạn bè với mình
app.get("/api/users/:id/profile", requireAuth, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Không tìm thấy người dùng" });
  const user = await User.findById(req.params.id).select(`${USER_CARD} coverUrl teachingSubjects school`);
  if (!user) return res.status(404).json({ message: "Không tìm thấy người dùng" });

  const [postCount, friendCount, statuses] = await Promise.all([
    visibleFilter(req.userId).then((v) => Post.countDocuments({ $and: [{ authorId: user._id }, v] })),
    Friendship.countDocuments({ status: "accepted", $or: [{ requesterId: user._id }, { recipientId: user._id }] }),
    friendStatuses(req.userId, [user._id]),
  ]);
  res.json({
    ...user.toObject(),
    postCount,
    friendCount,
    friendStatus: user._id.toString() === req.userId ? "self" : statuses[user._id.toString()] || "none",
  });
});

// ---------- Friends ----------

function pairFilter(a, b) {
  return {
    $or: [
      { requesterId: a, recipientId: b },
      { requesterId: b, recipientId: a },
    ],
  };
}

app.get("/api/friends", requireAuth, async (req, res) => {
  const links = await Friendship.find({
    status: "accepted",
    $or: [{ requesterId: req.userId }, { recipientId: req.userId }],
  })
    .populate("requesterId recipientId", USER_CARD)
    .sort({ updatedAt: -1 });
  res.json(
    links
      .map((f) => (f.requesterId?._id.toString() === req.userId ? f.recipientId : f.requesterId))
      .filter(Boolean) // bỏ qua tài khoản đã bị xoá
      .map((u) => ({ ...u.toObject(), friendStatus: "friends" }))
  );
});

// Lời mời mình đã gửi, đang chờ người kia chấp nhận
app.get("/api/friends/sent", requireAuth, async (req, res) => {
  const links = await Friendship.find({ requesterId: req.userId, status: "pending" })
    .populate("recipientId", USER_CARD)
    .sort({ createdAt: -1 });
  res.json(links.filter((f) => f.recipientId).map((f) => ({ ...f.recipientId.toObject(), friendStatus: "outgoing" })));
});

// Lời mời kết bạn người khác gửi cho mình
app.get("/api/friends/requests", requireAuth, async (req, res) => {
  const links = await Friendship.find({ recipientId: req.userId, status: "pending" })
    .populate("requesterId", USER_CARD)
    .sort({ createdAt: -1 });
  res.json(links.filter((f) => f.requesterId).map((f) => ({ ...f.requesterId.toObject(), friendStatus: "incoming" })));
});

// Gợi ý kết bạn có xếp hạng. Mỗi người được cộng điểm theo:
//   bạn chung (×3), đã tương tác với bài của mình hoặc mình với bài của họ (×2), cùng môn học (×1)
// Thiếu người có điểm thì lấp bằng thành viên mới. ?skip=id1,id2 để bỏ qua người đã ẩn ở FE.
app.get("/api/friends/suggestions", requireAuth, async (req, res) => {
  const LIMIT = 5;
  const me = new mongoose.Types.ObjectId(req.userId);
  const skip = (req.query.skip || "").split(",").filter(mongoose.isValidObjectId);

  const links = await Friendship.find({ $or: [{ requesterId: me }, { recipientId: me }] });
  const other = (f) => (f.requesterId.equals(me) ? f.recipientId : f.requesterId);
  const myFriends = links.filter((f) => f.status === "accepted").map(other);
  const excluded = new Set([me, ...links.map(other)].map(String).concat(skip));

  const scores = {}; // id → { score, mutual, subjects:Set, interacted }
  const bump = (id, key, points, extra) => {
    id = String(id);
    if (excluded.has(id)) return;
    const s = (scores[id] ||= { score: 0, mutual: 0, subjects: new Set(), interacted: false });
    s.score += points;
    if (key === "mutual") s.mutual++;
    if (key === "subject") s.subjects.add(extra);
    if (key === "interacted") s.interacted = true;
  };

  const myPosts = await Post.find({ authorId: me }).select("_id subject");
  const myPostIds = myPosts.map((p) => p._id);
  const mySubjects = [...new Set(myPosts.map((p) => p.subject))];

  const [friendsOfFriends, commenters, likers, myCommentPostIds, sameSubject] = await Promise.all([
    myFriends.length
      ? Friendship.find({
          status: "accepted",
          $or: [{ requesterId: { $in: myFriends } }, { recipientId: { $in: myFriends } }],
        })
      : [],
    Comment.distinct("authorId", { postId: { $in: myPostIds } }),
    Like.distinct("userId", { postId: { $in: myPostIds } }),
    Comment.distinct("postId", { authorId: me }),
    mySubjects.length
      ? Post.aggregate([
          { $match: { subject: { $in: mySubjects }, authorId: { $ne: me } } },
          { $group: { _id: { author: "$authorId", subject: "$subject" } } },
        ])
      : [],
  ]);

  const friendSet = new Set(myFriends.map(String));
  for (const f of friendsOfFriends) {
    // Cạnh bạn–của–bạn: đầu nào không phải bạn mình thì đó là ứng viên
    const [a, b] = [String(f.requesterId), String(f.recipientId)];
    if (friendSet.has(a) && !friendSet.has(b)) bump(b, "mutual", 3);
    if (friendSet.has(b) && !friendSet.has(a)) bump(a, "mutual", 3);
  }
  const theirAuthors = await Post.distinct("authorId", { _id: { $in: myCommentPostIds } });
  for (const id of new Set([...commenters, ...likers, ...theirAuthors].map(String))) bump(id, "interacted", 2);
  for (const row of sameSubject) bump(row._id.author, "subject", 1, row._id.subject);

  const ranked = Object.entries(scores)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, LIMIT);

  const fields = "name handle avatarColor avatarUrl bio createdAt";
  let users = await User.find({ _id: { $in: ranked.map(([id]) => id) } }).select(fields);
  const byId = Object.fromEntries(users.map((u) => [String(u._id), u]));
  users = ranked.map(([id]) => byId[id]).filter(Boolean);

  if (users.length < LIMIT) {
    const taken = [...excluded, ...users.map((u) => String(u._id))];
    const newcomers = await User.find({ _id: { $nin: taken } })
      .select(fields)
      .sort({ createdAt: -1 })
      .limit(LIMIT - users.length);
    users.push(...newcomers);
  }

  // { key, vars }: câu tiếng Việt có chỗ trống, FE dịch theo ngôn ngữ đang chọn
  const reasonOf = (s) => {
    if (!s) return { key: "Thành viên mới" };
    if (s.mutual) return { key: "{n} bạn chung", vars: { n: s.mutual } };
    if (s.interacted) return { key: "Đã tương tác với bạn" };
    return { key: "Cũng học {subjects}", vars: { subjects: [...s.subjects].slice(0, 2).join(", ") } };
  };
  const fillReason = ({ key, vars = {} }) => key.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);

  res.json(
    users.map((u) => {
      const r = reasonOf(scores[String(u._id)]);
      return { ...u.toObject(), friendStatus: "none", reason: fillReason(r), reasonKey: r.key, reasonVars: r.vars };
    })
  );
});

// Gửi lời mời. Nếu người kia đã gửi lời mời cho mình trước thì coi như chấp nhận luôn.
app.post("/api/friends/:userId", requireAuth, async (req, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId) || userId === req.userId) {
    return res.status(400).json({ message: "Người dùng không hợp lệ" });
  }
  if (!(await User.exists({ _id: userId }))) return res.status(404).json({ message: "Không tìm thấy người dùng" });

  const existing = await Friendship.findOne(pairFilter(req.userId, userId));
  if (existing?.status === "accepted") return res.json({ friendStatus: "friends" });
  if (existing && existing.requesterId.toString() === req.userId) return res.json({ friendStatus: "outgoing" });

  if (existing) {
    existing.status = "accepted";
    await existing.save();
    await notify({ userId, actorId: req.userId, type: "friend_accept", text: "đã chấp nhận lời mời kết bạn" });
    return res.json({ friendStatus: "friends" });
  }

  await Friendship.create({ requesterId: req.userId, recipientId: userId });
  await notify({ userId, actorId: req.userId, type: "friend_request", text: "đã gửi cho bạn lời mời kết bạn" });
  res.status(201).json({ friendStatus: "outgoing" });
});

app.post("/api/friends/:userId/accept", requireAuth, async (req, res) => {
  const link = await Friendship.findOne({ requesterId: req.params.userId, recipientId: req.userId, status: "pending" });
  if (!link) return res.status(404).json({ message: "Lời mời không còn tồn tại" });
  link.status = "accepted";
  await link.save();
  await notify({ userId: req.params.userId, actorId: req.userId, type: "friend_accept", text: "đã chấp nhận lời mời kết bạn" });
  res.json({ friendStatus: "friends" });
});

// Dùng chung cho: huỷ lời mời đã gửi, từ chối lời mời, huỷ kết bạn
app.delete("/api/friends/:userId", requireAuth, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.userId)) return res.status(400).json({ message: "Người dùng không hợp lệ" });
  await Friendship.deleteOne(pairFilter(req.userId, req.params.userId));
  res.json({ friendStatus: "none" });
});

// ---------- Follow ----------

app.post("/api/users/:id/follow", requireAuth, async (req, res) => {
  const followerId = req.userId;
  const followingId = req.params.id;
  const existing = await Follow.findOne({ followerId, followingId });
  if (existing) {
    await existing.deleteOne();
    return res.json({ following: false });
  }
  await Follow.create({ followerId, followingId });
  await notify({ userId: followingId, actorId: followerId, type: "follow", text: "bắt đầu theo dõi bạn" });
  res.json({ following: true });
});

app.get("/api/users/:id/followers", async (req, res) => {
  const follows = await Follow.find({ followingId: req.params.id }).populate("followerId", "name handle avatarColor avatarUrl role");
  res.json(follows.map((f) => f.followerId));
});

app.get("/api/users/:id/following", async (req, res) => {
  const follows = await Follow.find({ followerId: req.params.id }).populate("followingId", "name handle avatarColor avatarUrl role");
  res.json(follows.map((f) => f.followingId));
});

// ---------- Messages ----------

const USER_PUBLIC = "name handle avatarColor avatarUrl role";

// Danh sách hội thoại: tin nhắn mới nhất + số tin chưa đọc với từng người, kèm tuỳ chọn riêng (tắt thông báo, lưu trữ…)
async function listConversations(userId) {
  const me = new mongoose.Types.ObjectId(userId);
  const rows = await Message.aggregate([
    { $match: { groupId: null, $or: [{ senderId: me }, { receiverId: me }] } },
    { $sort: { createdAt: -1 } },
    { $addFields: { partnerId: { $cond: [{ $eq: ["$senderId", me] }, "$receiverId", "$senderId"] } } },
    {
      $group: {
        _id: "$partnerId",
        lastMessage: { $first: "$content" },
        lastMedia: { $first: "$media.kind" },
        lastSenderId: { $first: "$senderId" },
        lastAt: { $first: "$createdAt" },
        unread: {
          $sum: { $cond: [{ $and: [{ $eq: ["$receiverId", me] }, { $ne: ["$isRead", true] }] }, 1, 0] },
        },
      },
    },
    { $sort: { lastAt: -1 } },
    { $limit: 50 },
  ]);

  const users = await User.find({ _id: { $in: rows.map((r) => r._id) } }).select(USER_PUBLIC);
  const byId = Object.fromEntries(users.map((u) => [u._id.toString(), u]));
  const direct = rows
    .filter((r) => byId[r._id.toString()])
    .map((r) => ({
      user: byId[r._id.toString()],
      lastMessage: r.lastMessage || mediaLabel(r.lastMedia && { kind: r.lastMedia }),
      lastFromMe: r.lastSenderId.toString() === userId,
      lastAt: r.lastAt,
      unread: r.unread,
    }));
  // Gộp hội thoại riêng và nhóm, mới nhất lên đầu
  const groups = await groupConversations(userId);
  const all = [...direct, ...groups].sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
  return applyPrefs(all, await prefsOf(userId));
}

app.get("/api/conversations", requireAuth, async (req, res) => {
  res.json(await listConversations(req.userId));
});

// Badge trên menu: tổng tin chưa đọc, không tính đoạn chat đã tắt thông báo
app.get("/api/conversations/unread-count", requireAuth, async (req, res) => {
  res.json({ count: unreadBadgeCount(await listConversations(req.userId)) });
});

registerChatPrefRoutes(app, { requireAuth, friendIdsOf });

// Tin nhắn với một người. ?after=<ISO> chỉ lấy tin mới (dùng khi polling),
// ?before=<ISO> lấy trang cũ hơn. Đồng thời đánh dấu tin của họ gửi mình là đã đọc.
app.get("/api/messages/:otherUserId", requireAuth, async (req, res) => {
  const { otherUserId } = req.params;
  if (!mongoose.isValidObjectId(otherUserId)) return res.status(400).json({ message: "Người nhận không hợp lệ" });

  const filter = {
    $or: [
      { senderId: req.userId, receiverId: otherUserId },
      { senderId: otherUserId, receiverId: req.userId },
    ],
  };
  const limit = 30;
  let messages;
  let hasMore = false;
  // Đã "xoá đoạn chat" → chỉ thấy tin sau lúc xoá
  const cleared = await clearedAtOf(req.userId, "user", otherUserId);
  if (cleared) filter.createdAt = { $gt: cleared };

  if (req.query.after) {
    const after = new Date(req.query.after);
    messages = await Message.find({ ...filter, createdAt: { $gt: cleared && cleared > after ? cleared : after } }).sort({ createdAt: 1 });
  } else {
    if (req.query.before) filter.createdAt = { ...filter.createdAt, $lt: new Date(req.query.before) };
    messages = await Message.find(filter).sort({ createdAt: -1 }).limit(limit + 1);
    hasMore = messages.length > limit;
    messages = messages.slice(0, limit).reverse();
  }

  await Message.updateMany(
    { senderId: otherUserId, receiverId: req.userId, isRead: { $ne: true } },
    { isRead: true }
  );
  await clearMarkedUnread(req.userId, "user", otherUserId);
  // ?reactedAfter=<ISO>: tin (cũ) vừa được thả / gỡ cảm xúc từ lần poll trước
  const reacted = req.query.reactedAfter
    ? await Message.find({ $or: filter.$or, reactedAt: { $gt: new Date(req.query.reactedAfter) } }).select("reactions")
    : [];
  res.json({ messages, hasMore, reacted, now: new Date() });
});

app.post("/api/messages", requireAuth, async (req, res) => {
  const { receiverId } = req.body;
  const content = maskProfanity((req.body.content || "").trim());
  const { media, error } = await parseMedia(req.userId, req.body.media);
  if (error) return res.status(400).json({ message: error });
  if (!content && !media) return res.status(400).json({ message: "Tin nhắn không được để trống" });
  if (content.length > 2000) return res.status(400).json({ message: "Tin nhắn tối đa 2000 ký tự" });
  if (!mongoose.isValidObjectId(receiverId) || receiverId === req.userId) {
    return res.status(400).json({ message: "Người nhận không hợp lệ" });
  }
  if (!(await User.exists({ _id: receiverId }))) {
    return res.status(404).json({ message: "Không tìm thấy người nhận" });
  }
  const message = await Message.create({ senderId: req.userId, receiverId, content, media });
  res.status(201).json(message);
});

// Thả cảm xúc vào tin nhắn: tin riêng thì người gửi / người nhận, tin nhóm thì thành viên nhóm
app.post("/api/messages/:id/react", requireAuth, async (req, res) => {
  const message = mongoose.isValidObjectId(req.params.id) && (await Message.findById(req.params.id));
  let allowed = false;
  if (message && !message.system) {
    allowed = message.groupId
      ? await ChatGroup.exists({ _id: message.groupId, memberIds: req.userId })
      : [String(message.senderId), String(message.receiverId)].includes(req.userId);
  }
  if (!allowed) return res.status(404).json({ message: "Không tìm thấy tin nhắn" });
  if (!applyReaction(message, req.userId, req.body.emoji)) return res.status(400).json({ message: "Cảm xúc không hợp lệ" });
  message.reactedAt = new Date();
  await message.save();
  res.json({ reactions: message.reactions });
});

// ---------- Notifications ----------

// Tạo thông báo — bỏ qua khi tự tương tác với chính mình
async function notify({ userId, actorId, postId, commentId, liveId, type, text }) {
  if (!userId || userId.toString() === actorId.toString()) return;
  await Notification.create({ userId, actorId, postId, commentId, liveId, type, text });
}

// Chỉ người dùng đang đăng nhập mới xem/đánh dấu được thông báo của chính mình
app.get("/api/notifications", requireAuth, async (req, res) => {
  const me = await User.findById(req.userId).select("mutedNotifications");
  const notifs = await Notification.find({ userId: req.userId, type: { $nin: me?.mutedNotifications || [] } })
    .populate("actorId", "name handle avatarColor avatarUrl role")
    .sort({ createdAt: -1 })
    .limit(50);
  res.json(notifs);
});

app.post("/api/notifications/read-all", requireAuth, async (req, res) => {
  await Notification.updateMany({ userId: req.userId, isRead: false }, { isRead: true });
  res.json({ success: true });
});

app.post("/api/notifications/:id/read", requireAuth, async (req, res) => {
  await Notification.updateOne({ _id: req.params.id, userId: req.userId }, { isRead: true });
  res.json({ success: true });
});

// ---------- Livestream ----------

registerLiveRoutes(app, { requireAuth, optionalAuth, canView, visibleFilter, friendIdsOf, notify });
registerFocusRoutes(app, { requireAuth, friendIdsOf });
registerPresenceRoutes(app, { requireAuth, friendIdsOf });

// ---------- Giao diện (bản build của FE) ----------
// Khi deploy, FE được build vào FE/dist và BE phục vụ luôn: một địa chỉ cho cả web lẫn API.
// Lúc dev chưa build thì bỏ qua (FE chạy riêng bằng vite).
const FE_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "../FE/dist");
if (fs.existsSync(path.join(FE_DIST, "index.html"))) {
  app.use(express.static(FE_DIST, { index: false, maxAge: "7d" }));
  // Mọi đường dẫn không phải /api → index.html (ứng dụng một trang)
  app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(FE_DIST, "index.html")));
  console.log("Phục vụ giao diện từ FE/dist");
}

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server chạy tại http://localhost:${PORT}`));
