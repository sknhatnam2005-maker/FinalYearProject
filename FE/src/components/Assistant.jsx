import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Sparkles, X, Send, Square, Plus, History, Maximize2, Minimize2, Loader2, Trash2, Layers, ListChecks, Check, Copy, ChevronDown, ChevronUp, ArrowUpRight, Paperclip, Info } from "lucide-react";
import { C, alpha } from "../constants";
import { api, streamAssistantChat, timeAgo } from "../api";
import { translate, useLang } from "../i18n";
import { MarkdownView } from "./AssistantMarkdown";
import { RichText } from "./Markup";
import SubjectPicker from "./SubjectPicker";

// Trợ lý AI dùng chung toàn app (BE/assistant.js):
// - AssistantProvider giữ hội thoại, trạng thái stream, tuỳ chọn; biết trang đang mở (pageContext) để trả lời đúng ngữ cảnh.
// - AssistantWidget: nút nổi + khung chat. AssistantHeaderButton: nút trên thanh đầu trang.
// - useAssistant().ask(prompt, { context }) để mọi trang / thẻ bài viết "hỏi AI" kèm ngữ cảnh riêng.
// - AskAIButton / AskAIMenu: nút ✨ dựng sẵn cho các trang.

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif" };

const PREFS_KEY = "gochoc_assistant_prefs";
export const DEFAULT_PREFS = { bubble: true, sendContext: true, answerLang: "auto" };

function loadPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY)) };
  } catch {
    return DEFAULT_PREFS;
  }
}
function savePrefs(p) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    // không lưu được thì dùng mặc định ở lần sau
  }
}

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

// Ngữ cảnh gọn của một bài viết để gửi kèm câu hỏi (BE đọc thêm bằng công cụ get_post khi cần)
export function postContext(post) {
  if (!post) return null;
  return {
    id: post._id,
    subject: post.subject,
    type: post.type,
    author: post.authorId?.name,
    solved: !!post.acceptedCommentId,
    content: (post.content || "").slice(0, 3000),
    attachments: (post.attachments || []).filter((a) => a.kind !== "photo").map((a) => ({ fileId: a.fileId, name: a.name, mimeType: a.mimeType })),
  };
}

// Tên công cụ BE → câu hiển thị khi trợ lý đang dùng
const TOOL_LABELS = {
  search_posts: translate("Tìm bài viết"),
  get_post: translate("Đọc bài viết"),
  get_community_overview: translate("Xem tổng quan cộng đồng"),
  get_subject_overview: translate("Xem tổng quan môn học"),
  search_library: translate("Tìm trong Thư viện"),
  read_document: translate("Đọc tài liệu"),
  list_decks: translate("Xem các bộ thẻ"),
  get_deck: translate("Đọc bộ thẻ"),
  list_quizzes: translate("Xem các quiz"),
  get_my_study_stats: translate("Xem thống kê học tập"),
  get_my_notebook: translate("Đọc Sổ tay"),
  propose_flashcards: translate("Soạn bộ thẻ"),
  propose_quiz: translate("Soạn quiz"),
};

const AssistantContext = createContext(null);
export const useAssistant = () => useContext(AssistantContext);

export function AssistantProvider({ currentUser, pageContext, onNavigate, children }) {
  const { lang, t } = useLang();
  const [config, setConfig] = useState(null); // { enabled, model }
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [prefs, setPrefsState] = useState(loadPrefs);
  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [draft, setDraft] = useState("");
  const [pendingContext, setPendingContext] = useState(null); // ngữ cảnh một trang gắn cho câu hỏi kế tiếp (vd. bài viết)
  const [focusNonce, setFocusNonce] = useState(0);
  const abortRef = useRef(null);
  const streamingRef = useRef(false);
  const pageRef = useRef(pageContext);
  pageRef.current = pageContext;

  useEffect(() => {
    let alive = true;
    api
      .assistantConfig()
      .then((c) => alive && setConfig(c))
      .catch(() => alive && setConfig({ enabled: false }));
    return () => {
      alive = false;
    };
  }, [currentUser?.id]);

  // Đổi tài khoản → quên hội thoại đang mở
  useEffect(() => {
    setConversationId(null);
    setMessages([]);
    setOpen(false);
  }, [currentUser?.id]);

  const setPrefs = (patch) =>
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      savePrefs(next);
      return next;
    });

  const patchMessage = (id, changes) =>
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, ...(typeof changes === "function" ? changes(m) : changes) } : m)));

  const send = useCallback(
    async (raw, { context: extra } = {}) => {
      const text = String(raw || "").trim();
      if (!text || streamingRef.current) return;
      const page = pageRef.current || {};
      const context = { ...(prefs.sendContext ? page : { view: page.view }), ...(pendingContext || {}), ...(extra || {}) };
      setPendingContext(null);
      setDraft("");
      const botId = uid();
      setMessages((ms) => [
        ...ms,
        { id: uid(), role: "user", content: text, context, createdAt: new Date().toISOString() },
        { id: botId, role: "assistant", content: "", artifacts: [], tools: [], status: "waiting", createdAt: new Date().toISOString() },
      ]);
      setStreaming(true);
      streamingRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        await streamAssistantChat(
          { message: text, conversationId, context, lang: prefs.answerLang === "auto" ? lang : prefs.answerLang },
          {
            signal: controller.signal,
            onEvent: (ev) => {
              if (ev.type === "meta") setConversationId(ev.conversationId);
              else if (ev.type === "text") patchMessage(botId, (m) => ({ content: m.content + ev.text, status: "writing" }));
              else if (ev.type === "status") patchMessage(botId, (m) => (m.status === "done" ? {} : { status: ev.status }));
              else if (ev.type === "tool") patchMessage(botId, (m) => ({ tools: [...m.tools, ev.name], status: "tool" }));
              else if (ev.type === "artifact") patchMessage(botId, (m) => ({ artifacts: [...m.artifacts, ev.artifact] }));
              else if (ev.type === "error") patchMessage(botId, { error: ev.message, status: "done" });
              else if (ev.type === "done") patchMessage(botId, { status: "done", stopReason: ev.stopReason });
            },
          }
        );
      } catch (err) {
        if (err.name === "AbortError") patchMessage(botId, { status: "done", stopped: true });
        else patchMessage(botId, { status: "done", error: err.message });
      } finally {
        patchMessage(botId, (m) => (m.status === "done" ? {} : { status: "done" }));
        setStreaming(false);
        streamingRef.current = false;
        abortRef.current = null;
      }
    },
    [conversationId, lang, prefs.sendContext, prefs.answerLang, pendingContext]
  );

  // Mở khung chat và hỏi luôn (send = true) hoặc chỉ điền sẵn câu hỏi + ngữ cảnh để người dùng sửa rồi gửi
  const ask = useCallback(
    (prompt, { context, send: autoSend = true } = {}) => {
      setOpen(true);
      if (autoSend && prompt) send(prompt, { context });
      else {
        if (prompt !== undefined) setDraft(prompt);
        if (context) setPendingContext(context);
        setFocusNonce((n) => n + 1);
      }
    },
    [send]
  );

  const stop = () => abortRef.current?.abort();
  const newChat = () => {
    stop();
    setConversationId(null);
    setMessages([]);
    setPendingContext(null);
  };
  const loadConversation = async (id) => {
    stop();
    const c = await api.assistantConversation(id);
    setConversationId(c._id);
    setMessages(c.messages.map((m) => ({ id: m._id, role: m.role, content: m.content, artifacts: m.artifacts || [], tools: m.tools || [], status: "done", createdAt: m.createdAt })));
  };
  // Bấm liên kết gochoc:// trong câu trả lời → App mở đúng trang; màn hình nhỏ thì đóng khung chat cho thấy trang
  const navigate = (target) => {
    if (!onNavigate) return;
    if (window.innerWidth < 768) setOpen(false);
    onNavigate(target);
  };

  const value = {
    enabled: !!config?.enabled,
    config,
    open,
    setOpen,
    expanded,
    setExpanded,
    messages,
    streaming,
    draft,
    setDraft,
    send,
    ask,
    stop,
    newChat,
    conversationId,
    loadConversation,
    prefs,
    setPrefs,
    navigate,
    pageContext,
    pendingContext,
    setPendingContext,
    focusNonce,
    t,
    lang,
  };
  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

// ---------- Nút dựng sẵn ----------

// Nút trên thanh đầu trang (và mục ở thanh dưới trên điện thoại)
export function AssistantHeaderButton({ className = "" }) {
  const a = useAssistant();
  if (!a?.enabled) return null;
  return (
    <button
      onClick={() => a.setOpen(!a.open)}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full hover:opacity-80 ${className}`}
      style={{ color: a.open ? C.paper : C.ink, background: a.open ? C.ink : "transparent" }}
      title={a.t("Trợ lý AI")}
    >
      <Sparkles size={18} />
      <span className="text-[11px] font-bold hidden sm:inline" style={mono}>AI</span>
    </button>
  );
}

// Nút ✨ hỏi một câu định sẵn kèm ngữ cảnh. variant: "pill" (mặc định) | "link" (chữ nhỏ) | "icon"
export function AskAIButton({ prompt, context, send = true, children, title, className = "", style = {}, size = 13, variant = "pill" }) {
  const a = useAssistant();
  if (!a?.enabled) return null;
  const onClick = (e) => {
    e.stopPropagation?.();
    a.ask(prompt, { context, send });
  };
  if (variant === "link") {
    return (
      <button type="button" onClick={onClick} title={title} className={`inline-flex items-center gap-1 hover:opacity-70 ${className}`} style={{ ...font, color: C.green, ...style }}>
        <Sparkles size={size} /> {children}
      </button>
    );
  }
  if (variant === "icon") {
    return (
      <button type="button" onClick={onClick} title={title || children} className={`p-2 rounded-full hover:opacity-70 ${className}`} style={{ color: C.green, ...style }}>
        <Sparkles size={size} />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-85 ${className}`}
      style={{ ...font, background: alpha(C.green, "14"), color: C.greenDeep, border: `1px solid ${alpha(C.green, "55")}`, ...style }}
    >
      <Sparkles size={size} /> {children}
    </button>
  );
}

// Nút ✨ mở menu nhiều câu hỏi định sẵn. items: [{ label, prompt, context, send?, icon?, onClick? }]
export function AskAIMenu({ items, label, title, align = "left", direction = "up", compact = false, className = "", buttonStyle = {} }) {
  const a = useAssistant();
  const [open, setOpen] = useState(false);
  if (!a?.enabled) return null;
  const pick = (it) => {
    setOpen(false);
    if (it.onClick) it.onClick();
    else a.ask(it.prompt, { context: it.context, send: it.send !== false });
  };
  return (
    <div className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={title || a.t("Trợ lý AI")}
        className="flex items-center gap-1.5 text-sm hover:opacity-70"
        style={{ ...font, color: open ? C.green : C.mute, ...buttonStyle }}
      >
        <Sparkles size={16} /> {!compact && (label ?? "AI")}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            className={`absolute ${align === "right" ? "right-0" : "left-0"} ${direction === "up" ? "bottom-8" : "top-8"} w-64 rounded-xl overflow-hidden z-20 py-1`}
            style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 8px 24px rgba(28,37,65,0.12)" }}
          >
            <div className="px-3 pt-1.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>
              {a.t("Trợ lý AI")}
            </div>
            {items.map((it) => {
              const Icon = it.icon || Sparkles;
              return (
                <button key={it.label} type="button" onClick={() => pick(it)} className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:opacity-70" style={{ ...font, color: C.ink2 }}>
                  <Icon size={14} className="shrink-0" style={{ color: C.green }} /> {it.label}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- Khung chat ----------

export function AssistantWidget() {
  const a = useAssistant();
  if (!a?.enabled) return null;
  return (
    <>
      {a.prefs.bubble && !a.open && (
        <button
          onClick={() => a.setOpen(true)}
          className="hidden md:flex fixed right-4 bottom-4 z-[45] w-[52px] h-[52px] rounded-full items-center justify-center hover:scale-105 transition-transform"
          style={{ background: C.ink, color: C.paper, boxShadow: "0 10px 30px rgba(28,37,65,0.35)" }}
          title={a.t("Trợ lý AI")}
        >
          <Sparkles size={22} />
          {a.streaming && <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full animate-pulse" style={{ background: C.coral, border: `2px solid ${C.paper}` }} />}
        </button>
      )}
      {a.open && <AssistantPanel />}
    </>
  );
}

function IconBtn({ title, onClick, active, className = "", children }) {
  return (
    <button onClick={onClick} title={title} className={`p-1.5 rounded-lg hover:opacity-70 ${className}`} style={{ color: active ? C.green : C.ink2, background: active ? alpha(C.green, "14") : "transparent" }}>
      {children}
    </button>
  );
}

// Gợi ý câu hỏi theo trang đang mở (hiện khi hội thoại trống)
function suggestionsFor(ctx = {}, t) {
  const s = ctx.subject;
  if (ctx.post) {
    return [
      t("Tóm tắt bài viết đang mở"),
      t("Giải thích chi tiết bài viết này"),
      ...(ctx.post.type === "question" ? [t("Gợi ý hướng giải cho câu hỏi này (không lộ đáp án)")] : [t("Tạo bộ thẻ ôn tập từ bài viết này")]),
    ];
  }
  switch (ctx.view) {
    case "topic":
      return [t("Môn {s} đang có câu hỏi nào chưa giải quyết?", { s }), t("Gợi ý tài liệu và bộ thẻ hay của môn {s}", { s }), t("Giải thích một khái niệm khó trong môn {s}", { s })];
    case "library":
      return [t("Tìm giúp tôi slide hoặc đề thi về…"), t("Tóm tắt tài liệu mới nhất trong Thư viện"), t("Tạo quiz từ một tài liệu trong Thư viện")];
    case "decks":
      return [t("Hôm nay tôi cần ôn bao nhiêu thẻ?"), t("Kiểm tra tôi theo một bộ thẻ của tôi"), t("Tạo bộ thẻ 10 thẻ về…")];
    case "quiz":
      return [t("Tạo quiz 5 câu về…"), t("Có quiz nào hay cho môn tôi đang học không?")];
    case "focus":
      return [t("Lập kế hoạch học tuần này theo Pomodoro"), t("Tôi học được bao nhiêu phút trong 7 ngày qua?")];
    case "saved":
      return [t("Kiểm tra tôi theo ghi chú trong Sổ tay"), t("Tóm tắt những gì tôi đã lưu về…")];
    case "search":
      return ctx.search ? [t("Giải thích về \"{q}\"", { q: ctx.search }), t("Tìm bài viết và tài liệu về \"{q}\"", { q: ctx.search })] : [];
    case "explore":
      return [t("Cộng đồng đang bàn luận về gì?"), t("Môn nào có nhiều câu hỏi chưa được giải?")];
    default:
      return [t("Hôm nay tôi nên ôn gì?"), t("Giải thích đạo hàm hàm hợp bằng ví dụ đơn giản"), t("Tìm bài viết hay về lập trình trong tuần này"), t("Tạo bộ thẻ 10 từ vựng IELTS chủ đề môi trường")];
  }
}

// Nhãn ngắn của ngữ cảnh gửi kèm một câu hỏi (hiện dưới bong bóng người dùng / thanh ngữ cảnh)
function contextLabel(ctx, t) {
  if (!ctx) return "";
  if (ctx.post) return ctx.post.type === "question" ? t("Câu hỏi của {name}", { name: ctx.post.author || "?" }) : t("Bài viết của {name}", { name: ctx.post.author || "?" });
  if (ctx.comment) return t("Câu trả lời của {name}", { name: ctx.comment.author || "?" });
  if (ctx.document) return ctx.document.name;
  if (ctx.card) return t("Thẻ đang ôn");
  if (ctx.deck) return ctx.deck.title;
  if (ctx.quiz) return ctx.quiz.title;
  if (ctx.draft) return t("Bản nháp đang soạn");
  if (ctx.notebook) return ctx.notebook.subject ? t("Sổ tay · {s}", { s: ctx.notebook.subject }) : t("Sổ tay");
  if (ctx.search) return `"${ctx.search}"`;
  if (ctx.subject) return t("Môn {s}", { s: ctx.subject });
  return "";
}

function AssistantPanel() {
  const a = useAssistant();
  const { t } = a;
  const [showHistory, setShowHistory] = useState(false);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const stick = useRef(true);
  const empty = a.messages.length === 0;

  // Tự cuộn xuống khi có chữ mới, trừ khi người dùng đang kéo lên đọc lại
  useEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [a.messages]);
  const onScroll = () => {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, [a.focusNonce, showHistory]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && a.setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const submit = () => {
    if (a.streaming || !a.draft.trim()) return;
    stick.current = true;
    a.send(a.draft);
  };
  const suggestions = useMemo(() => suggestionsFor(a.pageContext, t), [a.pageContext?.view, a.pageContext?.subject, a.pageContext?.post?.id, a.pageContext?.search, t]);

  const size = a.expanded ? "md:w-[min(820px,calc(100vw-32px))] md:h-[min(880px,calc(100vh-32px))]" : "md:w-[420px] md:h-[min(680px,calc(100vh-32px))]";
  return (
    <div
      className={`fixed z-50 flex flex-col overflow-hidden inset-0 md:inset-auto md:right-4 md:bottom-4 md:rounded-2xl ${size}`}
      style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 24px 60px rgba(28,37,65,0.28)" }}
      role="dialog"
      aria-label={t("Trợ lý AI")}
    >
      <div className="flex items-center gap-2 px-3 py-2.5 shrink-0" style={{ borderBottom: `1px solid ${C.line}` }}>
        <span className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0" style={{ background: C.ink, color: C.paper }}>
          <Sparkles size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold truncate" style={{ ...serif, color: C.ink }}>{t("Trợ lý AI")}</div>
          <div className="text-[11px] truncate" style={{ ...mono, color: C.mute }}>{a.streaming ? t("Đang trả lời…") : t("Hiểu Góc Học · biết bài bạn đang xem")}</div>
        </div>
        <IconBtn title={t("Hội thoại trước")} onClick={() => setShowHistory((v) => !v)} active={showHistory}>
          <History size={16} />
        </IconBtn>
        <IconBtn
          title={t("Cuộc trò chuyện mới")}
          onClick={() => {
            a.newChat();
            setShowHistory(false);
          }}
        >
          <Plus size={17} />
        </IconBtn>
        <IconBtn title={a.expanded ? t("Thu nhỏ") : t("Mở rộng")} onClick={() => a.setExpanded((v) => !v)} className="hidden md:block">
          {a.expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </IconBtn>
        <IconBtn title={t("Đóng")} onClick={() => a.setOpen(false)}>
          <X size={17} />
        </IconBtn>
      </div>

      {showHistory ? (
        <HistoryList
          onPick={async (id) => {
            try {
              await a.loadConversation(id);
              setShowHistory(false);
              stick.current = true;
            } catch (err) {
              alert(err.message);
            }
          }}
        />
      ) : (
        <>
          <div ref={listRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-3 py-3 space-y-3" style={{ background: C.paper }}>
            {empty ? <Welcome suggestions={suggestions} /> : a.messages.map((m) => <MessageBubble key={m.id} m={m} />)}
          </div>
          <ContextBar />
          <ChatInput inputRef={inputRef} onSubmit={submit} />
        </>
      )}
    </div>
  );
}

function Welcome({ suggestions }) {
  const a = useAssistant();
  const { t } = a;
  return (
    <div className="pt-2 pb-4 space-y-4">
      <div className="rounded-2xl p-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="text-base font-bold mb-1" style={{ ...serif, color: C.ink }}>{t("Chào bạn 👋 Mình là trợ lý học tập của Góc Học.")}</div>
        <p className="text-[13px] leading-relaxed" style={{ ...font, color: C.ink2 }}>
          {t("Mình giải thích bài, gợi ý hướng giải, tóm tắt tài liệu, tạo thẻ ôn tập và quiz, và biết bạn đang xem gì trên Góc Học để trả lời đúng trọng tâm.")}
        </p>
      </div>
      {suggestions.length > 0 && (
        <div>
          <div className="text-[10.5px] font-semibold uppercase tracking-wide mb-2 px-1" style={{ ...mono, color: C.mute }}>{t("Thử hỏi")}</div>
          <div className="flex flex-col gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                onClick={() => (s.endsWith("…") ? a.ask(s.slice(0, -1), { send: false }) : a.send(s))}
                className="text-left text-[13px] px-3 py-2 rounded-xl hover:opacity-80 flex items-center gap-2"
                style={{ ...font, background: C.card, border: `1px solid ${C.line}`, color: C.ink }}
              >
                <Sparkles size={13} className="shrink-0" style={{ color: C.green }} /> {s}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatusLine({ m, t }) {
  const lastTool = m.tools[m.tools.length - 1];
  const text =
    m.status === "tool" && lastTool
      ? `${t(TOOL_LABELS[lastTool] || lastTool)}…`
      : m.status === "thinking"
      ? t("Đang suy nghĩ…")
      : m.status === "waiting"
      ? t("Đang kết nối…")
      : "";
  if (!text) return null;
  return (
    <div className="flex items-center gap-1.5 text-xs" style={{ ...font, color: C.mute }}>
      <Loader2 size={12} className="animate-spin" /> {text}
    </div>
  );
}

function MessageBubble({ m }) {
  const a = useAssistant();
  const { t } = a;
  const [copied, setCopied] = useState(false);
  if (m.role === "user") {
    const label = contextLabel(m.context, t);
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="max-w-[88%] rounded-2xl rounded-br-md px-3.5 py-2 text-[14px] whitespace-pre-wrap break-words" style={{ ...font, background: C.ink, color: C.paper }}>
          {m.content}
        </div>
        {label && (
          <span className="flex items-center gap-1 text-[10.5px] max-w-[88%] truncate" style={{ ...mono, color: C.mute }}>
            <Paperclip size={10} /> {label}
          </span>
        )}
      </div>
    );
  }
  const busy = m.status !== "done";
  const copy = () => {
    navigator.clipboard?.writeText(m.content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="flex gap-2">
      <span className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5" style={{ background: C.ink, color: C.paper }}>
        <Sparkles size={13} />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        {busy && !m.content && <StatusLine m={m} t={t} />}
        {m.content && (
          <div className="rounded-2xl rounded-tl-md px-3.5 py-2.5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
            <MarkdownView text={m.content} onNavigate={a.navigate} />
            {busy && <span className="inline-block w-1.5 h-4 ml-0.5 align-text-bottom animate-pulse" style={{ background: C.green }} />}
          </div>
        )}
        {busy && m.content && m.status === "tool" && <StatusLine m={m} t={t} />}
        {m.artifacts.map((art, i) => (art.kind === "deck" ? <DeckArtifact key={i} artifact={art} /> : art.kind === "quiz" ? <QuizArtifact key={i} artifact={art} /> : null))}
        {m.error && (
          <div className="text-xs px-3 py-2 rounded-xl" style={{ ...font, background: alpha(C.coral, "14"), color: C.coral }}>
            {t(m.error)}
          </div>
        )}
        {m.stopped && <div className="text-[11px]" style={{ ...mono, color: C.mute }}>{t("Đã dừng")}</div>}
        {!busy && m.content && (
          <div className="flex items-center gap-3 text-[11px]" style={{ ...mono, color: C.mute }}>
            {m.tools.length > 0 && (
              <span className="truncate" title={[...new Set(m.tools)].map((x) => t(TOOL_LABELS[x] || x)).join(", ")}>
                {t("Đã dùng: {tools}", { tools: [...new Set(m.tools)].map((x) => t(TOOL_LABELS[x] || x)).join(", ") })}
              </span>
            )}
            <button onClick={copy} className="flex items-center gap-1 hover:opacity-70 ml-auto shrink-0">
              {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? t("Đã chép") : t("Chép")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// Bộ thẻ trợ lý đề xuất: xem trước + Lưu vào Thẻ ôn tập (riêng tư)
function DeckArtifact({ artifact }) {
  const a = useAssistant();
  const { t } = a;
  const [subject, setSubject] = useState(artifact.subject);
  const [state, setState] = useState({ status: artifact.savedId ? "saved" : "idle", id: artifact.savedId });
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? artifact.cards : artifact.cards.slice(0, 3);
  const save = async () => {
    setState({ status: "saving" });
    try {
      const deck = await api.createDeck({ title: artifact.title, description: artifact.description, subject, visibility: "private", cards: artifact.cards });
      artifact.savedId = deck._id;
      setState({ status: "saved", id: deck._id });
    } catch (err) {
      setState({ status: "error", message: err.message });
    }
  };
  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: C.card, border: `1px solid ${alpha(C.green, "66")}` }}>
      <div className="flex items-center gap-2 px-3 py-2" style={{ background: alpha(C.green, "12") }}>
        <Layers size={15} style={{ color: C.green }} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>{artifact.title}</div>
          <div className="text-[11px]" style={{ ...mono, color: C.mute }}>{t("{n} thẻ", { n: artifact.cards.length })} · {subject}</div>
        </div>
      </div>
      <div className="divide-y" style={{ borderColor: C.line }}>
        {shown.map((c, i) => (
          <div key={i} className="px-3 py-2 text-[13px] grid sm:grid-cols-2 gap-x-3 gap-y-0.5" style={{ ...font, borderColor: C.line }}>
            <div style={{ color: C.ink }}><RichText text={c.front} hashtags={false} /></div>
            <div style={{ color: C.ink2 }}><RichText text={c.back} hashtags={false} /></div>
          </div>
        ))}
      </div>
      {artifact.cards.length > 3 && (
        <button onClick={() => setShowAll((v) => !v)} className="w-full flex items-center justify-center gap-1 text-xs py-1.5 hover:opacity-70" style={{ ...font, color: C.ink2, borderTop: `1px solid ${C.line}` }}>
          {showAll ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {showAll ? t("Thu gọn") : t("Xem cả {n} thẻ", { n: artifact.cards.length })}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2" style={{ borderTop: `1px solid ${C.line}` }}>
        {state.status === "saved" ? (
          <>
            <span className="flex items-center gap-1 text-xs font-semibold" style={{ ...font, color: C.green }}><Check size={13} /> {t("Đã lưu vào Thẻ ôn tập")}</span>
            <button onClick={() => a.navigate({ kind: "deck", id: state.id })} className="ml-auto flex items-center gap-1 text-xs font-semibold hover:opacity-70" style={{ ...font, color: C.ink }}>
              {t("Mở bộ thẻ")} <ArrowUpRight size={13} />
            </button>
          </>
        ) : (
          <>
            {(!artifact.subjectKnown || state.status === "error") && (
              <div className="w-full">
                <SubjectPicker value={subject} onChange={setSubject} />
              </div>
            )}
            <button onClick={save} disabled={state.status === "saving" || !subject} className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full disabled:opacity-50" style={{ ...font, background: C.ink, color: C.paper }}>
              {state.status === "saving" ? <Loader2 size={13} className="animate-spin" /> : <Layers size={13} />} {t("Lưu thành bộ thẻ")}
            </button>
            {state.status === "error" && <span className="text-xs" style={{ ...font, color: C.coral }}>{t(state.message)}</span>}
            <span className="text-[11px] ml-auto" style={{ ...mono, color: C.mute }}>{t("Chỉ mình tôi · sửa được sau")}</span>
          </>
        )}
      </div>
    </div>
  );
}

const LETTERS = "ABCDEF";

// Quiz trợ lý đề xuất: xem trước + Lưu vào Quiz nhanh (riêng tư)
function QuizArtifact({ artifact }) {
  const a = useAssistant();
  const { t } = a;
  const [subject, setSubject] = useState(artifact.subject);
  const [state, setState] = useState({ status: artifact.savedId ? "saved" : "idle", id: artifact.savedId });
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? artifact.questions : artifact.questions.slice(0, 2);
  const save = async () => {
    setState({ status: "saving" });
    try {
      const quiz = await api.createQuiz({ title: artifact.title, description: artifact.description, subject, visibility: "private", questions: artifact.questions });
      artifact.savedId = quiz._id;
      setState({ status: "saved", id: quiz._id });
    } catch (err) {
      setState({ status: "error", message: err.message });
    }
  };
  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: C.card, border: `1px solid ${alpha(C.mustard, "88")}` }}>
      <div className="flex items-center gap-2 px-3 py-2" style={{ background: alpha(C.mustard, "14") }}>
        <ListChecks size={15} style={{ color: C.mustardDeep }} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>{artifact.title}</div>
          <div className="text-[11px]" style={{ ...mono, color: C.mute }}>{t("{n} câu hỏi", { n: artifact.questions.length })} · {subject}</div>
        </div>
      </div>
      <div className="divide-y" style={{ borderColor: C.line }}>
        {shown.map((q, i) => (
          <div key={i} className="px-3 py-2 text-[13px] space-y-1" style={{ ...font, borderColor: C.line }}>
            <div className="font-medium" style={{ color: C.ink }}>
              {i + 1}. <RichText text={q.text} hashtags={false} />
            </div>
            <div className="grid sm:grid-cols-2 gap-x-3 gap-y-0.5">
              {q.options.map((o, k) => (
                <div key={k} className="flex gap-1.5" style={{ color: k === q.correct ? C.green : C.ink2, fontWeight: k === q.correct ? 600 : 400 }}>
                  <span style={mono}>{LETTERS[k]}.</span> <RichText text={o} hashtags={false} />
                </div>
              ))}
            </div>
            {q.explanation && <div className="text-xs" style={{ color: C.mute }}>→ <RichText text={q.explanation} hashtags={false} /></div>}
          </div>
        ))}
      </div>
      {artifact.questions.length > 2 && (
        <button onClick={() => setShowAll((v) => !v)} className="w-full flex items-center justify-center gap-1 text-xs py-1.5 hover:opacity-70" style={{ ...font, color: C.ink2, borderTop: `1px solid ${C.line}` }}>
          {showAll ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {showAll ? t("Thu gọn") : t("Xem cả {n} câu", { n: artifact.questions.length })}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2" style={{ borderTop: `1px solid ${C.line}` }}>
        {state.status === "saved" ? (
          <>
            <span className="flex items-center gap-1 text-xs font-semibold" style={{ ...font, color: C.green }}><Check size={13} /> {t("Đã lưu vào Quiz nhanh")}</span>
            <button onClick={() => a.navigate({ kind: "quiz", id: state.id })} className="ml-auto flex items-center gap-1 text-xs font-semibold hover:opacity-70" style={{ ...font, color: C.ink }}>
              {t("Mở quiz")} <ArrowUpRight size={13} />
            </button>
          </>
        ) : (
          <>
            {(!artifact.subjectKnown || state.status === "error") && (
              <div className="w-full">
                <SubjectPicker value={subject} onChange={setSubject} />
              </div>
            )}
            <button onClick={save} disabled={state.status === "saving" || !subject} className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full disabled:opacity-50" style={{ ...font, background: C.ink, color: C.paper }}>
              {state.status === "saving" ? <Loader2 size={13} className="animate-spin" /> : <ListChecks size={13} />} {t("Lưu quiz")}
            </button>
            {state.status === "error" && <span className="text-xs" style={{ ...font, color: C.coral }}>{t(state.message)}</span>}
            <span className="text-[11px] ml-auto" style={{ ...mono, color: C.mute }}>{t("Chỉ mình tôi · sửa được sau")}</span>
          </>
        )}
      </div>
    </div>
  );
}

// Thanh ngữ cảnh: trang đang mở + ngữ cảnh gắn thêm (bài viết, thẻ...) cho câu hỏi kế tiếp
function ContextBar() {
  const a = useAssistant();
  const { t } = a;
  const page = a.pageContext || {};
  const pageLabel = contextLabel(page, t);
  const pending = contextLabel(a.pendingContext, t);
  if (!pageLabel && !pending) return null;
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] shrink-0" style={{ ...mono, color: C.mute, borderTop: `1px solid ${C.line}` }}>
      <Paperclip size={11} className="shrink-0" />
      {pending ? (
        <>
          <span className="truncate" style={{ color: C.ink2 }}>{pending}</span>
          <button onClick={() => a.setPendingContext(null)} className="shrink-0 hover:opacity-70" title={t("Bỏ ngữ cảnh này")}>
            <X size={12} />
          </button>
        </>
      ) : (
        <>
          <span className="truncate">{a.prefs.sendContext ? pageLabel : t("Không gửi ngữ cảnh trang")}</span>
          <button onClick={() => a.setPrefs({ sendContext: !a.prefs.sendContext })} className="ml-auto shrink-0 hover:opacity-70" style={{ color: a.prefs.sendContext ? C.green : C.mute }}>
            {a.prefs.sendContext ? t("Đang gửi kèm") : t("Bật gửi kèm")}
          </button>
        </>
      )}
    </div>
  );
}

function ChatInput({ inputRef, onSubmit }) {
  const a = useAssistant();
  const { t } = a;
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [a.draft]);
  return (
    <div className="px-3 pt-2 pb-2.5 shrink-0" style={{ borderTop: `1px solid ${C.line}`, background: C.card }}>
      <div className="flex items-end gap-2 rounded-2xl pl-3.5 pr-1.5 py-1.5" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
        <textarea
          ref={inputRef}
          rows={1}
          value={a.draft}
          onChange={(e) => a.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSubmit();
            }
          }}
          placeholder={t("Hỏi về bài học, bài viết đang xem, tài liệu…")}
          className="flex-1 min-w-0 bg-transparent outline-none text-sm resize-none py-1.5"
          style={{ ...font, color: C.ink, maxHeight: 160 }}
        />
        {a.streaming ? (
          <button onClick={a.stop} title={t("Dừng")} className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ background: C.coral, color: "#fff" }}>
            <Square size={13} fill="#fff" />
          </button>
        ) : (
          <button onClick={onSubmit} disabled={!a.draft.trim()} title={t("Gửi")} className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 disabled:opacity-40" style={{ background: C.ink, color: C.paper }}>
            <Send size={14} />
          </button>
        )}
      </div>
      <div className="flex items-center gap-1 mt-1.5 text-[10.5px] px-1" style={{ ...mono, color: C.mute }}>
        <Info size={10} className="shrink-0" /> {t("AI có thể sai — hãy kiểm tra lại thông tin quan trọng.")}
      </div>
    </div>
  );
}

function HistoryList({ onPick }) {
  const a = useAssistant();
  const { t } = a;
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .assistantConversations()
      .then(setList)
      .catch((err) => setError(err.message));
  }, []);
  const remove = async (id) => {
    if (!window.confirm(t("Xoá hội thoại này?"))) return;
    await api.deleteAssistantConversation(id).catch(() => {});
    setList((l) => l.filter((c) => c._id !== id));
    if (a.conversationId === id) a.newChat();
  };
  return (
    <div className="flex-1 overflow-y-auto p-2" style={{ background: C.paper }}>
      <div className="px-2 pt-1 pb-2 text-[10.5px] font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>{t("Hội thoại trước")}</div>
      {error && <div className="text-xs px-3 py-2" style={{ ...font, color: C.coral }}>{error}</div>}
      {!list ? (
        <div className="flex justify-center py-6"><Loader2 size={18} className="animate-spin" color={C.mute} /></div>
      ) : list.length === 0 ? (
        <div className="text-sm px-3 py-6 text-center" style={{ ...font, color: C.mute }}>{t("Chưa có hội thoại nào.")}</div>
      ) : (
        <div className="space-y-1">
          {list.map((c) => (
            <div key={c._id} className="group flex items-center gap-2 rounded-xl pr-1" style={{ background: c._id === a.conversationId ? C.highlight : C.card, border: `1px solid ${C.line}` }}>
              <button onClick={() => onPick(c._id)} className="flex-1 min-w-0 text-left px-3 py-2">
                <div className="text-sm truncate" style={{ ...font, color: C.ink }}>{c.title || t("Hội thoại")}</div>
                <div className="text-[11px]" style={{ ...mono, color: C.mute }}>{timeAgo(c.updatedAt)} · {t("{n} lượt", { n: c.messageCount })}</div>
              </button>
              <button onClick={() => remove(c._id)} title={t("Xoá")} className="p-1.5 rounded-lg hover:opacity-70" style={{ color: C.mute }}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
