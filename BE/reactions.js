// Thả / đổi / gỡ cảm xúc: chọn lại đúng cảm xúc đang có (hoặc emoji rỗng) thì gỡ, chọn cái khác thì thay.
// Nhận mọi emoji (người dùng tự chọn trong bảng emoji), miễn là đúng MỘT emoji.
// Trả về false nếu emoji không hợp lệ.
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;

export function isValidReaction(emoji) {
  if (typeof emoji !== "string" || !emoji || emoji.length > 16) return false;
  const parts = [...segmenter.segment(emoji)];
  return parts.length === 1 && EMOJI_RE.test(emoji) && !/[\p{L}\p{N}]/u.test(emoji.replace(/[#*0-9]️?⃣/u, ""));
}

export function applyReaction(doc, userId, emoji) {
  if (emoji && !isValidReaction(emoji)) return false;
  const mine = doc.reactions.find((r) => String(r.userId) === String(userId));
  doc.reactions = doc.reactions.filter((r) => String(r.userId) !== String(userId));
  if (emoji && mine?.emoji !== emoji) doc.reactions.push({ userId, emoji });
  return true;
}
