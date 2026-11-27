import React, { useState, useEffect, useRef } from "react";
import { Timer, Play, Pause, Square, SkipForward, Settings2, Flame, Trophy, Loader2, Users, Globe, X } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import EmptyState from "./EmptyState";
import { useFocus, MODES, formatClock } from "./Focus";
import { AskAIButton } from "./Assistant";
import { translate, translate as tr } from "../i18n";

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif", color: C.ink };

const PERIODS = [
  { key: "week", label: translate("Tuần này") },
  { key: "month", label: translate("Tháng này") },
  { key: "all", label: translate("Mọi lúc") },
  { key: "streak", label: translate("Chuỗi ngày") },
];
const SCOPES = [
  { key: "all", label: translate("Mọi người@@focus"), icon: Globe },
  { key: "friends", label: translate("Bạn bè"), icon: Users },
];
const WEEKDAYS = ["T2@@weekday", "T3@@weekday", "T4@@weekday", "T5@@weekday", "T6@@weekday", "T7@@weekday", "CN@@weekday"];
const MEDALS = ["#E8A33D", "#A7A9AC", "#C07A47"];

export function formatMinutes(min) {
  if (min < 60) return tr("{n} phút", { n: min });
  const h = Math.floor(min / 60);
  return min % 60 ? tr("{h} giờ {m} phút", { h, m: min % 60 }) : tr("{h} giờ", { h });
}

function Pill({ active, onClick, children, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full disabled:opacity-40"
      style={{
        ...font,
        background: active ? C.ink : C.card,
        color: active ? C.paper : C.ink2,
        border: `1px solid ${active ? C.ink : C.line}`,
      }}
    >
      {children}
    </button>
  );
}

function Card({ children, className = "" }) {
  return (
    <div className={`rounded-2xl p-5 ${className}`} style={{ background: C.card, border: `1px solid ${C.line}` }}>
      {children}
    </div>
  );
}

// Vòng tròn đếm ngược
function Ring({ progress, color, children }) {
  const r = 108;
  const len = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto" style={{ width: 240, height: 240 }}>
      <svg width="240" height="240" viewBox="0 0 240 240" className="-rotate-90">
        <circle cx="120" cy="120" r={r} fill="none" stroke={C.line} strokeWidth="10" />
        <circle
          cx="120"
          cy="120"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={len}
          strokeDashoffset={len * (1 - progress)}
          style={{ transition: "stroke-dashoffset 1s linear" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

function SettingsPanel({ onClose }) {
  const { settings, setSettings } = useFocus();
  const field = (key, label, min, max) => (
    <label className="flex items-center justify-between gap-3 text-sm" style={{ ...font, color: C.ink2 }}>
      {label}
      <span className="flex items-center gap-1.5">
        <input
          type="number"
          min={min}
          max={max}
          value={settings[key]}
          onChange={(e) => {
            const v = Math.round(Number(e.target.value));
            if (v >= min && v <= max) setSettings({ [key]: v });
          }}
          className="w-16 px-2 py-1 rounded-lg text-right outline-none"
          style={{ ...mono, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
        />
        <span className="text-xs w-8" style={{ color: C.mute }}>{tr("phút")}</span>
      </span>
    </label>
  );
  return (
    <div className="mt-4 rounded-xl p-4 space-y-2.5 text-left" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold" style={{ ...font, color: C.ink }}>{tr("Cài đặt")}</span>
        <button onClick={onClose} className="hover:opacity-70" style={{ color: C.mute }}><X size={15} /></button>
      </div>
      {field("focus", tr("Thời gian tập trung"), 5, 90)}
      {field("short", tr("Nghỉ ngắn"), 1, 30)}
      <label className="flex items-center justify-between gap-3 text-sm cursor-pointer" style={{ ...font, color: C.ink2 }}>
        {tr("Tự bắt đầu giờ nghỉ")}
        <input type="checkbox" checked={settings.autoStartBreaks} onChange={(e) => setSettings({ autoStartBreaks: e.target.checked })} />
      </label>
      <p className="text-[11px] pt-1" style={{ ...font, color: C.mute }}>{tr("Thay đổi áp dụng từ phiên tiếp theo.")}</p>
    </div>
  );
}

function TimerCard({ subjects }) {
  const { settings, timer, remaining, start, pause, stop, skipBreak, switchMode, setSubject, error, lastResult, clearLastResult } = useFocus();
  const [showSettings, setShowSettings] = useState(false);
  const [starting, setStarting] = useState(false);
  const mode = MODES[timer.mode];
  const idle = timer.status === "idle";
  const running = timer.status === "running";
  const elapsed = timer.duration - remaining;

  // Thông báo kết quả phiên vừa xong tự ẩn sau ít giây
  useEffect(() => {
    if (!lastResult) return;
    const t = setTimeout(clearLastResult, 8000);
    return () => clearTimeout(t);
  }, [lastResult]);

  const handleStart = async () => {
    setStarting(true);
    await start();
    setStarting(false);
  };

  const handleStop = () => {
    if (timer.mode === "focus" && elapsed >= 60) {
      if (!window.confirm(tr("Dừng phiên này? {n} phút đã học vẫn được tính.", { n: Math.floor(elapsed / 60) }))) return;
    }
    stop();
  };

  return (
    <Card className="text-center">
      <div className="flex justify-center gap-1.5 mb-5 overflow-x-auto">
        {Object.entries(MODES).map(([key, m]) => (
          <Pill key={key} active={timer.mode === key} onClick={() => switchMode(key)} disabled={!idle && timer.mode !== key}>
            {tr(m.label)}
          </Pill>
        ))}
      </div>

      <Ring progress={timer.duration ? elapsed / timer.duration : 0} color={mode.color}>
        <div className="text-[56px] leading-none font-semibold tabular-nums" style={{ ...mono, color: C.ink }}>
          {formatClock(remaining)}
        </div>
        {timer.status === "paused" && (
          <div className="mt-2 text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>
            {tr("Tạm dừng")}
          </div>
        )}
      </Ring>

      {timer.mode === "focus" && (
        <div className="mt-4 max-w-xs mx-auto">
          <select
            value={timer.subject}
            onChange={(e) => setSubject(e.target.value)}
            disabled={!idle}
            className="w-full px-3 py-2 rounded-xl text-sm outline-none disabled:opacity-60"
            style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: timer.subject ? C.ink : C.mute }}
          >
            <option value="">{tr("Đang học môn gì? (không bắt buộc)")}</option>
            {[...new Set([timer.subject, ...subjects].filter(Boolean))].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      )}

      <div className="flex items-center justify-center gap-2 mt-5">
        {running ? (
          <button onClick={pause} className="flex items-center gap-2 px-6 py-2.5 rounded-full text-sm font-semibold hover:opacity-90" style={{ ...font, background: C.ink, color: C.paper }}>
            <Pause size={16} /> {tr("Tạm dừng")}
          </button>
        ) : (
          <button
            onClick={handleStart}
            disabled={starting}
            className="flex items-center gap-2 px-6 py-2.5 rounded-full text-sm font-semibold hover:opacity-90 disabled:opacity-60"
            style={{ ...font, background: mode.color, color: "#fff" }}
          >
            {starting ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
            {tr(idle ? translate("Bắt đầu") : translate("Tiếp tục@@timer"))}
          </button>
        )}
        {timer.mode === "focus" ? (
          !idle && (
            <button onClick={handleStop} className="flex items-center gap-1.5 px-4 py-2.5 rounded-full text-sm font-semibold hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>
              <Square size={14} /> {tr("Dừng")}
            </button>
          )
        ) : (
          <button onClick={skipBreak} className="flex items-center gap-1.5 px-4 py-2.5 rounded-full text-sm font-semibold hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>
            <SkipForward size={14} /> {tr("Bỏ qua@@break")}
          </button>
        )}
        <button
          onClick={() => setShowSettings((v) => !v)}
          className="p-2.5 rounded-full hover:opacity-70"
          style={{ color: showSettings ? C.ink : C.mute, border: `1px solid ${C.line}` }}
          title={tr("Cài đặt")}
        >
          <Settings2 size={16} />
        </button>
      </div>

      {lastResult && (
        <div className="mt-4 text-sm px-3 py-2 rounded-xl" style={{ ...font, background: `${alpha(C.green, "18")}`, color: C.greenDeep }}>
          {tr(lastResult.early ? translate("Đã dừng sớm") : translate("Hoàn thành phiên"))} · <b>{tr("+{n} phút", { n: lastResult.minutes })}</b>
          {lastResult.streakExtended && <> · 🔥 {tr("Giữ được chuỗi ngày học!")}</>}
        </div>
      )}
      {error && <div className="mt-4 text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
    </Card>
  );
}

function StreakCard() {
  const { stats } = useFocus();
  if (!stats) {
    return (
      <Card className="flex justify-center">
        <Loader2 className="animate-spin" color={C.mute} size={20} />
      </Card>
    );
  }
  const { streak, today, goalMinutes, days } = stats;
  const left = Math.max(0, goalMinutes - today.minutes);
  const week = days.slice(-7);
  const weekMinutes = week.reduce((s, d) => s + d.minutes, 0);
  // Lưới 4 tuần, mỗi cột là một thứ trong tuần; ô đầu tiên lùi về thứ Hai
  const firstDow = (new Date(`${days[0].day}T00:00:00Z`).getUTCDay() + 6) % 7;
  const cells = [...Array(firstDow).fill(null), ...days];
  const shade = (m) => (m <= 0 ? C.line : m < goalMinutes ? `${alpha(C.coral, "55")}` : m < goalMinutes * 3 ? `${alpha(C.coral, "aa")}` : C.coral);

  return (
    <Card>
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0" style={{ background: streak.current ? `${alpha(C.coral, "1a")}` : C.paper }}>
          <Flame size={30} color={streak.current ? C.coral : C.mute} fill={streak.studiedToday ? C.coral : "none"} />
        </div>
        <div className="min-w-0">
          <div className="text-2xl" style={{ ...serif, fontWeight: 700 }}>
            {tr("{n} ngày liên tiếp", { n: streak.current })}
          </div>
          <div className="text-xs" style={{ ...mono, color: C.mute }}>{tr("Kỷ lục: {n} ngày", { n: streak.longest })}</div>
        </div>
      </div>

      <div className="mt-4">
        <div className="flex justify-between text-xs mb-1.5" style={{ ...font, color: C.ink2 }}>
          <span>{tr("Hôm nay:")} <b>{formatMinutes(today.minutes)}</b> · {tr("{n} phiên", { n: today.sessions })}</span>
          <span style={{ color: C.mute }}>{tr("mục tiêu {n} phút", { n: goalMinutes })}</span>
        </div>
        <div className="h-2 rounded-full overflow-hidden" style={{ background: C.line }}>
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, (today.minutes / goalMinutes) * 100)}%`, background: left ? C.mustard : C.green, transition: "width .4s" }} />
        </div>
        <p className="text-xs mt-2" style={{ ...font, color: left ? C.ink2 : C.greenDeep }}>
          {!left
            ? tr("Đã giữ chuỗi hôm nay. Tuyệt vời! 🎉")
            : streak.current
              ? tr("Học thêm {n} phút để giữ chuỗi {d} ngày.", { n: left, d: streak.current })
              : tr("Học {n} phút hôm nay để bắt đầu chuỗi mới.", { n: left })}
        </p>
      </div>

      <div className="mt-5">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>{tr("4 tuần gần đây")}</span>
          <span className="text-xs" style={{ ...font, color: C.ink2 }}>{tr("7 ngày qua:")} <b>{formatMinutes(weekMinutes)}</b></span>
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {WEEKDAYS.map((d) => (
            <div key={d} className="text-[10px] text-center" style={{ ...mono, color: C.mute }}>{tr(d)}</div>
          ))}
          {cells.map((d, i) =>
            d ? (
              <div
                key={d.day}
                className="aspect-square rounded-md"
                style={{ background: shade(d.minutes), outline: i === cells.length - 1 ? `2px solid ${C.ink}` : "none", outlineOffset: 1 }}
                title={`${d.day.split("-").reverse().join("/")}: ${formatMinutes(d.minutes)}`}
              />
            ) : (
              <div key={`pad${i}`} />
            )
          )}
        </div>
      </div>
    </Card>
  );
}

function LeaderRow({ entry, highlight, onOpenPerson, by }) {
  const { rank, user } = entry;
  return (
    <button
      onClick={() => onOpenPerson(user)}
      className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left hover:opacity-80"
      style={{ background: highlight ? `${alpha(C.mustard, "1f")}` : "transparent" }}
    >
      <span className="w-7 text-center shrink-0 text-sm font-bold" style={{ ...mono, color: rank <= 3 ? MEDALS[rank - 1] : C.mute }}>
        {rank <= 3 ? <Trophy size={17} className="mx-auto" color={MEDALS[rank - 1]} fill={MEDALS[rank - 1]} /> : rank}
      </span>
      <Avatar label={user.name} size={34} color={user.avatarColor} src={user.avatarUrl} />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>{user.name}</span>
          <RoleBadge role={user.role} />
          {highlight && <span className="text-[10px] font-semibold shrink-0" style={{ ...font, color: C.mustard }}>{tr("Bạn")}</span>}
        </span>
        <span className="block text-[11px] truncate" style={{ ...mono, color: C.mute }}>@{user.handle}</span>
      </span>
      <span className="text-right shrink-0">
        {by === "streak" ? (
          <span className="flex items-center gap-1 text-sm font-semibold" style={{ ...font, color: C.coral }}>
            <Flame size={14} fill={C.coral} /> {tr("{n} ngày", { n: entry.streak })}
          </span>
        ) : (
          <>
            <span className="block text-sm font-semibold" style={{ ...font, color: C.ink }}>{formatMinutes(entry.minutes)}</span>
            <span className="flex items-center justify-end gap-1 text-[11px]" style={{ ...mono, color: C.mute }}>
              {tr("{n} phiên", { n: entry.sessions })}
              {entry.streak > 0 && (
                <>
                  {" · "}<Flame size={11} color={C.coral} /> {entry.streak}
                </>
              )}
            </span>
          </>
        )}
      </span>
    </button>
  );
}

function Leaderboard({ currentUserId, onOpenPerson }) {
  const { stats } = useFocus();
  const [period, setPeriod] = useState("week");
  const [scope, setScope] = useState("all");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const by = period === "streak" ? "streak" : "minutes";

  // Tải lại khi đổi bộ lọc hoặc khi vừa xong một phiên (stats.totalMinutes đổi)
  useEffect(() => {
    const id = ++requestId.current;
    api
      .getFocusLeaderboard({ period: by === "streak" ? "all" : period, scope, by })
      .then((r) => {
        if (id !== requestId.current) return;
        setData(r);
        setError("");
      })
      .catch((err) => id === requestId.current && setError(err.message));
  }, [period, scope, stats?.totalMinutes, stats?.streak.current]);

  const meShown = data?.entries.some((e) => e.user._id === currentUserId);

  return (
    <Card>
      <div className="flex items-center gap-2 mb-4">
        <Trophy size={19} color={C.mustard} />
        <div className="text-lg" style={{ ...serif, fontWeight: 700 }}>{tr("Bảng xếp hạng")}</div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mb-4">
        {PERIODS.map((p) => (
          <Pill key={p.key} active={period === p.key} onClick={() => setPeriod(p.key)}>{tr(p.label)}</Pill>
        ))}
        <span className="flex gap-1 ml-auto">
          {SCOPES.map((s) => (
            <button
              key={s.key}
              onClick={() => setScope(s.key)}
              title={tr(s.label)}
              className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-full"
              style={{ ...font, color: scope === s.key ? C.ink : C.mute, background: scope === s.key ? C.paper : "transparent" }}
            >
              <s.icon size={13} /> {tr(s.label)}
            </button>
          ))}
        </span>
      </div>

      {error ? (
        <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>
      ) : !data ? (
        <div className="flex justify-center py-8">
          <Loader2 className="animate-spin" color={C.mute} size={20} />
        </div>
      ) : data.entries.length ? (
        <div className="space-y-0.5">
          {data.entries.map((e) => (
            <LeaderRow key={e.user._id} entry={e} by={by} highlight={e.user._id === currentUserId} onOpenPerson={onOpenPerson} />
          ))}
          {!meShown && (
            <div className="pt-2 mt-2" style={{ borderTop: `1px dashed ${C.line}` }}>
              {data.me ? (
                <LeaderRow entry={data.me} by={by} highlight onOpenPerson={onOpenPerson} />
              ) : (
                <p className="text-xs text-center py-2" style={{ ...font, color: C.mute }}>
                  {tr(by === "streak" ? translate("Bạn chưa có chuỗi ngày học nào.") : translate("Bạn chưa có phút học nào trong khoảng này."))} {tr("Bắt đầu một phiên để lên bảng!")}
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          icon={Trophy}
          title={tr("Bảng còn trống")}
          body={tr(scope === "friends" ? translate("Bạn bè của bạn chưa học phiên nào. Rủ họ cùng học nhé!") : translate("Hãy là người đầu tiên hoàn thành một phiên Pomodoro."))}
        />
      )}
      {by === "minutes" && data?.since && (
        <p className="text-[11px] mt-3" style={{ ...mono, color: C.mute }}>{tr("Tính từ {d}", { d: data.since.split("-").reverse().join("/") })}</p>
      )}
    </Card>
  );
}

// Trang "Hẹn giờ": đồng hồ Pomodoro, chuỗi ngày học và bảng xếp hạng
export default function FocusPage({ currentUser, subjects = [], onOpenPerson }) {
  const { stats } = useFocus();
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex items-center gap-2 mb-1">
          <Timer size={20} color={C.coral} />
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>{tr("Hẹn giờ")}</div>
          <div className="ml-auto shrink-0">
            <AskAIButton prompt={tr("Dựa trên thống kê học tập của tôi, hãy lập kế hoạch học tuần này theo Pomodoro: học môn gì, mấy phiên mỗi ngày, cách giữ chuỗi ngày học")}>{tr("Lập kế hoạch với AI")}</AskAIButton>
          </div>
        </div>
        <p className="text-sm" style={{ ...font, color: C.mute }}>
          {tr("Học theo phương pháp Pomodoro: tập trung một khoảng ngắn rồi nghỉ. Học đủ {n} phút mỗi ngày để giữ chuỗi 🔥.", { n: stats?.goalMinutes ?? 25 })}
        </p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <TimerCard subjects={subjects} />
        <StreakCard />
      </div>

      <Leaderboard currentUserId={currentUser.id} onOpenPerson={onOpenPerson} />
    </div>
  );
}
