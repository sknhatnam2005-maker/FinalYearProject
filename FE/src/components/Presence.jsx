import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { Check, ChevronDown } from "lucide-react";
import { C } from "../constants";
import { api } from "../api";
import { translate, useT } from "../i18n";

// Trạng thái trực tuyến dùng chung cả app:
// - Gửi nhịp lên BE mỗi phút; không đụng chuột / bàn phím IDLE_MS (hoặc ẩn tab) thì báo đang vắng.
// - usePresence(ids) lấy trạng thái người khác, dùng chung bộ nhớ đệm và tự làm mới định kỳ.

const HEARTBEAT_MS = 60 * 1000;
const IDLE_MS = 5 * 60 * 1000;
const REFRESH_MS = 30 * 1000;

export const PRESENCE = {
  active: { label: "Đang hoạt động", color: "#3BA55D", desc: "Mọi người thấy bạn đang online" },
  idle: { label: "Vắng mặt", color: "#E8A33D", desc: "Bạn đang tạm rời đi" },
  busy: { label: "Bận", color: "#E5484D", desc: "Đang học, không muốn bị làm phiền" },
  inactive: { label: "Không hoạt động", color: "#9AA0A6", desc: "Ẩn trạng thái, hiện như đang offline" },
};
// Thứ tự trong menu chọn (inactive hiện là "Ẩn" vì là lựa chọn của chính mình)
const CHOICES = ["active", "idle", "busy", "inactive"];
const CHOICE_LABEL = { inactive: "Ẩn trạng thái" };

// "Hoạt động 5 phút trước" / "Hoạt động 3 giờ trước" / "Hoạt động 2 ngày trước"
export function lastActiveText(p) {
  if (!p) return "";
  if (p.status !== "inactive") return translate(PRESENCE[p.status].label);
  if (!p.lastActiveAt) return translate("Không hoạt động");
  const min = Math.max(1, Math.round((Date.now() - new Date(p.lastActiveAt)) / 60000));
  if (min < 60) return translate("Hoạt động {n} phút trước", { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return translate("Hoạt động {n} giờ trước", { n: h });
  const d = Math.round(h / 24);
  return d <= 30 ? translate("Hoạt động {n} ngày trước", { n: d }) : translate("Không hoạt động");
}

const PresenceContext = createContext(null);

export function PresenceProvider({ currentUserId, children }) {
  const [me, setMe] = useState(null); // { chosen, status, lastActiveAt }
  const [cache, setCache] = useState({}); // id → { status, lastActiveAt }
  const watched = useRef(new Map()); // id → số component đang theo dõi
  const lastInput = useRef(Date.now());
  const wasIdle = useRef(false);

  const isIdleNow = () => document.visibilityState === "hidden" || Date.now() - lastInput.current > IDLE_MS;

  const beat = useCallback(() => {
    wasIdle.current = isIdleNow();
    api.presenceHeartbeat(wasIdle.current).then(setMe).catch(() => {});
  }, []);

  // Nhịp định kỳ + nhịp ngay khi vừa quay lại sau lúc vắng (để người khác thấy online lại sớm)
  useEffect(() => {
    if (!currentUserId) return;
    beat();
    const id = setInterval(beat, HEARTBEAT_MS);
    const onInput = () => {
      lastInput.current = Date.now();
      if (wasIdle.current && document.visibilityState === "visible") beat();
    };
    const onVisible = () => document.visibilityState === "visible" && onInput();
    const events = ["mousemove", "keydown", "pointerdown", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, onInput, { passive: true }));
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      events.forEach((e) => window.removeEventListener(e, onInput));
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [currentUserId, beat]);

  const setStatus = async (status) => {
    setMe((m) => ({ ...m, chosen: status }));
    try {
      setMe(await api.setPresence(status));
    } catch {
      beat();
    }
  };

  const refresh = useCallback(async () => {
    const ids = [...watched.current.keys()];
    if (!ids.length) return;
    try {
      const map = await api.getPresence(ids);
      setCache((c) => ({ ...c, ...map }));
    } catch {
      // mất mạng thì giữ trạng thái cũ
    }
  }, []);

  useEffect(() => {
    const id = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(id);
  }, [refresh]);

  const watch = useCallback(
    (ids) => {
      const fresh = ids.filter((id) => !watched.current.has(id));
      ids.forEach((id) => watched.current.set(id, (watched.current.get(id) || 0) + 1));
      if (fresh.length) api.getPresence(fresh).then((map) => setCache((c) => ({ ...c, ...map }))).catch(() => {});
      return () =>
        ids.forEach((id) => {
          const n = watched.current.get(id) - 1;
          n > 0 ? watched.current.set(id, n) : watched.current.delete(id);
        });
    },
    []
  );

  return <PresenceContext.Provider value={{ me, setStatus, cache, watch, currentUserId }}>{children}</PresenceContext.Provider>;
}

export const useMyPresence = () => useContext(PresenceContext);

// Trạng thái của danh sách người dùng → { [id]: { status, lastActiveAt } }
export function usePresence(ids) {
  const ctx = useContext(PresenceContext);
  const key = [...new Set(ids.filter(Boolean).map(String))].sort().join(",");
  useEffect(() => {
    if (!ctx || !key) return;
    return ctx.watch(key.split(","));
  }, [key]);
  if (!ctx) return {};
  // Chính mình: lấy từ nhịp gần nhất cho khớp ngay khi vừa đổi
  const me = ctx.me && { status: ctx.me.status, lastActiveAt: ctx.me.lastActiveAt };
  return me ? { ...ctx.cache, [String(ctx.currentUserId)]: me } : ctx.cache;
}

// Chấm tròn trạng thái, đặt đè góc dưới phải avatar (cha cần position: relative)
export function PresenceDot({ status, size = 12, ring = C.card, className = "" }) {
  if (!status) return null;
  const p = PRESENCE[status];
  return (
    <span
      title={translate(p.label)}
      className={`absolute bottom-0 right-0 rounded-full ${className}`}
      style={{ width: size, height: size, background: status === "inactive" ? ring : p.color, border: `${Math.max(2, size / 5)}px solid ${status === "inactive" ? p.color : ring}`, boxShadow: `0 0 0 2px ${ring}` }}
    />
  );
}

// Avatar kèm chấm trạng thái
export function WithPresence({ status, size = 40, dotSize, children }) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {children}
      <PresenceDot status={status} size={dotSize || Math.max(10, Math.round(size * 0.3))} />
    </span>
  );
}

// Nút chọn trạng thái của chính mình (đặt ở đầu trang Tin nhắn)
export function PresencePicker({ align = "left" }) {
  const ctx = useContext(PresenceContext);
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!ctx) return null;
  const chosen = ctx.me?.chosen || "active";
  // Đang chọn "Đang hoạt động" nhưng máy báo vắng → hiện đúng trạng thái người khác thấy
  const shown = chosen === "active" && ctx.me?.status === "idle" ? "idle" : chosen;
  const font = { fontFamily: "'Inter', sans-serif" };
  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-xs font-semibold pl-2 pr-1.5 py-1 rounded-full hover:opacity-80"
        style={{ ...font, background: C.paper, color: C.ink2, border: `1px solid ${C.line}` }}
        title={t("Đổi trạng thái của bạn")}
      >
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: PRESENCE[shown].color }} />
        {t(CHOICE_LABEL[shown] || PRESENCE[shown].label)}
        <ChevronDown size={13} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            className={`absolute ${align === "right" ? "right-0" : "left-0"} top-9 w-64 rounded-2xl overflow-hidden z-40 py-1`}
            style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 8px 24px rgba(28,37,65,0.14)" }}
          >
            {CHOICES.map((key) => (
              <button
                key={key}
                onClick={() => {
                  ctx.setStatus(key);
                  setOpen(false);
                }}
                className="w-full flex items-start gap-3 px-3.5 py-2.5 text-left hover:brightness-95"
                style={{ background: chosen === key ? C.highlight : C.card }}
              >
                <span className="relative w-3.5 h-3.5 mt-0.5 shrink-0">
                  <PresenceDot status={key} size={14} ring={chosen === key ? C.highlight : C.card} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold" style={{ ...font, color: C.ink }}>{t(CHOICE_LABEL[key] || PRESENCE[key].label)}</span>
                  <span className="block text-[11.5px]" style={{ ...font, color: C.mute }}>{t(PRESENCE[key].desc)}</span>
                </span>
                {chosen === key && <Check size={15} color={C.green} className="mt-0.5" />}
              </button>
            ))}
            {chosen === "active" && (
              <p className="px-3.5 py-2 text-[11px]" style={{ ...font, color: C.mute, borderTop: `1px solid ${C.line}` }}>
                {t("Không dùng máy 5 phút sẽ tự chuyển sang Vắng mặt.")}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
