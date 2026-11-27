import React, { useState } from "react";
import { BarChart3, Plus, X, Check, Loader2 } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

const MAX_OPTIONS = 6;
const DURATIONS = [
  { value: "", label: translate("Không giới hạn") },
  { value: 1, label: translate("1 ngày") },
  { value: 3, label: translate("3 ngày") },
  { value: 7, label: translate("7 ngày") },
  { value: 30, label: translate("30 ngày") },
  { value: "custom", label: translate("Tuỳ chỉnh...") },
];

// Giá trị cho <input type="datetime-local"> theo giờ máy người dùng: "YYYY-MM-DDTHH:mm"
const toLocalInput = (date) => {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};
// Mặc định khi chọn "Tuỳ chỉnh": tròn giờ của ngày mai
const defaultCustomEnd = () => {
  const d = new Date(Date.now() + 24 * 3600 * 1000);
  d.setMinutes(0, 0, 0);
  return toLocalInput(d);
};
const MIN_CUSTOM_MS = 5 * 60 * 1000; // khớp với BE/polls.js
const MAX_CUSTOM_MS = 365 * 24 * 3600 * 1000;

export const EMPTY_POLL = { options: ["", ""], multiple: false, durationDays: "", customEnd: "" };

export const formatEnd = (date) =>
  new Date(date).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" });

// Lỗi của bình chọn đang soạn (null nếu hợp lệ) — khớp với BE/polls.js
export function pollError(poll) {
  const texts = poll.options.map((t) => t.trim()).filter(Boolean);
  if (texts.length < 2) return translate("Bình chọn cần ít nhất 2 phương án");
  if (new Set(texts.map((t) => t.toLowerCase())).size !== texts.length) return translate("Các phương án không được trùng nhau");
  if (poll.durationDays === "custom") {
    const left = new Date(poll.customEnd) - Date.now();
    if (!poll.customEnd || isNaN(left)) return translate("Chọn ngày giờ kết thúc bình chọn");
    if (left < MIN_CUSTOM_MS) return translate("Thời điểm kết thúc phải sau hiện tại ít nhất 5 phút");
    if (left > MAX_CUSTOM_MS) return translate("Bình chọn kéo dài tối đa 1 năm");
  }
  return null;
}

export const pollPayload = (poll) => ({
  options: poll.options.map((t) => t.trim()).filter(Boolean),
  multiple: poll.multiple,
  ...(poll.durationDays === "custom"
    ? { endsAt: new Date(poll.customEnd).toISOString() }
    : { durationDays: poll.durationDays || undefined }),
});

// Khung soạn bình chọn trong ô đăng bài
export function PollEditor({ value, onChange, onRemove }) {
  const setOption = (i, text) => onChange({ ...value, options: value.options.map((o, j) => (j === i ? text : o)) });
  const removeOption = (i) => onChange({ ...value, options: value.options.filter((_, j) => j !== i) });
  const inputStyle = { ...font, background: C.card, border: `1px solid ${C.line}`, color: C.ink };

  return (
    <div className="mt-3 rounded-xl p-3 space-y-2" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
      <div className="flex items-center gap-2">
        <BarChart3 size={15} color={C.green} />
        <span className="flex-1 text-xs font-semibold" style={{ ...font, color: C.ink }}>
          {translate("Bình chọn")} <span style={{ color: C.mute, fontWeight: 400 }}>{translate("· nội dung bài viết là câu hỏi")}</span>
        </span>
        <button type="button" onClick={onRemove} title={translate("Bỏ bình chọn")} className="p-1 rounded-full hover:opacity-70" style={{ color: C.mute }}>
          <X size={15} />
        </button>
      </div>

      {value.options.map((text, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <input
            value={text}
            onChange={(e) => setOption(i, e.target.value)}
            onKeyDown={(e) => {
              // Enter ở phương án cuối → thêm phương án mới
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (i === value.options.length - 1 && text.trim() && value.options.length < MAX_OPTIONS) {
                  onChange({ ...value, options: [...value.options, ""] });
                }
              }
            }}
            maxLength={80}
            autoFocus={i === value.options.length - 1 && i >= 2}
            placeholder={translate("Phương án {v}", { v: i + 1 })}
            className="flex-1 min-w-0 px-3 py-2 rounded-lg text-sm outline-none"
            style={inputStyle}
          />
          {value.options.length > 2 && (
            <button type="button" onClick={() => removeOption(i)} title={translate("Xoá phương án")} className="p-1 rounded-full hover:opacity-70" style={{ color: C.mute }}>
              <X size={14} />
            </button>
          )}
        </div>
      ))}

      <div className="flex items-center gap-3 flex-wrap pt-0.5">
        {value.options.length < MAX_OPTIONS && (
          <button
            type="button"
            onClick={() => onChange({ ...value, options: [...value.options, ""] })}
            className="flex items-center gap-1 text-xs font-semibold hover:opacity-70"
            style={{ ...font, color: C.ink2 }}
          >
            <Plus size={13} /> {translate("Thêm phương án")}
          </button>
        )}
        <label className="flex items-center gap-1.5 text-xs cursor-pointer" style={{ ...font, color: C.ink2 }}>
          <input type="checkbox" checked={value.multiple} onChange={(e) => onChange({ ...value, multiple: e.target.checked })} />
          {translate("Cho chọn nhiều")}
        </label>
        <label className="flex items-center gap-1.5 text-xs ml-auto" style={{ ...font, color: C.ink2 }}>
          {translate("Thời hạn")}
          <select
            value={value.durationDays}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "custom") onChange({ ...value, durationDays: "custom", customEnd: value.customEnd || defaultCustomEnd() });
              else onChange({ ...value, durationDays: v ? Number(v) : "" });
            }}
            className="px-2 py-1 rounded-lg text-xs outline-none"
            style={inputStyle}
          >
            {DURATIONS.map((d) => (
              <option key={d.label} value={d.value}>{d.label}</option>
            ))}
          </select>
        </label>
      </div>

      {value.durationDays === "custom" && (
        <label className="flex items-center gap-2 flex-wrap text-xs" style={{ ...font, color: C.ink2 }}>
          {translate("Kết thúc lúc")}
          <input
            type="datetime-local"
            value={value.customEnd}
            min={toLocalInput(new Date(Date.now() + MIN_CUSTOM_MS))}
            max={toLocalInput(new Date(Date.now() + MAX_CUSTOM_MS))}
            onChange={(e) => onChange({ ...value, customEnd: e.target.value })}
            className="px-2 py-1 rounded-lg text-xs outline-none"
            style={inputStyle}
          />
          {value.customEnd && !pollError({ ...value, options: ["a", "b"] }) && (
            <span style={{ color: C.mute }}>({timeLeft(new Date(value.customEnd)).toLowerCase()})</span>
          )}
        </label>
      )}
    </div>
  );
}

function timeLeft(endsAt) {
  const ms = new Date(endsAt) - Date.now();
  if (ms <= 0) return translate("Đã kết thúc");
  if (ms < 3600000) return translate("Còn {v} phút", { v: Math.ceil(ms / 60000) });
  const h = Math.ceil(ms / 3600000);
  if (h < 24) return translate("Còn {h} giờ", { h });
  return translate("Còn {v} ngày", { v: Math.ceil(h / 24) });
}

// Bình chọn hiển thị trong bài viết
export function PollView({ postId, poll: initial, currentUser, isOwner }) {
  const [poll, setPoll] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const me = String(currentUser?.id || currentUser?._id || "");
  const hasVoted = (o) => o.votes.some((v) => String(v) === me);
  const mine = poll.options.filter(hasVoted).map((o) => o._id);
  const voted = mine.length > 0;
  const ended = poll.endsAt && new Date(poll.endsAt) <= new Date();
  const voters = new Set(poll.options.flatMap((o) => o.votes.map(String))).size;
  const choosing = !ended && (!voted || editing);
  const showResults = !choosing || isOwner;

  const vote = async (optionIds) => {
    setSending(true);
    setError("");
    try {
      const r = await api.votePoll(postId, optionIds);
      setPoll(r.poll);
      setEditing(false);
      setPicked([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  const clickOption = (o) => {
    if (!choosing || sending) return;
    if (!poll.multiple) return vote([o._id]);
    setPicked((p) => (p.includes(o._id) ? p.filter((x) => x !== o._id) : [...p, o._id]));
  };

  const startEdit = () => {
    setPicked(mine);
    setEditing(true);
  };

  return (
    <div className="mt-3 rounded-xl p-3 space-y-2" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
      {poll.options.map((o) => {
        const count = o.votes.length;
        const pct = voters ? Math.round((count / voters) * 100) : 0;
        const selected = choosing ? picked.includes(o._id) : hasVoted(o);
        return (
          <button
            key={o._id}
            type="button"
            onClick={() => clickOption(o)}
            disabled={!choosing || sending}
            className="relative w-full overflow-hidden rounded-lg text-left disabled:cursor-default"
            style={{ background: C.card, border: `1.5px solid ${selected ? C.green : C.line}` }}
          >
            {showResults && (
              <span
                className="absolute inset-y-0 left-0 transition-all duration-500"
                style={{ width: `${pct}%`, background: selected ? `${alpha(C.green, "2e")}` : `${alpha(C.ink, "12")}` }}
              />
            )}
            <span className="relative flex items-center gap-2 px-3 py-2">
              {choosing && (
                <span
                  className={`w-4 h-4 shrink-0 flex items-center justify-center ${poll.multiple ? "rounded" : "rounded-full"}`}
                  style={{ border: `1.5px solid ${selected ? C.green : C.mute}`, background: selected ? C.green : "transparent" }}
                >
                  {selected && <Check size={11} color="#fff" strokeWidth={3} />}
                </span>
              )}
              {!choosing && hasVoted(o) && <Check size={15} color={C.green} strokeWidth={3} className="shrink-0" />}
              <span className="flex-1 min-w-0 text-sm break-words" style={{ ...font, color: C.ink, fontWeight: selected ? 600 : 400 }}>
                {o.text}
              </span>
              {showResults && (
                <span className="text-xs font-semibold shrink-0" style={{ ...mono, color: C.ink2 }} title={translate("{count} lượt chọn", { count })}>
                  {pct}%
                </span>
              )}
            </span>
          </button>
        );
      })}

      {error && <div className="text-xs" style={{ ...font, color: C.coral }}>{error}</div>}

      <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[11px] pt-0.5" style={{ ...font, color: C.mute }}>
        <span>{voters} {translate("người đã bình chọn")}</span>
        {poll.multiple && <span>{translate("· Chọn nhiều")}</span>}
        {poll.endsAt && <span title={translate("Kết thúc lúc {v}", { v: formatEnd(poll.endsAt) })}>· {timeLeft(poll.endsAt)}</span>}
        <span className="ml-auto flex items-center gap-3">
          {sending && <Loader2 size={13} className="animate-spin" />}
          {choosing && poll.multiple && (
            <button
              type="button"
              onClick={() => vote(picked)}
              disabled={!picked.length || sending}
              className="text-xs font-semibold px-3 py-1 rounded-full disabled:opacity-40"
              style={{ background: C.ink, color: C.paper }}
            >
              {translate("Bình chọn")}
            </button>
          )}
          {editing && (
            <button type="button" onClick={() => setEditing(false)} className="font-semibold hover:opacity-70" style={{ color: C.ink2 }}>
              {translate("Huỷ")}
            </button>
          )}
          {!ended && voted && !editing && (
            <>
              <button type="button" onClick={startEdit} className="font-semibold hover:opacity-70" style={{ color: C.ink2 }}>
                {translate("Đổi lựa chọn")}
              </button>
              <button type="button" onClick={() => vote([])} disabled={sending} className="font-semibold hover:opacity-70" style={{ color: C.coral }}>
                {translate("Rút lại")}
              </button>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
