import React, { useState } from "react";
import { Settings, Sun, Moon, Monitor, Type, Bell, BellOff, Lock, KeyRound, Eye, EyeOff, Mail, LogOut, Loader2, Check, UserCog, MonitorSmartphone, Languages, Sparkles, Trash2 } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import { loadFontScale, applyFontScale } from "../theme";
import { translate, useLang, LANGUAGES } from "../i18n";
import { VISIBILITY, loadLastVisibility, saveLastVisibility } from "./VisibilityPicker";
import { useAssistant } from "./Assistant";

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif", color: C.ink };

const THEMES = [
  { key: "light", label: translate("Sáng"), icon: Sun },
  { key: "dark", label: translate("Tối"), icon: Moon },
  { key: "system", label: translate("Theo máy"), icon: Monitor },
];

const SCALES = [
  { key: "sm", label: translate("Nhỏ"), px: 13 },
  { key: "md", label: translate("Vừa"), px: 15 },
  { key: "lg", label: translate("Lớn"), px: 17 },
  { key: "xl", label: translate("Rất lớn"), px: 19 },
];

// Mỗi nhóm bật/tắt gồm một hoặc vài loại thông báo ở BE. Thông báo kiểm duyệt luôn bật nên không có ở đây.
const NOTIFY_GROUPS = [
  { key: "like", types: ["like"], label: translate("Lượt thích"), desc: translate("Khi có người thích bài viết của bạn") },
  { key: "comment", types: ["comment", "answer_accepted"], label: translate("Bình luận & lời giải"), desc: translate("Bình luận mới trên bài của bạn, câu trả lời được chọn là lời giải") },
  { key: "social", types: ["follow", "friend_request", "friend_accept"], label: translate("Bạn bè & theo dõi"), desc: translate("Lời mời kết bạn, chấp nhận kết bạn, người theo dõi mới") },
  { key: "live", types: ["live"], label: translate("Phát trực tiếp"), desc: translate("Khi bạn bè bắt đầu phát trực tiếp") },
  { key: "srs", types: ["srs_due"], label: translate("Nhắc ôn thẻ"), desc: translate("Nhắc mỗi ngày khi có thẻ ôn tập đến hạn") },
  { key: "quiz", types: ["quiz_attached"], label: translate("Quiz mới cho tài liệu"), desc: translate("Khi có quiz được gắn vào tài liệu của bạn") },
];

function Section({ icon: Icon, title, desc, children }) {
  return (
    <section className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="flex items-center gap-2">
        <Icon size={17} color={C.ink2} />
        <h2 className="text-base" style={{ ...serif, fontWeight: 700 }}>{title}</h2>
      </div>
      {desc && <p className="text-xs mt-0.5" style={{ ...font, color: C.mute }}>{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// Nhóm nút chọn một trong nhiều (giao diện, cỡ chữ, quyền xem, ngôn ngữ)
function Segmented({ options, value, onChange }) {
  return (
    <div className="grid gap-1 p-1 rounded-xl" style={{ background: C.paper, gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const active = value === o.key;
        return (
          <button
            key={o.key}
            onClick={() => onChange(o.key)}
            className="flex flex-col items-center gap-1 py-2 px-1 rounded-lg text-xs font-medium"
            style={{ ...font, background: active ? C.card : "transparent", color: active ? C.ink : C.mute, boxShadow: active ? "0 1px 3px rgba(0,0,0,0.15)" : "none" }}
          >
            {o.icon ? (
              <o.icon size={16} />
            ) : o.emoji ? (
              <span style={{ fontSize: 13, lineHeight: "16px", fontWeight: 700 }}>{o.emoji}</span>
            ) : (
              <span style={{ fontSize: o.px, lineHeight: "16px", fontWeight: 600 }}>Aa</span>
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Switch({ on, onChange, disabled }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="relative w-10 h-6 rounded-full shrink-0 transition-colors disabled:opacity-50"
      style={{ background: on ? C.green : C.line }}
    >
      <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all" style={{ left: on ? 18 : 2, boxShadow: "0 1px 2px rgba(0,0,0,0.25)" }} />
    </button>
  );
}

function Row({ label, desc, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div className="min-w-0">
        <div className="text-sm font-medium" style={{ ...font, color: C.ink }}>{label}</div>
        {desc && <div className="text-xs mt-0.5" style={{ ...font, color: C.mute }}>{desc}</div>}
      </div>
      {children}
    </div>
  );
}

function PasswordInput({ label, value, onChange, autoComplete, error }) {
  const { t } = useLang();
  const [show, setShow] = useState(false);
  return (
    <label className="block">
      <span className="text-xs font-semibold" style={{ ...font, color: C.ink2 }}>{label}</span>
      <div className="mt-1 flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: C.paper, border: `1px solid ${error ? C.coral : C.line}` }}>
        <Lock size={14} color={C.mute} />
        <input
          type={show ? "text" : "password"}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          className="flex-1 min-w-0 bg-transparent outline-none text-sm"
          style={{ ...font, color: C.ink }}
        />
        <button type="button" onClick={() => setShow((v) => !v)} title={show ? t("Ẩn") : t("Hiện")} style={{ color: C.mute }}>
          {show ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </label>
  );
}

function PasswordForm({ hasPassword, onDone }) {
  const { t } = useLang();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(null); // { message, field }
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    setDone("");
    if (hasPassword && !current) return setError({ message: t("Nhập mật khẩu hiện tại"), field: "current" });
    if (next.length < 6) return setError({ message: t("Mật khẩu mới cần ít nhất 6 ký tự"), field: "next" });
    if (next !== confirm) return setError({ message: t("Mật khẩu nhập lại không khớp"), field: "confirm" });
    setSaving(true);
    try {
      const r = await api.changePassword(hasPassword ? current : "", next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(r.created ? t("Đã tạo mật khẩu. Giờ bạn đăng nhập được bằng email + mật khẩu.") : t("Đã đổi mật khẩu."));
      onDone?.();
    } catch (err) {
      setError({ message: t(err.message), field: err.data?.field });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {!hasPassword && (
        <p className="text-xs rounded-xl px-3 py-2" style={{ ...font, color: C.ink2, background: alpha(C.mustard, "1f") }}>
          {t("Tài khoản của bạn đang đăng nhập bằng Google. Tạo mật khẩu để đăng nhập được cả bằng email.")}
        </p>
      )}
      {hasPassword && <PasswordInput label={t("Mật khẩu hiện tại")} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" error={error?.field === "current"} />}
      <div className="grid sm:grid-cols-2 gap-3">
        <PasswordInput label={t("Mật khẩu mới")} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" error={error?.field === "next"} />
        <PasswordInput label={t("Nhập lại mật khẩu mới")} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" error={error?.field === "confirm"} />
      </div>
      {error && <p className="text-xs" style={{ ...font, color: C.coral }}>{error.message}</p>}
      {done && (
        <p className="text-xs flex items-center gap-1" style={{ ...font, color: C.green }}>
          <Check size={13} /> {done}
        </p>
      )}
      <button
        type="submit"
        disabled={saving}
        className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-xl disabled:opacity-60"
        style={{ ...font, background: C.ink, color: C.paper }}
      >
        {saving ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
        {hasPassword ? t("Đổi mật khẩu") : t("Tạo mật khẩu")}
      </button>
    </form>
  );
}

// Quyền thông báo trên màn hình của trình duyệt (dùng cho Hẹn giờ hết giờ khi đang ở tab khác)
function DesktopNotifyRow() {
  const { t } = useLang();
  const supported = typeof Notification !== "undefined";
  const [perm, setPerm] = useState(supported ? Notification.permission : "unsupported");
  const ask = async () => setPerm(await Notification.requestPermission());
  return (
    <Row
      label={t("Thông báo trên màn hình")}
      desc={
        perm === "granted"
          ? t("Đã bật. Đồng hồ Hẹn giờ báo khi hết giờ dù bạn đang ở tab khác.")
          : perm === "denied"
          ? t("Trình duyệt đang chặn. Bấm biểu tượng ổ khoá cạnh thanh địa chỉ để cho phép.")
          : perm === "unsupported"
          ? t("Trình duyệt này không hỗ trợ.")
          : t("Đồng hồ Hẹn giờ báo khi hết giờ, kể cả khi bạn đang ở tab khác.")
      }
    >
      {perm === "granted" ? (
        <span className="text-xs font-semibold flex items-center gap-1" style={{ ...font, color: C.green }}>
          <Check size={13} /> {t("Đã bật")}
        </span>
      ) : perm === "default" ? (
        <button onClick={ask} className="text-xs font-semibold px-3 py-1.5 rounded-lg shrink-0" style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}>
          {t("Cho phép")}
        </button>
      ) : null}
    </Row>
  );
}

// Tuỳ chọn Trợ lý AI (lưu trong trình duyệt) + xoá lịch sử trò chuyện (lưu trên máy chủ)
function AssistantSettings() {
  const { t } = useLang();
  const a = useAssistant();
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState(false);
  if (!a) return null;
  const clearHistory = async () => {
    if (!window.confirm(t("Xoá toàn bộ lịch sử trò chuyện với trợ lý AI?"))) return;
    setClearing(true);
    try {
      await api.clearAssistantConversations();
      a.newChat();
      setCleared(true);
    } catch (err) {
      alert(t(err.message));
    } finally {
      setClearing(false);
    }
  };
  return (
    <Section
      icon={Sparkles}
      title={t("Trợ lý AI")}
      desc={a.enabled ? t("Trợ lý hiểu Góc Học và biết bạn đang xem gì để giải thích bài, tóm tắt tài liệu, tạo thẻ và quiz.") : t("Trợ lý AI tạm thời chưa khả dụng.")}
    >
      {a.enabled && (
        <div className="divide-y" style={{ borderColor: C.line }}>
          <div style={{ borderColor: C.line }}>
            <Row label={t("Nút trợ lý nổi ở góc màn hình")} desc={t("Vẫn mở được từ nút AI trên thanh đầu trang.")}>
              <Switch on={a.prefs.bubble} onChange={(v) => a.setPrefs({ bubble: v })} />
            </Row>
          </div>
          <div style={{ borderColor: C.line }}>
            <Row label={t("Gửi kèm trang đang xem")} desc={t("Để trợ lý biết bài viết, môn, tài liệu bạn đang mở. Tắt nếu muốn hỏi chung chung.")}>
              <Switch on={a.prefs.sendContext} onChange={(v) => a.setPrefs({ sendContext: v })} />
            </Row>
          </div>
          <div className="py-2.5" style={{ borderColor: C.line }}>
            <div className="text-sm font-medium mb-1.5" style={{ ...font, color: C.ink }}>{t("Ngôn ngữ trả lời")}</div>
            <Segmented
              options={[
                { key: "auto", label: t("Theo giao diện"), emoji: "🌐" },
                { key: "vi", label: translate("Tiếng Việt"), emoji: "VI" },
                { key: "en", label: "English", emoji: "EN" },
              ]}
              value={a.prefs.answerLang}
              onChange={(v) => a.setPrefs({ answerLang: v })}
            />
          </div>
          <div style={{ borderColor: C.line }}>
            <Row label={t("Lịch sử trò chuyện")} desc={cleared ? t("Đã xoá.") : t("Hội thoại được lưu trong tài khoản của bạn để mở lại trên mọi thiết bị.")}>
              <button
                onClick={clearHistory}
                disabled={clearing}
                className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg shrink-0 disabled:opacity-50"
                style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.coral }}
              >
                {clearing ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />} {t("Xoá lịch sử")}
              </button>
            </Row>
          </div>
          <div className="pt-2.5 text-[11px]" style={{ ...mono, color: C.mute }}>Model: {a.config?.model}</div>
        </div>
      )}
    </Section>
  );
}

export default function SettingsPage({ user, theme, onThemeChange, onUserUpdated, onEditProfile, onLogout }) {
  const { lang, setLang, t } = useLang();
  const [scale, setScale] = useState(loadFontScale);
  const [visibility, setVisibility] = useState(loadLastVisibility);
  const [muted, setMuted] = useState(() => new Set(user.mutedNotifications || []));
  const [notifyError, setNotifyError] = useState("");

  const changeScale = (s) => {
    applyFontScale(s);
    setScale(s);
  };
  const changeVisibility = (v) => {
    saveLastVisibility(v);
    setVisibility(v);
  };

  // Lưu ngay khi gạt; lỗi thì trả công tắc về như cũ
  const toggleGroup = async (group, on) => {
    const prev = muted;
    const next = new Set(muted);
    group.types.forEach((type) => (on ? next.delete(type) : next.add(type)));
    setMuted(next);
    setNotifyError("");
    try {
      const updated = await api.updateSettings({ mutedNotifications: [...next] });
      onUserUpdated?.(updated);
    } catch (err) {
      setMuted(prev);
      setNotifyError(t(err.message));
    }
  };

  const allOn = NOTIFY_GROUPS.every((g) => g.types.every((type) => !muted.has(type)));
  const methods = [user.hasPassword && t("email + mật khẩu"), user.googleId && "Google"].filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2 mb-1">
          <Settings size={20} color={C.ink2} />
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>{t("Cài đặt")}</div>
        </div>
        <p className="text-sm" style={{ ...font, color: C.mute }}>{t("Tài khoản, ngôn ngữ, giao diện, quyền riêng tư và thông báo.")}</p>
      </div>

      <Section icon={KeyRound} title={t("Tài khoản")}>
        <div className="flex items-center justify-between gap-3 pb-4 mb-4" style={{ borderBottom: `1px solid ${C.line}` }}>
          <div className="min-w-0">
            <div className="text-xs font-semibold" style={{ ...font, color: C.ink2 }}>{t("Email đăng nhập")}</div>
            <div className="text-sm flex items-center gap-1.5 mt-0.5 truncate" style={{ ...mono, color: C.ink }}>
              <Mail size={14} color={C.mute} /> {user.email}
            </div>
            <div className="text-[11px] mt-1" style={{ ...font, color: C.mute }}>
              {t("Đăng nhập bằng {methods}", { methods: methods.join(t(" hoặc ")) || "email" })}
            </div>
          </div>
          <button
            onClick={onEditProfile}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg shrink-0"
            style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
          >
            <UserCog size={14} /> {t("Sửa hồ sơ")}
          </button>
        </div>
        <PasswordForm hasPassword={user.hasPassword !== false} onDone={() => !user.hasPassword && onUserUpdated?.({ ...user, hasPassword: true })} />
      </Section>

      <Section icon={Languages} title={t("Ngôn ngữ")} desc={t("Ngôn ngữ hiển thị của Góc Học trên trình duyệt này.")}>
        <Segmented options={Object.entries(LANGUAGES).map(([key, l]) => ({ key, label: l.label, emoji: l.short }))} value={lang} onChange={setLang} />
        {lang === "en" && (
          <p className="text-xs mt-2" style={{ ...font, color: C.mute }}>
            {t("Một số trang và nội dung do người dùng viết vẫn hiển thị bằng tiếng Việt.")}
          </p>
        )}
      </Section>

      <Section icon={MonitorSmartphone} title={t("Giao diện")} desc={t("Chỉ áp dụng trên trình duyệt này.")}>
        <div className="space-y-4">
          <div>
            <div className="text-xs font-semibold mb-1.5" style={{ ...font, color: C.ink2 }}>{t("Chế độ màu")}</div>
            <Segmented options={THEMES.map((o) => ({ ...o, label: t(o.label) }))} value={theme} onChange={onThemeChange} />
          </div>
          <div>
            <div className="text-xs font-semibold mb-1.5 flex items-center gap-1" style={{ ...font, color: C.ink2 }}>
              <Type size={13} /> {t("Cỡ chữ")}
            </div>
            <Segmented options={SCALES.map((o) => ({ ...o, label: t(o.label) }))} value={scale} onChange={changeScale} />
          </div>
        </div>
      </Section>

      <Section icon={Lock} title={t("Quyền riêng tư")} desc={t("Ai được xem bài khi bạn đăng mới. Vẫn đổi được cho từng bài lúc đăng.")}>
        <Segmented options={Object.entries(VISIBILITY).map(([key, v]) => ({ key, label: t(v.label), icon: v.icon }))} value={visibility} onChange={changeVisibility} />
        <p className="text-xs mt-2" style={{ ...font, color: C.mute }}>{t(VISIBILITY[visibility].desc)}.</p>
      </Section>

      <Section icon={allOn ? Bell : BellOff} title={t("Thông báo")} desc={t("Tắt loại nào thì thông báo loại đó không hiện trong chuông nữa. Thông báo về kiểm duyệt luôn bật.")}>
        <div className="divide-y" style={{ borderColor: C.line }}>
          {NOTIFY_GROUPS.map((g) => (
            <div key={g.key} style={{ borderColor: C.line }}>
              <Row label={t(g.label)} desc={t(g.desc)}>
                <Switch on={g.types.every((type) => !muted.has(type))} onChange={(on) => toggleGroup(g, on)} />
              </Row>
            </div>
          ))}
          <div style={{ borderColor: C.line }}>
            <DesktopNotifyRow />
          </div>
        </div>
        {notifyError && <p className="text-xs mt-2" style={{ ...font, color: C.coral }}>{notifyError}</p>}
      </Section>

      <AssistantSettings />

      <button
        onClick={onLogout}
        className="w-full flex items-center justify-center gap-2 text-sm font-semibold py-3 rounded-2xl"
        style={{ ...font, background: C.card, border: `1px solid ${C.line}`, color: C.coral }}
      >
        <LogOut size={16} /> {t("Đăng xuất")}
      </button>
    </div>
  );
}
