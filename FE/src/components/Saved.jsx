import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { translate, translate as tt } from "../i18n";
import { Bookmark, NotebookPen, X, Loader2, Plus, Trash2 } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import SubjectPicker from "./SubjectPicker";
import { RichText, MarkupTools, MarkupPreview } from "./Markup";

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

// Sổ tay dùng chung cho mọi nơi hiện bài viết (Bảng tin, Chủ đề, Thư viện, Sổ tay...):
// entries: postId → { note, subject, chapterId }. Bấm "Lưu" lưu ngay rồi gợi ý thêm ghi chú;
// bấm lại vào bài đã lưu mở hộp ghi chú (bỏ lưu nằm trong hộp, tránh lỡ tay mất ghi chú).
const SavedContext = createContext({ isSaved: () => false, entryOf: () => null, openNote: () => {}, setEntry: () => {}, removeEntry: async () => {} });

export function SavedProvider({ currentUserId, children }) {
  const [entries, setEntries] = useState(() => new Map());
  const [toast, setToast] = useState(null); // { postId, subject }
  const [editing, setEditing] = useState(null); // { postId, subject } đang mở hộp ghi chú
  const toastTimer = useRef(null);

  useEffect(() => {
    if (!currentUserId) return;
    api.getBookmarkIds().then((list) => setEntries(new Map(list.map((e) => [e.postId, e])))).catch(() => {});
  }, [currentUserId]);

  const setEntry = useCallback((postId, entry) => {
    setEntries((m) => {
      const next = new Map(m);
      entry ? next.set(postId, { ...m.get(postId), ...entry, postId }) : next.delete(postId);
      return next;
    });
  }, []);

  const isSaved = useCallback((postId) => entries.has(postId), [entries]);
  const entryOf = useCallback((postId) => entries.get(postId) || null, [entries]);

  const save = async (postId, subject) => {
    setEntry(postId, { note: "", subject, chapterId: null });
    clearTimeout(toastTimer.current);
    setToast({ postId, subject });
    toastTimer.current = setTimeout(() => setToast(null), 5000);
    try {
      const { entry } = await api.savePost(postId);
      setEntry(postId, entry);
    } catch (err) {
      setEntry(postId, null);
      setToast(null);
      alert(err.message);
    }
  };

  const removeEntry = useCallback(async (postId) => {
    const old = entries.get(postId);
    setEntry(postId, null);
    try {
      await api.unsavePost(postId);
    } catch (err) {
      setEntry(postId, old);
      alert(err.message);
    }
  }, [entries]);

  // Bấm nút Lưu: chưa lưu → lưu ngay; đã lưu → mở ghi chú
  const onSaveClick = (postId, subject) => (entries.has(postId) ? setEditing({ postId, subject }) : save(postId, subject));
  const openNote = useCallback((postId, subject) => setEditing({ postId, subject }), []);

  return (
    <SavedContext.Provider value={{ isSaved, entryOf, onSaveClick, openNote, setEntry, removeEntry }}>
      {children}
      {toast && !editing && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 pl-4 pr-2 py-2 rounded-full shadow-lg" style={{ ...font, background: C.ink, color: C.paper }}>
          <Bookmark size={15} fill={C.mustard} color={C.mustard} />
          <span className="text-sm">{tt("Đã lưu vào Sổ tay")}</span>
          <button
            onClick={() => {
              setEditing(toast);
              setToast(null);
            }}
            className="text-sm font-semibold px-3 py-1 rounded-full"
            style={{ background: C.mustard, color: "#1C2541" }}
          >
            {tt("Ghi chú & xếp chương")}
          </button>
          <button onClick={() => setToast(null)} className="p-1 opacity-70 hover:opacity-100" title={tt("Đóng")}><X size={14} /></button>
        </div>
      )}
      {editing && <NoteDialog postId={editing.postId} fallbackSubject={editing.subject} onClose={() => setEditing(null)} />}
    </SavedContext.Provider>
  );
}

export const useSaved = () => useContext(SavedContext);

// Chọn chương của một môn (kèm tạo chương mới ngay tại chỗ)
export function ChapterSelect({ subject, value, onChange, chapters, onCreated, className = "" }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const create = async () => {
    try {
      const ch = await api.createChapter(subject, name);
      onCreated?.(ch);
      onChange(ch._id);
      setAdding(false);
      setName("");
      setError("");
    } catch (err) {
      setError(err.message);
    }
  };
  const style = { ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink };
  if (adding) {
    return (
      <div className={className}>
        <div className="flex gap-1.5">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                create();
              }
              if (e.key === "Escape") setAdding(false);
            }}
            maxLength={80}
            placeholder={tt("vd. Chương 3: Đạo hàm")}
            className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-sm outline-none"
            style={style}
          />
          <button onClick={create} disabled={!name.trim()} className="text-xs font-semibold px-3 rounded-lg disabled:opacity-40" style={{ ...font, background: C.ink, color: C.paper }}>{tt("Tạo")}</button>
          <button onClick={() => setAdding(false)} className="px-1" style={{ color: C.mute }}><X size={15} /></button>
        </div>
        {error && <div className="text-xs mt-1" style={{ color: C.coral }}>{error}</div>}
      </div>
    );
  }
  return (
    <div className={`flex gap-1.5 ${className}`}>
      <select value={value || ""} onChange={(e) => onChange(e.target.value || null)} className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-sm outline-none" style={style}>
        <option value="">{tt("Chưa xếp chương")}</option>
        {chapters.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
      </select>
      <button onClick={() => setAdding(true)} className="flex items-center gap-1 text-xs font-semibold px-2.5 rounded-lg hover:opacity-80 shrink-0" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }} title={tt("Thêm chương mới cho môn này")}>
        <Plus size={13} /> {tt("Chương")}
      </button>
    </div>
  );
}

// Hộp ghi chú của một bài đã lưu: ghi chú riêng + môn + chương; bỏ khỏi sổ tay
function NoteDialog({ postId, fallbackSubject, onClose }) {
  const { entryOf, setEntry, removeEntry } = useSaved();
  const entry = entryOf(postId);
  const [note, setNote] = useState(entry?.note || "");
  const [subject, setSubject] = useState(entry?.subject || fallbackSubject || "");
  const [chapterId, setChapterId] = useState(entry?.chapterId || null);
  const [toc, setToc] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const noteRef = useRef(null);

  useEffect(() => {
    api.getNotebookToc().then(setToc).catch(() => setToc({ subjects: [] }));
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const chapters = toc?.subjects.find((s) => s.subject === subject)?.chapters || [];
  const addChapter = (ch) =>
    setToc((t) => {
      const has = t.subjects.some((s) => s.subject === ch.subject);
      const subjects = has
        ? t.subjects.map((s) => (s.subject === ch.subject ? { ...s, chapters: [...s.chapters, { ...ch, count: 0 }] } : s))
        : [...t.subjects, { subject: ch.subject, count: 0, chapters: [{ ...ch, count: 0 }] }];
      return { ...t, subjects };
    });

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      // Đổi môn thì chương đã chọn phải thuộc môn mới (ChapterSelect đã lọc); gửi chapterId sau subject để BE xếp đúng
      const body = { note, ...(subject !== entry?.subject && { subject }), chapterId };
      const { entry: saved } = entry ? await api.updateBookmark(postId, body) : await api.savePost(postId, body);
      setEntry(postId, saved);
      onClose();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const remove = async () => {
    if (entry?.note && !window.confirm(tt("Bỏ bài này khỏi sổ tay? Ghi chú của bạn cũng sẽ bị xoá."))) return;
    await removeEntry(postId);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(10,12,20,0.55)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl p-5 space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2">
          <NotebookPen size={18} color={C.mustardDeep} />
          <span className="text-lg flex-1" style={{ fontFamily: "'Fraunces', serif", fontWeight: 700, color: C.ink }}>{tt("Ghi chú trong sổ tay")}</span>
          <button onClick={onClose} className="p-1 hover:opacity-70" style={{ color: C.mute }}><X size={18} /></button>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold" style={{ ...font, color: C.ink2 }}>{tt("Ghi chú của bạn")} <span className="font-normal" style={{ color: C.mute }}>— {tt("chỉ mình bạn thấy")}</span></span>
            <MarkupTools inputRef={noteRef} value={note} setValue={setNote} size={26} />
          </div>
          <textarea
            ref={noteRef}
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={5}
            maxLength={5000}
            placeholder={tt("Ý chính, chỗ còn thắc mắc, công thức cần nhớ, bài này dùng cho đề nào...")}
            className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-y"
            style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
          />
          <MarkupPreview text={note} className="mt-1.5" />
        </div>
        <div className="grid sm:grid-cols-[1fr_1.4fr] gap-2">
          <label className="block">
            <span className="block text-xs font-semibold mb-1" style={{ ...font, color: C.ink2 }}>{tt("Môn")}</span>
            <SubjectPicker
              all
              value={subject}
              onChange={(s) => {
                setSubject(s);
                setChapterId(null);
              }}
            />
          </label>
          <label className="block">
            <span className="block text-xs font-semibold mb-1" style={{ ...font, color: C.ink2 }}>{tt("Chương")}</span>
            {toc ? (
              <ChapterSelect subject={subject} value={chapterId} onChange={setChapterId} chapters={chapters} onCreated={addChapter} />
            ) : (
              <Loader2 size={16} className="animate-spin" color={C.mute} />
            )}
          </label>
        </div>
        {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}
        <div className="flex items-center gap-2 pt-1">
          {entry && (
            <button onClick={remove} className="flex items-center gap-1 text-xs font-semibold hover:opacity-70" style={{ ...font, color: C.coral }}>
              <Trash2 size={13} /> {tt("Bỏ khỏi sổ tay")}
            </button>
          )}
          <button onClick={onClose} className="ml-auto text-sm font-semibold px-4 py-2 rounded-full hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>{tt("Huỷ")}</button>
          <button onClick={save} disabled={saving} className="flex items-center gap-1.5 text-sm font-semibold px-5 py-2 rounded-full disabled:opacity-50" style={{ ...font, background: C.ink, color: C.paper }}>
            {saving && <Loader2 size={14} className="animate-spin" />} {tt("Lưu")}
          </button>
        </div>
      </div>
    </div>
  );
}

// Nút lưu: chưa lưu → lưu vào sổ tay; đã lưu → mở ghi chú
export function SaveButton({ postId, subject, withLabel = true, size = 16, className = "" }) {
  const { isSaved, entryOf, onSaveClick } = useSaved();
  const saved = isSaved(postId);
  const hasNote = !!entryOf(postId)?.note;
  return (
    <button
      type="button"
      onClick={() => onSaveClick(postId, subject)}
      title={saved ? tt("Mở ghi chú trong sổ tay") : tt("Lưu vào sổ tay")}
      className={`flex items-center gap-1.5 text-sm hover:opacity-70 ${className}`}
      style={{ color: saved ? C.mustard : C.mute, fontFamily: "'Inter', sans-serif" }}
    >
      {hasNote ? <NotebookPen size={size} /> : <Bookmark size={size} fill={saved ? C.mustard : "none"} />}
      {withLabel && tt(saved ? (hasNote ? translate("Có ghi chú") : translate("Đã lưu")) : translate("Lưu"))}
    </button>
  );
}

// Ghi chú của mình hiện ngay dưới bài (ở mọi nơi), bấm để sửa
export function MyNote({ postId, subject }) {
  const { entryOf, openNote } = useSaved();
  const [expanded, setExpanded] = useState(false);
  const note = entryOf(postId)?.note;
  if (!note) return null;
  const long = note.length > 280 || note.split("\n").length > 4;
  return (
    <div className="mt-3 rounded-xl px-3 py-2" style={{ background: alpha(C.mustard, "12"), borderLeft: `3px solid ${C.mustard}` }}>
      <div className="flex items-center gap-1.5 mb-0.5">
        <NotebookPen size={12} color={C.mustardDeep} />
        <span className="text-[11px] font-semibold" style={{ ...mono, color: C.mustardDeep }}>{tt("Ghi chú của bạn")}</span>
        <button onClick={() => openNote(postId, subject)} className="ml-auto text-[11px] hover:opacity-70" style={{ ...font, color: C.ink2 }}>{tt("Sửa")}</button>
      </div>
      <div className={`text-sm whitespace-pre-line break-words ${!expanded && long ? "line-clamp-4" : ""}`} style={{ ...font, color: C.ink2 }}>
        <RichText text={note} hashtags={false} />
      </div>
      {long && (
        <button onClick={() => setExpanded((v) => !v)} className="text-[11px] mt-0.5 hover:opacity-70" style={{ ...font, color: C.mute }}>
          {expanded ? tt("Thu gọn") : tt("Xem thêm")}
        </button>
      )}
    </div>
  );
}
