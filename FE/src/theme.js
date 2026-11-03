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
