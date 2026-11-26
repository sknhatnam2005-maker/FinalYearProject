import { rateLimit, ipKeyGenerator } from "express-rate-limit";

// Giới hạn tần suất cho /api/auth/* — chống dò mật khẩu (brute-force) và spam gửi mã email.
// Bộ đếm nằm trong bộ nhớ của tiến trình: khởi động lại server là đặt lại; chạy nhiều instance thì mỗi instance đếm riêng.

const MIN = 60_000;
const tooMany = (message) => (req, res, _next, options) => {
  const retry = Math.ceil((req.rateLimit.resetTime ? req.rateLimit.resetTime - Date.now() : options.windowMs) / MIN);
  res.status(options.statusCode).json({ message: `${message} Thử lại sau ${Math.max(1, retry)} phút.`, code: "RATE_LIMITED" });
};
const base = { standardHeaders: "draft-8", legacyHeaders: false };
const emailKey = (req) => String(req.body?.email || "").trim().toLowerCase();

// Mọi route /api/auth: rộng rãi, vì /check (kiểm tra handle khi đang gõ) và /me được gọi thường xuyên
export const authLimiter = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 300,
  handler: tooMany("Bạn thao tác quá nhiều lần."),
});

// Đăng nhập theo IP: chỉ đếm lần SAI (đăng nhập đúng không bị tính)
export const loginIpLimiter = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 10,
  skipSuccessfulRequests: true,
  handler: tooMany("Bạn đã đăng nhập sai quá nhiều lần."),
});

// Đăng nhập theo email: chặn dò mật khẩu một tài khoản từ nhiều IP khác nhau
export const loginEmailLimiter = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `login:${emailKey(req) || ipKeyGenerator(req.ip)}`,
  handler: tooMany("Tài khoản này bị đăng nhập sai quá nhiều lần."),
});

// Đăng ký, gửi / xác nhận mã email, đặt lại & đổi mật khẩu
export const sensitiveLimiter = rateLimit({
  ...base,
  windowMs: 15 * MIN,
  limit: 20,
  handler: tooMany("Bạn thử quá nhiều lần."),
});
