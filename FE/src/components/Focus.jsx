import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { Timer, Coffee } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import { translate, translate as tr } from "../i18n";

// Đồng hồ Pomodoro dùng chung cả app: sang trang khác vẫn chạy (hiện chip nhỏ ở góc),
// tải lại trang cũng không mất vì trạng thái được lưu trong localStorage.
// Nhãn trong MODES là câu gốc tiếng Việt, hiển thị qua tr(mode.label).
// Chỉ phiên tập trung được gửi lên BE để tính phút / chuỗi ngày; giờ nghỉ chỉ chạy ở FE.

const SETTINGS_KEY = "gochoc_focus_settings";
const TIMER_KEY = "gochoc_focus_timer";

export const MODES = {
  focus: { label: translate("Hẹn giờ"), color: C.coral, icon: Timer },
  short: { label: translate("Nghỉ ngắn"), color: C.green, icon: Coffee },
};

export const DEFAULT_SETTINGS = { focus: 25, short: 5, autoStartBreaks: true };

function load(key, fallback) {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key)) };
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // trình duyệt chặn lưu → chỉ mất khả năng khôi phục khi tải lại trang
  }
}

// status: idle | running | paused. Đang chạy thì lưu endAt; tạm dừng thì lưu remaining (giây)
const idleTimer = (mode, settings, extra = {}) => ({
  mode,
  status: "idle",
  duration: settings[mode] * 60,
  remaining: settings[mode] * 60,
  endAt: null,
  sessionId: null,
  userId: null,
  subject: "",
  ...extra,
});

export const remainingOf = (t, now = Date.now()) =>
  t.status === "running" ? Math.max(0, Math.ceil((t.endAt - now) / 1000)) : t.remaining;

export const formatClock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

// Ba tiếng "ting" ngắn khi hết giờ
function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach((at, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = i === 2 ? 1046 : 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.25);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch {
    // không có âm thanh cũng không sao
  }
}

function desktopNotify(body) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || document.visibilityState === "visible") return;
  try {
    new Notification(translate("Góc Học · Pomodoro"), { body });
  } catch {
    // một số trình duyệt di động không cho tạo Notification trực tiếp
  }
}

const FocusContext = createContext(null);

export function FocusProvider({ currentUserId, children }) {
  const [settings, setSettingsState] = useState(() => load(SETTINGS_KEY, DEFAULT_SETTINGS));
  // Đồng hồ lưu kèm userId: đăng nhập tài khoản khác thì không mang đồng hồ của người trước sang
  const [timer, setTimerState] = useState(() => {
    const fresh = idleTimer("focus", load(SETTINGS_KEY, DEFAULT_SETTINGS), { userId: currentUserId });
    const stored = load(TIMER_KEY, fresh);
    // Đồng hồ cũ đang ở chế độ đã bỏ (nghỉ dài) → bắt đầu lại
    return stored.userId === currentUserId && MODES[stored.mode] ? stored : fresh;
  });
  const [now, setNow] = useState(Date.now());
  const [stats, setStats] = useState(null);
  const [lastResult, setLastResult] = useState(null); // { minutes, streakExtended } của phiên vừa xong, để trang hiện thông báo
  const [error, setError] = useState("");
  const timerRef = useRef(timer);
  const finishing = useRef(false);

  const setTimer = useCallback((next) => {
    timerRef.current = typeof next === "function" ? next(timerRef.current) : next;
    save(TIMER_KEY, timerRef.current);
    setTimerState(timerRef.current);
  }, []);

  const setSettings = (patch) => {
    const next = { ...settings, ...patch };
    setSettingsState(next);
    save(SETTINGS_KEY, next);
    // Đang rảnh thì áp dụng thời lượng mới ngay
    if (timerRef.current.status === "idle") setTimer((t) => ({ ...t, duration: next[t.mode] * 60, remaining: next[t.mode] * 60 }));
  };

  const refreshStats = useCallback(() => api.getFocusStats().then(setStats).catch(() => {}), []);
  useEffect(() => {
    if (currentUserId) refreshStats();
  }, [currentUserId, refreshStats]);

  // Gửi phiên tập trung lên BE (hết giờ hoặc dừng sớm); lỗi mạng thì bỏ qua, không chặn đồng hồ
  const finishSession = async (t, focusedSeconds) => {
    if (!t.sessionId) return null;
    try {
      const r = await api.finishFocus(t.sessionId, focusedSeconds);
      setStats(r.stats);
      return r;
    } catch (err) {
      if (err.status !== 409 && err.status !== 404) setError(err.message);
      return null;
    }
  };

  const start = async () => {
    const t = timerRef.current;
    if (t.status === "running") return;
    setError("");
    if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission().catch(() => {});
    let sessionId = t.sessionId;
    if (t.mode === "focus" && !sessionId) {
      try {
        sessionId = (await api.startFocus(Math.round(t.duration / 60), t.subject)).sessionId;
      } catch (err) {
        setError(err.message);
        return;
      }
    }
    setTimer((cur) => ({ ...cur, status: "running", sessionId, endAt: Date.now() + cur.remaining * 1000 }));
  };

  const pause = () =>
    setTimer((t) => (t.status === "running" ? { ...t, status: "paused", remaining: remainingOf(t), endAt: null } : t));

  // Dừng hẳn: phiên tập trung dừng sớm vẫn được tính số phút đã học
  const stop = async () => {
    const t = timerRef.current;
    const focused = t.duration - remainingOf(t);
    setTimer(idleTimer("focus", settings, { subject: t.subject, userId: t.userId }));
    if (t.mode === "focus") {
      const r = await finishSession(t, focused);
      if (r?.minutes) setLastResult({ minutes: r.minutes, streakExtended: r.streakExtended, early: true });
    }
  };

  // Bỏ qua giờ nghỉ → về phiên tập trung
  const skipBreak = () => setTimer((t) => idleTimer("focus", settings, { subject: t.subject, userId: t.userId }));

  const switchMode = (mode) => {
    if (timerRef.current.status !== "idle") return;
    setTimer((t) => idleTimer(mode, settings, { subject: t.subject, userId: t.userId }));
  };

  const setSubject = (subject) => setTimer((t) => ({ ...t, subject }));

  // Hết giờ: phiên tập trung → nghỉ; giờ nghỉ → phiên tập trung tiếp theo
  const complete = async () => {
    if (finishing.current) return;
    finishing.current = true;
    const t = timerRef.current;
    chime();
    try {
      if (t.mode === "focus") {
        setTimer(idleTimer("short", settings, { subject: t.subject, userId: t.userId }));
        if (settings.autoStartBreaks) setTimer((cur) => ({ ...cur, status: "running", endAt: Date.now() + cur.remaining * 1000 }));
        const r = await finishSession(t, t.duration);
        if (r) setLastResult({ minutes: r.minutes, streakExtended: r.streakExtended });
        desktopNotify(tr("Xong {n} phút tập trung! Nghỉ {m} phút nhé.", { n: Math.round(t.duration / 60), m: settings.short }));
      } else {
        setTimer(idleTimer("focus", settings, { subject: t.subject, userId: t.userId }));
        desktopNotify(tr("Hết giờ nghỉ. Sẵn sàng cho phiên tiếp theo?"));
      }
    } finally {
      finishing.current = false;
    }
  };

  // Nhịp 1 giây khi đang chạy (cả lúc vừa tải lại trang mà endAt đã qua → hoàn thành luôn)
  useEffect(() => {
    if (timer.status !== "running") return;
    const tick = () => {
      setNow(Date.now());
      if (remainingOf(timerRef.current) <= 0) complete();
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timer.status, timer.endAt, settings]);

  // Mở nhiều tab: tab nào bấm thì các tab khác cập nhật theo
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== TIMER_KEY || !e.newValue) return;
      try {
        const next = JSON.parse(e.newValue);
        if (next.userId !== currentUserId) return;
        timerRef.current = next;
        setTimerState(next);
      } catch {
        // dữ liệu hỏng → bỏ qua
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [currentUserId]);

  const remaining = remainingOf(timer, now);

  // Hiện thời gian còn lại trên tiêu đề tab
  useEffect(() => {
    if (timer.status === "idle") return;
    const original = document.title.replace(/^[⏱☕⏸] \d+:\d+ · /, "");
    const icon = timer.status === "paused" ? "⏸" : timer.mode === "focus" ? "⏱" : "☕";
    document.title = `${icon} ${formatClock(remaining)} · ${original}`;
    return () => {
      document.title = original;
    };
  }, [timer.status, timer.mode, remaining]);

  const value = {
    settings,
    setSettings,
    timer,
    remaining,
    stats,
    refreshStats,
    lastResult,
    clearLastResult: () => setLastResult(null),
    error,
    start,
    pause,
    stop,
    skipBreak,
    switchMode,
    setSubject,
  };
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

export const useFocus = () => useContext(FocusContext);

// Chip nổi ở góc khi đang hẹn giờ mà người dùng ở trang khác
export function FocusMini({ onOpen }) {
  const { timer, remaining } = useFocus();
  if (timer.status === "idle") return null;
  const mode = MODES[timer.mode];
  const Icon = mode.icon;
  return (
    <button
      onClick={onOpen}
      className="fixed z-40 left-4 bottom-20 md:bottom-4 flex items-center gap-2 pl-3 pr-4 py-2 rounded-full shadow-lg hover:opacity-90"
      style={{ background: C.card, border: `1px solid ${alpha(mode.color, "66")}`, fontFamily: "'IBM Plex Mono', monospace" }}
      title={tr("Mở Pomodoro")}
    >
      <Icon size={16} color={mode.color} />
      <span className="text-sm font-semibold tabular-nums" style={{ color: timer.status === "paused" ? C.mute : C.ink }}>
        {formatClock(remaining)}
      </span>
      <span className="text-[11px]" style={{ color: C.mute, fontFamily: "'Inter', sans-serif" }}>
        {tr(timer.status === "paused" ? translate("Tạm dừng") : mode.label)}
      </span>
    </button>
  );
}
