import React, { useState, useEffect, useRef } from "react";
import { ArrowLeft, Loader2, ExternalLink, Layers, CalendarClock, BookOpenCheck } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import { RichText } from "./Markup";
import { AskAIButton } from "./Assistant";
import SubjectTag from "./SubjectTag";

import { translate } from "../i18n";
// Ôn thẻ kiểu Anki: xem mặt trước → "Hiện đáp án" → tự chấm Lại / Khó / Tốt / Dễ.
// Lịch ôn tính ở BE (BE/srs.js); mỗi nút hiện trước bao lâu nữa gặp lại thẻ.

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif", color: C.ink };

const LEARN_AHEAD = 20 * 60_000; // khớp SRS.learnAhead ở BE
const RATINGS = [
  { value: 1, label: translate("Lại"), hint: translate("Quên rồi"), color: C.coral },
  { value: 2, label: translate("Khó"), hint: translate("Nhớ nhưng chật vật"), color: C.mustardDeep },
  { value: 3, label: translate("Tốt"), hint: translate("Nhớ được"), color: C.green },
  { value: 4, label: translate("Dễ"), hint: translate("Quá dễ"), color: C.ink2 },
];

// "1 phút", "10 phút", "3 ngày", "2,5 tháng"
export function formatInterval(ms) {
  const min = Math.round(ms / 60_000);
  if (min < 60) return translate("{v} phút", { v: Math.max(1, min) });
  const hours = Math.round(ms / 3_600_000);
  if (hours < 24) return translate("{hours} giờ", { hours });
  const days = Math.round(ms / 86_400_000);
  if (days < 30) return translate("{days} ngày", { days });
  if (days < 365) return translate("{v} tháng", { v: (days / 30).toFixed(1).replace(".0", "").replace(".", ",") });
  return translate("{v} năm", { v: (days / 365).toFixed(1).replace(".0", "").replace(".", ",") });
}

// "hôm nay 14:30", "ngày mai", "thứ Hai 10/11"
export function formatDue(date) {
  const d = new Date(date);
  const today = new Date();
  const dayDiff = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(today).setHours(0, 0, 0, 0)) / 86_400_000);
  if (dayDiff <= 0) return translate("hôm nay {v}", { v: d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) });
  if (dayDiff === 1) return translate("ngày mai");
  return d.toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "numeric" });
}

const kindOf = (c) => (c.state === "new" ? "new" : c.state === "review" ? "review" : "learning");
const KIND_COLOR = { new: "#3B82F6", learning: C.coral, review: C.green };

// Chọn thẻ tiếp theo: thẻ đang học đã tới giờ → thẻ trong hàng → (hết hàng) thẻ đang học sớm hơn giờ hẹn
function pickNext(queue, pending, now = Date.now()) {
  const ready = pending.filter((c) => new Date(c.due) <= now).sort((a, b) => new Date(a.due) - new Date(b.due));
  if (ready.length) return { card: ready[0], from: "pending" };
  if (queue.length) return { card: queue[0], from: "queue" };
  const later = [...pending].sort((a, b) => new Date(a.due) - new Date(b.due));
  return later.length ? { card: later[0], from: "pending" } : { card: null };
}

export function ReviewSession({ deckId = null, title = translate("Ôn tập hôm nay"), onExit, onOpenPost }) {
  const [queue, setQueue] = useState(null);
  const [pending, setPending] = useState([]);
  const [current, setCurrent] = useState(null);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stats, setStats] = useState({ reviewed: 0, again: 0 });
  const [nextDue, setNextDue] = useState(null);
  const changed = useRef(false);

  useEffect(() => {
    api
      .srsQueue(deckId)
      .then((r) => {
        const first = pickNext(r.cards, []);
        setCurrent(first.card);
        setQueue(first.card ? r.cards.slice(1) : []);
        setNextDue(r.summary.nextDue);
      })
      .catch((err) => setError(err.message));
  }, [deckId]);

  const rate = async (rating) => {
    if (!current || !revealed || busy) return;
    setBusy(true);
    setError("");
    try {
      const { card } = await api.srsReview(current.deckId, current.cardId, rating);
      changed.current = true;
      setStats((s) => ({ reviewed: s.reviewed + 1, again: s.again + (rating === 1 ? 1 : 0) }));
      // Thẻ còn đang học (gặp lại trong vài phút) → giữ lại trong lượt này
      const stillLearning = card.state !== "review" && new Date(card.due) - Date.now() <= LEARN_AHEAD;
      const nextPending = stillLearning ? [...pending, { ...current, ...card }] : pending;
      if (!stillLearning && (!nextDue || new Date(card.due) < new Date(nextDue))) setNextDue(card.due);
      const next = pickNext(queue, nextPending);
      setPending(next.from === "pending" ? nextPending.filter((c) => c !== next.card) : nextPending);
      if (next.from === "queue") setQueue((q) => q.slice(1));
      setCurrent(next.card);
      setRevealed(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // Phím tắt như Anki: Space / Enter hiện đáp án, rồi Space = Tốt; 1–4 chấm điểm
  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        if (!revealed) setRevealed(true);
        else rate(3);
      } else if (revealed && ["1", "2", "3", "4"].includes(e.key)) rate(Number(e.key));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const exit = () => onExit?.(changed.current);
  const header = (
    <div className="flex items-center gap-3">
      <button onClick={exit} className="flex items-center gap-1.5 text-sm hover:opacity-70 shrink-0" style={{ ...font, color: C.ink2 }}>
        <ArrowLeft size={16} /> {translate("Thoát")}
      </button>
      <span className="flex-1 min-w-0 text-sm font-semibold truncate text-center" style={{ ...font, color: C.ink }}>{title}</span>
      <span className="w-14 shrink-0" />
    </div>
  );

  if (error && !queue) {
    return (
      <div className="space-y-4">
        {header}
        <div className="text-sm px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>
      </div>
    );
  }
  if (!queue) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="animate-spin" color={C.mute} size={22} />
      </div>
    );
  }

  if (!current) {
    return (
      <div className="space-y-4">
        {header}
        <div className="rounded-2xl p-8 text-center space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
          <div className="text-4xl">{stats.reviewed ? "🎉" : "✅"}</div>
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>{stats.reviewed ? translate("Xong lượt ôn hôm nay!") : translate("Không còn thẻ nào cần ôn")}</div>
          {stats.reviewed > 0 && (
            <p className="text-sm" style={{ ...font, color: C.ink2 }}>
              {translate("Bạn đã ôn")} <b>{stats.reviewed}</b> {translate("lượt")}{stats.again > 0 && <>{translate(", trong đó")} <b>{stats.again}</b> {translate("lần bấm \"Lại\"")}</>}.
            </p>
          )}
          <p className="text-sm flex items-center justify-center gap-1.5" style={{ ...font, color: C.mute }}>
            <CalendarClock size={14} />
            {nextDue ? <>{translate("Lần ôn tiếp theo:")} <b style={{ color: C.ink2 }}>{formatDue(nextDue)}</b> {translate("— Góc Học sẽ nhắc bạn.")}</> : translate("Thêm thẻ mới để bắt đầu lịch ôn.")}
          </p>
          <button onClick={exit} className="text-sm font-semibold px-5 py-2 rounded-full" style={{ ...font, background: C.ink, color: C.paper }}>
            Xong
          </button>
        </div>
      </div>
    );
  }

  // Đếm còn lại theo loại (giống Anki: xanh dương = mới, đỏ = đang học, xanh lá = đến hạn ôn)
  const remaining = [current, ...queue, ...pending];
  const counts = { new: 0, learning: 0, review: 0 };
  remaining.forEach((c) => counts[kindOf(c)]++);
  const kind = kindOf(current);

  return (
    <div className="space-y-4">
      {header}
      <div className="flex items-center justify-center gap-4 text-sm font-semibold" style={mono}>
        {[
          ["new", translate("Mới")],
          ["learning", translate("Đang học")],
          ["review", translate("Ôn lại")],
        ].map(([k, label]) => (
          <span key={k} title={label} className="flex items-center gap-1" style={{ color: KIND_COLOR[k], textDecoration: k === kind ? "underline" : "none", textUnderlineOffset: 4 }}>
            {counts[k]} <span className="text-[11px] font-normal" style={{ color: C.mute }}>{label}</span>
          </span>
        ))}
      </div>

      <div className="rounded-3xl p-6 min-h-[260px] flex flex-col" style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 6px 24px rgba(28,37,65,.08)" }}>
        {!deckId && (
          <div className="flex items-center gap-2 mb-3 min-w-0">
            <SubjectTag name={current.subject} />
            <span className="text-xs truncate" style={{ ...font, color: C.mute }}>{current.deckTitle}</span>
          </div>
        )}
        <div className="text-lg sm:text-xl text-center whitespace-pre-wrap break-words" style={{ ...serif, fontWeight: 600 }}>
          <RichText text={current.front} hashtags={false} />
        </div>
        {revealed ? (
          <>
            <div className="my-4 border-t" style={{ borderColor: C.line }} />
            {/* Đáp án ngắn (một công thức, một từ) căn giữa và to như mặt trước; đáp án dài căn trái cho dễ đọc */}
            <div
              className={`whitespace-pre-wrap break-words ${current.back.length <= 80 && !current.back.includes("\n") ? "text-center text-lg sm:text-xl" : "text-left text-[15px]"}`}
              style={{ ...font, color: C.ink2 }}
            >
              <RichText text={current.back} hashtags={false} />
            </div>
            {current.source?.postId && onOpenPost && (
              <button
                onClick={() => onOpenPost(current.source.postId, { commentId: current.source.commentId })}
                className="self-start mt-3 flex items-center gap-1 text-xs hover:opacity-70"
                style={{ ...font, color: C.green }}
              >
                <ExternalLink size={12} /> {translate("Xem bài gốc")}
              </button>
            )}
            <AskAIButton
              variant="link"
              size={12}
              className="self-start mt-2 text-xs"
              prompt={translate("Giải thích thêm về thẻ này: vì sao đáp án như vậy, mẹo ghi nhớ và một ví dụ")}
              context={{ card: { front: current.front, back: current.back, subject: current.subject, deckTitle: current.deckTitle } }}
            >
              {translate("Giải thích thêm")}
            </AskAIButton>
          </>
        ) : (
          <div className="flex-1" />
        )}
      </div>

      {revealed ? (
        <div className="grid grid-cols-4 gap-2">
          {RATINGS.map((r) => (
            <button
              key={r.value}
              onClick={() => rate(r.value)}
              disabled={busy}
              title={translate("{hint} — phím {value}", { hint: r.hint, value: r.value })}
              className="flex flex-col items-center py-2.5 rounded-2xl hover:opacity-90 disabled:opacity-50"
              style={{ ...font, background: alpha(r.color, "14"), border: `1px solid ${alpha(r.color, "55")}` }}
            >
              <span className="text-[11px]" style={{ ...mono, color: C.mute }}>{formatInterval(current.previews[r.value])}</span>
              <span className="text-sm font-semibold" style={{ color: r.color }}>{r.label}</span>
            </button>
          ))}
        </div>
      ) : (
        <button
          onClick={() => setRevealed(true)}
          className="w-full py-3 rounded-2xl text-sm font-semibold hover:opacity-90"
          style={{ ...font, background: C.ink, color: C.paper }}
        >
          {translate("Hiện đáp án")} <span className="text-[11px] opacity-60" style={mono}>Space</span>
        </button>
      )}
      <p className="text-center text-[11px]" style={{ ...font, color: C.mute }}>
        {revealed ? translate("Tự chấm thật lòng: thẻ khó sẽ gặp lại sớm, thẻ dễ giãn ra lâu hơn. Phím 1–4 hoặc Space = Tốt.") : translate("Nhớ lại đáp án trong đầu trước, rồi mới mở.")}
      </p>
      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}
    </div>
  );
}

// Khung "Ôn tập hôm nay" ở đầu trang Thẻ ôn tập
export function TodayPanel({ summary, onReviewAll, onReviewDeck }) {
  if (!summary) return null;
  const total = summary.due + summary.newToday;
  return (
    <div className="rounded-2xl p-4" style={{ background: total ? alpha(C.green, "10") : C.card, border: `1px solid ${total ? alpha(C.green, "55") : C.line}` }}>
      <div className="flex items-center gap-3 flex-wrap">
        <BookOpenCheck size={20} color={C.green} />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold" style={{ ...font, color: C.ink }}>{translate("Ôn tập hôm nay")}</div>
          <div className="text-xs" style={{ ...font, color: C.ink2 }}>
            {total ? (
              <>
                <b style={{ color: KIND_COLOR.review }}>{summary.due}</b> {translate("thẻ đến hạn ·")} <b style={{ color: KIND_COLOR.new }}>{summary.newToday}</b> {translate("thẻ mới")}
                <span style={{ color: C.mute }}> {translate("· khoảng")} {Math.max(1, Math.round((summary.due * 8 + summary.newToday * 20) / 60))} {translate("phút")}</span>
              </>
            ) : (
              <>{translate("Đã ôn xong!")} {summary.nextDue && <>{translate("Lần tiếp theo:")} {formatDue(summary.nextDue)}.</>}</>
            )}
          </div>
        </div>
        {total > 0 && (
          <button onClick={onReviewAll} className="text-sm font-semibold px-4 py-2 rounded-full hover:opacity-90 shrink-0" style={{ ...font, background: C.green, color: "#fff" }}>
            {translate("Ôn tất cả")}
          </button>
        )}
      </div>
      {total > 0 && summary.decks.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {summary.decks.slice(0, 6).map((d) => (
            <button
              key={d.deckId}
              onClick={() => onReviewDeck(d)}
              className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full hover:opacity-80 min-w-0"
              style={{ ...font, background: C.card, border: `1px solid ${C.line}`, color: C.ink2 }}
            >
              <Layers size={12} />
              <span className="truncate max-w-[160px]">{d.title}</span>
              {d.due > 0 && <b style={{ color: KIND_COLOR.review }}>{d.due}</b>}
              {d.new > 0 && <b style={{ color: KIND_COLOR.new }}>+{d.new}</b>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
