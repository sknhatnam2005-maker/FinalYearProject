// Chế độ giao diện: "light" | "dark" | "system" (theo hệ điều hành).
// Chỉ đặt data-theme trên <html>, màu thật nằm ở biến CSS trong index.css.
// index.html có đoạn script nhỏ áp dụng sẵn trước khi React chạy để không bị nháy trắng.
const KEY = "gochoc_theme";

export function loadTheme() {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  try {
    theme === "system" ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, theme);
  } catch {
    // không lưu được thì lần sau theo hệ thống
  }
}

// Giao diện đang hiển thị thực tế (để chọn biểu tượng mặt trời / mặt trăng)
export const isDarkNow = (theme) =>
  theme === "dark" || (theme === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);

// Cỡ chữ: phóng to / thu nhỏ cả giao diện (zoom trên <html>), lưu trong trình duyệt.
// index.html cũng áp dụng sẵn trước khi React chạy.
const SCALE_KEY = "gochoc_font_scale";
export const FONT_SCALES = { sm: 0.9, md: 1, lg: 1.1, xl: 1.2 };

export function loadFontScale() {
  try {
    const v = localStorage.getItem(SCALE_KEY);
    return FONT_SCALES[v] ? v : "md";
  } catch {
    return "md";
  }
}

export function applyFontScale(scale) {
  document.documentElement.style.zoom = scale === "md" ? "" : String(FONT_SCALES[scale]);
  try {
    scale === "md" ? localStorage.removeItem(SCALE_KEY) : localStorage.setItem(SCALE_KEY, scale);
  } catch {
    // không lưu được thì lần sau về cỡ mặc định
  }
}
