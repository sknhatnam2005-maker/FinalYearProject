import React, { useState, useRef, useLayoutEffect } from "react";
import { translate, translate as tt } from "../i18n";
import { createPortal } from "react-dom";
import { SmilePlus, Plus, Pencil, ArrowLeft } from "lucide-react";
import { C } from "../constants";
import { EmojiPanel } from "./MediaPicker";

// Hàng cảm xúc mặc định. BE nhận mọi emoji nên tin nhắn có thể thả emoji bất kỳ (nút ＋).
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "😡"];
const NAMES = { "👍": translate("Thích"), "❤️": translate("Yêu thích"), "😂": "Haha", "😮": "Wow", "😢": translate("Buồn"), "😡": translate("Phẫn nộ") };

const font = { fontFamily: "'Inter', sans-serif" };
const QUICK_KEY = "gochoc_quick_reactions";

// Hàng cảm xúc nhanh của riêng mỗi người, lưu trên trình duyệt
function loadQuick() {
  try {
    const list = JSON.parse(localStorage.getItem(QUICK_KEY));
    if (Array.isArray(list) && list.length === REACTIONS.length && list.every((e) => typeof e === "string")) return list;
  } catch {
    // localStorage bị chặn hoặc dữ liệu hỏng → dùng mặc định
  }
  return REACTIONS;
}

function saveQuick(list) {
  try {
    localStorage.setItem(QUICK_KEY, JSON.stringify(list));
  } catch {
    // không lưu được thì chỉ có tác dụng tới khi tải lại trang
  }
}

export function myReaction(reactions = [], userId) {
  return reactions.find((r) => String(r.userId) === String(userId))?.emoji || null;
}

// Thả cảm xúc ngay trên giao diện rồi mới gửi lên BE; lỗi thì trả lại như cũ
export function toggleReactionLocal(reactions = [], userId, emoji) {
  const mine = myReaction(reactions, userId);
  const rest = reactions.filter((r) => String(r.userId) !== String(userId));
  return emoji && mine !== emoji ? [...rest, { userId, emoji }] : rest;
}

// Khung nổi gắn vào body (không bị khung chat có thanh cuộn cắt mất), đặt cạnh nút:
// ưu tiên mở lên trên, không đủ chỗ thì mở xuống dưới, và luôn nằm gọn trong màn hình.
function Floating({ anchorRef, align, onClose, className, style, children }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);

  useLayoutEffect(() => {
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect();
      const el = ref.current;
      if (!a || !el) return;
      const { width, height } = el.getBoundingClientRect();
      const gap = 6;
      const margin = 8;
      const top = a.top - gap - height >= margin ? a.top - gap - height : Math.min(a.bottom + gap, window.innerHeight - height - margin);
      const left = align === "right" ? a.right - width : a.left;
      setPos({
        top: Math.max(margin, top),
        left: Math.min(Math.max(margin, left), window.innerWidth - width - margin),
      });
    };
    place();
    // Kích thước khung đổi (vd. chuyển sang bảng emoji) hoặc trang cuộn → đặt lại
    const ro = new ResizeObserver(place);
    ro.observe(ref.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchorRef, align]);

  return createPortal(
    <>
      <div className="fixed inset-0 z-[60]" onClick={onClose} />
      <div
        ref={ref}
        className={`fixed z-[61] ${className}`}
        style={{ ...style, top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? "visible" : "hidden" }}
      >
        {children}
      </div>
    </>,
    document.body
  );
}

// Nút mặt cười mở hàng cảm xúc.
// custom: thêm nút ＋ (chọn emoji bất kỳ) và ✎ (đổi hàng cảm xúc nhanh của mình).
export function ReactionButton({ current, onPick, align = "left", size = 15, className = "", label, custom = false }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("quick"); // quick | more | edit
  const [quick, setQuick] = useState(custom ? loadQuick : () => REACTIONS);
  const [slot, setSlot] = useState(0); // ô đang sửa trong chế độ edit
  const anchorRef = useRef(null);

  const close = () => {
    setOpen(false);
    setMode("quick");
  };
  const pick = (e) => {
    onPick(e);
    close();
  };
  const replaceSlot = (e) => {
    // Emoji đã có trong hàng thì đổi chỗ cho nhau, tránh trùng
    const next = [...quick];
    const at = next.indexOf(e);
    if (at !== -1) next[at] = next[slot];
    next[slot] = e;
    setQuick(next);
    saveQuick(next);
    setSlot((s) => (s + 1) % next.length);
  };
  const resetQuick = () => {
    setQuick(REACTIONS);
    saveQuick(REACTIONS);
  };

  const iconBtn = (Icon, title, onClick) => (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="w-8 h-8 rounded-full flex items-center justify-center hover:opacity-70"
      style={{ background: C.paper, color: C.ink2 }}
    >
      <Icon size={16} />
    </button>
  );

  const panelStyle = { background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 6px 20px rgba(28,37,65,0.18)" };

  return (
    <span className="relative inline-flex">
      <button
        ref={anchorRef}
        type="button"
        onClick={() => {
          if (open) return close();
          if (custom) setQuick(loadQuick()); // có thể vừa sửa hàng nhanh ở tin khác
          setOpen(true);
        }}
        title={tt("Bày tỏ cảm xúc")}
        className={`flex items-center gap-1 hover:opacity-70 ${className}`}
        style={{ color: current ? C.ink : C.mute }}
      >
        {current ? <span style={{ fontSize: size }}>{current}</span> : <SmilePlus size={size} />}
        {label && <span>{tt(current ? NAMES[current] || translate("Đã thả") : label)}</span>}
      </button>
      {open && (
        <Floating
          anchorRef={anchorRef}
          align={align}
          onClose={close}
          style={panelStyle}
          className={mode === "quick" ? "flex items-center gap-0.5 px-1.5 py-1 rounded-full" : "w-[min(320px,calc(100vw-16px))] rounded-xl overflow-hidden"}
        >
          {mode === "quick" ? (
            <>
              {quick.map((e) => (
                <button
                  key={e}
                  type="button"
                  title={NAMES[e] || e}
                  onClick={() => pick(e)}
                  className="w-8 h-8 rounded-full text-xl flex items-center justify-center transition-transform hover:scale-125"
                  style={{ background: e === current ? C.paper : "transparent" }}
                >
                  {e}
                </button>
              ))}
              {custom && (
                <>
                  {/* Đang thả một emoji ngoài hàng nhanh → hiện thêm để bấm gỡ được */}
                  {current && !quick.includes(current) && (
                    <button
                      type="button"
                      onClick={() => pick(current)}
                      className="w-8 h-8 rounded-full text-xl flex items-center justify-center"
                      style={{ background: C.paper }}
                    >
                      {current}
                    </button>
                  )}
                  {iconBtn(Plus, tt("Chọn emoji khác"), () => setMode("more"))}
                </>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 px-2 py-1.5" style={{ borderBottom: `1px solid ${C.line}` }}>
                <button type="button" onClick={() => setMode("quick")} title={tt("Quay lại")} className="p-1 rounded hover:opacity-70" style={{ color: C.ink2 }}>
                  <ArrowLeft size={15} />
                </button>
                <span className="flex-1 text-xs font-semibold" style={{ ...font, color: C.ink }}>
                  {mode === "more" ? tt("Chọn cảm xúc") : tt("Tuỳ chỉnh hàng cảm xúc nhanh")}
                </span>
                {mode === "more" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSlot(0);
                      setMode("edit");
                    }}
                    className="flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-full hover:opacity-70"
                    style={{ ...font, background: C.paper, color: C.ink2 }}
                  >
                    <Pencil size={11} /> {tt("Tuỳ chỉnh")}
                  </button>
                ) : (
                  <button type="button" onClick={resetQuick} className="text-[11px] font-semibold px-2 py-1 rounded-full hover:opacity-70" style={{ ...font, color: C.mute }}>
                    {tt("Mặc định")}
                  </button>
                )}
              </div>
              {mode === "edit" && (
                <div className="px-2 pt-2 pb-1">
                  <div className="flex items-center justify-between gap-1">
                    {quick.map((e, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setSlot(i)}
                        className="w-10 h-10 rounded-full text-xl flex items-center justify-center"
                        style={{ background: C.paper, border: `2px solid ${i === slot ? C.ink : "transparent"}` }}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                  <div className="text-[11px] mt-1.5" style={{ ...font, color: C.mute }}>
                    {tt("Chọn một ô ở trên rồi bấm emoji bên dưới để thay.")}
                  </div>
                </div>
              )}
              <EmojiPanel onPick={mode === "edit" ? replaceSlot : pick} />
            </>
          )}
        </Floating>
      )}
    </span>
  );
}

// Các cảm xúc đã thả: "👍 2 ❤️ 1". Bấm vào cảm xúc của mình để gỡ, của người khác để thả giống họ.
export function ReactionSummary({ reactions = [], userId, onPick, names = {}, className = "" }) {
  if (!reactions.length) return null;
  // Gom theo emoji, giữ thứ tự emoji được thả lần đầu
  const groups = new Map();
  for (const r of reactions) groups.set(r.emoji, [...(groups.get(r.emoji) || []), r]);
  const counts = [...groups];
  const mine = myReaction(reactions, userId);
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {counts.map(([e, list]) => {
        // Tooltip: tên người đã thả (nếu biết), không thì chỉ số lượng
        const who = list.map((r) => (String(r.userId) === String(userId) ? tt("Bạn") : names[String(r.userId)])).filter(Boolean);
        return (
          <button
            key={e}
            type="button"
            onClick={() => onPick(e)}
            title={`${NAMES[e] || e}${who.length ? `: ${who.join(", ")}` : ""}`}
            className="flex items-center gap-0.5 text-[11px] font-semibold pl-1 pr-1.5 py-0.5 rounded-full hover:brightness-95"
            style={{
              ...font,
              background: e === mine ? C.highlight : C.card,
              border: `1px solid ${e === mine ? C.mustard : C.line}`,
              color: C.ink2,
              boxShadow: "0 1px 3px rgba(28,37,65,0.08)",
            }}
          >
            <span className="text-[13px] leading-none">{e}</span>
            {list.length}
          </button>
        );
      })}
    </span>
  );
}
