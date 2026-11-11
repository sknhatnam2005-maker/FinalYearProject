import React from "react";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import { C, alpha } from "../constants";
import { RichText } from "./Markup";

// Hiển thị câu trả lời Markdown của Trợ lý AI: tiêu đề, danh sách, bảng, trích dẫn, in đậm / nghiêng, liên kết.
// Code (`…`, ```…```) và công thức ($…$, $$…$$) giao lại cho RichText (Markup.jsx) để dùng chung highlight / KaTeX.
// Liên kết gochoc:// (xem BE/assistant.js) được vẽ thành nút mở đúng trang trong app.

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

// gochoc://post/<id> → { kind: "post", id }; gochoc://subject/<tên> → { kind: "subject", value }; gochoc://review → { kind: "review" }
export function parseAppLink(href) {
  const m = /^gochoc:\/\/([a-z]+)(?:\/(.*))?$/i.exec(href || "");
  if (!m) return null;
  const kind = m[1].toLowerCase();
  let rest = m[2] || "";
  try {
    rest = decodeURIComponent(rest);
  } catch {
    // giữ nguyên nếu không decode được
  }
  if (["post", "deck", "quiz", "user", "file"].includes(kind)) return /^[a-f0-9]{24}$/i.test(rest) ? { kind, id: rest } : null;
  if (["subject", "tag", "search", "view"].includes(kind)) return rest ? { kind, value: rest } : null;
  if (kind === "review") return { kind };
  return null;
}

// ---------- Tách khối ----------
const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

export function parseBlocks(src) {
  const lines = String(src || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  const para = [];
  const flush = () => {
    if (para.length) blocks.push({ t: "p", v: para.join("\n") });
    para.length = 0;
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*```([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      flush();
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ t: "code", lang: fence[1].toLowerCase(), v: buf.join("\n") });
      continue;
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      flush();
      const buf = [];
      i++;
      while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ t: "math", v: buf.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ t: "h", level: h[1].length, v: h[2].replace(/\s#+\s*$/, "") });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      blocks.push({ t: "hr" });
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ t: "quote", v: buf.join("\n") });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      blocks.push({ t: "table", head: cells(rows[0]), rows: rows.slice(2).map(cells) });
      continue;
    }
    const li = LIST_RE.exec(line);
    if (li) {
      flush();
      const ordered = /\d/.test(li[2]);
      const items = [];
      while (i < lines.length) {
        const m = LIST_RE.exec(lines[i]);
        if (m && m[1].length >= 2 && items.length) {
          // mục con (thụt vào ≥ 2 khoảng trắng)
          const last = items[items.length - 1];
          (last.children ||= { ordered: /\d/.test(m[2]), items: [] }).items.push({ text: m[3] });
          i++;
        } else if (m && m[1].length < 2 && /\d/.test(m[2]) === ordered) {
          items.push({ text: m[3] });
          i++;
        } else if (/^\s{2,}\S/.test(lines[i]) && items.length && !m) {
          // dòng nối tiếp của mục trước
          const last = items[items.length - 1];
          const target = last.children ? last.children.items[last.children.items.length - 1] : last;
          target.text += "\n" + lines[i].trim();
          i++;
        } else break;
      }
      blocks.push({ t: "list", ordered, items });
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    para.push(line);
    i++;
  }
  flush();
  return blocks;
}

// ---------- Trong dòng ----------
// Thứ tự ưu tiên: code → công thức → in đậm → in nghiêng → gạch ngang → liên kết
const INLINE_RE =
  /(`[^`\n]+`)|(\$\$[^$]+?\$\$)|(\\\([\s\S]+?\\\))|(\\\[[\s\S]+?\\\])|((?<![\\$\w])\$(?=[^\s$])[^$\n]*?[^\s\\$]\$(?![\d\w]))|(\*\*[^*\n]+?\*\*)|(__[^_\n]+?__)|((?<![\w*])\*(?=\S)[^*\n]+?(?<=\S)\*(?![\w*]))|((?<![\w_])_(?=\S)[^_\n]+?(?<=\S)_(?![\w_]))|(~~[^~\n]+?~~)|(\[([^\]\n]+)\]\(([^)\s]+)\))/g;

function AppLink({ target, children, onNavigate }) {
  return (
    <button
      type="button"
      onClick={() => onNavigate?.(target)}
      className="inline-flex items-center gap-0.5 align-baseline font-semibold hover:opacity-75 max-w-full"
      style={{ color: C.green, textDecoration: "underline", textDecorationStyle: "dotted", textUnderlineOffset: 3 }}
    >
      <span className="min-w-0 break-words">{children}</span>
      <ArrowUpRight size={12} className="shrink-0" />
    </button>
  );
}

function renderInline(text, onNavigate, depth = 0) {
  const out = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(INLINE_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `i${depth}-${k++}`;
    if (m[1] || m[2] || m[3] || m[4] || m[5]) out.push(<RichText key={key} text={m[0]} hashtags={false} />);
    else if (m[6] || m[7]) out.push(<b key={key} style={{ color: C.ink }}>{depth < 3 ? renderInline(m[0].slice(2, -2), onNavigate, depth + 1) : m[0].slice(2, -2)}</b>);
    else if (m[8] || m[9]) out.push(<i key={key}>{depth < 3 ? renderInline(m[0].slice(1, -1), onNavigate, depth + 1) : m[0].slice(1, -1)}</i>);
    else if (m[10]) out.push(<s key={key}>{m[0].slice(2, -2)}</s>);
    else if (m[11]) {
      const label = depth < 3 ? renderInline(m[12], onNavigate, depth + 1) : m[12];
      const target = parseAppLink(m[13]);
      if (target) out.push(<AppLink key={key} target={target} onNavigate={onNavigate}>{label}</AppLink>);
      else if (/^(https?:\/\/|mailto:)/i.test(m[13])) {
        out.push(
          <a key={key} href={m[13]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline hover:opacity-75" style={{ color: C.green }}>
            {label}
            <ExternalLink size={11} />
          </a>
        );
      } else out.push(<span key={key}>{label}</span>);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const H_SIZE = { 1: "text-[17px]", 2: "text-base", 3: "text-[15px]", 4: "text-sm", 5: "text-sm", 6: "text-sm" };

function List({ list, onNavigate, nested = false }) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag className={`${list.ordered ? "list-decimal" : "list-disc"} ${nested ? "pl-5 mt-1" : "pl-5"} space-y-1`}>
      {list.items.map((it, i) => (
        <li key={i} className="whitespace-pre-wrap break-words">
          {renderInline(it.text, onNavigate)}
          {it.children && <List list={it.children} onNavigate={onNavigate} nested />}
        </li>
      ))}
    </Tag>
  );
}

export function MarkdownView({ text, onNavigate, className = "" }) {
  const blocks = parseBlocks(text);
  return (
    <div className={`text-[14px] leading-relaxed space-y-2.5 break-words ${className}`} style={{ ...font, color: C.ink2 }}>
      {blocks.map((b, i) => {
        if (b.t === "code") return <RichText key={i} text={"```" + b.lang + "\n" + b.v + "\n```"} hashtags={false} />;
        if (b.t === "math") return <RichText key={i} text={"$$\n" + b.v + "\n$$"} hashtags={false} />;
        if (b.t === "h") {
          const Tag = `h${Math.min(6, b.level + 2)}`;
          return (
            <Tag key={i} className={`${H_SIZE[b.level]} font-bold pt-1`} style={{ fontFamily: "'Fraunces', serif", color: C.ink }}>
              {renderInline(b.v, onNavigate)}
            </Tag>
          );
        }
        if (b.t === "hr") return <hr key={i} style={{ borderColor: C.line }} />;
        if (b.t === "quote") {
          return (
            <blockquote key={i} className="pl-3 whitespace-pre-wrap" style={{ borderLeft: `3px solid ${alpha(C.green, "88")}`, color: C.ink2 }}>
              {renderInline(b.v, onNavigate)}
            </blockquote>
          );
        }
        if (b.t === "list") return <List key={i} list={b} onNavigate={onNavigate} />;
        if (b.t === "table") {
          return (
            <div key={i} className="overflow-x-auto rounded-xl" style={{ border: `1px solid ${C.line}` }}>
              <table className="w-full text-[13px]" style={{ borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: alpha(C.ink, "0a") }}>
                    {b.head.map((c, j) => (
                      <th key={j} className="text-left px-2.5 py-1.5 font-semibold" style={{ color: C.ink, borderBottom: `1px solid ${C.line}` }}>
                        {renderInline(c, onNavigate)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, ri) => (
                    <tr key={ri}>
                      {b.head.map((_, j) => (
                        <td key={j} className="px-2.5 py-1.5 align-top" style={{ borderBottom: ri < b.rows.length - 1 ? `1px solid ${C.line}` : "none" }}>
                          {renderInline(r[j] || "", onNavigate)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap">
            {renderInline(b.v, onNavigate)}
          </p>
        );
      })}
    </div>
  );
}

// Nhãn mono nhỏ dùng chung cho các khối trợ lý
export const monoLabel = { ...mono, color: C.mute };
