import React, { useState, useEffect } from "react";
import { Copy, Check } from "lucide-react";
import { C } from "../constants";
import { HashtagText } from "./Hashtag";

import { translate } from "../i18n";
// Nội dung có công thức toán và code (cú pháp quen thuộc kiểu Markdown):
//   $x^2$ hoặc \( … \)        → công thức trong dòng
//   $$ … $$ hoặc \[ … \]      → công thức riêng một dòng
//   `code`                     → code trong dòng
//   ```python … ```            → khối code, tô màu theo ngôn ngữ
// KaTeX và highlight.js chỉ được tải khi nội dung thật sự có công thức / code.

const mono = { fontFamily: "'IBM Plex Mono', monospace" };

// ---------- Tách nội dung thành các đoạn ----------
const FENCE_RE = /```([\w+#.-]*)[ \t]*\n?([\s\S]*?)```/g;
// Thứ tự quan trọng: code trong dòng trước (bên trong `…` không tính công thức), rồi $$ trước $.
// $…$: sau $ mở và trước $ đóng không được là khoảng trắng, $ đóng không dính số → "giá 5$ và 10$" không bị nhận nhầm
const INLINE_RE =
  /`([^`\n]+)`|(?<!\\)\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<![\\$])\$(?=[^\s$])([^$\n]*?[^\s\\])\$(?!\d)/g;

// \$ → $ (viết ký hiệu đô-la mà không mở công thức)
const plain = (v) => ({ t: "text", v: v.replace(/\\\$/g, "$") });

function splitInline(text, out) {
  let last = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    if (m.index > last) out.push(plain(text.slice(last, m.index)));
    if (m[1] !== undefined) out.push({ t: "icode", v: m[1] });
    else if (m[2] !== undefined || m[3] !== undefined) out.push({ t: "math", v: (m[2] ?? m[3]).trim(), display: true });
    else out.push({ t: "math", v: (m[4] ?? m[5]).trim(), display: false });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(plain(text.slice(last)));
}

export function parseMarkup(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(FENCE_RE)) {
    splitInline(text.slice(last, m.index), out);
    out.push({ t: "code", lang: m[1].toLowerCase(), v: m[2].replace(/\n$/, "") });
    last = m.index + m[0].length;
  }
  splitInline(text.slice(last), out);
  // Khối (code, công thức riêng dòng) tự xuống dòng → bỏ 1 dấu xuống dòng ngay trước / sau để không bị dòng trống thừa
  out.forEach((p, i) => {
    if (p.t !== "text") return;
    if (isBlock(out[i - 1])) p.v = p.v.replace(/^[ \t]*\n/, "");
    if (isBlock(out[i + 1])) p.v = p.v.replace(/\n[ \t]*$/, "");
  });
  return out.filter((p) => p.t !== "text" || p.v);
}
const isBlock = (p) => p && (p.t === "code" || (p.t === "math" && p.display));

export const hasMarkup = (text) => !!text && parseMarkup(text).some((p) => p.t !== "text");

// ---------- Tải thư viện khi cần (dùng chung một lần cho cả trang) ----------
function lazyModule(load) {
  let mod = null;
  let promise = null;
  return function useModule(enabled = true) {
    const [m, setM] = useState(mod);
    useEffect(() => {
      if (!enabled || m) return;
      let alive = true;
      (promise ||= load().then((x) => (mod = x))).then((x) => alive && setM(x)).catch(() => {});
      return () => {
        alive = false;
      };
    }, [enabled]);
    return m;
  };
}

const useKatex = lazyModule(async () => {
  const [{ default: katex }] = await Promise.all([import("katex"), import("katex/dist/katex.min.css")]);
  return katex;
});

const useHljs = lazyModule(async () => {
  const { default: hljs } = await import("highlight.js/lib/core");
  const langs = {
    javascript: () => import("highlight.js/lib/languages/javascript"),
    typescript: () => import("highlight.js/lib/languages/typescript"),
    python: () => import("highlight.js/lib/languages/python"),
    java: () => import("highlight.js/lib/languages/java"),
    c: () => import("highlight.js/lib/languages/c"),
    cpp: () => import("highlight.js/lib/languages/cpp"),
    csharp: () => import("highlight.js/lib/languages/csharp"),
    kotlin: () => import("highlight.js/lib/languages/kotlin"),
    php: () => import("highlight.js/lib/languages/php"),
    go: () => import("highlight.js/lib/languages/go"),
    sql: () => import("highlight.js/lib/languages/sql"),
    xml: () => import("highlight.js/lib/languages/xml"), // gồm cả html
    css: () => import("highlight.js/lib/languages/css"),
    bash: () => import("highlight.js/lib/languages/bash"),
    json: () => import("highlight.js/lib/languages/json"),
  };
  const loaded = await Promise.all(Object.entries(langs).map(async ([name, load]) => [name, (await load()).default]));
  loaded.forEach(([name, def]) => hljs.registerLanguage(name, def));
  return hljs;
});

// ---------- Hiển thị ----------
function MathView({ tex, display }) {
  const katex = useKatex();
  if (!katex) {
    return <code className={display ? "block my-2 text-center" : ""} style={{ ...mono, color: C.mute }}>{tex}</code>;
  }
  // trust: false → không cho \href, \url... (an toàn với nội dung người dùng); lỗi cú pháp hiện chữ đỏ thay vì vỡ trang
  const html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: false, trust: false, maxSize: 20, maxExpand: 500 });
  return display ? (
    <span className="block my-2 overflow-x-auto overflow-y-hidden max-w-full" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span dangerouslySetInnerHTML={{ __html: html }} />
  );
}

const LANG_LABEL = { js: "JavaScript", ts: "TypeScript", py: "Python", cpp: "C++", "c++": "C++", cs: "C#", html: "HTML", sh: "Shell" };

function CodeBlock({ code, lang }) {
  const hljs = useHljs();
  const [copied, setCopied] = useState(false);
  let html = null;
  let detected = lang;
  if (hljs) {
    if (lang && hljs.getLanguage(lang)) html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    else if (!lang) {
      const r = hljs.highlightAuto(code);
      if (r.relevance >= 5) ({ value: html, language: detected } = r);
    }
  }
  const label = LANG_LABEL[detected] || hljs?.getLanguage(detected)?.name || detected || "Code";
  const copy = () => {
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <span className="code-block block my-2 rounded-xl overflow-hidden text-left" style={{ border: `1px solid ${C.line}` }}>
      <span className="flex items-center justify-between px-3 py-1 text-[11px]" style={{ ...mono, background: "var(--code-head)", color: C.mute }}>
        {label}
        <button type="button" onClick={copy} className="flex items-center gap-1 hover:opacity-70" title={translate("Sao chép code")}>
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? translate("Đã chép") : translate("Chép")}
        </button>
      </span>
      <pre className="m-0 px-3 py-2.5 overflow-x-auto text-[13px] leading-relaxed whitespace-pre" style={{ ...mono, background: "var(--code-bg)", color: C.ink }}>
        {html ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{code}</code>}
      </pre>
    </span>
  );
}

export function InlineCode({ children }) {
  return (
    <code className="px-1 py-[1px] rounded text-[0.9em] break-words" style={{ ...mono, background: "var(--code-bg)", color: C.coral }}>
      {children}
    </code>
  );
}

// Nội dung đầy đủ: #hashtag bấm được + công thức + code. hashtags=false cho tin nhắn / thẻ ôn tập
export function RichText({ text, hashtags = true }) {
  if (!text) return null;
  const parts = parseMarkup(text);
  return (
    <>
      {parts.map((p, i) => {
        if (p.t === "code") return <CodeBlock key={i} code={p.v} lang={p.lang} />;
        if (p.t === "icode") return <InlineCode key={i}>{p.v}</InlineCode>;
        if (p.t === "math") return <MathView key={i} tex={p.v} display={p.display} />;
        return hashtags ? <HashtagText key={i} text={p.v} /> : <React.Fragment key={i}>{p.v}</React.Fragment>;
      })}
    </>
  );
}

// ---------- Soạn thảo: nút chèn + xem trước ----------
// Bọc phần đang bôi đen (hoặc chèn mẫu) rồi chọn sẵn phần giữa để gõ đè
function wrapSelection(el, value, setValue, before, after, placeholder) {
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? value.length;
  const inner = value.slice(start, end) || placeholder;
  setValue(value.slice(0, start) + before + inner + after + value.slice(end));
  requestAnimationFrame(() => {
    if (!el) return;
    el.focus();
    el.setSelectionRange(start + before.length, start + before.length + inner.length);
  });
}

// String.raw: viết LaTeX nguyên dạng, không phải nhân đôi dấu \
const R = String.raw;
const FORMULA_SAMPLES = [
  { label: translate("Công thức trong dòng"), before: "$", after: "$", placeholder: "x^2 + y^2 = r^2" },
  { label: translate("Công thức riêng dòng"), before: "\n$$\n", after: "\n$$\n", placeholder: R`\int_0^1 x^2\,dx = \frac{1}{3}` },
  { label: translate("Phân số"), before: R`$\frac{`, after: "}{b}$", placeholder: "a" },
  { label: translate("Căn bậc hai"), before: R`$\sqrt{`, after: "}$", placeholder: "x" },
  { label: translate("Giới hạn"), before: R`$\lim_{x \to 0} `, after: "$", placeholder: R`\frac{\sin x}{x}` },
  { label: translate("Tổng"), before: R`$\sum_{i=1}^{n} `, after: "$", placeholder: "i^2" },
  { label: translate("Ma trận"), before: "\n$$\n" + R`\begin{pmatrix} `, after: R` \end{pmatrix}` + "\n$$\n", placeholder: R`a & b \\ c & d` },
];

// placement: "up" (ô bình luận ở cuối khung) | "down" (ô soạn bài ở đầu trang)
export function MarkupTools({ inputRef, value, setValue, size = 32, placement = "up" }) {
  const [open, setOpen] = useState(false);
  const btn = "rounded-full flex items-center justify-center shrink-0 hover:bg-black/5";
  const style = { width: size, height: size, color: open ? C.ink : C.ink2 };
  const insert = (s) => {
    wrapSelection(inputRef.current, value, setValue, s.before, s.after, s.placeholder);
    setOpen(false);
  };
  return (
    <div className="relative flex items-center shrink-0">
      <button type="button" className={btn} style={style} title={translate("Chèn công thức toán (LaTeX)")} onClick={() => setOpen((o) => !o)}>
        <span className="text-[17px] leading-none" style={{ fontFamily: "'Fraunces', serif" }}>∑</span>
      </button>
      <button
        type="button"
        className={btn}
        style={{ ...style, color: C.ink2 }}
        title={translate("Chèn khối code")}
        onClick={() => wrapSelection(inputRef.current, value, setValue, "\n```python\n", "\n```\n", translate("print('Xin chào')"))}
      >
        <span className="text-[11px] font-bold" style={mono}>{"</>"}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            className={`absolute ${placement === "down" ? "top-full mt-2 left-0" : "bottom-full mb-2 right-0"} z-40 w-80 max-w-[calc(100vw-2rem)] rounded-xl py-1.5 text-sm`}
            style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 8px 24px rgba(28,37,65,0.15)" }}
          >
            {FORMULA_SAMPLES.map((s) => (
              <button key={s.label} type="button" onClick={() => insert(s)} className="w-full text-left px-3 py-1.5 hover:bg-black/5 flex items-center justify-between gap-2">
                <span style={{ fontFamily: "'Inter', sans-serif", color: C.ink }}>{s.label}</span>
                <MathView tex={s.before.replace(/\$|\n/g, "") + s.placeholder + s.after.replace(/\$|\n/g, "")} display={false} />
              </button>
            ))}
            <div className="px-3 pt-1.5 mt-1 text-[11px] leading-snug" style={{ fontFamily: "'Inter', sans-serif", color: C.mute, borderTop: `1px solid ${C.line}` }}>
              {translate("Gõ trực tiếp:")} <code style={mono}>$...$</code> {translate("trong dòng,")} <code style={mono}>$$...$$</code> {translate("riêng dòng,")} <code style={mono}>```</code> {translate("cho code.")}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Xem trước khi nội dung có công thức / code (để biết gõ LaTeX đúng chưa)
export function MarkupPreview({ text, className = "" }) {
  if (!hasMarkup(text)) return null;
  return (
    <div className={`rounded-xl px-3 py-2 ${className}`} style={{ background: C.paper, border: `1px dashed ${C.line}` }}>
      <div className="text-[10px] font-semibold uppercase tracking-wide mb-1" style={{ ...mono, color: C.mute }}>{translate("Xem trước")}</div>
      <div className="text-sm whitespace-pre-line break-words" style={{ fontFamily: "'Inter', sans-serif", color: C.ink2 }}>
        <RichText text={text} hashtags={false} />
      </div>
    </div>
  );
}
