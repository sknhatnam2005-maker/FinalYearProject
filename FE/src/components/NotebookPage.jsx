import React, { useState, useEffect, useRef } from "react";
import {
  NotebookPen, Search, Loader2, X, ChevronDown, ChevronRight, ChevronUp, Pencil, Trash2, FileText, ExternalLink, Plus, FolderOpen, Check, ArrowDownUp,
} from "lucide-react";
import { C, alpha } from "../constants";
import { api, timeAgo } from "../api";
import { subjectColor } from "../data";
import PostCard from "./PostCard";
import EmptyState from "./EmptyState";
import Avatar from "./Avatar";
import SubjectTag from "./SubjectTag";
import { useSaved, ChapterSelect } from "./Saved";
import { RichText, MarkupTools, MarkupPreview } from "./Markup";
import { AskAIButton } from "./Assistant";

import { translate } from "../i18n";
import { goToPerson } from "../nav";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif", color: C.ink };

const TYPES = [
  { key: "", label: translate("Tất cả"), count: "all" },
  { key: "notes", label: translate("Có ghi chú"), count: "notes" },
  { key: "documents", label: translate("Tài liệu"), count: "documents" },
  { key: "questions", label: translate("Câu hỏi"), count: "questions" },
];

// ---------- Mục lục: môn → chương ----------
function Toc({ toc, sel, onSelect, onChanged }) {
  const [open, setOpen] = useState(() => new Set(sel.subject ? [sel.subject] : []));
  const [renaming, setRenaming] = useState(null); // { id, name }
  const [adding, setAdding] = useState(null); // subject đang thêm chương
  const [name, setName] = useState("");
  const toggle = (s) => setOpen((o) => {
    const n = new Set(o);
    n.has(s) ? n.delete(s) : n.add(s);
    return n;
  });

  const act = async (fn) => {
    try {
      await fn();
      onChanged();
    } catch (err) {
      alert(err.message);
    }
  };
  const rename = () => act(async () => {
    await api.updateChapter(renaming.id, { name: renaming.name });
    setRenaming(null);
  });
  const add = (subject) => act(async () => {
    const ch = await api.createChapter(subject, name);
    setAdding(null);
    setName("");
    onSelect({ subject, chapter: ch._id });
  });
  const remove = (ch, subject) => {
    if (!window.confirm(translate("Xoá chương \"{name}\"? {v}", { name: ch.name, v: ch.count ? translate("{count} mục trong chương sẽ chuyển về \"Chưa xếp chương\".", { count: ch.count }) : "" }))) return;
    act(async () => {
      await api.deleteChapter(ch._id);
      if (sel.chapter === ch._id) onSelect({ subject });
    });
  };

  const row = (active) => ({ ...font, background: active ? C.ink : "transparent", color: active ? C.paper : C.ink2 });
  const inputStyle = { ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink };

  return (
    <nav className="rounded-2xl p-2 space-y-0.5 text-sm" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <button onClick={() => onSelect({})} className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left" style={row(!sel.subject)}>
        <NotebookPen size={14} /> <span className="flex-1 font-semibold">{translate("Toàn bộ sổ tay")}</span>
        <span className="text-[11px] opacity-70" style={mono}>{toc.total}</span>
      </button>
      {toc.subjects.map((s) => {
        const isOpen = open.has(s.subject);
        const activeSubject = sel.subject === s.subject && !sel.chapter;
        return (
          <div key={s.subject}>
            <div className="flex items-center rounded-lg" style={row(activeSubject)}>
              <button onClick={() => toggle(s.subject)} className="p-1.5 opacity-70 hover:opacity-100" title={isOpen ? translate("Thu gọn") : translate("Mở các chương")}>
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <button
                onClick={() => {
                  onSelect({ subject: s.subject });
                  setOpen((o) => new Set(o).add(s.subject));
                }}
                className="flex-1 min-w-0 flex items-center gap-1.5 py-1.5 pr-2.5 text-left"
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: subjectColor(s.subject) }} />
                <span className="flex-1 truncate font-medium">{s.subject}</span>
                <span className="text-[11px] opacity-70" style={mono}>{s.count}</span>
              </button>
            </div>
            {isOpen && (
              <div className="ml-5 pl-2 space-y-0.5" style={{ borderLeft: `1px solid ${C.line}` }}>
                {s.chapters.map((ch, i) => {
                  const active = sel.chapter === ch._id;
                  if (renaming?.id === ch._id) {
                    return (
                      <div key={ch._id} className="flex gap-1 py-0.5">
                        <input
                          autoFocus
                          value={renaming.name}
                          onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
                          onKeyDown={(e) => (e.key === "Enter" ? rename() : e.key === "Escape" && setRenaming(null))}
                          maxLength={80}
                          className="flex-1 min-w-0 px-2 py-1 rounded-md text-xs outline-none"
                          style={inputStyle}
                        />
                        <button onClick={rename} className="px-1" style={{ color: C.green }}><Check size={14} /></button>
                      </div>
                    );
                  }
                  return (
                    <div key={ch._id} className="group flex items-center rounded-lg" style={row(active)}>
                      <button onClick={() => onSelect({ subject: s.subject, chapter: ch._id })} className="flex-1 min-w-0 flex items-center gap-1.5 px-2 py-1 text-left text-[13px]">
                        <span className="flex-1 truncate">{ch.name}</span>
                        <span className="text-[11px] opacity-70" style={mono}>{ch.count}</span>
                      </button>
                      {/* Sửa / sắp xếp / xoá chương: hiện khi rê chuột */}
                      <span className="hidden group-hover:flex items-center pr-1 opacity-80">
                        <button onClick={() => act(() => api.updateChapter(ch._id, { move: "up" }))} disabled={i === 0} className="p-0.5 disabled:opacity-30" title={translate("Lên")}><ChevronUp size={12} /></button>
                        <button onClick={() => act(() => api.updateChapter(ch._id, { move: "down" }))} disabled={i === s.chapters.length - 1} className="p-0.5 disabled:opacity-30" title={translate("Xuống")}><ChevronDown size={12} /></button>
                        <button onClick={() => setRenaming({ id: ch._id, name: ch.name })} className="p-0.5" title={translate("Đổi tên")}><Pencil size={11} /></button>
                        <button onClick={() => remove(ch, s.subject)} className="p-0.5" title={translate("Xoá chương")}><Trash2 size={11} /></button>
                      </span>
                    </div>
                  );
                })}
                {s.unsorted > 0 && (
                  <button onClick={() => onSelect({ subject: s.subject, chapter: "none" })} className="w-full flex items-center gap-1.5 px-2 py-1 rounded-lg text-left text-[13px] italic" style={row(sel.subject === s.subject && sel.chapter === "none")}>
                    <span className="flex-1 truncate">{translate("Chưa xếp chương")}</span>
                    <span className="text-[11px] opacity-70 not-italic" style={mono}>{s.unsorted}</span>
                  </button>
                )}
                {adding === s.subject ? (
                  <div className="flex gap-1 py-0.5">
                    <input
                      autoFocus
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onKeyDown={(e) => (e.key === "Enter" && name.trim() ? add(s.subject) : e.key === "Escape" && setAdding(null))}
                      maxLength={80}
                      placeholder={translate("Tên chương")}
                      className="flex-1 min-w-0 px-2 py-1 rounded-md text-xs outline-none"
                      style={inputStyle}
                    />
                    <button onClick={() => name.trim() && add(s.subject)} className="px-1" style={{ color: C.green }}><Check size={14} /></button>
                  </div>
                ) : (
                  <button onClick={() => setAdding(s.subject)} className="flex items-center gap-1 px-2 py-1 text-xs hover:opacity-70" style={{ ...font, color: C.mute }}>
                    <Plus size={12} /> {translate("Thêm chương")}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

// ---------- Một mục: ghi chú của mình + bài gốc thu gọn ----------
function NoteEntry({ entry, toc, currentUser, postProps, onChanged, onRemoved }) {
  const { setEntry, removeEntry } = useSaved();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entry.notebook.note);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [moving, setMoving] = useState(false);
  const noteRef = useRef(null);
  const nb = entry.notebook;
  const chapters = toc?.subjects.find((s) => s.subject === nb.subject)?.chapters || [];
  const chapterName = chapters.find((c) => c._id === nb.chapterId)?.name;

  const update = async (body) => {
    const { entry: saved } = await api.updateBookmark(entry._id, body);
    setEntry(entry._id, saved);
    onChanged(entry._id, saved, body.chapterId !== undefined);
  };
  const saveNote = async () => {
    setSaving(true);
    try {
      await update({ note: draft });
      setEditing(false);
    } catch (err) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (nb.note && !window.confirm(translate("Bỏ mục này khỏi sổ tay? Ghi chú của bạn cũng sẽ bị xoá."))) return;
    await removeEntry(entry._id);
    onRemoved(entry._id);
  };

  const author = entry.authorId || {};
  const docs = (entry.attachments || []).filter((a) => a.kind !== "photo");

  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      {/* Ghi chú */}
      <div className="px-4 pt-3 pb-3" style={{ background: alpha(C.mustard, "0d"), borderBottom: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2 mb-1.5 min-w-0">
          <NotebookPen size={13} color={C.mustardDeep} className="shrink-0" />
          {moving ? (
            <ChapterSelect
              subject={nb.subject}
              value={nb.chapterId}
              chapters={chapters}
              className="flex-1"
              onCreated={() => {}}
              onChange={async (chapterId) => {
                setMoving(false);
                try {
                  await update({ chapterId });
                } catch (err) {
                  alert(err.message);
                }
              }}
            />
          ) : (
            <button onClick={() => setMoving(true)} className="flex items-center gap-1 text-[11px] min-w-0 hover:opacity-70" style={{ ...mono, color: C.mustardDeep }} title={translate("Chuyển sang chương khác")}>
              <FolderOpen size={11} className="shrink-0" /> <span className="truncate">{chapterName || translate("Chưa xếp chương")}</span>
            </button>
          )}
          <span className="ml-auto text-[11px] shrink-0" style={{ ...mono, color: C.mute }}>{translate("lưu")} {timeAgo(entry.savedAt)}</span>
          <button onClick={remove} className="p-0.5 hover:opacity-70 shrink-0" style={{ color: C.mute }} title={translate("Bỏ khỏi sổ tay")}><Trash2 size={13} /></button>
        </div>
        {editing ? (
          <div className="space-y-1.5">
            <textarea
              ref={noteRef}
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={4}
              maxLength={5000}
              placeholder={translate("Ý chính, chỗ còn thắc mắc, công thức cần nhớ...")}
              className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-y"
              style={{ ...font, background: C.card, border: `1px solid ${C.line}`, color: C.ink }}
            />
            <MarkupPreview text={draft} />
            <div className="flex items-center gap-1.5">
              <MarkupTools inputRef={noteRef} value={draft} setValue={setDraft} size={28} placement="down" />
              <button onClick={() => { setEditing(false); setDraft(nb.note); }} className="ml-auto text-xs font-semibold px-3 py-1.5 rounded-full" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>{translate("Huỷ")}</button>
              <button onClick={saveNote} disabled={saving} className="flex items-center gap-1 text-xs font-semibold px-4 py-1.5 rounded-full disabled:opacity-50" style={{ ...font, background: C.ink, color: C.paper }}>
                {saving && <Loader2 size={12} className="animate-spin" />} {translate("Lưu ghi chú")}
              </button>
            </div>
          </div>
        ) : nb.note ? (
          <button onClick={() => setEditing(true)} className="block w-full text-left text-sm whitespace-pre-line break-words hover:opacity-90" style={{ ...font, color: C.ink }} title={translate("Bấm để sửa ghi chú")}>
            <RichText text={nb.note} hashtags={false} />
          </button>
        ) : (
          <button onClick={() => setEditing(true)} className="flex items-center gap-1 text-sm hover:opacity-70" style={{ ...font, color: C.mute }}>
            <Pencil size={12} /> {translate("Thêm ghi chú cho bài này...")}
          </button>
        )}
      </div>

      {/* Bài gốc */}
      {entry.missing ? (
        <div className="px-4 py-3 text-sm" style={{ ...font, color: C.mute }}>
          <i>{translate("Bài gốc đã bị xoá hoặc không còn xem được.")}</i>
          {entry.snapshot && <div className="mt-1 text-xs line-clamp-3 whitespace-pre-line" style={{ color: C.ink2 }}>“{entry.snapshot}”</div>}
        </div>
      ) : expanded ? (
        <div className="p-2">
          <PostCard post={entry} currentUser={currentUser} {...postProps} hideNote />
          <button onClick={() => setExpanded(false)} className="w-full text-xs py-1.5 hover:opacity-70" style={{ ...font, color: C.mute }}>{translate("Thu gọn bài")}</button>
        </div>
      ) : (
        <button onClick={() => setExpanded(true)} className="w-full text-left px-4 py-3 hover:opacity-90 block">
          <div className="flex items-center gap-2 mb-1 min-w-0">
            <span role="link" tabIndex={0} onClick={(e) => { e.stopPropagation(); goToPerson(author); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); goToPerson(author); } }} className="flex items-center gap-2 min-w-0 cursor-pointer hover:underline">
              <Avatar label={author.name || "?"} size={20} color={author.avatarColor} src={author.avatarUrl} />
              <span className="text-xs font-semibold truncate" style={{ ...font, color: C.ink }}>{author.name || translate("Người dùng")}</span>
            </span>
            {entry.type === "question" && <span className="text-[10px] font-semibold px-1.5 rounded" style={{ ...font, background: alpha(C.mustard, "22"), color: C.mustardDeep }}>{translate("Câu hỏi")}</span>}
            <span className="text-[11px]" style={{ ...mono, color: C.mute }}>· {timeAgo(entry.createdAt)}</span>
            <span className="ml-auto flex items-center gap-0.5 text-[11px] shrink-0" style={{ ...font, color: C.green }}><ExternalLink size={11} /> {translate("Mở bài")}</span>
          </div>
          <div className="text-sm line-clamp-3 whitespace-pre-line break-words" style={{ ...font, color: C.ink2 }}>
            <RichText text={entry.content} hashtags={false} />
          </div>
          {docs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {docs.slice(0, 3).map((d) => (
                <span key={d.fileId} className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md max-w-[220px]" style={{ ...font, background: C.paper, color: C.ink2 }}>
                  <FileText size={11} className="shrink-0" /> <span className="truncate">{d.name}</span>
                </span>
              ))}
            </div>
          )}
        </button>
      )}
    </div>
  );
}

// ---------- Trang ----------
export default function NotebookPage({ currentUser, onOpenTopic, onOpenAuthor, onDeletePost, onPostUpdated }) {
  const [toc, setToc] = useState(null);
  const [sel, setSel] = useState({}); // { subject?, chapter?: id | "none" }
  const [type, setType] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const loadToc = () => api.getNotebookToc().then(setToc).catch(() => {});
  useEffect(() => {
    loadToc();
  }, []);

  // Xem cả một môn: lấy hết để nhóm theo chương; còn lại phân trang
  const grouped = sel.subject && !sel.chapter;
  const params = { subject: sel.subject, chapter: sel.chapter, type, q: query.trim(), sort, ...(grouped && { all: 1 }) };
  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .getBookmarks(params)
        .then((r) => {
          if (id !== requestId.current) return;
          setItems(r.posts);
          setHasMore(r.hasMore);
          setCounts(r.counts);
          setError("");
        })
        .catch((err) => id === requestId.current && setError(err.message))
        .finally(() => id === requestId.current && setLoading(false));
    }, query ? 300 : 0);
    return () => clearTimeout(t);
  }, [sel.subject, sel.chapter, type, query, sort]);

  const loadMore = async () => {
    try {
      const r = await api.getBookmarks({ ...params, before: items[items.length - 1].savedAt });
      setItems((xs) => [...xs, ...r.posts.filter((p) => !xs.some((x) => x._id === p._id))]);
      setHasMore(r.hasMore);
    } catch (err) {
      setError(err.message);
    }
  };

  // Sửa trong một mục: cập nhật tại chỗ; chuyển chương thì mục lục đổi số lượng
  const onChanged = (postId, saved, chapterMoved) => {
    setItems((xs) =>
      xs
        .map((x) => (x._id === postId ? { ...x, notebook: { ...x.notebook, ...saved } } : x))
        // Đang xem một chương mà mục chuyển đi chương khác → bỏ khỏi danh sách
        .filter((x) => !(chapterMoved && sel.chapter && x._id === postId && String(x.notebook.chapterId || "none") !== sel.chapter))
    );
    if (chapterMoved) loadToc();
  };
  const onRemoved = (postId) => {
    setItems((xs) => xs.filter((x) => x._id !== postId));
    loadToc();
  };

  const patchPost = (postId, changes) => {
    setItems((xs) => xs.map((p) => (p._id === postId ? { ...p, ...changes } : p)));
    onPostUpdated?.(postId, changes);
  };
  const postProps = {
    onToggleLike: async (postId) => {
      const p = items.find((x) => x._id === postId);
      patchPost(postId, { liked: !p.liked, likeCount: (p.likeCount || 0) + (p.liked ? -1 : 1) });
      try {
        await api.toggleLike(postId);
      } catch {
        patchPost(postId, { liked: p.liked, likeCount: p.likeCount });
      }
    },
    onOpenTopic,
    onOpenAuthor,
    onUpdatePost: async (postId, content) => {
      await api.updatePost(postId, { content });
      patchPost(postId, { content });
    },
    onDeletePost: async (postId) => {
      await onDeletePost(postId);
      setItems((xs) => xs.filter((x) => x._id !== postId));
      loadToc();
    },
    onAcceptedChange: (postId, acceptedCommentId) => patchPost(postId, { acceptedCommentId }),
  };

  const subjectInfo = toc?.subjects.find((s) => s.subject === sel.subject);
  const chapterInfo = subjectInfo?.chapters.find((c) => c._id === sel.chapter);
  const title = !sel.subject ? translate("Toàn bộ sổ tay") : sel.chapter === "none" ? translate("{subject} · Chưa xếp chương", { subject: sel.subject }) : chapterInfo ? `${sel.subject} · ${chapterInfo.name}` : sel.subject;

  // Nhóm theo chương (theo thứ tự đã sắp), "Chưa xếp chương" ở cuối
  const groups = grouped && subjectInfo
    ? [...subjectInfo.chapters.map((c) => ({ key: c._id, name: c.name })), { key: null, name: translate("Chưa xếp chương") }]
        .map((g) => ({ ...g, items: items.filter((x) => String(x.notebook.chapterId || "") === String(g.key || "")) }))
        .filter((g) => g.items.length)
    : null;

  const entry = (x) => <NoteEntry key={x._id} entry={x} toc={toc} currentUser={currentUser} postProps={postProps} onChanged={onChanged} onRemoved={onRemoved} />;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2 mb-1">
          <NotebookPen size={20} color={C.mustardDeep} />
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>{translate("Sổ tay")}</div>
          <div className="ml-auto shrink-0">
            <AskAIButton
              prompt={translate("Kiểm tra tôi dựa trên các ghi chú và bài đã lưu trong Sổ tay: hỏi từng câu một và chữa sau mỗi câu trả lời của tôi")}
              context={{ notebook: { subject: sel.subject, chapter: chapterInfo?.name } }}
            >
              {translate("Ôn lại với AI")}
            </AskAIButton>
          </div>
        </div>
        <p className="text-sm" style={{ ...font, color: C.mute }}>
          {translate("Bài viết và tài liệu bạn lưu, kèm ghi chú của riêng bạn, xếp theo môn và chương. Chỉ mình bạn thấy sổ tay này.")}
        </p>
        <div className="mt-4 flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
          <Search size={15} color={C.mute} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={translate("Tìm trong sổ tay: ghi chú, nội dung bài, tên file...")} className="flex-1 min-w-0 bg-transparent outline-none text-sm" style={{ ...font, color: C.ink }} />
          {query && <button onClick={() => setQuery("")} style={{ color: C.mute }}><X size={15} /></button>}
        </div>
      </div>

      <div className="grid md:grid-cols-[220px_1fr] gap-4 items-start">
        <div className="md:sticky md:top-20">{toc ? <Toc toc={toc} sel={sel} onSelect={setSel} onChanged={loadToc} /> : <Loader2 className="animate-spin mx-auto" color={C.mute} size={18} />}</div>

        <div className="space-y-3 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="text-base font-semibold min-w-0 truncate" style={{ ...serif }}>{title}</div>
            <button onClick={() => setSort((s) => (s === "newest" ? "oldest" : "newest"))} className="ml-auto flex items-center gap-1 text-xs hover:opacity-70" style={{ ...font, color: C.ink2 }} title={translate("Đổi thứ tự")}>
              <ArrowDownUp size={12} /> {sort === "newest" ? translate("Mới lưu trước") : translate("Cũ trước")}
            </button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto">
            {TYPES.map((t) => (
              <button
                key={t.key}
                onClick={() => setType(t.key)}
                className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full"
                style={{ ...font, background: type === t.key ? C.ink : C.card, color: type === t.key ? C.paper : C.ink2, border: `1px solid ${type === t.key ? C.ink : C.line}` }}
              >
                {t.label}
                {counts?.[t.count] > 0 && <span style={{ opacity: 0.7 }}>{counts[t.count]}</span>}
              </button>
            ))}
          </div>

          {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}
          {loading ? (
            <div className="flex justify-center py-10"><Loader2 className="animate-spin" color={C.mute} size={22} /></div>
          ) : !items.length ? (
            <EmptyState
              icon={NotebookPen}
              title={query.trim() ? translate("Không tìm thấy") : toc?.total ? translate("Chưa có mục nào ở đây") : translate("Sổ tay còn trống")}
              body={
                query.trim()
                  ? translate("Không có mục nào khớp với \"{v}\".", { v: query.trim() })
                  : toc?.total
                  ? translate("Mở ghi chú của một bài (nút 🔖 dưới bài) để chuyển nó vào chương này.")
                  : translate("Bấm \"Lưu\" dưới bài viết hay hoặc 🔖 ở Thư viện, rồi thêm ghi chú và xếp vào chương để ôn lại.")
              }
            />
          ) : groups ? (
            groups.map((g) => (
              <section key={g.key || "none"} className="space-y-2">
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: g.key ? C.ink2 : C.mute }}>{g.name}</span>
                  <span className="flex-1 border-t" style={{ borderColor: C.line }} />
                  <span className="text-[11px]" style={{ ...mono, color: C.mute }}>{g.items.length}</span>
                </div>
                {g.items.map(entry)}
              </section>
            ))
          ) : (
            <>
              {items.map(entry)}
              {hasMore && (
                <div className="flex justify-center">
                  <button onClick={loadMore} className="text-sm font-semibold px-4 py-2 rounded-full" style={{ ...font, background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>{translate("Xem thêm")}</button>
                </div>
              )}
            </>
          )}
          {sel.subject && <SubjectTagHint subject={sel.subject} onOpenTopic={onOpenTopic} />}
        </div>
      </div>
    </div>
  );
}

// Gợi ý cuối trang môn: tìm thêm bài để lưu
function SubjectTagHint({ subject, onOpenTopic }) {
  return (
    <button onClick={() => onOpenTopic?.(subject)} className="flex items-center gap-1.5 text-xs hover:opacity-70 pt-2" style={{ ...font, color: C.mute }}>
      {translate("Tìm thêm bài môn")} <SubjectTag name={subject} /> {translate("để lưu vào sổ tay →")}
    </button>
  );
}
