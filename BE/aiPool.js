// Bể API key cho Trợ lý AI: nhiều nhà cung cấp có gói miễn phí, mỗi nhà nhiều key.
// Tất cả dùng chuẩn OpenAI Chat Completions (POST {baseURL}/chat/completions), gọi thẳng bằng fetch.
//
// Cách xoay key ("hết key này thì key khác đè vào"):
// - Dùng mãi một key cho tới khi nó lỗi. Lỗi hạn mức (429), key sai (401/403), hết credit (402), model không còn (404),
//   máy chủ lỗi (5xx) → key đó "nghỉ" một thời gian, chuyển ngay sang key kế tiếp trong cùng request.
// - Hết thời gian nghỉ thì key được dùng lại. Mọi key đều đang nghỉ → thử key sắp hết nghỉ nhất.
//
// Cấu hình (biến môi trường), mỗi biến nhận nhiều key cách nhau dấu phẩy:
//   CEREBRAS_API_KEYS, GROQ_API_KEYS, MISTRAL_API_KEYS, GITHUB_MODELS_TOKENS, OPENROUTER_API_KEYS
//   (dạng số ít GROQ_API_KEY... cũng nhận). Model: <TÊN>_MODEL (nhiều model cách dấu phẩy), <TÊN>_MAX_TOKENS, <TÊN>_VISION=true|false
//   Nhà cung cấp khác tương thích OpenAI: CUSTOM_AI_BASE_URL + CUSTOM_AI_API_KEYS + CUSTOM_AI_MODEL
//   Thứ tự ưu tiên: AI_PROVIDER_ORDER=cerebras,groq,mistral,github,openrouter,custom

const CATALOG = {
  cerebras: { name: "Cerebras", baseURL: "https://api.cerebras.ai/v1", env: "CEREBRAS", keyVars: ["CEREBRAS_API_KEYS", "CEREBRAS_API_KEY"], model: "gpt-oss-120b", maxTokens: 8192, vision: false },
  groq: { name: "Groq", baseURL: "https://api.groq.com/openai/v1", env: "GROQ", keyVars: ["GROQ_API_KEYS", "GROQ_API_KEY"], model: "openai/gpt-oss-120b,openai/gpt-oss-20b,qwen/qwen3.8-27b", maxTokens: 2048, vision: false }, // mỗi model ~8K token/phút riêng → xoay vòng
  mistral: { name: "Mistral", baseURL: "https://api.mistral.ai/v1", env: "MISTRAL", keyVars: ["MISTRAL_API_KEYS", "MISTRAL_API_KEY"], model: "mistral-small-latest", maxTokens: 8192, vision: true },
  github: { name: "GitHub Models", baseURL: "https://models.github.ai/inference", env: "GITHUB_MODELS", keyVars: ["GITHUB_MODELS_TOKENS", "GITHUB_MODELS_TOKEN"], model: "openai/gpt-4.1-mini", maxTokens: 4000, vision: true },
  openrouter: { name: "OpenRouter", baseURL: "https://openrouter.ai/api/v1", env: "OPENROUTER", keyVars: ["OPENROUTER_API_KEYS", "OPENROUTER_API_KEY"], model: "openai/gpt-oss-20b:free", maxTokens: 8192, vision: false },
  custom: { name: "Custom", baseURL: null, env: "CUSTOM_AI", keyVars: ["CUSTOM_AI_API_KEYS", "CUSTOM_AI_API_KEY"], model: null, maxTokens: 8192, vision: false },
};
const DEFAULT_ORDER = ["cerebras", "groq", "mistral", "github", "openrouter", "custom"];

const list = (s) => String(s || "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

function buildEntries(env = process.env) {
  const order = list(env.AI_PROVIDER_ORDER).filter((id) => CATALOG[id]);
  const ids = [...new Set([...order, ...DEFAULT_ORDER])];
  const entries = [];
  for (const id of ids) {
    const p = CATALOG[id];
    const keys = [...new Set(p.keyVars.flatMap((v) => list(env[v])))];
    const baseURL = (id === "custom" ? env.CUSTOM_AI_BASE_URL : env[`${p.env}_BASE_URL`] || p.baseURL)?.replace(/\/+$/, "");
    const models = list(env[`${p.env}_MODEL`] || p.model);
    if (!keys.length || !baseURL || !models.length) continue;
    const vision = env[`${p.env}_VISION`] ? env[`${p.env}_VISION`] === "true" : p.vision;
    const maxTokens = parseInt(env[`${p.env}_MAX_TOKENS`]) || p.maxTokens;
    keys.forEach((key, k) => {
      for (const model of models) {
        entries.push({ provider: id, name: p.name, baseURL, key, model, vision, maxTokens, label: `${p.name} key #${k + 1} · ${model}`, until: 0, lastError: null });
      }
    });
  }
  return entries;
}

const entries = buildEntries();
let cursor = 0;

export const poolSize = () => entries.length;
export const poolCurrent = () => entries[cursor] && `${entries[cursor].name} · ${entries[cursor].model}`;
export const poolSummary = () => {
  const count = {};
  for (const e of entries) count[e.name] = (count[e.name] || 0) + 1;
  return Object.entries(count).map(([n, c]) => `${n} ×${c}`).join(", ");
};
// Trạng thái từng key (không lộ key) — cho log / trang quản trị
export const poolStatus = () => entries.map((e, i) => ({ label: e.label, active: i === cursor, coolingUntil: e.until > Date.now() ? new Date(e.until).toISOString() : null, lastError: e.lastError }));

export class PoolError extends Error {
  constructor(failures) {
    const lines = failures.map((f) => `${f.label}: ${f.status || "mạng"}${f.message ? ` — ${f.message}` : ""}`);
    super(lines.length ? `Không gọi được nhà cung cấp AI nào.\n${lines.join("\n")}` : "Không có API key AI nào được cấu hình");
    this.failures = failures;
  }
  get allRateLimited() {
    return this.failures.length > 0 && this.failures.every((f) => f.status === 429 || f.status === 413);
  }
  get allAuth() {
    return this.failures.length > 0 && this.failures.every((f) => f.status === 401 || f.status === 403);
  }
}

const MIN = 60_000;
export function coolDown(entry, ms, reason) {
  entry.until = Date.now() + ms;
  entry.lastError = reason;
}

function retryAfterMs(res) {
  const h = res.headers.get("retry-after");
  if (h) {
    const s = Number(h);
    const ms = Number.isFinite(s) ? s * 1000 : Date.parse(h) - Date.now();
    if (ms > 0) return Math.min(ms, 24 * 60 * MIN);
  }
  // Groq / OpenAI: x-ratelimit-reset-requests / -tokens dạng "2m59.56s", "7.66s", "120ms"
  const reset = res.headers.get("x-ratelimit-reset-tokens") || res.headers.get("x-ratelimit-reset-requests");
  if (reset) {
    let ms = 0;
    for (const [, n, unit] of reset.matchAll(/([\d.]+)(ms|h|m|s)/g)) ms += Number(n) * { ms: 1, s: 1000, m: MIN, h: 60 * MIN }[unit];
    if (ms > 0) return Math.min(ms, 24 * 60 * MIN);
  }
  return MIN;
}

// Thời gian nghỉ theo mã lỗi; null = lỗi do chính request (không phạt key) nhưng vẫn thử key / model khác
function cooldownFor(status, res) {
  if (status === 429) return retryAfterMs(res);
  if (status === 401 || status === 403) return 6 * 60 * MIN; // key sai / bị khoá
  if (status === 402) return 60 * MIN; // hết credit
  if (status === 404) return 6 * 60 * MIN; // model không tồn tại ở nhà cung cấp này
  if (status >= 500) return 30_000;
  return null; // 400 / 413 / 422: request quá lớn hoặc model không hỗ trợ tính năng → thử nơi khác
}

const errorMessage = (text) => {
  try {
    const j = JSON.parse(text);
    return String(j.error?.message || j.message || j.detail || text).slice(0, 200);
  } catch {
    return String(text || "").slice(0, 200);
  }
};

// Chờ tối đa bao lâu khi mọi key chỉ bị giới hạn theo phút (vd. Groq báo "thử lại sau 9s") thay vì báo lỗi ngay
const MAX_WAIT_MS = 25_000;
const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), reject(signal.reason)), { once: true });
  });

// Gửi request tới key đang dùng; lỗi thì tự chuyển key. buildBody(entry) trả body (không gồm model).
// Trả { res, entry } với res.ok = true. exclude: các entry không dùng lần này (vd. vừa trả JSON hỏng).
export async function poolRequest(buildBody, { signal, exclude } = {}) {
  let waited = 0;
  for (;;) {
    try {
      return await tryEntries(buildBody, { signal, exclude });
    } catch (err) {
      if (!(err instanceof PoolError) || !err.failures.some((f) => f.status === 429)) throw err;
      // Key sớm hết nghỉ nhất; chỉ chờ nếu đủ ngắn
      const soonest = Math.min(...entries.filter((e) => !exclude?.has(e)).map((e) => e.until)) - Date.now();
      if (soonest > MAX_WAIT_MS || waited + soonest > MAX_WAIT_MS) throw err;
      const ms = Math.max(500, soonest + 300);
      console.log(`Trợ lý AI: mọi key đang bị giới hạn theo phút, chờ ${Math.round(ms / 1000)}s rồi thử lại`);
      await sleep(ms, signal);
      waited += ms;
    }
  }
}

async function tryEntries(buildBody, { signal, exclude }) {
  if (!entries.length) throw new PoolError([]);
  const now = Date.now();
  const ordered = entries.map((_, step) => entries[(cursor + step) % entries.length]).filter((e) => !exclude?.has(e));
  let candidates = ordered.filter((e) => e.until <= now);
  if (!candidates.length && ordered.length) candidates = [ordered.reduce((a, b) => (b.until < a.until ? b : a))];
  const failures = [];
  for (const e of candidates) {
    let res;
    try {
      res = await fetch(`${e.baseURL}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${e.key}` },
        body: JSON.stringify({ ...buildBody(e), model: e.model }),
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      coolDown(e, 30_000, `mạng: ${err.message}`);
      failures.push({ label: e.label, status: 0, message: err.message });
      console.warn(`Trợ lý AI: ${e.label} lỗi mạng (${err.message}), thử key khác`);
      continue;
    }
    // 200 nhưng không phải JSON / SSE (trang chặn của mạng, dịch vụ đã ngừng…) → coi như lỗi
    if (res.ok && !/json|event-stream/i.test(res.headers.get("content-type") || "")) {
      const body = (await res.text().catch(() => "")).slice(0, 80);
      coolDown(e, 30 * MIN, `phản hồi lạ: ${body}`);
      failures.push({ label: e.label, status: res.status, message: `phản hồi không phải JSON (${res.headers.get("content-type")})` });
      console.warn(`Trợ lý AI: ${e.label} trả phản hồi không phải JSON (${JSON.stringify(body)}), thử key khác`);
      continue;
    }
    if (res.ok) {
      const i = entries.indexOf(e);
      if (i !== cursor) console.log(`Trợ lý AI: chuyển sang ${e.label}`);
      cursor = i;
      e.lastError = null;
      return { res, entry: e };
    }
    const message = errorMessage(await res.text().catch(() => ""));
    const wait = cooldownFor(res.status, res);
    if (wait !== null) coolDown(e, wait, `${res.status}: ${message}`);
    failures.push({ label: e.label, status: res.status, message });
    console.warn(`Trợ lý AI: ${e.label} báo ${res.status}${wait ? ` (nghỉ ${Math.round(wait / 1000)}s)` : ""} — ${message}`);
  }
  throw new PoolError(failures);
}

// Đọc stream SSE của Chat Completions → từng chunk JSON
export async function* sseChunks(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      let chunk;
      try {
        chunk = JSON.parse(data);
      } catch {
        continue;
      }
      if (chunk.error) throw new Error(chunk.error.message || "Máy chủ AI báo lỗi giữa chừng");
      yield chunk;
    }
  }
}
