import React, { useState, useEffect, useRef } from "react";
import { translate, translate as tt } from "../i18n";
import { Send, Loader2, Trash2, Pencil, CheckCircle2, Flag, ChevronUp, ChevronDown, Layers, Reply, CornerDownRight } from "lucide-react";
import { C, alpha } from "../constants";
import { api, timeAgo } from "../api";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import { MediaTools, MediaPreview, MediaView, useMediaAttachment, mediaPayload, insertAtCursor } from "./MediaPicker";
import { ReactionButton, ReactionSummary, myReaction, toggleReactionLocal } from "./Reactions";
import { ReportDialog, ModerationNotice } from "./ReportDialog";
import { RepChip } from "./Reputation";
import MakeCardDialog from "./MakeCardDialog";
import { RichText, MarkupTools, MarkupPreview } from "./Markup";
import { AskAIButton, postContext } from "./Assistant";
import { goToPerson } from "../nav";

const HIDDEN = ["hidden", "removed"]; // bình luận bị ẩn / gỡ thì không trả lời được

// Cách sắp xếp câu trả lời (chỉ bài câu hỏi). Bình luận thường luôn theo thời gian
const SORTS = [
  { key: "top", label: translate("Bình chọn cao"), compare: (a, b) => (b.score || 0) - (a.score || 0) || new Date(a.createdAt) - new Date(b.createdAt) },
  { key: "new", label: translate("Mới nhất"), compare: (a, b) => new Date(b.createdAt) - new Date(a.createdAt) },
  { key: "old", label: translate("Cũ nhất"), compare: (a, b) => new Date(a.createdAt) - new Date(b.createdAt) },
];

// ▲ điểm ▼ kiểu StackOverflow. disabled = câu trả lời của chính mình
function VoteControl({ score = 0, myVote = 0, disabled, onVote }) {
  const arrow = (value, Icon, title) => {
    const active = myVote === value;
    const color = active ? (value > 0 ? C.green : C.coral) : C.mute;
    return (
      <button
        onClick={() => onVote(active ? 0 : value)}
        disabled={disabled}
        title={tt(disabled ? translate("Không thể bình chọn câu trả lời của chính mình") : active ? translate("Bỏ bình chọn") : title)}
        className="w-7 h-6 flex items-center justify-center rounded-md hover:opacity-70 disabled:opacity-30 disabled:cursor-not-allowed"
        style={{ color, background: active ? alpha(color, "1a") : "transparent" }}
      >
        <Icon size={20} strokeWidth={active ? 3 : 2.2} />
      </button>
    );
  };
  return (
    <div className="flex flex-col items-center">
      {arrow(1, ChevronUp, translate("Câu trả lời hữu ích"))}
      <span
        className="text-sm font-semibold tabular-nums leading-5"
        style={{ fontFamily: "'IBM Plex Mono', monospace", color: myVote > 0 ? C.green : myVote < 0 ? C.coral : score < 0 ? C.mute : C.ink }}
      >
        {score}
      </span>
      {arrow(-1, ChevronDown, translate("Câu trả lời chưa đúng / không hữu ích"))}
    </div>
  );
}

export default function CommentSection({
  postId,
  post = null, // để tạo thẻ ôn tập từ câu trả lời (mặt trước = câu hỏi)
  postOwnerId,
  currentUser,
  onCountChange,
  onLoaded, // (số bình luận thật vừa tải) — sửa số đếm cũ trên thẻ bài viết khi có người bình luận sau lúc tải trang
  isQuestion = false,
  subject = "",
  acceptedId = null,
  highlightId = null, // mở từ thông báo: cuộn tới và nháy sáng bình luận này
  onAccept = null, // chỉ truyền khi người xem là người hỏi
  onAcceptedRemoved,
}) {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reportingId, setReportingId] = useState(null);
  const [cardFrom, setCardFrom] = useState(null); // bình luận đang được tạo thẻ
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // Trả lời bình luận: { rootId, target } — target là bình luận / phản hồi đang được trả lời
  const [replying, setReplying] = useState(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replySending, setReplySending] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set()); // bình luận gốc đang mở hết phản hồi
  const expand = (rootId) => setExpanded((set) => new Set(set).add(rootId));

  // Thứ tự hiển thị (danh sách id) chỉ tính lại khi tải hoặc đổi cách sắp xếp —
  // bình chọn đổi điểm ngay nhưng không làm câu trả lời nhảy chỗ dưới con trỏ (giống StackOverflow)
  const [sortKey, setSortKey] = useState("top");
  const [order, setOrder] = useState([]);
  const changeSort = (key) => {
    setSortKey(key);
    setOrder([...comments].sort(SORTS.find((s) => s.key === key).compare).map((c) => c._id));
  };

  useEffect(() => {
    api
      .getComments(postId)
      .then((list) => {
        setComments(list);
        onLoaded?.(list.length);
        setOrder(list.map((c) => c._id)); // BE đã sắp: câu hỏi theo điểm, bài thường theo thời gian
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [postId]);

  // Cuộn tới bình luận được nhắc trong thông báo, nháy sáng vài giây cho dễ thấy
  const [flashId, setFlashId] = useState(null);
  useEffect(() => {
    if (!highlightId || loading) return;
    const target = comments.find((c) => c._id === highlightId);
    if (target?.parentId && !expanded.has(target.parentId)) return expand(target.parentId); // chạy lại sau khi mở luồng
    const el = document.getElementById(`comment-${highlightId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlashId(highlightId);
    const t = setTimeout(() => setFlashId(null), 3500);
    return () => clearTimeout(t);
  }, [highlightId, loading, expanded]);

  const inputRef = useRef(null);
  const attachment = useMediaAttachment(setError);
  const canSend = (draft.trim() || attachment.media) && !attachment.uploading && !sending;

  const submit = async (e) => {
    e.preventDefault();
    const content = draft.trim();
    if (!canSend) return;
    setSending(true);
    setError("");
    try {
      const comment = await api.addComment(postId, content, mediaPayload(attachment.media));
      setComments((cs) => [...cs, comment]);
      setOrder((o) => (isQuestion && sortKey === "new" ? [comment._id, ...o] : [...o, comment._id]));
      setDraft("");
      if (inputRef.current) inputRef.current.style.height = "auto";
      attachment.clear();
      onCountChange(1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const startReply = (root, target) => {
    setReplying({ rootId: root._id, target });
    setReplyDraft("");
    expand(root._id);
    setError("");
  };

  const submitReply = async () => {
    const content = replyDraft.trim();
    if (!content || !replying || replySending) return;
    setReplySending(true);
    setError("");
    try {
      const comment = await api.addComment(postId, content, null, replying.target._id);
      setComments((cs) => [...cs, comment]);
      expand(comment.parentId);
      setReplying(null);
      setReplyDraft("");
      onCountChange(1);
    } catch (err) {
      setError(err.message);
    } finally {
      setReplySending(false);
    }
  };

  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const startEdit = (c) => {
    setEditingId(c._id);
    setEditDraft(c.content);
    setError("");
  };

  const saveEdit = async () => {
    const content = editDraft.trim();
    const hasMedia = comments.find((c) => c._id === editingId)?.media;
    if ((!content && !hasMedia) || savingEdit) return;
    setSavingEdit(true);
    try {
      const updated = await api.updateComment(editingId, content);
      setComments((cs) => cs.map((c) => (c._id === updated._id ? updated : c)));
      setEditingId(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  // Tên những người đã bình luận, để tooltip cảm xúc hiện được ai đã thả
  const names = Object.fromEntries(comments.map((c) => [String(c.authorId?._id), c.authorId?.name]));

  const react = async (c, emoji) => {
    const before = c.reactions || [];
    const setReactions = (reactions) => setComments((cs) => cs.map((x) => (x._id === c._id ? { ...x, reactions } : x)));
    setReactions(toggleReactionLocal(before, currentUser.id, emoji));
    try {
      const { reactions } = await api.reactComment(c._id, emoji);
      setReactions(reactions);
    } catch (err) {
      setReactions(before);
      setError(err.message);
    }
  };

  const vote = async (c, value) => {
    const before = { score: c.score || 0, myVote: c.myVote || 0 };
    const patch = (changes) => setComments((cs) => cs.map((x) => (x._id === c._id ? { ...x, ...changes } : x)));
    patch({ score: before.score + value - before.myVote, myVote: value });
    try {
      patch(await api.voteComment(c._id, value));
    } catch (err) {
      patch(before);
      setError(err.message);
    }
  };

  const remove = async (target) => {
    const id = target._id;
    const replyCount = target.parentId ? 0 : comments.filter((c) => c.parentId === id).length;
    const question = target.parentId
      ? translate("Xóa phản hồi này?")
      : replyCount
        ? (isQuestion ? translate("Xóa câu trả lời này cùng {n} phản hồi?") : translate("Xóa bình luận này cùng {n} phản hồi?"))
        : (isQuestion ? translate("Xóa câu trả lời này?") : translate("Xóa bình luận này?"));
    if (!confirm(tt(question, { n: replyCount }))) return;
    try {
      const { deleted = 1 + replyCount } = await api.deleteComment(id);
      setComments((cs) => cs.filter((c) => c._id !== id && c.parentId !== id));
      onCountChange(-deleted);
      if (replying && (replying.target._id === id || replying.rootId === id)) setReplying(null);
      if (id === acceptedId) onAcceptedRemoved?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const [accepting, setAccepting] = useState(false);

  const accept = async (id) => {
    setAccepting(true);
    setError("");
    try {
      await onAccept(id);
    } catch (err) {
      setError(err.message);
    } finally {
      setAccepting(false);
    }
  };

  // Câu trả lời hay nhất luôn được ghim lên đầu, phần còn lại theo thứ tự đã chốt (order)
  const byId = new Map(comments.map((c) => [c._id, c]));
  const ordered = [...order.map((id) => byId.get(id)).filter(Boolean), ...comments.filter((c) => !order.includes(c._id))];
  const roots = ordered.filter((c) => !c.parentId);
  const sorted = isQuestion && acceptedId
    ? [...roots.filter((c) => c._id === acceptedId), ...roots.filter((c) => c._id !== acceptedId)]
    : roots;
  const repliesOf = new Map();
  for (const c of comments) if (c.parentId) repliesOf.set(c.parentId, [...(repliesOf.get(c.parentId) || []), c]);
  repliesOf.forEach((list) => list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)));
  const COLLAPSE_AFTER = 2; // nhiều hơn chừng này phản hồi thì thu gọn thành "Xem n phản hồi"

  // Một bình luận / phản hồi. root = bình luận gốc của luồng (phản hồi gắn vào đó)
  const renderComment = (c, root) => {
          const author = c.authorId || {};
          const isAuthor = author._id === currentUser.id;
          const canDelete = isAuthor || postOwnerId === currentUser.id;
          const isEditing = editingId === c._id;
          const isReply = !!c.parentId;
          const isAccepted = isQuestion && !isReply && c._id === acceptedId;
          const answerStyle = isQuestion && !isReply; // câu trả lời: bình chọn ▲▼ thay cho "Thích"
          const replyTo = isReply && c.replyToUserId?._id !== author._id ? c.replyToUserId : null;
          return (
            <div
              key={c._id}
              id={`comment-${c._id}`}
              className="flex items-start gap-2 group rounded-xl transition-shadow duration-700"
              style={flashId === c._id ? { boxShadow: `0 0 0 3px ${alpha(C.mustard, "80")}`, background: alpha(C.mustard, "14") } : undefined}
            >
              {answerStyle && (
                <div className="w-8 shrink-0 flex flex-col items-center gap-1">
                  <VoteControl score={c.score} myVote={c.myVote} disabled={isAuthor} onVote={(v) => vote(c, v)} />
                  {onAccept ? (
                    <button
                      onClick={() => accept(c._id)}
                      disabled={accepting}
                      title={tt(isAccepted ? translate("Bỏ chọn câu trả lời hay nhất") : translate("Chọn là câu trả lời hay nhất"))}
                      className={`hover:scale-110 transition-transform ${isAccepted ? "" : "opacity-40 hover:opacity-100"}`}
                    >
                      <CheckCircle2 size={22} color={isAccepted ? "#fff" : C.green} fill={isAccepted ? C.green : "none"} />
                    </button>
                  ) : (
                    isAccepted && <CheckCircle2 size={22} color="#fff" fill={C.green} />
                  )}
                </div>
              )}
              <button type="button" onClick={() => goToPerson(author)} className="shrink-0 self-start hover:opacity-80">
                <Avatar label={author.name || "?"} size={isReply ? 24 : 30} color={author.avatarColor || C.mute} src={author.avatarUrl} />
              </button>
              <div className="flex-1 min-w-0">
                {isEditing ? (
                  <div>
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          saveEdit();
                        }
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      maxLength={1000}
                      rows={2}
                      autoFocus
                      className="w-full resize-none outline-none text-sm rounded-xl px-3 py-2"
                      style={{ background: C.paper, border: `1px solid ${C.line}`, color: C.ink, fontFamily: "'Inter', sans-serif" }}
                    />
                    <div className="flex items-center gap-3 text-[11px] ml-1" style={{ fontFamily: "'IBM Plex Mono', monospace" }}>
                      <button onClick={saveEdit} disabled={(!editDraft.trim() && !c.media) || savingEdit} className="font-semibold hover:opacity-70 disabled:opacity-40" style={{ color: C.green }}>
                        {tt(savingEdit ? translate("Đang lưu...") : translate("Lưu"))}
                      </button>
                      <button onClick={() => setEditingId(null)} className="hover:opacity-70" style={{ color: C.mute }}>
                        {tt("Huỷ")}
                      </button>
                      <span style={{ color: C.mute }}>{tt("Enter để lưu · Esc để huỷ")}</span>
                    </div>
                  </div>
                ) : (
                  <div
                    className="inline-block max-w-full rounded-2xl px-3 py-2"
                    style={isAccepted ? { background: `${alpha(C.green, "14")}`, border: `1.5px solid ${C.green}` } : { background: C.paper }}
                  >
                    {isAccepted && (
                      <div className="text-[11px] font-semibold mb-0.5" style={{ color: C.green, fontFamily: "'Inter', sans-serif" }}>
                        ✓ {tt("Câu trả lời hay nhất")}
                      </div>
                    )}
                    <div className="text-[13px] font-semibold flex items-center gap-1.5" style={{ color: C.ink, fontFamily: "'Inter', sans-serif" }}>
                      <button type="button" onClick={() => goToPerson(author)} className="hover:underline">{author.name || tt("Người dùng")}</button> <RoleBadge role={author.role} />
                      {answerStyle && <RepChip points={c.authorRep} subject={subject} />}
                    </div>
                    {c.content && (
                      <div className="text-sm whitespace-pre-line break-words" style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}>
                        {replyTo && (
                          <span className="font-semibold mr-1" style={{ color: C.greenDeep }}>
                            @{replyTo.name}
                          </span>
                        )}
                        <RichText text={c.content} hashtags={false} />
                      </div>
                    )}
                    {c.media && (
                      <div className="mt-1.5 mb-0.5">
                        <MediaView media={c.media} />
                      </div>
                    )}
                  </div>
                )}
                {isAuthor && c.moderation && (
                  <div className="mt-1">
                    <ModerationNotice moderation={c.moderation} kind={answerStyle ? translate("câu trả lời") : translate("bình luận")} compact />
                  </div>
                )}
                {!isEditing && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5 ml-3 text-[11px]" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
                  {timeAgo(c.createdAt)}
                  {c.edited && <span>· {tt("đã chỉnh sửa")}</span>}
                  {/* Cảm xúc cho mọi bình luận; câu trả lời có thêm bình chọn ▲▼ ở cột trái */}
                  <ReactionButton current={myReaction(c.reactions, currentUser.id)} onPick={(e) => react(c, e)} size={13} label={translate("Thích")} className="font-semibold" />
                  <ReactionSummary reactions={c.reactions} userId={currentUser.id} names={names} onPick={(e) => react(c, e)} />                  {!HIDDEN.includes(c.moderation?.status) && (
                    <button onClick={() => startReply(root, c)} className="flex items-center gap-1 font-semibold hover:opacity-70" style={{ color: C.ink2 }}>
                      <Reply size={11} /> {tt("Trả lời")}
                    </button>
                  )}
                  {isAuthor && (
                    <button onClick={() => startEdit(c)} className="flex items-center gap-1 hover:opacity-70 sm:opacity-0 sm:group-hover:opacity-100" style={{ color: C.ink2 }}>
                      <Pencil size={11} /> {tt("Sửa")}
                    </button>
                  )}
                  {post && c.content && !isReply && (
                    <button
                      onClick={() => setCardFrom(c)}
                      title={tt("Tạo thẻ ôn tập: mặt trước là câu hỏi, mặt sau là câu trả lời này")}
                      className="flex items-center gap-1 hover:opacity-70 sm:opacity-0 sm:group-hover:opacity-100"
                      style={{ color: C.green }}
                    >
                      <Layers size={11} /> {tt("Tạo thẻ")}
                    </button>
                  )}
                  {c.content && (
                    <AskAIButton
                      variant="link"
                      size={11}
                      className="sm:opacity-0 sm:group-hover:opacity-100"
                      prompt={tt(isQuestion ? translate("Giải thích câu trả lời này cho câu hỏi, chỉ ra điểm đúng / chưa rõ") : translate("Giải thích bình luận này trong ngữ cảnh bài viết"))}
                      context={{ post: postContext(post), comment: { id: c._id, author: author.name, content: c.content } }}
                    >
                      {tt("Hỏi AI")}
                    </AskAIButton>
                  )}
                  {!isAuthor && (
                    <button onClick={() => setReportingId(c._id)} className="flex items-center gap-1 hover:opacity-70 sm:opacity-0 sm:group-hover:opacity-100" style={{ color: C.mute }}>
                      <Flag size={11} /> {tt("Báo cáo")}
                    </button>
                  )}
                  {canDelete && (
                    <button onClick={() => remove(c)} className="flex items-center gap-1 hover:opacity-70 sm:opacity-0 sm:group-hover:opacity-100" style={{ color: C.coral }}>
                      <Trash2 size={11} /> {tt("Xóa")}
                    </button>
                  )}
                </div>
                )}
              </div>
            </div>
          );
  };

  // Ô trả lời ngay dưới luồng của bình luận gốc
  const renderReplyBox = (root) => (
    <div className="flex items-start gap-2">
      <Avatar label={currentUser.name} size={24} color={C.ink} src={currentUser.avatarUrl} />
      <div className="flex-1 min-w-0">
        <div className="flex items-end rounded-[18px] pl-3 pr-1 py-0.5" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
          <textarea
            rows={1}
            value={replyDraft}
            onChange={(e) => setReplyDraft(e.target.value)}
            onInput={(e) => {
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submitReply();
              }
              if (e.key === "Escape") setReplying(null);
            }}
            maxLength={1000}
            autoFocus
            placeholder={tt("Trả lời {name}...", { name: replying.target.authorId?.name || tt("Người dùng") })}
            className="flex-1 min-w-0 bg-transparent outline-none text-sm resize-none py-1.5 self-center"
            style={{ color: C.ink, fontFamily: "'Inter', sans-serif", maxHeight: 160 }}
          />
          <button
            onClick={submitReply}
            disabled={!replyDraft.trim() || replySending}
            className="w-7 h-7 rounded-full flex items-center justify-center disabled:opacity-40"
            style={{ background: C.ink, color: C.paper }}
            title={tt("Gửi")}
          >
            {replySending ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
          </button>
        </div>
        <div className="flex gap-3 ml-3 mt-0.5 text-[11px]" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
          <button onClick={() => setReplying(null)} className="hover:opacity-70">{tt("Huỷ")}</button>
          <span>{tt("Enter để gửi · Esc để huỷ")}</span>
        </div>
      </div>
    </div>
  );

  // Phản hồi thụt vào thẳng cột nội dung (câu trả lời có thêm cột bình chọn bên trái)
  const answerIndent = isQuestion ? "ml-[76px]" : "ml-10";

  return (
    <div className="mt-3 pt-3 space-y-3" style={{ borderTop: `1px dashed ${C.line}` }}>
      {onAccept && !acceptedId && sorted.length > 0 && (
        <div className="text-xs px-3 py-2 rounded-lg flex items-center gap-1.5" style={{ background: `${alpha(C.green, "14")}`, color: C.greenDeep, fontFamily: "'Inter', sans-serif" }}>
          <CheckCircle2 size={14} /> {tt("Câu trả lời nào giúp được bạn? Bấm dấu ✓ bên cạnh để chọn câu trả lời hay nhất.")}
        </div>
      )}
      {isQuestion && !loading && sorted.length > 1 && (
        <div className="flex items-center gap-1 text-[11px]" style={{ fontFamily: "'Inter', sans-serif" }}>
          <span style={{ color: C.mute }} className="mr-1">{tt("Sắp xếp:")}</span>
          {SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => changeSort(s.key)}
              className="px-2 py-0.5 rounded-full font-semibold"
              style={{ background: sortKey === s.key ? C.ink : "transparent", color: sortKey === s.key ? C.paper : C.ink2 }}
            >
              {tt(s.label)}
            </button>
          ))}
        </div>
      )}
      {loading ? (
        <div className="flex justify-center py-2">
          <Loader2 className="animate-spin" color={C.mute} size={18} />
        </div>
      ) : (
        sorted.map((root) => {
          const replies = repliesOf.get(root._id) || [];
          const collapsed = replies.length > COLLAPSE_AFTER && !expanded.has(root._id);
          const boxOpen = replying?.rootId === root._id;
          return (
            <div key={root._id} className="space-y-2">
              {renderComment(root, root)}
              {(replies.length > 0 || boxOpen) && (
                <div className={`space-y-2 ${answerIndent} pl-3`} style={{ borderLeft: `2px solid ${C.line}` }}>
                  {collapsed ? (
                    <button
                      onClick={() => expand(root._id)}
                      className="flex items-center gap-1.5 text-xs font-semibold hover:opacity-70"
                      style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}
                    >
                      <CornerDownRight size={13} /> {tt("Xem {n} phản hồi", { n: replies.length })}
                    </button>
                  ) : (
                    replies.map((r) => renderComment(r, root))
                  )}
                  {boxOpen && renderReplyBox(root)}
                </div>
              )}
            </div>
          );
        })
      )}

      {error && <div className="text-xs" style={{ color: C.coral, fontFamily: "'Inter', sans-serif" }}>{error}</div>}
      {cardFrom && <MakeCardDialog post={post} comment={cardFrom} onClose={() => setCardFrom(null)} />}
      {reportingId && <ReportDialog targetType="comment" targetId={reportingId} onClose={() => setReportingId(null)} />}

      <form onSubmit={submit} className="flex items-start gap-2">
        <Avatar label={currentUser.name} size={30} color={C.ink} src={currentUser.avatarUrl} />
        <div className="flex-1 min-w-0">
        {attachment.media && (
          <div className="mb-1.5 ml-2">
            <MediaPreview media={attachment.media} onRemove={attachment.clear} />
          </div>
        )}
        <MarkupPreview text={draft} className="mb-1.5" />
        <div className="flex items-end rounded-[20px] pl-4 pr-1 py-1" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
          {/* Enter gửi, Shift+Enter xuống dòng; đang gõ dở khối ``` thì Enter cũng xuống dòng */}
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onInput={(e) => {
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 240)}px`;
            }}
            onKeyDown={(e) => {
              const insideFence = (draft.match(/```/g) || []).length % 2 === 1;
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !insideFence) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            onPaste={attachment.onPaste}
            maxLength={1000}
            autoFocus
            placeholder={tt(isQuestion ? translate("Viết câu trả lời của bạn...") : translate("Viết bình luận..."))}
            className="flex-1 min-w-0 bg-transparent outline-none text-sm resize-none py-1.5 self-center"
            style={{ color: C.ink, fontFamily: "'Inter', sans-serif", maxHeight: 240 }}
          />
          <MarkupTools inputRef={inputRef} value={draft} setValue={setDraft} size={30} />
          <MediaTools
            attachment={attachment}
            align="right"
            size={30}
            onEmoji={(emoji) => insertAtCursor(inputRef.current, emoji, draft, setDraft)}
          />
          <button
            type="submit"
            disabled={!canSend}
            className="w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-40"
            style={{ background: C.ink, color: C.paper }}
          >
            {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          </button>
        </div>
        </div>
      </form>
    </div>
  );
}
