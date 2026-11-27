import React, { createContext, useContext, useState, useCallback } from "react";
import { EN } from "./i18n.en";

// Đa ngôn ngữ (Tiếng Việt / English).
// Câu gốc trong code vẫn là tiếng Việt: t("Bảng tin") → "Home" khi chọn English.
// Câu chưa có bản dịch thì giữ nguyên tiếng Việt, nên dịch dần từng trang được.
// Chèn giá trị: t("Còn {n} lần thử", { n: 3 }). Cùng câu cần dịch khác nhau thì thêm ngữ cảnh: t("Bài viết@@tab").

const KEY = "gochoc_lang";
export const LANGUAGES = {
  vi: { label: "Tiếng Việt", short: "VI", flag: "🇻🇳" },
  en: { label: "English", short: "EN", flag: "🇬🇧" },
};

export function loadLang() {
  try {
    const v = localStorage.getItem(KEY);
    return LANGUAGES[v] ? v : "vi";
  } catch {
    return "vi";
  }
}

function fill(text, vars) {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m)) : text;
}

// Ngôn ngữ đang dùng, để dịch được cả ngoài hook (hàm tiện ích, confirm, component nhỏ).
// Đổi ngôn ngữ thì App vẽ lại cả cây nên các chỗ dùng translate() cũng cập nhật.
let current = loadLang();
// "câu@@ngữ cảnh": cùng câu tiếng Việt nhưng cần bản dịch khác (vd. "Bài viết@@tab" → "Post")
export const translate = (text, vars, lang = current) => {
  if (typeof text !== "string") return text;
  const shown = (lang === "en" && EN[text]) || text.split("@@")[0];
  return fill(shown, vars);
};

export const currentLang = () => current;

// Tin hệ thống (cuộc gọi, nhóm) được BE lưu sẵn bằng tiếng Việt trong DB → dịch theo mẫu lúc hiển thị
const callKind = (k) => (k === "video" ? "video call" : "voice call");
const SYSTEM_PATTERNS = [
  [/Cuộc gọi (thoại|video) bị từ chối/g, (_, k) => `Declined ${callKind(k)}`],
  [/Cuộc gọi (thoại|video) nhỡ/g, (_, k) => `Missed ${callKind(k)}`],
  [/Cuộc gọi (video )?nhóm đã kết thúc/g, (_, v) => `Group ${v ? "video " : ""}call ended`],
  [/(.+?) đã bắt đầu cuộc gọi (video )?nhóm/g, (_, n, v) => `${n} started a group ${v ? "video " : ""}call`],
  [/Cuộc gọi (thoại|video)/g, (_, k) => (k === "video" ? "Video call" : "Voice call")],
  [/(.+?) đã đổi tên nhóm thành "(.*)"/g, (_, n, g) => `${n} renamed the group to "${g}"`],
  [/(.+?) đã thêm (.+) vào nhóm/g, (_, a, b) => `${a} added ${b} to the group`],
  [/(.+?) đã mời (.+) ra khỏi nhóm/g, (_, a, b) => `${a} removed ${b} from the group`],
  [/(.+?) đã tạo nhóm/g, (_, n) => `${n} created the group`],
  [/(.+?) đã đổi ảnh nhóm/g, (_, n) => `${n} changed the group photo`],
  [/(.+?) đã xoá ảnh nhóm/g, (_, n) => `${n} removed the group photo`],
  [/(.+?) đã rời nhóm/g, (_, n) => `${n} left the group`],
  [/^Nhóm mới tạo$/, () => "New group"],
  [/^Ai đó: /, () => "Someone: "],
  [/\[Ảnh\]/g, () => "[Photo]"],
];
export const translateSystem = (text) => {
  if (typeof text !== "string" || current !== "en") return text;
  return SYSTEM_PATTERNS.reduce((s, [re, fn]) => s.replace(re, fn), text);
};

const LangContext = createContext({ lang: "vi", setLang: () => {}, t: (s, v) => fill(s, v) });

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    const l = loadLang();
    document.documentElement.lang = l;
    return l;
  });
  const setLang = (l) => {
    if (l === current) return;
    current = l;
    setLangState(l);
    document.documentElement.lang = l;
    try {
      l === "vi" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, l);
    } catch {
      // không lưu được thì lần sau về tiếng Việt → không tải lại, chỉ đổi phần dịch theo hook
      return;
    }
    // Nhãn khai báo ở cấp module (tab, danh sách lựa chọn…) chỉ dịch một lần lúc tải trang → tải lại để đổi hết.
    // Pomodoro lưu trong localStorage nên không mất; đang gọi / đang live thì cuộc gọi sẽ ngắt.
    window.location.reload();
  };
  const t = useCallback((text, vars) => translate(text, vars, lang), [lang]);
  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
export const useT = () => useContext(LangContext).t;

// Nút chuyển nhanh VI / EN (trang đăng nhập, menu avatar)
export function LanguageToggle({ className = "", style = {}, activeStyle = {} }) {
  const { lang, setLang } = useLang();
  return (
    <div className={`inline-flex p-0.5 rounded-full text-[11px] font-semibold ${className}`} style={style} role="group" aria-label="Language">
      {Object.entries(LANGUAGES).map(([key, l]) => (
        <button
          key={key}
          onClick={() => setLang(key)}
          className="px-2.5 py-1 rounded-full"
          style={{ fontFamily: "'Inter', sans-serif", ...(lang === key ? activeStyle : { opacity: 0.65 }) }}
          title={l.label}
        >
          {l.short}
        </button>
      ))}
    </div>
  );
}
