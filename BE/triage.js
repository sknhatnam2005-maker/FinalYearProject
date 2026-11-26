// Lọc tin nhắn "vu vơ" trước khi gọi model — chạy hoàn toàn trên máy chủ, KHÔNG tốn token.
// Chào hỏi / cảm ơn / "ok" / gõ bừa / gửi lặp lại → trả lời soạn sẵn ngay.
// Chỉ bắt khi CẢ tin nhắn là xã giao: "chào bạn, giải giúp bài này" vẫn được gửi cho AI như thường.

const strip = (s) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

// Bỏ dấu câu, emoji, khoảng trắng thừa + các từ đệm cuối câu ("nhé", "ạ", "bạn"...)
const PARTICLES = new Set("a ah nhe nha nhen nhi ne nhieu nhiu lam ban ad admin ai bot em anh chi tro ly oi minh nhe".split(" "));
const plain = (text) => strip(text).replace(/[^a-z0-9\s]/g, " ").trim().replace(/\s+/g, " ");
function core(text) {
  const words = plain(text).split(" ").filter(Boolean);
  while (words.length > 1 && PARTICLES.has(words[words.length - 1])) words.pop();
  while (words.length > 1 && PARTICLES.has(words[0])) words.shift();
  return words.join(" ");
}

const SMALLTALK = [
  ["greet", /^(xin chao|chao|chao ban|hi|hii+|hello|helo|hey|alo|yo|good (morning|afternoon|evening))$/],
  ["thanks", /^(ok )?(cam on|camon|cmon|thanks?|thank you|thanks? (you )?(so much|a lot)|tks|thx|ty|cam on nhieu)$/],
  ["ack", /^(ok|oke|okela|okay|okie|k|kk|uh|um|u|uk|uhm|vang|da|dc|duoc|duoc roi|hieu roi|ro roi|da hieu|got it|i see|nice|good|tot|hay|hay qua|tuyet|great|cool)$/],
  ["bye", /^(bye|bai|bb|tam biet|goodbye|see you|hen gap lai|di ngu day)$/],
  ["laugh", /^(ha|haha|hihi|hehe|hoho|kkk*|lol|lmao|keke)+$/],
  ["who", /^(ban la ai|may la ai|ban ten gi|ban la gi|who are you|what are you|ban lam duoc gi|ban giup duoc gi|what can you do)$/],
];

const REPLIES = {
  vi: {
    greet: ["Chào bạn 👋 Bạn cần mình giúp môn gì hôm nay? Gửi bài tập, câu hỏi, hoặc nhờ mình tạo thẻ ôn / quiz nhé."],
    thanks: ["Không có gì 😊 Còn chỗ nào chưa rõ cứ hỏi tiếp nhé!"],
    ack: ["👍 Cần gì thêm cứ hỏi mình nhé."],
    bye: ["Tạm biệt, học tốt nhé! 📚"],
    laugh: ["😄 Có câu hỏi học tập nào thì gửi mình nhé."],
    who: [
      "Mình là **Trợ lý Góc Học** 🤖 Mình có thể:\n- Giải thích bài tập từng bước (Toán, Lý, Hoá, lập trình…)\n- Tìm bài viết, tài liệu trong Góc Học\n- Tạo bộ thẻ ôn tập và quiz từ tài liệu\n- Xem tiến độ học của bạn\n\nBạn muốn bắt đầu với gì?",
    ],
    junk: ["Mình chưa hiểu tin nhắn này 🤔 Bạn viết rõ câu hỏi giúp mình nhé, ví dụ: *\"Giải thích đạo hàm hàm hợp\"*."],
    dup: ["Bạn vừa gửi đúng câu này rồi — câu trả lời ở ngay phía trên nhé. Muốn mình giải thích theo cách khác thì nói rõ hơn chỗ chưa hiểu nha."],
  },
  en: {
    greet: ["Hi 👋 What can I help you study today? Send a question or exercise, or ask me to make flashcards / a quiz."],
    thanks: ["You're welcome 😊 Ask away if anything is still unclear!"],
    ack: ["👍 Let me know if you need anything else."],
    bye: ["Bye, happy studying! 📚"],
    laugh: ["😄 Send me a study question whenever you're ready."],
    who: [
      "I'm the **Góc Học Assistant** 🤖 I can:\n- Explain exercises step by step\n- Find posts and documents on Góc Học\n- Make flashcards and quizzes from your materials\n- Show your study progress\n\nWhat would you like to start with?",
    ],
    junk: ["I didn't quite get that 🤔 Could you write your question more clearly? For example: *\"Explain the chain rule\"*."],
    dup: ["You just sent this exact message — the answer is right above. If you'd like it explained differently, tell me which part is unclear."],
  },
};

const DUP_WINDOW_MS = 3 * 60_000;

function isJunk(text) {
  const raw = String(text).trim();
  if (!/[\p{L}\p{N}]/u.test(raw)) return true; // chỉ có dấu câu / emoji
  if (/^(.)\1{3,}$/su.test(raw.replace(/\s/g, ""))) return true; // "aaaaa", "?????"
  const c = core(raw);
  if (/\s/.test(c) || /\d/.test(c)) return false; // nhiều từ / có số → có thể là câu hỏi thật
  if (c.length <= 1) return true;
  if (c.length >= 6 && !/[aeiouy]/.test(c)) return true; // "sdfghjk" (không nguyên âm)
  if (c.length >= 6 && /^(.{2,4})\1{1,}$/.test(c)) return true; // "asdasd", "qwqwqw"
  if (/^(asdf\w*|qwer\w*|zxcv\w*|hjkl\w*|jkl\w*)$/.test(c)) return true;
  return false;
}

/**
 * @param {string} text tin nhắn người dùng
 * @param {"vi"|"en"} lang
 * @param {{ content: string, createdAt?: Date } | undefined} lastUser tin nhắn trước của người dùng trong hội thoại
 * @returns {{ kind: string, reply: string } | null} null = gửi cho AI như bình thường
 */
export function triage(text, lang, lastUser) {
  const pick = (kind) => {
    const list = (REPLIES[lang] || REPLIES.vi)[kind];
    return { kind, reply: list[Math.floor(Math.random() * list.length)] };
  };
  if (lastUser && core(lastUser.content) === core(text) && core(text) && Date.now() - new Date(lastUser.createdAt || 0).getTime() < DUP_WINDOW_MS) return pick("dup");
  if (String(text).length > 80) return null; // câu dài thì luôn để AI xử lý
  const c = core(text);
  const p = plain(text);
  for (const [kind, re] of SMALLTALK) if (re.test(c) || re.test(p)) return pick(kind);
  if (isJunk(text)) return pick("junk");
  return null;
}

export const CANNED = "canned"; // stopReason đánh dấu câu trả lời soạn sẵn (không gửi lại cho model trong lịch sử)
