import { translate, currentLang } from "./i18n";
// Khi chạy dev (vite, cổng 5173) gọi thẳng BE ở cổng 5000; bản build được BE phục vụ chung một địa chỉ nên dùng "/api".
// Muốn FE và BE ở hai địa chỉ khác nhau thì đặt VITE_API_URL lúc build, vd. https://api.example.com/api
const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "http://localhost:5000/api" : "/api");

function getToken() {
  return localStorage.getItem("gochoc_token");
}

async function request(path, options = {}) {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(serverMessage(data.message, "Có lỗi xảy ra, vui lòng thử lại"));
    err.status = res.status;
    err.data = data; // vd. { code: "SUBJECT_MISMATCH", suggestion, hits }
    throw err;
  }
  return data;
}

// Câu lỗi BE trả về là tiếng Việt → dịch theo ngôn ngữ đang chọn.
// Câu cố định có trong i18n.en.js; câu có chèn giá trị thì khớp theo mẫu dưới đây.
const SERVER_PATTERNS = [
  [/^Môn này đã có chương "(.+)"$/, 'This subject already has a chapter "$1"'],
  [/^Nhóm tối đa (\d+) người$/, "Groups can have at most $1 members"],
  [/^Chỉ thêm được bạn bè vào nhóm\.(.*)$/, "You can only add friends to a group.$1"],
  [/^Vui lòng chờ (\d+) giây rồi gửi lại mã$/, "Please wait $1 seconds before requesting a new code"],
  [/^Thời gian tập trung phải từ (\d+) đến (\d+) phút$/, "Focus time must be between $1 and $2 minutes"],
  [/^(.*) Thử lại sau (\d+) phút\.$/, (m, msg, n) => `${translate(msg)} ${translate("Thử lại sau {n} phút.", { n })}`],
  [/^@(\S+) đã có người dùng$/, "@$1 is already taken"],
  [/^Nội dung có vẻ thuộc nhóm môn (.+), không phải (.+)\.$/, "This content seems to belong to $1, not $2."],
  [/^Thẻ cần có cả mặt sau$/, "A card needs a back side"],
  [/^Thẻ cần có cả mặt trước$/, "A card needs a front side"],
  [/^Mỗi mặt thẻ tối đa (\d+) ký tự$/, "Each card side can have at most $1 characters"],
  [/^Bộ "(.+)" đã đủ (\d+) thẻ$/, 'Deck "$1" already has the maximum of $2 cards'],
  [/^Bộ "(.+)" đã có thẻ từ câu trả lời này$/, 'Deck "$1" already has a card from this answer'],
  [/^Bộ "(.+)" đã có thẻ từ bài viết này$/, 'Deck "$1" already has a card from this post'],
];
function serverMessage(message, fallback) {
  if (!message) return translate(fallback);
  const exact = translate(message);
  if (exact !== message || currentLang() !== "en") return exact;
  for (const [re, en] of SERVER_PATTERNS) if (re.test(message)) return message.replace(re, en);
  return message;
}
export const api = {
  register: (body) => request("/auth/register", { method: "POST", body: JSON.stringify(body) }),
  login: (body) => request("/auth/login", { method: "POST", body: JSON.stringify(body) }),
  // { email } và/hoặc { handle } → { email: { valid, taken, google }, handle: { valid, taken } }
  checkAccount: (params) => request(`/auth/check?${new URLSearchParams(params)}`),
  sendEmailCode: (email) => request("/auth/email-code", { method: "POST", body: JSON.stringify({ email }) }),
  sendResetCode: (email) => request("/auth/password-reset/code", { method: "POST", body: JSON.stringify({ email }) }),
  verifyResetCode: (email, code) => request("/auth/password-reset/verify", { method: "POST", body: JSON.stringify({ email, code }) }),
  resetPassword: (token, password) => request("/auth/password-reset", { method: "POST", body: JSON.stringify({ token, password }) }),
  verifyEmailCode: (email, code) => request("/auth/email-code/verify", { method: "POST", body: JSON.stringify({ email, code }) }),
  googleConfig: () => request("/auth/google/config"),
  googleLogin: (credential) => request("/auth/google", { method: "POST", body: JSON.stringify({ credential }) }),
  me: () => request("/auth/me"),
  updateMe: (body) => request("/auth/me", { method: "PUT", body: JSON.stringify(body) }),
  // Cài đặt: { mutedNotifications: [loại thông báo đã tắt] }
  // Trạng thái trực tuyến: nhịp mỗi phút, tự chọn trạng thái, xem trạng thái nhiều người
  presenceHeartbeat: (idle) => request("/presence/heartbeat", { method: "POST", body: JSON.stringify({ idle }) }),
  setPresence: (status) => request("/presence", { method: "PUT", body: JSON.stringify({ status }) }),
  getPresence: (ids) => request(`/presence?ids=${ids.join(",")}`),
  updateSettings: (body) => request("/auth/settings", { method: "PUT", body: JSON.stringify(body) }),
  // Tài khoản Google chưa có mật khẩu thì bỏ trống currentPassword (tạo mật khẩu mới)
  changePassword: (currentPassword, newPassword) => request("/auth/password", { method: "PUT", body: JSON.stringify({ currentPassword, newPassword }) }),
  getFollowers: (userId) => request(`/users/${userId}/followers`),
  getFollowing: (userId) => request(`/users/${userId}/following`),

  getPosts: (subject) =>
    request(`/posts${subject ? `?subject=${encodeURIComponent(subject)}` : ""}`),
  createPost: (body) => request("/posts", { method: "POST", body: JSON.stringify(body) }),
  updatePost: (postId, body) => request(`/posts/${postId}`, { method: "PUT", body: JSON.stringify(body) }),
  deletePost: (postId) => request(`/posts/${postId}`, { method: "DELETE" }),
  toggleLike: (postId) => request(`/posts/${postId}/like`, { method: "POST" }),
  search: (q, params = {}) => {
    const qs = new URLSearchParams(Object.entries({ q, ...params }).filter(([, v]) => v)).toString();
    return request(`/search?${qs}`);
  },
  getHashtag: (tag, before) => request(`/hashtags/${encodeURIComponent(tag)}${before ? `?before=${encodeURIComponent(before)}` : ""}`),
  getTrendingHashtags: () => request("/hashtags"),
  votePoll: (postId, optionIds) => request(`/posts/${postId}/poll/vote`, { method: "POST", body: JSON.stringify({ optionIds }) }),
  getBookmarkIds: () => request("/bookmarks/ids"),
  getBookmarks: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return request(`/bookmarks${qs ? `?${qs}` : ""}`);
  },
  // Sổ tay: lưu bài (body tuỳ chọn { note, subject, chapterId }), sửa ghi chú / chuyển chương, bỏ lưu
  savePost: (postId, body = {}) => request(`/bookmarks/${postId}`, { method: "PUT", body: JSON.stringify(body) }),
  updateBookmark: (postId, body) => request(`/bookmarks/${postId}`, { method: "PATCH", body: JSON.stringify(body) }),
  unsavePost: (postId) => request(`/bookmarks/${postId}`, { method: "DELETE" }),
  getNotebookToc: () => request("/notebook/toc"),
  createChapter: (subject, name) => request("/notebook/chapters", { method: "POST", body: JSON.stringify({ subject, name }) }),
  // body: { name } đổi tên | { move: "up" | "down" }
  updateChapter: (id, body) => request(`/notebook/chapters/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteChapter: (id) => request(`/notebook/chapters/${id}`, { method: "DELETE" }),

  getPost: (postId) => request(`/posts/${postId}`),
  getLibrary: (filters = {}) => {
    const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
    return request(`/library${qs ? `?${qs}` : ""}`);
  },
  getLibraryFacets: () => request("/library/facets"),
  // Mặc định BE chỉ trả môn hợp với vai trò người dùng; all: true để lấy tất cả
  getSubjects: (q = "", limit, { all = false } = {}) => {
    const qs = new URLSearchParams({ ...(q && { q }), ...(limit && { limit }), ...(all && { all: 1 }) }).toString();
    return request(`/subjects${qs ? `?${qs}` : ""}`);
  },
  createSubject: (body) => request("/subjects", { method: "POST", body: JSON.stringify(body) }),
  // Kiểm tra lệch môn; type "question" → kèm similar (câu hỏi gần giống đã có lời giải)
  checkSubject: (content, subject, type = "post") =>
    request("/subjects/check", { method: "POST", body: JSON.stringify({ content, subject, type }) }),
  acceptAnswer: (postId, commentId) => request(`/posts/${postId}/accept/${commentId}`, { method: "POST" }),
  getComments: (postId) => request(`/posts/${postId}/comments`),
  updateComment: (commentId, content) =>
    request(`/comments/${commentId}`, { method: "PUT", body: JSON.stringify({ content }) }),
  // Chọn lại đúng cảm xúc đang có thì gỡ
  // value: 1 (▲) | -1 (▼) | 0 (bỏ phiếu); chỉ câu trả lời trong bài câu hỏi
  voteComment: (commentId, value) => request(`/comments/${commentId}/vote`, { method: "POST", body: JSON.stringify({ value }) }),
  reactComment: (commentId, emoji) => request(`/comments/${commentId}/react`, { method: "POST", body: JSON.stringify({ emoji }) }),
  reactMessage: (messageId, emoji) => request(`/messages/${messageId}/react`, { method: "POST", body: JSON.stringify({ emoji }) }),
  deleteComment: (commentId) => request(`/comments/${commentId}`, { method: "DELETE" }),
  // parentId: trả lời bình luận / phản hồi đó
  addComment: (postId, content, media, parentId) =>
    request(`/posts/${postId}/comments`, { method: "POST", body: JSON.stringify({ content, media, ...(parentId && { parentId }) }) }),
  searchGifs: (q = "", offset = 0) =>
    request(`/gifs?${new URLSearchParams({ ...(q && { q }), ...(offset && { offset }) })}`),

  toggleFollow: (userId) => request(`/users/${userId}/follow`, { method: "POST" }),

  getConversations: () => request("/conversations"),
  getUnreadMessageCount: () => request("/conversations/unread-count"),
  // kind: "user" | "group"; prefs: { muted?, archived?, unread? }
  setChatPrefs: (kind, id, prefs) => request(`/conversations/${kind}/${id}/prefs`, { method: "PUT", body: JSON.stringify(prefs) }),
  deleteChat: (kind, id) => request(`/conversations/${kind}/${id}`, { method: "DELETE" }),
  getOnlineFriends: () => request("/friends/online"),
  getMessages: (otherUserId, { before, after, reactedAfter } = {}) => {
    const qs = new URLSearchParams({ ...(before && { before }), ...(after && { after }), ...(reactedAfter && { reactedAfter }) }).toString();
    return request(`/messages/${otherUserId}${qs ? `?${qs}` : ""}`);
  },
  sendMessage: (receiverId, content, media) =>
    request("/messages", { method: "POST", body: JSON.stringify({ receiverId, content, media }) }),
  createChatGroup: (body) => request("/chat-groups", { method: "POST", body: JSON.stringify(body) }),
  getChatGroup: (id) => request(`/chat-groups/${id}`),
  // body: { name } và/hoặc { avatarUrl } (data URL, "" để xoá ảnh)
  updateChatGroup: (id, body) => request(`/chat-groups/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  addChatGroupMembers: (id, userIds) =>
    request(`/chat-groups/${id}/members`, { method: "POST", body: JSON.stringify({ userIds }) }),
  removeChatGroupMember: (id, userId) => request(`/chat-groups/${id}/members/${userId}`, { method: "DELETE" }),
  getGroupMessages: (id, { before, after, reactedAfter } = {}) => {
    const qs = new URLSearchParams({ ...(before && { before }), ...(after && { after }), ...(reactedAfter && { reactedAfter }) }).toString();
    return request(`/chat-groups/${id}/messages${qs ? `?${qs}` : ""}`);
  },
  sendGroupMessage: (id, content, media) =>
    request(`/chat-groups/${id}/messages`, { method: "POST", body: JSON.stringify({ content, media }) }),
  searchUsers: (q) => request(`/users/search?q=${encodeURIComponent(q)}`),
  getProfile: (userId) => request(`/users/${userId}/profile`),
  getPostsByAuthor: (authorId) => request(`/posts?authorId=${authorId}`),

  getFriends: () => request("/friends"),
  getFriendRequests: () => request("/friends/requests"),
  getSentFriendRequests: () => request("/friends/sent"),
  getFriendSuggestions: (skipIds = []) =>
    request(`/friends/suggestions${skipIds.length ? `?skip=${skipIds.join(",")}` : ""}`),
  sendFriendRequest: (userId) => request(`/friends/${userId}`, { method: "POST" }),
  acceptFriendRequest: (userId) => request(`/friends/${userId}/accept`, { method: "POST" }),
  removeFriend: (userId) => request(`/friends/${userId}`, { method: "DELETE" }),
  getUserByHandle: (handle) => request(`/users/handle/${encodeURIComponent(handle.replace(/^@/, ""))}`),

  getLiveStreams: () => request("/live"),
  getLiveStream: (id) => request(`/live/${id}`),
  startLive: (body) => request("/live", { method: "POST", body: JSON.stringify(body) }),
  joinLive: (id, session) => request(`/live/${id}/join`, { method: "POST", body: JSON.stringify({ session }) }),
  leaveLive: (id) => request(`/live/${id}/leave`, { method: "POST" }),
  endLive: (id) => request(`/live/${id}/end`, { method: "POST" }),
  pollLive: (id, body) => request(`/live/${id}/poll`, { method: "POST", body: JSON.stringify(body) }),
  sendLiveSignal: (id, body) => request(`/live/${id}/signal`, { method: "POST", body: JSON.stringify(body) }),
  sendLiveChat: (id, text, replyTo) => request(`/live/${id}/chat`, { method: "POST", body: JSON.stringify({ text, ...(replyTo && { replyTo }) }) }),
  // body: { action: delete_message | mute | unmute | ban | unban | add_mod | remove_mod, userId?, messageId?, purge? }
  setLiveRecording: (id, on) => request(`/live/${id}/recording`, { method: "POST", body: JSON.stringify({ on }) }),
  moderateLive: (id, body) => request(`/live/${id}/moderate`, { method: "POST", body: JSON.stringify(body) }),

  // targetType: "post" | "comment"; reason: xem REPORT_REASONS trong ReportDialog
  report: (targetType, targetId, reason, note) =>
    request("/reports", { method: "POST", body: JSON.stringify({ targetType, targetId, reason, note }) }),
  getModerationCount: () => request("/moderation/count"),
  getModerationQueue: (status = "pending") => request(`/moderation/queue?status=${status}`),
  // action: "remove" | "keep"
  moderate: (targetType, targetId, body) => request(`/moderation/${targetType}/${targetId}`, { method: "POST", body: JSON.stringify(body) }),

  // params: { scope: all|mine|studied, subject, q, before }
  getDecks: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return request(`/decks${qs ? `?${qs}` : ""}`);
  },
  getDeck: (id) => request(`/decks/${id}`),
  createDeck: (body) => request("/decks", { method: "POST", body: JSON.stringify(body) }),
  updateDeck: (id, body) => request(`/decks/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteDeck: (id) => request(`/decks/${id}`, { method: "DELETE" }),
  copyDeck: (id) => request(`/decks/${id}/copy`, { method: "POST" }),
  // Quiz nhanh do cộng đồng soạn (BE/quizzes.js). params: { scope, subject, q, postId, before }
  getQuizzes: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return request(`/quizzes${qs ? `?${qs}` : ""}`);
  },
  getQuiz: (id, edit = false) => request(`/quizzes/${id}${edit ? "?edit=1" : ""}`),
  createQuiz: (body) => request("/quizzes", { method: "POST", body: JSON.stringify(body) }),
  updateQuiz: (id, body) => request(`/quizzes/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteQuiz: (id) => request(`/quizzes/${id}`, { method: "DELETE" }),
  checkQuiz: (id, index, choice) => request(`/quizzes/${id}/check`, { method: "POST", body: JSON.stringify({ index, choice }) }),
  submitQuiz: (id, answers, durationMs) => request(`/quizzes/${id}/submit`, { method: "POST", body: JSON.stringify({ answers, durationMs }) }),

  // Lặp lại ngắt quãng kiểu Anki (BE/srs.js). rating: 1 Lại, 2 Khó, 3 Tốt, 4 Dễ
  srsSummary: () => request("/srs/summary"),
  srsQueue: (deckId) => request(`/srs/queue${deckId ? `?deckId=${deckId}` : ""}`),
  srsReview: (deckId, cardId, rating) => request("/srs/review", { method: "POST", body: JSON.stringify({ deckId, cardId, rating }) }),
  // body: { front, back, postId, commentId?, deckId? | subject? }
  createCardFromPost: (body) => request("/srs/cards", { method: "POST", body: JSON.stringify(body) }),
  saveQuizResult: (id, correct, total) => request(`/decks/${id}/quiz`, { method: "POST", body: JSON.stringify({ correct, total }) }),

  // Điểm uy tín theo môn
  getUserReputation: (userId) => request(`/reputation/users/${userId}`),
  getExperts: (subject, limit = 5) => request(`/reputation/experts?${new URLSearchParams({ subject, limit })}`),
  getTopBySubject: (subjects) => request(`/reputation/top-by-subject?${new URLSearchParams({ subjects: subjects.join(",") })}`),

  getFocusStats: () => request("/focus/me"),
  startFocus: (minutes, subject) => request("/focus/start", { method: "POST", body: JSON.stringify({ minutes, subject }) }),
  finishFocus: (sessionId, focusedSeconds) =>
    request(`/focus/${sessionId}/finish`, { method: "POST", body: JSON.stringify({ focusedSeconds }) }),
  // params: { period: week|month|all, scope: all|friends, by: minutes|streak }
  getFocusLeaderboard: (params = {}) => request(`/focus/leaderboard?${new URLSearchParams(params)}`),

  startCall: (calleeId, type) => request("/calls", { method: "POST", body: JSON.stringify({ calleeId, type }) }),
  getIncomingCall: () => request("/calls/incoming"),
  acceptCall: (id) => request(`/calls/${id}/accept`, { method: "POST" }),
  declineCall: (id) => request(`/calls/${id}/decline`, { method: "POST" }),
  endCall: (id) => request(`/calls/${id}/end`, { method: "POST" }),
  pollCall: (id, body) => request(`/calls/${id}/poll`, { method: "POST", body: JSON.stringify(body) }),
  sendCallSignal: (id, body) => request(`/calls/${id}/signal`, { method: "POST", body: JSON.stringify(body) }),

  // Gọi nhóm: session đổi mỗi lần vào để các máy khác bỏ kết nối cũ
  getGroupCall: (groupId) => request(`/chat-groups/${groupId}/call`),
  startGroupCall: (groupId, type, session) =>
    request(`/chat-groups/${groupId}/call`, { method: "POST", body: JSON.stringify({ type, session }) }),
  joinGroupCall: (id, session) => request(`/group-calls/${id}/join`, { method: "POST", body: JSON.stringify({ session }) }),
  declineGroupCall: (id) => request(`/group-calls/${id}/decline`, { method: "POST" }),
  leaveGroupCall: (id) => request(`/group-calls/${id}/leave`, { method: "POST" }),
  pollGroupCall: (id, body) => request(`/group-calls/${id}/poll`, { method: "POST", body: JSON.stringify(body) }),
  sendGroupCallSignal: (id, body) => request(`/group-calls/${id}/signal`, { method: "POST", body: JSON.stringify(body) }),

  getNotifications: () => request("/notifications"),
  markAllNotificationsRead: () => request("/notifications/read-all", { method: "POST" }),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: "POST" }),

  // Trợ lý AI (BE/assistant.js). Hội thoại stream dùng streamAssistantChat bên dưới
  assistantConfig: () => request("/assistant/config"),
  assistantConversations: () => request("/assistant/conversations"),
  assistantConversation: (id) => request(`/assistant/conversations/${id}`),
  deleteAssistantConversation: (id) => request(`/assistant/conversations/${id}`, { method: "DELETE" }),
  clearAssistantConversations: () => request("/assistant/conversations", { method: "DELETE" }),
  // action: improve_question | suggest_hashtags | generate_flashcards | generate_quiz (+ input tuỳ tác vụ)
  assistantQuick: (action, input = {}) => request("/assistant/quick", { method: "POST", body: JSON.stringify({ action, ...input }) }),
};

// Hội thoại với Trợ lý AI: server trả Server-Sent Events, mỗi sự kiện là một dòng "data: {json}".
// onEvent nhận lần lượt { type: "meta" | "status" | "tool" | "text" | "artifact" | "error" | "done", ... }
export async function streamAssistantChat(body, { onEvent, signal } = {}) {
  const token = getToken();
  const res = await fetch(`${API_URL}/assistant/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(serverMessage(data.message, "Có lỗi xảy ra, vui lòng thử lại"));
    err.status = res.status;
    err.data = data;
    throw err;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const handle = (chunk) => {
    for (const line of chunk.split("\n")) {
      if (!line.startsWith("data: ")) continue;
      try {
        onEvent?.(JSON.parse(line.slice(6)));
      } catch {
        // dòng hỏng thì bỏ qua
      }
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let i;
    while ((i = buffer.indexOf("\n\n")) >= 0) {
      handle(buffer.slice(0, i));
      buffer = buffer.slice(i + 2);
    }
  }
  if (buffer.trim()) handle(buffer);
}

export const MAX_UPLOAD_MB = 20;
export const ACCEPTED_FILES = "application/pdf,image/jpeg,image/png,image/webp,image/gif";

// Gửi nguyên nội dung file làm body (BE đọc bằng express.raw), không dùng multipart
export async function uploadFile(file) {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) throw new Error(translate("\"{name}\" vượt quá {MAX_UPLOAD_MB}MB", { name: file.name, MAX_UPLOAD_MB }));
  const token = getToken();
  const res = await fetch(`${API_URL}/files`, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      "X-File-Name": encodeURIComponent(file.name),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(serverMessage(data.message, "Tải file lên thất bại"));
  return data;
}

// Ảnh chụp điện thoại thường 3–8MB: thu về cạnh dài tối đa 2000px, JPEG 85%.
// GIF (có thể là ảnh động) và ảnh đã nhỏ thì giữ nguyên.
export function compressImage(file, maxDim = 2000) {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return Promise.resolve(file);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(img.src);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale === 1 && file.size < 1.5 * 1024 * 1024) return resolve(file);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) return resolve(file);
          const name = file.name.replace(/\.\w+$/, "") + ".jpg";
          resolve(new File([blob], name, { type: "image/jpeg" }));
        },
        "image/jpeg",
        0.85
      );
    };
    img.onerror = () => resolve(file);
    img.src = URL.createObjectURL(file);
  });
}

export function fileUrl(fileId, { download = false } = {}) {
  return `${API_URL}/files/${fileId}${download ? "?download=1" : ""}`;
}

export function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// <img src> / link PDF không gửi được header Authorization → chép token vào cookie để GET /api/files/:id
// biết ai đang xem (file trong bài "bạn bè" / "chỉ mình tôi"). BE chỉ đọc cookie này ở route file.
const FILE_COOKIE = "gochoc_file_token";
function syncFileCookie(token) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = token
    ? `${FILE_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${30 * 86400}; SameSite=Lax${secure}`
    : `${FILE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}
syncFileCookie(getToken()); // người đã đăng nhập từ trước (token có sẵn trong localStorage)

export function saveToken(token) {
  localStorage.setItem("gochoc_token", token);
  syncFileCookie(token);
}

export function clearToken() {
  localStorage.removeItem("gochoc_token");
  syncFileCookie(null);
}

// Cắt giữa ảnh theo tỉ lệ width:height rồi thu nhỏ, trả về data URL JPEG
export function resizeImage(file, width, height) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error(translate("Vui lòng chọn file ảnh")));
    const img = new Image();
    img.onload = () => {
      const scale = Math.max(width / img.width, height / img.height);
      const sw = width / scale;
      const sh = height / scale;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, width, height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error(translate("Không đọc được ảnh")));
    img.src = URL.createObjectURL(file);
  });
}

export function timeAgo(dateStr) {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return translate("vừa xong");
  if (mins < 60) return translate("{n} phút trước", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return translate("{n} giờ trước", { n: hours });
  const days = Math.floor(hours / 24);
  return translate("{n} ngày trước", { n: days });
}
