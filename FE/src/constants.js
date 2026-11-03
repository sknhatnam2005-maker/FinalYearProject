// Màu giao diện là biến CSS (giá trị sáng / tối khai báo ở index.css) để đổi chế độ tối
// mà không phải render lại cả app. Cần độ trong suốt thì dùng alpha(C.x, "1a") chứ đừng nối chuỗi hex.
export const C = {
  ink: "var(--c-ink)",
  ink2: "var(--c-ink2)",
  paper: "var(--c-paper)",
  card: "var(--c-card)",
  green: "var(--c-green)",
  greenDeep: "var(--c-green-deep)",
  mustard: "var(--c-mustard)",
  mustardDeep: "var(--c-mustard-deep)", // chữ vàng đậm trên nền vàng nhạt
  coral: "var(--c-coral)",
  line: "var(--c-line)",
  mute: "var(--c-mute)",
  highlight: "var(--c-highlight)", // nền mục chưa đọc / đang chọn
};

// Màu thương hiệu cố định, không đổi theo chế độ sáng/tối: các khối luôn nền tối
// (panel đăng nhập, thẻ cuộc gọi đến) và màu avatar mặc định lưu trong DB
export const BRAND = { navy: "#1C2541", cream: "#EFEAD8" };
export const DEFAULT_AVATAR_COLOR = BRAND.navy;

// color + độ đậm dạng 2 số hex (giống hậu tố #RRGGBBAA), dùng được cho cả biến CSS lẫn mã hex
export const alpha = (color, aa) => `color-mix(in srgb, ${color} ${Math.round((parseInt(aa, 16) / 255) * 100)}%, transparent)`;

export const FONTS = `
@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap');
`;
