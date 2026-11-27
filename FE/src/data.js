import { C } from "./constants";

import { translate } from "./i18n";
export const subjects = [
  { name: "Toán học", color: C.mustard },
  { name: "Lập trình", color: C.green },
  { name: "Tiếng Anh", color: C.coral },
  { name: "Vật lý", color: "#6C8EBF" },
  { name: "Kinh tế", color: "#9C6ADE" },
];

const SUBJECT_PALETTE = [C.mustard, C.green, C.coral, "#6C8EBF", "#9C6ADE", "#2A9D8F", "#C0587E", "#B5793A"];

// Môn mặc định giữ màu cũ; môn khác lấy màu cố định theo tên (cùng tên → luôn cùng màu)
export function subjectColor(name) {
  const known = subjects.find((s) => s.name === name);
  if (known) return known.color;
  let h = 0;
  for (const ch of name || "") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SUBJECT_PALETTE[h % SUBJECT_PALETTE.length];
}

export const people = [
  { name: "Minh Anh", handle: "@minhanh.study", subject: "Toán học" },
  { name: "Đức Huy", handle: "@huy.code", subject: "Lập trình" },
  { name: "Thảo Vy", handle: "@vy.english", subject: "Tiếng Anh" },
];

export const notifications = [
  { id: 1, type: "like", actor: "Đức Huy", text: translate("đã thích bài viết của bạn"), time: translate("5 phút trước"), read: false },
  { id: 2, type: "comment", actor: "Minh Anh", text: translate("đã bình luận: \"Cảm ơn bạn đã chia sẻ!\""), time: translate("20 phút trước"), read: false },
  { id: 3, type: "follow", actor: "Thảo Vy", text: translate("bắt đầu theo dõi bạn"), time: translate("1 giờ trước"), read: true },
];
