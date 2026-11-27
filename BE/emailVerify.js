import dns from "dns/promises";
import net from "net";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import EmailCode from "./models/EmailCode.js";
import bcrypt from "bcryptjs";
import User from "./models/User.js";

// Kiểm tra email lúc đăng ký:
// 1. Tên miền có nhận thư không (DNS MX) → bắt "@gmial.com", tên miền bịa
// 2. Chặn email dùng một lần (mailinator, 10minutemail…)
// 3. Hỏi thẳng máy chủ thư xem hộp thư có tồn tại không (SMTP RCPT, không gửi thư) → bắt "abcxyz123@gmail.com" bịa
// 4. Gửi mã 6 số về email (bật khi có BREVO_API_KEY hoặc SMTP_USER + SMTP_PASS) → bắt email không có thật
// Luồng gửi mã này cũng được dùng lại cho "Quên mật khẩu".

const DISPOSABLE = new Set([
  "mailinator.com", "10minutemail.com", "10minutemail.net", "guerrillamail.com", "guerrillamail.net", "sharklasers.com",
  "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmail.net", "tempmailo.com", "tempr.email", "throwawaymail.com",
  "yopmail.com", "yopmail.net", "getnada.com", "nada.email", "trashmail.com", "trashmail.de", "dispostable.com",
  "maildrop.cc", "mailnesia.com", "mintemail.com", "mohmal.com", "emailondeck.com", "fakeinbox.com", "fakemail.net",
  "spamgourmet.com", "mailcatch.com", "moakt.com", "burnermail.io", "inboxkitten.com", "mail.tm", "mailpoof.com",
  "emailfake.com", "tmail.ws", "luxusmail.org", "mytemp.email", "minuteinbox.com", "discard.email", "spam4.me",
]);

// Tên miền hay dùng, để gợi ý khi gõ nhầm ("gmial.com" → "gmail.com")
const COMMON = ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "fpt.edu.vn", "fe.edu.vn", "live.com", "yahoo.com.vn"];

function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

const domainCache = new Map(); // domain → { ok, at }
const CACHE_MS = 10 * 60 * 1000;

// Tên miền có máy chủ nhận thư không. Lỗi mạng (máy đang offline…) thì cho qua, không chặn nhầm.
async function domainAcceptsMail(domain) {
  const cached = domainCache.get(domain);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.ok;
  let ok = true;
  try {
    const mx = await dns.resolveMx(domain);
    ok = mx.some((r) => r.exchange && r.exchange !== ".");
  } catch (err) {
    if (err.code === "ENOTFOUND" || err.code === "ENODATA") {
      // Không có MX: theo chuẩn thư vẫn có thể gửi tới bản ghi A của tên miền
      ok = await dns.resolve4(domain).then((a) => a.length > 0).catch(() => false);
    }
  }
  domainCache.set(domain, { ok, at: Date.now() });
  return ok;
}

// ---------- Hộp thư có tồn tại không ----------

const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

// Tên Gmail chỉ gồm chữ, số và dấu chấm (phần sau dấu + là bí danh, bỏ qua)
function gmailSyntaxError(local) {
  const base = local.split("+")[0];
  if (!/^[a-z0-9.]+$/.test(base)) return "Tên Gmail chỉ gồm chữ cái, chữ số và dấu chấm. Kiểm tra lại địa chỉ.";
  if (base.startsWith(".") || base.endsWith(".") || base.includes("..")) return "Địa chỉ Gmail không đặt dấu chấm ở đầu, cuối hoặc hai dấu chấm liền nhau.";
  return null;
}

const mxCache = new Map(); // domain → { hosts, at }
async function mxHosts(domain) {
  const cached = mxCache.get(domain);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.hosts;
  const hosts = await dns
    .resolveMx(domain)
    .then((mx) => mx.filter((r) => r.exchange && r.exchange !== ".").sort((a, b) => a.priority - b.priority).map((r) => r.exchange))
    .catch(() => []);
  mxCache.set(domain, { hosts, at: Date.now() });
  return hosts;
}

// Mã trả lời chắc chắn nghĩa là "không có hộp thư này" (5.1.1 chuẩn, 5.1.10 của Microsoft).
// Các lỗi khác (chặn IP, chính sách chống spam…) không kết luận được gì nên coi là chưa rõ.
const NO_SUCH_USER = /^55[0-3][ -](5\.1\.(1|10)\b|.*(NoSuchUser|user unknown|does not exist|no such user|recipient not found))/i;

// Nói chuyện SMTP tới bước RCPT TO rồi QUIT — không gửi thư nào.
// → "exists" | "missing" | "unknown" (mạng chặn cổng 25, quá giờ, máy chủ từ chối kiểm tra…)
function smtpProbe(host, email, timeoutMs = 7000) {
  return new Promise((resolve) => {
    const socket = net.connect(25, host);
    const steps = ["EHLO gochoc.local", "MAIL FROM:<>", `RCPT TO:<${email}>`];
    let buf = "";
    let step = 0;
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      socket.end("QUIT\r\n");
      setTimeout(() => socket.destroy(), 500).unref();
      resolve(r);
    };
    socket.setTimeout(timeoutMs, () => finish("unknown"));
    socket.on("error", () => finish("unknown"));
    socket.on("close", () => finish("unknown"));
    socket.on("data", (chunk) => {
      if (done) return;
      buf += chunk;
      const lines = buf.split("\r\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!/^\d{3} /.test(line)) continue; // dòng giữa của trả lời nhiều dòng
        if (step === steps.length) return finish(line.startsWith("250") || line.startsWith("251") ? "exists" : NO_SUCH_USER.test(line) ? "missing" : "unknown");
        if (!line.startsWith("2")) return finish("unknown");
        socket.write(steps[step++] + "\r\n");
      }
    });
  });
}

const mailboxCache = new Map(); // email → { status, at }
const MAILBOX_CACHE_MS = 60 * 60 * 1000;

// Dò quá dày thì máy chủ thư dễ coi IP mình là spam → giới hạn số lần dò mới mỗi phút (quá thì coi là chưa rõ)
const PROBES_PER_MIN = 30;
let probeTimes = [];

async function mailboxStatus(email) {
  const cached = mailboxCache.get(email);
  if (cached && Date.now() - cached.at < MAILBOX_CACHE_MS) return cached.status;
  probeTimes = probeTimes.filter((t) => Date.now() - t < 60 * 1000);
  if (probeTimes.length >= PROBES_PER_MIN) return "unknown";
  probeTimes.push(Date.now());
  const [host] = await mxHosts(email.split("@")[1]);
  const status = host ? await smtpProbe(host, email) : "unknown";
  // "unknown" thường do mạng, chỉ nhớ ngắn để lần sau thử lại
  mailboxCache.set(email, { status, at: status === "unknown" ? Date.now() - MAILBOX_CACHE_MS + 60 * 1000 : Date.now() });
  if (mailboxCache.size > 5000) mailboxCache.delete(mailboxCache.keys().next().value);
  return status;
}

// → { ok, reason?, suggestion?, mailbox? }. suggestion chỉ là gợi ý (không chặn).
// mailbox: "exists" (máy chủ thư xác nhận có hộp thư) | "unknown" (không kiểm tra được, vẫn cho qua)
export async function checkEmailDomain(email) {
  const [local, domain = ""] = email.split("@");
  const suggestion = COMMON.includes(domain) ? null : COMMON.find((c) => distance(domain, c) <= 2);
  const withSuggestion = suggestion ? { suggestion: `${local}@${suggestion}` } : {};
  if (DISPOSABLE.has(domain)) return { ok: false, reason: "Không dùng được email tạm thời / dùng một lần. Hãy dùng email thật của bạn." };
  if (GMAIL_DOMAINS.has(domain)) {
    const syntax = gmailSyntaxError(local);
    if (syntax) return { ok: false, reason: syntax };
  }
  if (!(await domainAcceptsMail(domain))) {
    return { ok: false, reason: `Tên miền "@${domain}" không nhận được email. Kiểm tra lại chính tả.`, ...withSuggestion };
  }
  const mailbox = await mailboxStatus(email);
  if (mailbox === "missing") {
    return { ok: false, mailbox, reason: `Không có hộp thư nào tên "${email}". Có thể bạn gõ nhầm, hoặc email này chưa được tạo.`, ...withSuggestion };
  }
  return { ok: true, mailbox, ...withSuggestion };
}

// ---------- Mã xác nhận ----------

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;

// Hai cách gửi mail:
// - Brevo (BREVO_API_KEY): gửi qua HTTPS — dùng khi host chặn cổng SMTP (gói free của Render chặn 25/465/587)
// - SMTP (SMTP_USER + SMTP_PASS, mặc định Gmail): chạy ở máy / host không chặn SMTP
// Địa chỉ người gửi: EMAIL_FROM, không có thì SMTP_USER (với Brevo phải là sender đã xác minh trong Brevo)
const senderEmail = () => process.env.EMAIL_FROM || process.env.SMTP_USER;
const useBrevo = () => !!process.env.BREVO_API_KEY;
export const emailVerificationEnabled = () => (useBrevo() ? !!senderEmail() : !!(process.env.SMTP_USER && process.env.SMTP_PASS));

async function sendMail({ to, subject, text, html }) {
  if (!useBrevo()) return mailer().sendMail({ from: `"Góc Học" <${senderEmail()}>`, to, subject, text, html });
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { name: "Góc Học", email: senderEmail() }, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Brevo ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

let transporter = null;
function mailer() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT) || 465,
      secure: (Number(process.env.SMTP_PORT) || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS.replace(/\s/g, "") },
    });
  }
  return transporter;
}

const hash = (code) => crypto.createHash("sha256").update(`${process.env.JWT_SECRET}:${code}`).digest("hex");

const PURPOSE_TEXT = {
  register: {
    subject: "là mã xác nhận Góc Học của bạn",
    intro: "Mã xác nhận đăng ký tài khoản của bạn:",
    ignore: "Nếu bạn không đăng ký Góc Học, hãy bỏ qua email này.",
  },
  reset: {
    subject: "là mã đặt lại mật khẩu Góc Học",
    intro: "Mã đặt lại mật khẩu tài khoản Góc Học của bạn:",
    ignore: "Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — mật khẩu của bạn vẫn giữ nguyên.",
  },
};

function codeEmail(code, purpose) {
  const t = PURPOSE_TEXT[purpose];
  return `<div style="font-family:Arial,sans-serif;max-width:440px;margin:auto;padding:24px;border:1px solid #e5dfcc;border-radius:16px;background:#fbf8ef">
  <h2 style="margin:0 0 8px;color:#1C2541">Góc Học</h2>
  <p style="color:#3a4560;margin:0 0 16px">${t.intro}</p>
  <div style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#1C2541;background:#fff;border-radius:12px;padding:14px;text-align:center">${code}</div>
  <p style="color:#7a8296;font-size:13px;margin:16px 0 0">Mã có hiệu lực trong 10 phút. ${t.ignore}</p>
</div>`;
}

// Tạo mã mới và gửi về email. Trả true nếu đã gửi, còn không thì đã trả lỗi cho FE.
async function sendCode(res, email, purpose) {
  const existing = await EmailCode.findOne({ email, purpose });
  if (existing && Date.now() - existing.lastSentAt.getTime() < RESEND_MS) {
    const wait = Math.ceil((RESEND_MS - (Date.now() - existing.lastSentAt.getTime())) / 1000);
    res.status(429).json({ message: `Vui lòng chờ ${wait} giây rồi gửi lại mã`, retryAfter: wait });
    return false;
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await EmailCode.findOneAndUpdate(
    { email, purpose },
    { email, purpose, codeHash: hash(code), attempts: 0, lastSentAt: new Date(), expiresAt: new Date(Date.now() + CODE_TTL_MS) },
    { upsert: true }
  );
  try {
    await sendMail({
      to: email,
      subject: `${code} ${PURPOSE_TEXT[purpose].subject}`,
      text: `${PURPOSE_TEXT[purpose].intro} ${code} (hiệu lực 10 phút).`,
      html: codeEmail(code, purpose),
    });
  } catch (err) {
    await EmailCode.deleteOne({ email, purpose });
    console.error("Gửi email thất bại:", err.message);
    res.status(502).json({ message: "Không gửi được email lúc này. Kiểm tra lại địa chỉ hoặc thử lại sau." });
    return false;
  }
  return true;
}

// Kiểm tra mã. Đúng thì xoá mã (dùng 1 lần) và trả true; sai thì đã trả lỗi cho FE.
async function checkCode(res, email, purpose, rawCode) {
  const code = String(rawCode || "").replace(/\D/g, "");
  const entry = await EmailCode.findOne({ email, purpose });
  if (!entry || entry.expiresAt < new Date()) {
    res.status(400).json({ message: "Mã đã hết hạn, hãy bấm gửi lại mã" });
    return false;
  }
  if (entry.attempts >= MAX_ATTEMPTS) {
    res.status(429).json({ message: "Nhập sai quá nhiều lần, hãy bấm gửi lại mã mới" });
    return false;
  }
  if (entry.codeHash !== hash(code)) {
    entry.attempts += 1;
    await entry.save();
    const left = MAX_ATTEMPTS - entry.attempts;
    res.status(400).json({ message: left ? `Mã không đúng, còn ${left} lần thử` : "Nhập sai quá nhiều lần, hãy bấm gửi lại mã mới" });
    return false;
  }
  await EmailCode.deleteOne({ email, purpose });
  return true;
}

// Token ngắn hạn chứng minh email đã xác nhận, gửi kèm khi tạo tài khoản
export function verifiedEmailOf(token) {
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    return payload.purpose === "email-verified" ? payload.email : null;
  } catch {
    return null;
  }
}

// Dấu vân tay của mật khẩu hiện tại: đổi mật khẩu xong thì token đặt lại cũ hết hiệu lực (chỉ dùng được 1 lần)
const passwordStamp = (user) => crypto.createHash("sha256").update(`${user._id}:${user.passwordHash || ""}`).digest("hex").slice(0, 16);

export function registerEmailVerifyRoutes(app, { normalizeEmail, emailQuery, EMAIL_RE, generateToken, selfUser }) {
  // Bản cũ đánh unique theo email → bỏ index cũ để mỗi email có được cả mã đăng ký lẫn mã đặt lại mật khẩu
  EmailCode.syncIndexes().catch((err) => console.error("Không đồng bộ được index EmailCode:", err.message));

  // FE gọi sau bước 1. Chưa cấu hình SMTP → { required: false }, bỏ qua bước nhập mã
  app.post("/api/auth/email-code", async (req, res) => {
    if (!emailVerificationEnabled()) return res.json({ required: false });
    const email = normalizeEmail(req.body.email);
    if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Email không hợp lệ" });
    if (await User.exists(emailQuery(email))) return res.status(409).json({ message: "Email này đã được đăng ký." });
    const domain = await checkEmailDomain(email);
    if (!domain.ok) return res.status(400).json({ message: domain.reason });
    if (await sendCode(res, email, "register")) res.json({ required: true, resendAfter: RESEND_MS / 1000 });
  });

  app.post("/api/auth/email-code/verify", async (req, res) => {
    const email = normalizeEmail(req.body.email);
    if (!(await checkCode(res, email, "register", req.body.code))) return;
    const token = jwt.sign({ email, purpose: "email-verified" }, process.env.JWT_SECRET, { expiresIn: "30m" });
    res.json({ token });
  });

  // ---------- Quên mật khẩu: (1) gửi mã → (2) nhập mã → (3) đặt mật khẩu mới ----------

  app.post("/api/auth/password-reset/code", async (req, res) => {
    if (!emailVerificationEnabled()) {
      return res.status(503).json({ message: "Chức năng quên mật khẩu tạm thời chưa khả dụng.", code: "EMAIL_DISABLED" });
    }
    const email = normalizeEmail(req.body.email);
    if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Email không hợp lệ" });
    const user = await User.findOne(emailQuery(email)).select("email");
    if (!user) return res.status(404).json({ message: "Không có tài khoản nào dùng email này" });
    if (await sendCode(res, email, "reset")) res.json({ sent: true, resendAfter: RESEND_MS / 1000 });
  });

  app.post("/api/auth/password-reset/verify", async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const user = await User.findOne(emailQuery(email)).select("passwordHash");
    if (!user) return res.status(404).json({ message: "Không có tài khoản nào dùng email này" });
    if (!(await checkCode(res, email, "reset", req.body.code))) return;
    const token = jwt.sign({ userId: String(user._id), stamp: passwordStamp(user), purpose: "password-reset" }, process.env.JWT_SECRET, { expiresIn: "15m" });
    res.json({ token });
  });

  // Đặt mật khẩu mới rồi đăng nhập luôn. Tài khoản Google (chưa có mật khẩu) cũng dùng được để tạo mật khẩu.
  app.post("/api/auth/password-reset", async (req, res) => {
    let payload;
    try {
      payload = jwt.verify(req.body.token, process.env.JWT_SECRET);
    } catch {
      payload = null;
    }
    const expired = { message: "Phiên đặt lại mật khẩu đã hết hạn, hãy làm lại từ đầu", code: "RESET_EXPIRED" };
    if (payload?.purpose !== "password-reset") return res.status(400).json(expired);
    const password = String(req.body.password || "");
    if (password.length < 6) return res.status(400).json({ message: "Mật khẩu cần ít nhất 6 ký tự" });
    if (password.length > 100) return res.status(400).json({ message: "Mật khẩu tối đa 100 ký tự" });

    const user = await User.findById(payload.userId);
    if (!user || passwordStamp(user) !== payload.stamp) return res.status(400).json(expired);
    user.passwordHash = await bcrypt.hash(password, 10);
    await user.save();
    res.json({ token: generateToken(user._id), user: selfUser(user) });
  });
}
