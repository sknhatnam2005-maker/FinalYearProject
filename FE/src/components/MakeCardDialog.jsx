import React, { useState, useEffect } from "react";
import { X, Layers, Loader2, CheckCircle2, ArrowLeftRight } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import { MarkupPreview } from "./Markup";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const MAX_SIDE = 2000;

// Gợi ý mặt thẻ từ nội dung:
//  - câu trả lời: mặt trước = câu hỏi, mặt sau = câu trả lời
//  - bài viết thường: dòng đầu (hoặc câu đầu) làm mặt trước, phần còn lại làm mặt sau
export function draftFromPost(post, comment) {
  const clean = (s) => (s || "").trim().slice(0, MAX_SIDE);
  if (comment) return { front: clean(post.content), back: clean(comment.content) };
  const text = clean(post.content);
  const firstLine = text.split("\n")[0];
  const cut = firstLine.length <= 150 ? firstLine.length : Math.max(firstLine.indexOf(". ") + 1, 0) || 150;
  const front = text.slice(0, cut).trim();
  const back = text.slice(cut).trim();
  return back ? { front, back } : { front: text, back: "" };
}

// Hộp thoại tạo thẻ: sửa 2 mặt, chọn bộ của mình (mặc định "Ôn tập <môn>" riêng tư) → vào lịch ôn ngay
export default function MakeCardDialog({ post, comment = null, onClose }) {
  const [front, setFront] = useState(() => draftFromPost(post, comment).front);
  const [back, setBack] = useState(() => draftFromPost(post, comment).back);
  const [decks, setDecks] = useState(null);
  const [deckId, setDeckId] = useState(""); // "" = bộ "Ôn tập <môn>"
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const autoTitle = translate("Ôn tập {subject}", { subject: post.subject });

  useEffect(() => {
    api
      .getDecks({ scope: "mine" })
      .then((r) => {
        // Bộ cùng môn lên đầu; bộ "Ôn tập <môn>" đã có thì dùng chính nó cho lựa chọn mặc định
        const list = r.decks.filter((d) => d.title !== autoTitle || d.subject !== post.subject);
        list.sort((a, b) => (b.subject === post.subject) - (a.subject === post.subject));
        setDecks(list);
      })
      .catch(() => setDecks([]));
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const save = async () => {
    if (!front.trim() || !back.trim()) return setError(translate("Thẻ cần có cả {v}.", { v: front.trim() ? translate("mặt sau") : translate("mặt trước") }));
    setSaving(true);
    setError("");
    try {
      const r = await api.createCardFromPost({
        front,
        back,
        postId: post._id,
        commentId: comment?._id,
        ...(deckId ? { deckId } : { subject: post.subject }),
      });
      setDone(r.deck);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const field = (label, value, setValue, rows) => (
    <label className="block">
      <span className="flex justify-between text-xs font-semibold mb-1" style={{ ...font, color: C.ink2 }}>
        {label}
        <span className="font-normal" style={{ ...mono, color: value.length > MAX_SIDE ? C.coral : C.mute }}>{value.length}/{MAX_SIDE}</span>
      </span>
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        rows={rows}
        className="w-full rounded-xl px-3 py-2 text-sm outline-none resize-y"
        style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
      />
      <MarkupPreview text={value} className="mt-1.5" />
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(10,12,20,0.55)" }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2 mb-1">
          <Layers size={18} color={C.green} />
          <span className="text-lg flex-1" style={{ fontFamily: "'Fraunces', serif", fontWeight: 700, color: C.ink }}>{translate("Tạo thẻ ôn tập")}</span>
          <button onClick={onClose} className="p-1 rounded hover:opacity-70" style={{ color: C.mute }} title={translate("Đóng")}>
            <X size={18} />
          </button>
        </div>

        {done ? (
          <div className="py-6 text-center space-y-2">
            <CheckCircle2 size={36} color={C.green} className="mx-auto" />
            <div className="text-sm" style={{ ...font, color: C.ink }}>
              {translate("Đã thêm vào bộ")} <b>{done.title}</b> ({done.cardCount} {translate("thẻ).")}
            </div>
            <p className="text-xs" style={{ ...font, color: C.mute }}>
              {translate("Thẻ sẽ xuất hiện trong lượt \"Ôn tập hôm nay\". Sau đó Góc Học tự nhắc bạn ôn lại đúng lúc sắp quên: 1 ngày, 3 ngày, 1 tuần, rồi giãn dần.")}
            </p>
            <button onClick={onClose} className="mt-2 text-sm font-semibold px-5 py-2 rounded-full" style={{ ...font, background: C.ink, color: C.paper }}>
              Xong
            </button>
          </div>
        ) : (
          <>
            <p className="text-xs mb-4" style={{ ...font, color: C.mute }}>
              {translate("Viết gọn để ôn nhanh: mặt trước là câu hỏi bạn muốn tự trả lời, mặt sau là ý chính cần nhớ. Hỗ trợ $công thức$ và code.")}
            </p>
            <div className="space-y-3">
              {field(translate("Mặt trước — câu hỏi"), front, setFront, 3)}
              <div className="flex justify-center -my-1">
                <button
                  type="button"
                  onClick={() => {
                    setFront(back);
                    setBack(front);
                  }}
                  className="flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full hover:opacity-80"
                  style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}
                >
                  <ArrowLeftRight size={11} /> {translate("Đổi mặt")}
                </button>
              </div>
              {field(translate("Mặt sau — đáp án"), back, setBack, 5)}

              <label className="block">
                <span className="block text-xs font-semibold mb-1" style={{ ...font, color: C.ink2 }}>{translate("Thêm vào bộ")}</span>
                <select
                  value={deckId}
                  onChange={(e) => setDeckId(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-sm outline-none"
                  style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
                >
                  <option value="">{autoTitle} {translate("(riêng tư)")}</option>
                  {(decks || []).map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.title} · {d.subject} · {d.cardCount} {translate("thẻ")}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {error && <div className="mt-3 text-xs px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}

            <div className="flex justify-end gap-2 mt-4">
              <button onClick={onClose} className="text-sm font-semibold px-4 py-2 rounded-full hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>
                {translate("Huỷ")}
              </button>
              <button
                onClick={save}
                disabled={saving || !decks}
                className="flex items-center gap-1.5 text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-50"
                style={{ ...font, background: C.green, color: "#fff" }}
              >
                {saving && <Loader2 size={14} className="animate-spin" />} {translate("Tạo thẻ")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
