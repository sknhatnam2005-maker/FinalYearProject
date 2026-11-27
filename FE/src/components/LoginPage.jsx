import React, { useState, useEffect } from "react";
import {
  BookOpen, Loader2, ArrowLeft, ArrowRight, Eye, EyeOff, User, AtSign, Mail, Lock,
  CheckCircle2, XCircle, Library, Radio, Users,
} from "lucide-react";
import { C, FONTS, alpha, BRAND } from "../constants";
import { api, saveToken } from "../api";
import { translate, useT, LanguageToggle } from "../i18n";
import RoleFields, { roleFieldsError } from "./RoleFields";
import GoogleButton from "./GoogleButton";

const font = { fontFamily: "'Inter', sans-serif" };
const serif = { fontFamily: "'Fraunces', serif" };

const FEATURES = [
  { icon: CheckCircle2, title: translate("Hỏi đáp có lời giải hay nhất"), desc: translate("Câu hỏi đã giải quyết được đánh dấu ✓, không trôi mất như trên mạng xã hội.") },
  { icon: Library, title: translate("Thư viện tài liệu theo môn"), desc: translate("Slide, đề thi, ghi chép lọc theo môn, giảng viên.") },
  { icon: Radio, title: translate("Lớp học trực tiếp"), desc: translate("Livestream giảng bài, chia sẻ màn hình, trò chuyện cùng lúc.") },
  { icon: Users, title: translate("Kết nối bạn học"), desc: translate("Tìm bạn dễ dàng.") },
];

// Ô nhập có nhãn + icon; viền đậm khi đang gõ, đỏ khi lỗi
function Field({ label, icon: Icon, hint, error, right, children }) {
  const t = useT();
  const tx = (v) => (typeof v === "string" ? t(v) : v);
  return (
    <label className="block">
      <span className="block text-xs font-semibold mb-1.5" style={{ ...font, color: C.ink2 }}>{tx(label)}</span>
      <span
        className="flex items-center gap-2 px-3 rounded-xl transition-shadow focus-within:shadow-[0_0_0_3px_rgba(28,37,65,0.12)]"
        style={{ background: C.card, border: `1px solid ${error ? C.coral : C.line}` }}
      >
        {Icon && <Icon size={16} color={C.mute} className="shrink-0" />}
        {children}
        {right}
      </span>
      {(error || hint) && (
        <span className="block text-[11px] mt-1 ml-0.5" style={{ ...font, color: error ? C.coral : C.mute }}>{tx(error || hint)}</span>
      )}
    </label>
  );
}

const inputCls = "flex-1 min-w-0 py-2.5 bg-transparent text-sm outline-none placeholder:opacity-60";

function PasswordField({ label, value, onChange, placeholder, error, showStrength = false, autoComplete }) {
  const t = useT();
  const [show, setShow] = useState(false);
  // Độ mạnh đơn giản: độ dài + có chữ hoa/thường, số, ký tự đặc biệt
  const score = [value.length >= 8, /[a-z]/.test(value) && /[A-Z]/.test(value), /\d/.test(value), /[^\w\s]/.test(value)].filter(Boolean).length;
  const level = !value ? null : value.length < 6 ? 0 : score <= 1 ? 1 : score <= 2 ? 2 : 3;
  const LEVELS = [
    { label: translate("Quá ngắn"), color: C.coral },
    { label: translate("Yếu"), color: C.coral },
    { label: translate("Trung bình"), color: C.mustard },
    { label: translate("Mạnh"), color: C.green },
  ];

  return (
    <div>
      <Field
        label={label}
        icon={Lock}
        error={error}
        right={
          <button type="button" onClick={() => setShow((s) => !s)} className="p-1 -mr-1 hover:opacity-70" style={{ color: C.mute }} title={show ? t("Ẩn mật khẩu") : t("Hiện mật khẩu")}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        }
      >
        <input
          value={value}
          onChange={onChange}
          type={show ? "text" : "password"}
          placeholder={placeholder && t(placeholder)}
          autoComplete={autoComplete}
          required
          className={inputCls}
          style={{ ...font, color: C.ink }}
        />
      </Field>
      {showStrength && level !== null && (
        <div className="flex items-center gap-2 mt-1.5">
          <div className="flex-1 grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-1 rounded-full" style={{ background: i <= level ? LEVELS[level].color : C.line }} />
            ))}
          </div>
          <span className="text-[11px] w-16 text-right" style={{ ...font, color: LEVELS[level].color }}>{t(LEVELS[level].label)}</span>
        </div>
      )}
    </div>
  );
}

function BrandPanel() {
  const t = useT();
  return (
    <div className="hidden lg:flex flex-col justify-between relative overflow-hidden rounded-3xl p-10" style={{ background: BRAND.navy, color: BRAND.cream }}>
      {/* Hoạ tiết nền: các đường kẻ như trang vở */}
      <div
        className="absolute inset-0 opacity-[0.07] pointer-events-none"
        style={{ backgroundImage: `repeating-linear-gradient(0deg, ${BRAND.cream} 0 1px, transparent 1px 34px)` }}
      />
      <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full opacity-20" style={{ background: C.mustard }} />
      <div className="absolute -left-16 -bottom-20 w-56 h-56 rounded-full opacity-10" style={{ background: C.coral }} />

      <div className="relative flex items-center gap-2.5">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: C.mustard }}>
          <BookOpen size={20} color={BRAND.navy} />
        </div>
        <span style={{ ...serif, fontWeight: 700 }} className="text-2xl">{translate("Góc Học")}</span>
      </div>

      <div className="relative my-10">
        <h1 style={{ ...serif, fontWeight: 700 }} className="text-4xl leading-tight">
          {t("Học cùng nhau,")}
          <br />
          <span style={{ color: C.mustard }}>{t("hiểu sâu hơn.")}</span>
        </h1>
        <p className="mt-3 text-[15px] max-w-sm" style={{ ...font, color: "rgba(239,234,216,0.75)" }}>
          {t("Cộng đồng hỏi đáp, chia sẻ tài liệu và học trực tuyến dành cho học sinh, sinh viên và giảng viên.")}
        </p>

        <div className="mt-8 space-y-4">
          {FEATURES.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="flex gap-3">
              <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style={{ background: "rgba(239,234,216,0.1)" }}>
                <Icon size={17} color={C.mustard} />
              </span>
              <div>
                <div className="text-sm font-semibold" style={font}>{t(title)}</div>
                <div className="text-xs mt-0.5" style={{ ...font, color: "rgba(239,234,216,0.65)" }}>{t(desc)}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="relative text-xs" style={{ ...font, color: "rgba(239,234,216,0.5)" }}>© {new Date().getFullYear()} {translate("Góc Học")}</div>
    </div>
  );
}

// Hỏi BE xem email / username đã có người dùng chưa, sau khi ngừng gõ 0,5 giây.
// Trả về null (chưa kiểm tra) | "checking" | { valid, taken, google }
function useAvailability(field, value, enabled) {
  const [state, setState] = useState(null);
  useEffect(() => {
    const v = value.trim();
    if (!enabled || !v || (field === "handle" && v.length < 3) || (field === "email" && !v.includes("@"))) {
      setState(null);
      return;
    }
    setState("checking");
    let active = true;
    const t = setTimeout(() => {
      api
        .checkAccount({ [field]: v })
        .then((r) => active && setState(r[field]))
        .catch(() => active && setState(null));
    }, 500);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [field, value, enabled]);
  return state;
}

function SuggestEmail({ email, onPick }) {
  const t = useT();
  return (
    <>
      {t("Có phải ý bạn là")}{" "}
      <button type="button" onClick={() => onPick(email)} className="font-semibold underline hover:opacity-70" style={{ color: C.ink }}>
        {email}
      </button>
      ?
    </>
  );
}

// Biểu tượng bên phải ô nhập: đang kiểm tra / dùng được / đã có người dùng
function AvailabilityIcon({ state }) {
  if (state === "checking") return <Loader2 size={15} className="animate-spin shrink-0" color={C.mute} />;
  if (!state || !state.valid) return null;
  return state.taken || state.domainOk === false ? <XCircle size={16} className="shrink-0" color={C.coral} /> : <CheckCircle2 size={16} className="shrink-0" color={C.green} />;
}

// Quên mật khẩu: (1) nhập email → (2) nhập mã 6 số gửi về email → (3) đặt mật khẩu mới, xong thì đăng nhập luôn.
// Dùng lại luồng gửi mã của bước xác nhận email lúc đăng ký.
function ForgotPassword({ initialEmail, onBack, onAuthed }) {
  const t = useT();
  const [step, setStep] = useState("email"); // email | code | password
  const [email, setEmail] = useState(initialEmail || "");
  const [code, setCode] = useState("");
  const [token, setToken] = useState(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const cleanEmail = email.trim().toLowerCase();

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const run = async (fn) => {
    setError("");
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      setError(err.message);
      if (err.data?.code === "RESET_EXPIRED") {
        setToken(null);
        setCode("");
        setStep("email");
      }
    } finally {
      setLoading(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      try {
        const r = await api.sendResetCode(cleanEmail);
        setResendIn(r.resendAfter || 60);
      } catch (err) {
        // Vừa gửi mã cách đây chưa lâu → dùng luôn mã đó
        if (err.status !== 429 || !err.data?.retryAfter) throw err;
        setResendIn(err.data.retryAfter);
      }
      setCode("");
      setStep("code");
    });

  const submit = (e) => {
    e.preventDefault();
    if (step === "email") {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return setError(translate("Nhập đúng email bạn dùng để đăng ký"));
      return sendCode();
    }
    if (step === "code") {
      if (code.length !== 6) return setError(translate("Mã xác nhận gồm 6 chữ số"));
      return run(async () => {
        const r = await api.verifyResetCode(cleanEmail, code);
        setToken(r.token);
        setStep("password");
      });
    }
    if (password.length < 6) return setError(translate("Mật khẩu cần ít nhất 6 ký tự"));
    if (password !== confirm) return setError(translate("Mật khẩu nhập lại không khớp"));
    run(async () => {
      const data = await api.resetPassword(token, password);
      saveToken(data.token);
      onAuthed(data.user);
    });
  };

  const steps = ["email", "code", "password"];
  const TEXT = {
    email: [translate("Quên mật khẩu"), translate("Nhập email tài khoản của bạn, Góc Học sẽ gửi mã 6 số để đặt lại mật khẩu."), translate("Gửi mã")],
    code: [translate("Nhập mã xác nhận"), translate("Nhập mã 6 số vừa gửi tới {email}. Không thấy thì xem thêm mục Spam / Quảng cáo."), "Xác nhận"],
    password: [translate("Đặt mật khẩu mới"), translate("Đặt xong bạn sẽ được đăng nhập ngay."), translate("Đổi mật khẩu & đăng nhập")],
  };
  const [title, subtitle, action] = TEXT[step].map((x) => t(x, { email: cleanEmail }));

  return (
    <>
      <button
        type="button"
        onClick={step === "email" ? onBack : () => { setStep(step === "password" ? "code" : "email"); setError(""); }}
        className="flex items-center gap-1 text-xs font-medium mb-4 hover:opacity-70"
        style={{ ...font, color: C.ink2 }}
      >
        <ArrowLeft size={13} /> {step === "email" ? t("Quay lại đăng nhập") : t("Quay lại")}
      </button>

      <div className="mb-5">
        <h2 style={{ ...serif, color: C.ink, fontWeight: 700 }} className="text-2xl">{title}</h2>
        <p className="text-sm mt-1" style={{ ...font, color: C.mute }}>{subtitle}</p>
        <div className="grid grid-cols-3 gap-1.5 mt-4">
          {steps.map((s, i) => (
            <div key={s} className="h-1.5 rounded-full transition-colors" style={{ background: i <= steps.indexOf(step) ? C.ink : C.line }} />
          ))}
        </div>
      </div>

      <form onSubmit={submit} className="space-y-4" noValidate>
        {step === "email" && (
          <Field label="Email" icon={Mail}>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              placeholder="ban@email.com"
              autoComplete="email"
              autoFocus
              className={inputCls}
              style={{ ...font, color: C.ink }}
            />
          </Field>
        )}

        {step === "code" && (
          <div className="space-y-3">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              placeholder="••••••"
              className="w-full text-center text-2xl tracking-[0.5em] font-semibold py-3 rounded-xl outline-none"
              style={{ fontFamily: "'IBM Plex Mono', monospace", background: C.card, border: `1px solid ${C.line}`, color: C.ink }}
            />
            <div className="flex items-center justify-between text-xs" style={{ ...font, color: C.mute }}>
              <span>{t("Mã có hiệu lực 10 phút")}</span>
              <button
                type="button"
                onClick={sendCode}
                disabled={resendIn > 0 || loading}
                className="font-semibold hover:opacity-70 disabled:opacity-50"
                style={{ color: resendIn > 0 ? C.mute : C.ink }}
              >
                {resendIn > 0 ? t("Gửi lại mã sau {n}s", { n: resendIn }) : t("Gửi lại mã")}
              </button>
            </div>
          </div>
        )}

        {step === "password" && (
          <>
            <PasswordField label={translate("Mật khẩu mới")} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={translate("Ít nhất 6 ký tự")} autoComplete="new-password" showStrength />
            <PasswordField
              label={translate("Nhập lại mật khẩu mới")}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder={translate("Nhập lại để chắc chắn")}
              autoComplete="new-password"
              error={confirm && confirm !== password ? translate("Mật khẩu nhập lại không khớp") : ""}
            />
          </>
        )}

        {error && (
          <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>
            {t(error)}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold disabled:opacity-50"
          style={{ ...font, background: C.ink, color: C.paper }}
        >
          {loading ? <Loader2 size={16} className="animate-spin" /> : null} {action}
        </button>
      </form>
    </>
  );
}

const STEP_LABEL = { account: translate("Tài khoản"), code: "Xác nhận email", info: translate("Thông tin cá nhân") };

// Đăng ký: (1) tài khoản, (2) nhập mã gửi về email — chỉ khi BE bật gửi mã, (3) thông tin cá nhân + vai trò
export default function LoginPage({ onAuthed }) {
  const t = useT();
  const [mode, setMode] = useState("login");
  const [forgot, setForgot] = useState(false);
  const [step, setStep] = useState("account");
  const [needCode, setNeedCode] = useState(false);
  const [code, setCode] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [verified, setVerified] = useState(null); // { email, token } sau khi nhập đúng mã
  const [form, setForm] = useState({ name: "", handle: "", email: "", password: "", confirm: "" });
  const [info, setInfo] = useState({ birthDate: "", gender: "", school: "", role: "", teachingSubjects: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const mismatch = form.confirm && form.confirm !== form.password;
  const isRegister = mode === "register";
  const emailState = useAvailability("email", form.email, isRegister && step === "account");
  const handleState = useAvailability("handle", form.handle, isRegister && step === "account");

  const switchMode = (m) => {
    setMode(m);
    setStep("account");
    setError("");
  };

  const steps = needCode ? ["account", "code", "info"] : ["account", "info"];
  const stepIndex = steps.indexOf(step);
  const cleanEmail = form.email.trim().toLowerCase();

  // Đếm ngược nút "Gửi lại mã"
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // Gửi mã về email. BE chưa cấu hình gửi mail thì trả về required: false → sang thẳng bước thông tin
  const sendCode = async () => {
    try {
      const r = await api.sendEmailCode(cleanEmail);
      setNeedCode(r.required);
      if (!r.required) return setStep("info");
      setCode("");
      setResendIn(r.resendAfter || 60);
      setStep("code");
    } catch (err) {
      if (err.status === 429 && err.data?.retryAfter) {
        // Vừa gửi mã cách đây chưa lâu → dùng mã đó
        setNeedCode(true);
        setResendIn(err.data.retryAfter);
        setStep("code");
      } else setError(err.message);
    }
  };

  const resend = async () => {
    setError("");
    setLoading(true);
    await sendCode();
    setLoading(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    if (!isRegister && (!form.email.trim() || !form.password)) return setError(translate("Vui lòng nhập email và mật khẩu"));
    if (isRegister && step === "account") {
      if (!form.name.trim()) return setError(translate("Vui lòng nhập họ tên"));
      if (form.handle.length < 3) return setError(translate("Username cần ít nhất 3 ký tự"));
      if (form.password.length < 6) return setError(translate("Mật khẩu cần ít nhất 6 ký tự"));
      if (mismatch) return setError(translate("Mật khẩu nhập lại không khớp"));
      // Kiểm tra lại lần cuối (người dùng có thể bấm trước khi kết quả kiểm tra lúc gõ kịp về)
      setLoading(true);
      try {
        const r = await api.checkAccount({ email: form.email.trim(), handle: form.handle });
        if (!r.email?.valid) return setError(translate("Email không hợp lệ"));
        if (r.email.taken) return setError(r.email.google ? translate("Email này đã đăng ký bằng Google. Hãy bấm \"Tiếp tục với Google\" để đăng nhập.") : translate("Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác."));
        if (r.email.domainOk === false) return setError(r.email.reason);
        if (r.handle?.taken) return setError(t("@{handle} đã có người dùng, hãy chọn username khác", { handle: form.handle }));
        if (verified?.email === cleanEmail) return setStep("info");
        await sendCode();
      } catch {
        // không kiểm tra được thì cứ cho qua, BE vẫn chặn trùng lúc tạo tài khoản
        setStep("info");
      } finally {
        setLoading(false);
      }
      return;
    }
    if (isRegister && step === "code") {
      if (code.length !== 6) return setError(translate("Mã xác nhận gồm 6 chữ số"));
      setLoading(true);
      try {
        const { token } = await api.verifyEmailCode(cleanEmail, code);
        setVerified({ email: cleanEmail, token });
        setStep("info");
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
      return;
    }
    if (isRegister) {
      const err = roleFieldsError(info);
      if (err) return setError(err);
    }

    setLoading(true);
    try {
      const { confirm, ...account } = form;
      const body = isRegister ? { ...account, ...info, emailToken: verified?.token } : { email: form.email, password: form.password };
      const data = await api[mode](body);
      saveToken(data.token);
      onAuthed(data.user);
    } catch (err) {
      setError(err.message);
      // Lỗi thuộc bước 1 (trùng email/username) → quay lại bước 1 để sửa
      if (isRegister && err.data?.code === "EMAIL_NOT_VERIFIED") {
        setVerified(null);
        setStep("account");
      } else if (isRegister && /username|email|@/i.test(err.message)) setStep("account");
    } finally {
      setLoading(false);
    }
  };

  // Tài khoản Google mới chưa có ngày sinh / vai trò → App tự mở hộp bổ sung hồ sơ
  const googleLogin = async (credential) => {
    setError("");
    try {
      const data = await api.googleLogin(credential);
      saveToken(data.token);
      onAuthed(data.user);
    } catch (err) {
      setError(err.message);
    }
  };

  const title = t(!isRegister ? translate("Chào mừng trở lại 👋") : { account: translate("Tạo tài khoản"), code: "Xác nhận email", info: translate("Giới thiệu về bạn") }[step]);
  const subtitle = t(
    !isRegister
      ? translate("Đăng nhập để tiếp tục học cùng cộng đồng.")
      : step === "account"
      ? translate("Chỉ mất một phút, miễn phí.")
      : step === "code"
      ? translate("Nhập mã 6 số vừa gửi tới {email}. Không thấy thì xem thêm mục Spam / Quảng cáo.")
      : translate("Giúp Góc Học gợi ý đúng môn học cho bạn."),
    { email: cleanEmail }
  );

  return (
    <div className="min-h-screen px-4 py-6 lg:p-6" style={{ background: C.paper }}>
      <style>{FONTS}</style>
      <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-6 min-h-[calc(100vh-48px)]">
        <BrandPanel />

        <div className="flex flex-col items-center justify-center">
          {/* Logo cho màn hình nhỏ (khung giới thiệu bị ẩn) */}
          <div className="flex lg:hidden items-center gap-2 mb-6">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: C.ink }}>
              <BookOpen size={18} color={C.paper} />
            </div>
            <span style={{ ...serif, color: C.ink, fontWeight: 700 }} className="text-2xl">{translate("Góc Học")}</span>
          </div>

          <div className="w-full max-w-md flex justify-end mb-2">
            <LanguageToggle style={{ background: C.card, border: `1px solid ${C.line}`, color: C.ink2 }} activeStyle={{ background: C.ink, color: C.paper }} />
          </div>
          <div
            className="w-full max-w-md rounded-3xl p-6 sm:p-8"
            style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 12px 40px rgba(28,37,65,0.08)" }}
          >
            {forgot ? (
              <ForgotPassword initialEmail={form.email} onBack={() => setForgot(false)} onAuthed={onAuthed} />
            ) : (
            <>
            {/* Chuyển Đăng nhập / Đăng ký */}
            <div className="grid grid-cols-2 p-1 rounded-full mb-6" style={{ background: C.paper }}>
              {["login", "register"].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchMode(m)}
                  className="text-sm font-semibold py-2 rounded-full transition-all"
                  style={{
                    ...font,
                    background: mode === m ? C.ink : "transparent",
                    color: mode === m ? C.paper : C.mute,
                    boxShadow: mode === m ? "0 2px 8px rgba(28,37,65,0.2)" : "none",
                  }}
                >
                  {m === "login" ? t("Đăng nhập") : t("Đăng ký")}
                </button>
              ))}
            </div>

            <div className="mb-5">
              <h2 style={{ ...serif, color: C.ink, fontWeight: 700 }} className="text-2xl">{title}</h2>
              <p className="text-sm mt-1" style={{ ...font, color: C.mute }}>{subtitle}</p>
            </div>

            {isRegister && (
              <div className="mb-5">
                <div className="flex items-center justify-between text-xs mb-2" style={{ ...font, color: C.mute }}>
                  <span>
                    {t("Bước")} <b style={{ color: C.ink }}>{stepIndex + 1}</b>/{steps.length} · {t(STEP_LABEL[step])}
                  </span>
                  {step !== "account" && (
                    <button type="button" onClick={() => { setStep("account"); setError(""); }} className="flex items-center gap-1 font-medium hover:opacity-70" style={{ color: C.ink2 }}>
                      <ArrowLeft size={12} /> {t("Quay lại")}
                    </button>
                  )}
                </div>
                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, 1fr)` }}>
                  {steps.map((s, i) => (
                    <div key={s} className="h-1.5 rounded-full transition-colors" style={{ background: i <= stepIndex ? C.ink : C.line }} />
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={submit} className="space-y-4" noValidate>
              {!isRegister && (
                <>
                  <Field label="Email" icon={Mail}>
                    <input value={form.email} onChange={update("email")} type="email" placeholder="ban@email.com" autoComplete="email" required className={inputCls} style={{ ...font, color: C.ink }} />
                  </Field>
                  <div>
                    <PasswordField label={translate("Mật khẩu")} value={form.password} onChange={update("password")} placeholder={translate("Nhập mật khẩu")} autoComplete="current-password" />
                    <div className="flex justify-end mt-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setForgot(true);
                        }}
                        className="text-xs font-semibold hover:underline"
                        style={{ ...font, color: C.ink2 }}
                      >
                        {t("Quên mật khẩu?")}
                      </button>
                    </div>
                  </div>
                </>
              )}

              {isRegister && step === "account" && (
                <>
                  <Field label={translate("Họ và tên")} icon={User}>
                    <input value={form.name} onChange={update("name")} placeholder={t("Nguyễn Văn A")} maxLength={50} autoComplete="name" className={inputCls} style={{ ...font, color: C.ink }} />
                  </Field>
                  <Field
                    label="Username"
                    icon={AtSign}
                    hint={translate("Bạn bè tìm bạn bằng @username này. Chữ không dấu, số, dấu chấm, gạch dưới.")}
                    error={handleState?.taken ? t("@{handle} đã có người dùng, hãy chọn username khác", { handle: form.handle }) : ""}
                    right={<AvailabilityIcon state={handleState} />}
                  >
                    <input
                      value={form.handle}
                      onChange={(e) => setForm((f) => ({ ...f, handle: e.target.value.replace(/^@/, "").toLowerCase().replace(/[^a-z0-9._]/g, "") }))}
                      placeholder="nhatnam.study"
                      maxLength={30}
                      autoComplete="username"
                      className={inputCls}
                      style={{ fontFamily: "'IBM Plex Mono', monospace", color: C.ink }}
                    />
                  </Field>
                  <Field
                    label="Email"
                    icon={Mail}
                    right={<AvailabilityIcon state={emailState} />}
                    error={
                      emailState?.valid === false ? (
                        translate("Email không hợp lệ")
                      ) : emailState?.taken ? (
                        emailState.google ? (
                          <>{t("Email này đã đăng ký bằng Google. Bấm \"Tiếp tục với Google\" ở dưới để đăng nhập.")}</>
                        ) : (
                          <>
                            {t("Email này đã được đăng ký.")}{" "}
                            <button type="button" onClick={() => switchMode("login")} className="font-semibold underline hover:opacity-70">
                              {t("Đăng nhập ngay")}
                            </button>
                          </>
                        )
                      ) : emailState?.domainOk === false ? (
                        <>
                          {t(emailState.reason)}
                          {emailState.suggestion && (
                            <>
                              {" "}
                              <SuggestEmail email={emailState.suggestion} onPick={(email) => setForm((f) => ({ ...f, email }))} />
                            </>
                          )}
                        </>
                      ) : (
                        ""
                      )
                    }
                    hint={
                      emailState?.suggestion && emailState.domainOk ? (
                        <SuggestEmail email={emailState.suggestion} onPick={(email) => setForm((f) => ({ ...f, email }))} />
                      ) : emailState?.domainOk && !emailState.taken && emailState.mailbox === "exists" ? (
                        <span style={{ color: C.green }}>{t("Hộp thư có thật — máy chủ email đã xác nhận địa chỉ này")}</span>
                      ) : (
                        ""
                      )
                    }
                  >
                    <input value={form.email} onChange={update("email")} type="email" placeholder="ban@email.com" autoComplete="email" className={inputCls} style={{ ...font, color: C.ink }} />
                  </Field>
                  <PasswordField label={translate("Mật khẩu")} value={form.password} onChange={update("password")} placeholder={translate("Ít nhất 6 ký tự")} autoComplete="new-password" showStrength />
                  <PasswordField
                    label={translate("Nhập lại mật khẩu")}
                    value={form.confirm}
                    onChange={update("confirm")}
                    placeholder={translate("Nhập lại mật khẩu")}
                    autoComplete="new-password"
                    error={mismatch ? translate("Mật khẩu nhập lại không khớp") : ""}
                  />
                </>
              )}

              {isRegister && step === "code" && (
                <div className="space-y-3">
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    placeholder="••••••"
                    className="w-full text-center text-2xl tracking-[0.5em] font-semibold py-3 rounded-xl outline-none"
                    style={{ fontFamily: "'IBM Plex Mono', monospace", background: C.card, border: `1px solid ${C.line}`, color: C.ink }}
                  />
                  <div className="flex items-center justify-between text-xs" style={{ ...font, color: C.mute }}>
                    <span>{t("Mã có hiệu lực 10 phút")}</span>
                    <button type="button" onClick={resend} disabled={resendIn > 0 || loading} className="font-semibold hover:opacity-70 disabled:opacity-50" style={{ color: resendIn > 0 ? C.mute : C.ink }}>
                      {resendIn > 0 ? t("Gửi lại mã sau {n}s", { n: resendIn }) : t("Gửi lại mã")}
                    </button>
                  </div>
                </div>
              )}

              {isRegister && step === "info" && <RoleFields value={info} onChange={setInfo} />}

              {error && (
                <div className="text-xs px-3 py-2.5 rounded-xl" style={{ background: `${alpha(C.coral, "14")}`, border: `1px solid ${alpha(C.coral, "40")}`, color: C.coral, ...font }}>
                  {t(error)}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 text-sm font-semibold py-3 rounded-xl transition-all hover:-translate-y-px disabled:opacity-60 disabled:translate-y-0"
                style={{ background: C.ink, color: C.paper, boxShadow: "0 6px 16px rgba(28,37,65,0.2)", ...font }}
              >
                {loading && <Loader2 size={15} className="animate-spin" />}
                {t(!isRegister ? translate("Đăng nhập") : { account: translate("Tiếp tục"), code: "Xác nhận", info: translate("Tạo tài khoản") }[step])}
                {isRegister && step === "account" && !loading && <ArrowRight size={15} />}
              </button>
            </form>

            {/* Chỉ hiện Google ở đăng nhập và bước đầu của đăng ký */}
            {(!isRegister || step === "account") && (
              <>
                <div className="flex items-center gap-3 my-5 text-xs" style={{ ...font, color: C.mute }}>
                  <div className="flex-1 h-px" style={{ background: C.line }} />
                  {t("hoặc")}
                  <div className="flex-1 h-px" style={{ background: C.line }} />
                </div>
                <GoogleButton onCredential={googleLogin} onError={setError} />
              </>
            )}

            <p className="text-center text-sm mt-6" style={{ ...font, color: C.mute }}>
              {isRegister ? t("Đã có tài khoản?") : t("Chưa có tài khoản?")}{" "}
              <button type="button" onClick={() => switchMode(isRegister ? "login" : "register")} className="font-semibold hover:underline" style={{ color: C.ink }}>
                {isRegister ? t("Đăng nhập") : t("Đăng ký ngay")}
              </button>
            </p>
            </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
