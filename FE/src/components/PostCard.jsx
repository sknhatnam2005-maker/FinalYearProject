import React, { useState, useEffect } from "react";
import { translate, useT } from "../i18n";
import { Heart, MessageSquare, Share2, MoreHorizontal, Pencil, Trash2, Check, X, Link2, Send, HelpCircle, CheckCircle2, Flag, Layers, Sparkles, Lightbulb, AlignLeft } from "lucide-react";
import { C, alpha } from "../constants";
import { subjectColor } from "../data";
import { api, timeAgo } from "../api";
import Avatar from "./Avatar";
import SubjectTag from "./SubjectTag";
import { SaveButton, MyNote } from "./Saved";
import { RichText } from "./Markup";
import { PollView } from "./Poll";
import CommentSection from "./CommentSection";
import Attachments from "./Attachments";
import { VisibilityIcon, VisibilityOptions } from "./VisibilityPicker";
import RoleBadge from "./RoleBadge";
import { ReportDialog, ModerationNotice } from "./ReportDialog";
import MakeCardDialog from "./MakeCardDialog";
import { PostQuizzes } from "./QuizPage";
import { AskAIMenu, postContext } from "./Assistant";
import { goToPerson } from "../nav";

export function postLink(postId) {
  return `${window.location.origin}${window.location.pathname}?post=${postId}`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Trình duyệt không cho dùng Clipboard API (vd. không phải HTTPS) thì dùng cách cũ
    const el = document.createElement("textarea");
    el.value = text;
    document.body.appendChild(el);
    el.select();
    document.execCommand("copy");
    el.remove();
  }
}

export default function PostCard({ post, currentUser, onToggleLike, onOpenTopic, onUpdatePost, onDeletePost, onOpenAuthor, onAcceptedChange, defaultShowComments = false, highlightCommentId = null, hideNote = false }) {
  const tr = useT();
  const s = { color: subjectColor(post.subject) };
  const author = post.authorId || {};
  const isOwner = currentUser && (author._id === currentUser.id || author.id === currentUser.id);
  const canOpenAuthor = !!author._id;
  const isQuestion = post.type === "question";
  const [acceptedId, setAcceptedId] = useState(post.acceptedCommentId || null);

  const acceptAnswer = async (commentId) => {
    const { acceptedCommentId } = await api.acceptAnswer(post._id, commentId);
    setAcceptedId(acceptedCommentId);
    onAcceptedChange?.(post._id, acceptedCommentId);
  };
  const openAuthor = () => canOpenAuthor && (isOwner || !onOpenAuthor ? goToPerson : onOpenAuthor)(author);

  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [makingCard, setMakingCard] = useState(false);
  const [visibility, setVisibility] = useState(post.visibility || "public");

  const changeVisibility = async (next) => {
    setMenuOpen(false);
    if (next === visibility) return;
    const prev = visibility;
    setVisibility(next);
    try {
      await api.updatePost(post._id, { visibility: next });
    } catch (err) {
      setVisibility(prev);
      alert(err.message);
    }
  };
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(post.content);
  const [saving, setSaving] = useState(false);
  const [showComments, setShowComments] = useState(defaultShowComments);
  const [commentCount, setCommentCount] = useState(post.commentCount ?? 0);
  useEffect(() => setCommentCount(post.commentCount ?? 0), [post.commentCount]); // bảng tin tải lại → lấy số mới
  const [shareOpen, setShareOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyLink = async () => {
    await copyText(postLink(post._id));
    setShareOpen(false);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const nativeShare = async () => {
    setShareOpen(false);
    try {
      await navigator.share({
        title: tr("Bài viết của {name}", { name: author.name || translate("Góc Học") }),
        text: post.content.slice(0, 100),
        url: postLink(post._id),
      });
    } catch {
      // Người dùng huỷ chia sẻ
    }
  };

  const startEdit = () => {
    setDraft(post.content);
    setEditing(true);
    setMenuOpen(false);
  };

  const cancelEdit = () => {
    setEditing(false);
    setDraft(post.content);
  };

  const saveEdit = async () => {
    if (!draft.trim()) return;
    setSaving(true);
    try {
      await onUpdatePost(post._id, draft.trim());
      setEditing(false);
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    setMenuOpen(false);
    if (confirm(tr("Bạn có chắc muốn xóa bài viết này không?"))) {
      onDeletePost(post._id);
    }
  };

  return (
    <article
      className="relative rounded-2xl mb-4"
      style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 1px 0 rgba(28,37,65,0.03)" }}
    >
      {/* Lớp trang trí được bo theo góc thẻ; thẻ ngoài không overflow-hidden để menu "..." không bị cắt */}
      <div className="absolute inset-0 rounded-2xl overflow-hidden pointer-events-none">
        <div className="absolute left-0 top-0 bottom-0 w-1.5" style={{ background: s.color }} />
        <div
          className="absolute left-0 right-0 top-0 h-2"
          style={{
            backgroundImage: `repeating-linear-gradient(90deg, ${C.line} 0 6px, transparent 6px 12px)`,
            backgroundSize: "12px 1px",
            backgroundRepeat: "repeat-x",
            opacity: 0.7,
          }}
        />
      </div>
      <div className="relative px-5 pt-5 pb-4">
        <div className="flex items-start gap-3">
          <button onClick={openAuthor} className="shrink-0" disabled={!canOpenAuthor}>
            <Avatar label={author.name || "?"} color={author.avatarColor || s.color} src={author.avatarUrl} />
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                onClick={openAuthor}
                disabled={!canOpenAuthor}
                style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 600 }}
                className={`text-[15px] ${canOpenAuthor ? "hover:underline" : "cursor-default"}`}
              >
                {author.name || tr("Người dùng")}
              </button>
              <RoleBadge role={author.role} />
              <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: C.mute }} className="text-xs">
                @{author.handle || "..."} · {timeAgo(post.createdAt)} · <VisibilityIcon value={visibility} />
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <button onClick={() => onOpenTopic(post.subject)}>
                <SubjectTag name={post.subject} />
              </button>
              {post.subjectMismatch && (
                <span
                  className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                  title={tr("Hệ thống thấy nội dung có vẻ không khớp môn này, người đăng vẫn chọn giữ nguyên")}
                  style={{ background: `${alpha(C.mustard, "24")}`, color: C.mustardDeep, fontFamily: "'Inter', sans-serif" }}
                >
                  ⚠ {tr("Có thể sai môn")}
                </span>
              )}
              {isQuestion && (
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                  style={
                    acceptedId
                      ? { background: `${alpha(C.green, "1f")}`, color: C.green, fontFamily: "'Inter', sans-serif" }
                      : { background: `${alpha(C.mustard, "24")}`, color: C.mustardDeep, fontFamily: "'Inter', sans-serif" }
                  }
                >
                  {acceptedId ? <><CheckCircle2 size={12} /> {tr("Đã giải quyết")}</> : <><HelpCircle size={12} /> {tr("Câu hỏi · chưa giải quyết")}</>}
                </span>
              )}
            </div>
          </div>

          {currentUser && (
            <div className="relative">
              <button onClick={() => setMenuOpen((v) => !v)} style={{ color: C.mute }} className="p-1 hover:opacity-70">
                <MoreHorizontal size={18} />
              </button>
              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                  <div
                    className="absolute right-0 top-8 w-60 rounded-xl overflow-hidden z-20 py-1"
                    style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 8px 24px rgba(28,37,65,0.12)" }}
                  >
                    <button
                      onClick={() => {
                        setMenuOpen(false);
                        setMakingCard(true);
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:opacity-70"
                      style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}
                    >
                      <Layers size={14} /> {tr("Tạo thẻ ôn tập")}
                    </button>
                    {!isOwner && (
                      <button
                        onClick={() => {
                          setMenuOpen(false);
                          setReporting(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:opacity-70"
                        style={{ color: C.coral, fontFamily: "'Inter', sans-serif" }}
                      >
                        <Flag size={14} /> {isQuestion ? tr("Báo cáo câu hỏi") : tr("Báo cáo bài viết")}
                      </button>
                    )}
                    {isOwner && (
                    <>
                    <div className="px-3 pt-1.5 pb-0.5 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
                      {tr("Ai có thể xem")}
                    </div>
                    <VisibilityOptions value={visibility} onPick={changeVisibility} />
                    <div className="my-1" style={{ borderTop: `1px solid ${C.line}` }} />
                    <button
                      onClick={startEdit}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:opacity-70"
                      style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}
                    >
                      <Pencil size={14} /> {tr("Chỉnh sửa")}
                    </button>
                    <button
                      onClick={handleDelete}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:opacity-70"
                      style={{ color: C.coral, fontFamily: "'Inter', sans-serif" }}
                    >
                      <Trash2 size={14} /> {tr("Xóa")}
                    </button>
                    </>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {reporting && <ReportDialog targetType="post" targetId={post._id} onClose={() => setReporting(false)} />}
        {makingCard && <MakeCardDialog post={post} onClose={() => setMakingCard(false)} />}

        {isOwner && post.moderation && (
          <div className="mt-3">
            <ModerationNotice moderation={post.moderation} kind={isQuestion ? translate("câu hỏi") : translate("bài viết")} />
          </div>
        )}

        {editing ? (
          <div className="mt-3">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              autoFocus
              className="w-full resize-none outline-none text-[15px] rounded-xl px-3 py-2"
              style={{ border: `1px solid ${C.line}`, fontFamily: "'Inter', sans-serif", color: C.ink }}
            />
            <div className="flex items-center gap-2 mt-2">
              <button
                onClick={saveEdit}
                disabled={saving || !draft.trim()}
                className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full disabled:opacity-40"
                style={{ background: C.ink, color: C.paper, fontFamily: "'Inter', sans-serif" }}
              >
                <Check size={13} /> {saving ? tr("Đang lưu...") : tr("Lưu")}
              </button>
              <button
                onClick={cancelEdit}
                className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full"
                style={{ border: `1px solid ${C.line}`, color: C.mute, fontFamily: "'Inter', sans-serif" }}
              >
                <X size={13} /> {tr("Hủy")}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 text-[15px] leading-relaxed whitespace-pre-line break-words" style={{ fontFamily: "'Inter', sans-serif", color: C.ink2 }}>
            <RichText text={post.content} />
          </div>
        )}

        {post.poll && <PollView key={post._id} postId={post._id} poll={post.poll} currentUser={currentUser} isOwner={isOwner} />}

        <Attachments items={post.attachments} lecturer={post.lecturer} postId={post._id} subject={post.subject} />
        {/* Bài tài liệu (file không phải ảnh thường): quiz cộng đồng soạn cho tài liệu này */}
        {(post.attachments || []).some((a) => a.kind !== "photo") && <PostQuizzes post={post} />}
        {/* Ghi chú trong sổ tay của chính mình (trang Sổ tay đã hiện ghi chú riêng nên ẩn) */}
        {!hideNote && <MyNote postId={post._id} subject={post.subject} />}

        <div className="mt-4 pt-3 flex items-center gap-5" style={{ borderTop: `1px dashed ${C.line}` }}>
          <button
            onClick={() => onToggleLike(post._id)}
            className="flex items-center gap-1.5 text-sm transition-opacity hover:opacity-70"
            style={{ color: post.liked ? C.coral : C.mute, fontFamily: "'Inter', sans-serif" }}
          >
            <Heart size={17} fill={post.liked ? C.coral : "none"} />
            {post.likeCount ?? 0}
          </button>
          <button
            onClick={() => setShowComments((v) => !v)}
            className="flex items-center gap-1.5 text-sm hover:opacity-70"
            style={{ color: showComments ? C.green : C.mute, fontFamily: "'Inter', sans-serif" }}
          >
            <MessageSquare size={17} fill={showComments ? `${alpha(C.green, "33")}` : "none"} />
            {isQuestion ? tr(commentCount === 1 ? translate("{n} câu trả lời@@one") : translate("{n} câu trả lời"), { n: commentCount }) : commentCount}
          </button>
          <div className="relative">
            <button
              onClick={() => setShareOpen((v) => !v)}
              className="flex items-center gap-1.5 text-sm hover:opacity-70"
              style={{ color: copied ? C.green : C.mute, fontFamily: "'Inter', sans-serif" }}
            >
              {copied ? <Check size={16} /> : <Share2 size={16} />}
              {copied ? tr("Đã sao chép liên kết") : tr("Chia sẻ")}
            </button>
            {shareOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShareOpen(false)} />
                <div
                  className="absolute left-0 bottom-8 w-52 rounded-xl overflow-hidden z-20 py-1"
                  style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 8px 24px rgba(28,37,65,0.12)" }}
                >
                  <button
                    onClick={copyLink}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:opacity-70"
                    style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}
                  >
                    <Link2 size={14} /> {tr("Sao chép liên kết")}
                  </button>
                  {navigator.share && (
                    <button
                      onClick={nativeShare}
                      className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:opacity-70"
                      style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}
                    >
                      <Send size={14} /> {tr("Chia sẻ qua ứng dụng khác")}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
          {/* Trợ lý AI: tóm tắt / giải thích / gợi ý hướng giải, luôn kèm nội dung bài này làm ngữ cảnh */}
          <AskAIMenu
            title={tr("Hỏi trợ lý AI về bài này")}
            items={[
              { label: tr("Tóm tắt bài viết"), prompt: tr("Tóm tắt bài viết này"), icon: AlignLeft },
              { label: tr("Giải thích chi tiết"), prompt: tr("Giải thích chi tiết nội dung bài viết này, làm rõ các khái niệm khó"), icon: Sparkles },
              ...(isQuestion ? [{ label: tr("Gợi ý hướng giải"), prompt: tr("Gợi ý hướng giải cho câu hỏi này theo từng bước, đừng đưa đáp án cuối cùng"), icon: Lightbulb }] : []),
              { label: tr("Tạo thẻ ôn tập từ bài"), prompt: tr("Tạo một bộ thẻ ôn tập từ nội dung bài viết này"), icon: Layers },
              { label: tr("Hỏi câu khác về bài này"), prompt: "", send: false, icon: HelpCircle },
            ].map((it) => ({ ...it, context: { post: postContext(post) } }))}
          />
          <SaveButton postId={post._id} subject={post.subject} className="ml-auto" />
        </div>

        {showComments && (
          <CommentSection
            postId={post._id}
            post={post}
            postOwnerId={author._id || author.id}
            currentUser={currentUser}
            onCountChange={(delta) => setCommentCount((n) => n + delta)}
            onLoaded={setCommentCount}
            isQuestion={isQuestion}
            subject={post.subject}
            acceptedId={acceptedId}
            highlightId={highlightCommentId}
            onAccept={isQuestion && isOwner ? acceptAnswer : null}
            onAcceptedRemoved={() => {
              setAcceptedId(null);
              onAcceptedChange?.(post._id, null);
            }}
          />
        )}
      </div>
    </article>
  );
}
