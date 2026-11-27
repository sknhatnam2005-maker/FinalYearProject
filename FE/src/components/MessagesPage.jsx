import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import { Send, Search, ArrowLeft, Loader2, MessageCircle, RotateCw, UsersRound, Info, Phone, Video, MoreHorizontal, BellOff } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import Avatar from "./Avatar";
import EmptyState from "./EmptyState";
import { GroupAvatar, CreateGroupModal, GroupInfoModal } from "./GroupChat";
import { useCall } from "./CallManager";
import { ReactionButton, ReactionSummary, myReaction, toggleReactionLocal } from "./Reactions";
import { RichText } from "./Markup";
import { useT, translate, translateSystem } from "../i18n";
import { goToPerson } from "../nav";
import { usePresence, WithPresence, PRESENCE, lastActiveText } from "./Presence";
import ChatMenu from "./ChatMenu";
import { OnlineFriendsStrip } from "./OnlineFriends";
import { MediaTools, MediaPreview, MediaView, useMediaAttachment, mediaPayload, insertAtCursor } from "./MediaPicker";

const LIST_POLL_MS = 5000;
const CHAT_POLL_MS = 3000;
const GROUP_GAP_MS = 5 * 60 * 1000; // tin cùng người gửi cách nhau < 5 phút thì gộp nhóm

const font = { fontFamily: "'Inter', sans-serif" };

function formatTime(date) {
  return new Date(date).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function formatDay(date) {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return translate("Hôm nay");
  if (d.toDateString() === yesterday.toDateString()) return translate("Hôm qua");
  return d.toLocaleDateString("vi-VN");
}

// Một dòng trong danh sách hội thoại là người (c.user) hoặc nhóm (c.group, có isGroup)
const targetOf = (c) => c.group || c.user;

// Nhóm lấy từ nhiều nguồn (danh sách / tạo mới / thông tin nhóm) → gom về một dạng
function normalizeGroup(g) {
  const members = g.members || g.preview || [];
  return { _id: g._id, name: g.name, avatarUrl: g.avatarUrl || "", isGroup: true, members, memberCount: g.memberCount ?? members.length };
}

function formatListTime(date) {
  const d = new Date(date);
  return d.toDateString() === new Date().toDateString() ? formatTime(d) : d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

// Chỉ chạy callback khi tab đang được xem, đỡ tốn request khi người dùng chuyển tab
function usePolling(callback, ms, enabled = true) {
  const saved = useRef(callback);
  saved.current = callback;
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") saved.current();
    }, ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
}

export default function MessagesPage({ currentUser, initialPerson, onUnreadChange }) {
  const t = useT();
  const [conversations, setConversations] = useState([]);
  const [listLoading, setListLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [resolveError, setResolveError] = useState("");
  const { startCall, startGroupCall, joinGroupCall, inCall } = useCall();
  const [groupCall, setGroupCall] = useState(null); // cuộc gọi đang diễn ra trong nhóm đang mở
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  const [menu, setMenu] = useState(null); // { anchor, conv, showCalls } — menu ⋯ của một đoạn chat
  const [folder, setFolder] = useState("inbox"); // inbox | archived | spam

  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);

  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sendError, setSendError] = useState("");
  const attachment = useMediaAttachment(setSendError);

  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const stickToBottom = useRef(true);
  const reactedCursor = useRef(null); // thời điểm server lần trước, để lấy cảm xúc mới trên tin cũ
  const prevScrollHeight = useRef(null);

  // ---------- Danh sách hội thoại ----------

  const loadConversations = () =>
    api
      .getConversations()
      .then(setConversations)
      .catch(() => {})
      .finally(() => setListLoading(false));

  useEffect(() => {
    loadConversations();
  }, []);
  usePolling(loadConversations, LIST_POLL_MS);

  // Mở chat từ trang cá nhân: người trong data mẫu chưa có _id nên tra theo handle
  useEffect(() => {
    if (!initialPerson) return;
    setResolveError("");
    if (initialPerson._id) {
      setSelected(initialPerson);
      return;
    }
    api
      .getUserByHandle(initialPerson.handle)
      .then(setSelected)
      .catch((err) => setResolveError(err.message));
  }, [initialPerson]);

  // Tìm người để nhắn tin mới (debounce 300ms)
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      api
        .searchUsers(q)
        .then(setResults)
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  // Tin nhắn riêng và nhóm dùng chung khung chat, chỉ khác API
  const fetchMessages = (opts) =>
    selected.isGroup ? api.getGroupMessages(selected._id, opts) : api.getMessages(selected._id, opts);

  const openChat = (target) => {
    setSelected(target.isGroup ? normalizeGroup(target) : target);
    setShowGroupInfo(false);
    setQuery("");
    setResolveError("");
  };

  // ---------- Khung chat ----------

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setMessages([]);
    setHasMore(false);
    setChatLoading(true);
    setSendError("");
    attachment.clear(); // ảnh đang chọn thuộc cuộc trò chuyện trước
    stickToBottom.current = true;
    fetchMessages()
      .then(({ messages, hasMore, now }) => {
        if (cancelled) return;
        reactedCursor.current = now;
        setMessages(messages);
        setHasMore(hasMore);
        // Server vừa đánh dấu đã đọc → cập nhật badge và danh sách
        setConversations((cs) => cs.map((c) => (targetOf(c)._id === selected._id ? { ...c, unread: 0, markedUnread: false } : c)));
        onUnreadChange?.();
      })
      .catch(() => {})
      .finally(() => !cancelled && setChatLoading(false));
    inputRef.current?.focus();
    return () => {
      cancelled = true;
    };
  }, [selected?._id]);

  const lastServerTime = () => {
    for (let i = messages.length - 1; i >= 0; i--) if (!messages[i].pending && !messages[i].failed) return messages[i].createdAt;
    return null;
  };

  usePolling(
    async () => {
      const after = lastServerTime();
      if (!after) return;
      try {
        const { messages: fresh, reacted = [], now } = await fetchMessages({ after, reactedAfter: reactedCursor.current });
        if (now) reactedCursor.current = now;
        if (reacted.length) {
          const byId = Object.fromEntries(reacted.map((m) => [m._id, m.reactions]));
          setMessages((ms) => ms.map((m) => (byId[m._id] ? { ...m, reactions: byId[m._id] } : m)));
        }
        if (!fresh.length) return;
        setMessages((ms) => {
          const known = new Set(ms.map((m) => m._id));
          return [...ms, ...fresh.filter((m) => !known.has(m._id))];
        });
        onUnreadChange?.();
      } catch {
        // bỏ qua, lần poll sau thử lại
      }
    },
    CHAT_POLL_MS,
    !!selected && !chatLoading
  );

  const loadOlder = async () => {
    if (!hasMore || loadingOlder || !messages.length) return;
    setLoadingOlder(true);
    prevScrollHeight.current = scrollRef.current.scrollHeight;
    try {
      const { messages: older, hasMore: more } = await fetchMessages({ before: messages[0].createdAt });
      setMessages((ms) => [...older, ...ms]);
      setHasMore(more);
    } finally {
      setLoadingOlder(false);
    }
  };

  // Giữ vị trí cuộn khi chèn tin cũ lên trên, tự cuộn xuống khi có tin mới nếu đang ở đáy
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (prevScrollHeight.current !== null) {
      el.scrollTop = el.scrollHeight - prevScrollHeight.current;
      prevScrollHeight.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 60) loadOlder();
  };

  const deliver = async (tempId, content, media) => {
    try {
      const saved = selected.isGroup
        ? await api.sendGroupMessage(selected._id, content, mediaPayload(media))
        : await api.sendMessage(selected._id, content, mediaPayload(media));
      // Polling có thể đã kéo tin này về trước khi request gửi trả lời → bỏ bản tạm cho khỏi trùng
      setMessages((ms) =>
        ms.some((m) => m._id === saved._id) ? ms.filter((m) => m._id !== tempId) : ms.map((m) => (m._id === tempId ? saved : m))
      );
      setConversations((cs) => {
        const rest = cs.filter((c) => targetOf(c)._id !== selected._id);
        return [{ [selected.isGroup ? "group" : "user"]: selected, lastMessage: content || (media.kind === "gif" ? "[GIF]" : translate("[Ảnh]")), lastFromMe: true, lastAt: saved.createdAt, unread: 0 }, ...rest];
      });
    } catch {
      setMessages((ms) => ms.map((m) => (m._id === tempId ? { ...m, pending: false, failed: true } : m)));
    }
  };

  const canSend = (draft.trim() || attachment.media) && !attachment.uploading;

  const send = () => {
    const content = draft.trim();
    const media = attachment.media;
    if (!canSend || !selected) return;
    const tempId = `temp-${Date.now()}`;
    stickToBottom.current = true;
    setMessages((ms) => [
      ...ms,
      { _id: tempId, senderId: currentUser.id, content, media, createdAt: new Date().toISOString(), pending: true },
    ]);
    setDraft("");
    setSendError("");
    attachment.clear();
    deliver(tempId, content, media);
  };

  const react = async (m, emoji) => {
    const before = m.reactions || [];
    const setReactions = (reactions) => setMessages((ms) => ms.map((x) => (x._id === m._id ? { ...x, reactions } : x)));
    setReactions(toggleReactionLocal(before, currentUser.id, emoji));
    try {
      const { reactions } = await api.reactMessage(m._id, emoji);
      setReactions(reactions);
    } catch (err) {
      setReactions(before);
      setSendError(err.message);
    }
  };

  // Tên người trong cuộc trò chuyện, cho tooltip "ai đã thả cảm xúc"
  const names = selected
    ? Object.fromEntries((selected.isGroup ? selected.members || [] : [selected]).map((u) => [String(u._id), u.name]))
    : {};

  const retry = (m) => {
    setMessages((ms) => ms.map((x) => (x._id === m._id ? { ...x, pending: true, failed: false } : x)));
    deliver(m._id, m.content, m.media);
  };

  // Textarea tự giãn theo nội dung, tối đa ~5 dòng
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  // ---------- Nhóm ----------

  // Hỏi xem nhóm đang mở có cuộc gọi không (để hiện thanh "Tham gia")
  const loadGroupCall = () => {
    if (!selected?.isGroup) return;
    const id = selected._id;
    api.getGroupCall(id).then((c) => setGroupCall((prev) => (selected?._id === id ? c : prev))).catch(() => {});
  };
  useEffect(() => {
    setGroupCall(null);
    loadGroupCall();
  }, [selected?._id, inCall]);
  usePolling(loadGroupCall, LIST_POLL_MS, !!selected?.isGroup);

  const onGroupCreated = (group) => {
    setCreatingGroup(false);
    setQuery("");
    loadConversations();
    openChat(group);
  };

  const onGroupChanged = (group) => {
    const g = normalizeGroup(group);
    setSelected((s) => (s?._id === g._id ? g : s));
    setConversations((cs) => cs.map((c) => (c.group?._id === g._id ? { ...c, group: { ...c.group, ...g, preview: g.members.slice(0, 3) } } : c)));
  };

  const onGroupLeft = () => {
    const id = selected._id;
    setShowGroupInfo(false);
    setSelected(null);
    setConversations((cs) => cs.filter((c) => c.group?._id !== id));
    onUnreadChange?.();
  };

  // ---------- Menu đoạn chat (đánh dấu chưa đọc, tắt thông báo, gọi, lưu trữ, xoá) ----------

  const patchConv = (id, patch) => setConversations((cs) => cs.map((c) => (targetOf(c)._id === id ? { ...c, ...patch } : c)));

  const chatAction = async (conv, action) => {
    const target = targetOf(conv);
    const kind = target.isGroup ? "group" : "user";
    const isOpen = selected?._id === target._id;
    if (action === "audio" || action === "video") {
      return target.isGroup ? startGroupCall(isOpen ? selected : normalizeGroup(target), action) : startCall(target, action);
    }
    if (action === "delete" && !window.confirm(t("Xoá đoạn chat với {name}? Tin nhắn chỉ bị xoá ở phía bạn, người kia vẫn còn.", { name: target.name }))) return;

    const before = conversations;
    const prefs = {
      read: [{ unread: false }, { unread: 0, markedUnread: false }],
      unread: [{ unread: true }, { markedUnread: true }],
      mute: [{ muted: true }, { muted: true }],
      unmute: [{ muted: false }, { muted: false }],
      archive: [{ archived: true }, { archived: true }],
      unarchive: [{ archived: false }, { archived: false }],
      spam: [{ spam: true }, { spam: true, archived: false }],
      unspam: [{ spam: false }, { spam: false }],
    }[action];
    if (action === "delete") setConversations((cs) => cs.filter((c) => targetOf(c)._id !== target._id));
    else patchConv(target._id, prefs[1]);
    // Đánh dấu chưa đọc / lưu trữ / xoá đoạn đang mở → đóng lại (để khung chat đang mở không tự đánh dấu đã đọc)
    if (isOpen && ["unread", "archive", "spam", "delete"].includes(action)) setSelected(null);
    try {
      if (action === "delete") await api.deleteChat(kind, target._id);
      else await api.setChatPrefs(kind, target._id, prefs[0]);
      onUnreadChange?.();
    } catch (err) {
      setConversations(before);
      window.alert(err.message);
    }
  };

  const openMenu = (e, conv, showCalls = true) => {
    e.stopPropagation();
    setMenu({ anchor: e.currentTarget, conv, showCalls });
  };

  // ---------- Render ----------

  // Mỗi đoạn chat thuộc đúng một mục: Spam > Lưu trữ > Đoạn chat
  const folderOf = (c) => (c.spam ? "spam" : c.archived ? "archived" : "inbox");
  const folderCount = (key) => conversations.filter((c) => folderOf(c) === key).length;
  const folderUnread = (key) => conversations.some((c) => folderOf(c) === key && (c.unread > 0 || c.markedUnread));
  const listItems = query.trim()
    ? results.map((u) => ({ user: u }))
    : conversations.filter((c) => folderOf(c) === folder);
  const selectedConv = selected && conversations.find((c) => targetOf(c)._id === selected._id);
  // Trạng thái trực tuyến của những người đang hiện (nhóm thì không có)
  const presence = usePresence([...listItems.map((i) => !i.group && i.user?._id), !selected?.isGroup && selected?._id]);
  const selectedPresence = selected && !selected.isGroup ? presence[String(selected._id)] : null;

  return (
    <div
      className="rounded-2xl overflow-hidden flex"
      style={{ background: C.card, border: `1px solid ${C.line}`, height: "max(480px, calc(100vh - 130px))" }}
    >
      {/* Danh sách hội thoại — trên mobile ẩn khi đang mở chat */}
      <div
        className={`${selected ? "hidden sm:flex" : "flex"} w-full sm:w-72 lg:w-80 shrink-0 flex-col`}
        style={{ borderRight: `1px solid ${C.line}` }}
      >
        <div className="px-4 pt-3 pb-3 space-y-2" style={{ borderBottom: `1px solid ${C.line}` }}>
          <div className="flex items-center justify-between">
            <span className="text-base font-semibold" style={{ color: C.ink, fontFamily: "'Fraunces', serif" }}>
              {t("Tin nhắn")}
            </span>
            <button
              onClick={() => setCreatingGroup(true)}
              className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-full hover:opacity-80"
              style={{ ...font, background: C.paper, color: C.ink, border: `1px solid ${C.line}` }}
              title={t("Tạo nhóm chat")}
            >
              <UsersRound size={14} /> {t("Tạo nhóm")}
            </button>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
            <Search size={14} style={{ color: C.mute }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Tìm người để nhắn tin...")}
              className="flex-1 bg-transparent outline-none text-sm"
              style={{ ...font, color: C.ink }}
            />
            {searching && <Loader2 size={14} className="animate-spin" color={C.mute} />}
          </div>
          {!query.trim() && (
            <div className="flex gap-1" role="tablist">
              {[
                ["inbox", t("Đoạn chat")],
                ["archived", t("Lưu trữ")],
                ["spam", t("Spam")],
              ].map(([key, label]) => {
                const active = folder === key;
                const n = key === "inbox" ? 0 : folderCount(key);
                return (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFolder(key)}
                    className="relative text-xs font-semibold px-2.5 py-1 rounded-full hover:opacity-80"
                    style={{ ...font, background: active ? C.ink : "transparent", color: active ? C.paper : C.ink2 }}
                  >
                    {label}
                    {n > 0 && <span style={{ opacity: 0.7 }}> {n}</span>}
                    {!active && key === "archived" && folderUnread(key) && (
                      <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full" style={{ background: C.coral }} />
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {!query.trim() && folder === "spam" && (
            <div className="text-[11px] leading-snug" style={{ ...font, color: C.mute }}>
              {t("Đoạn chat trong Spam không báo tin mới và không quay lại danh sách chính khi có tin nhắn.")}
            </div>
          )}
        </div>

        {!query.trim() && folder === "inbox" && <OnlineFriendsStrip onOpen={openChat} />}

        <div className="flex-1 overflow-y-auto">
          {listLoading && !query ? (
            <div className="flex justify-center py-8">
              <Loader2 className="animate-spin" color={C.mute} size={20} />
            </div>
          ) : listItems.length ? (
            listItems.map((item) => {
              const { lastMessage, lastFromMe, lastAt, unread, muted, markedUnread } = item;
              const target = targetOf(item);
              const isActive = selected?._id === target._id;
              const bold = unread > 0 || markedUnread;
              const inList = lastAt !== undefined; // kết quả tìm kiếm chưa có đoạn chat → không có menu
              return (
                <div
                  key={target._id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openChat(target)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                    e.preventDefault();
                    openChat(target);
                  }}
                  onContextMenu={(e) => {
                    if (!inList) return;
                    e.preventDefault();
                    openMenu(e, item);
                  }}
                  className="group/row relative w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer hover:brightness-95 outline-none focus-visible:brightness-95"
                  style={{ background: isActive ? C.highlight : C.card }}
                >
                  {target.isGroup ? (
                    <GroupAvatar members={target.preview || target.members} src={target.avatarUrl} size={42} />
                  ) : (
                    <WithPresence status={presence[String(target._id)]?.status} size={42}>
                      <Avatar label={target.name} size={42} color={target.avatarColor || C.mustard} src={target.avatarUrl} />
                    </WithPresence>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={`text-sm flex items-center gap-1 min-w-0 ${bold ? "font-bold" : "font-semibold"}`} style={{ ...font, color: C.ink }}>
                        <span className="truncate">{target.name}</span>
                        {muted && <BellOff size={12} className="shrink-0" style={{ color: C.mute }} aria-label={t("Đã tắt thông báo")} />}
                      </span>
                      {lastAt && (
                        <span className={`text-[11px] shrink-0 ${inList ? "sm:group-hover/row:invisible" : ""}`} style={{ color: bold && !muted ? C.coral : C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
                          {formatListTime(lastAt)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`text-xs truncate flex-1 ${bold ? "font-semibold" : ""}`} style={{ ...font, color: bold ? C.ink2 : C.mute }}>
                        {lastMessage !== undefined ? `${lastFromMe ? t("Bạn: ") : ""}${translateSystem(lastMessage)}` : `@${target.handle}`}
                      </span>
                      {unread > 0 ? (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold flex items-center justify-center" style={{ background: muted ? C.mute : C.coral, color: "#fff" }}>
                          {unread > 9 ? "9+" : unread}
                        </span>
                      ) : (
                        markedUnread && <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: muted ? C.mute : C.coral }} title={t("Chưa đọc")} />
                      )}
                    </div>
                  </div>
                  {inList && (
                    <button
                      onClick={(e) => openMenu(e, item)}
                      className="absolute right-3 top-2 p-1.5 rounded-full sm:opacity-0 sm:group-hover/row:opacity-100 focus:opacity-100 hover:brightness-95"
                      style={{ background: C.paper, color: C.ink2, border: `1px solid ${C.line}` }}
                      title={t("Tuỳ chọn")}
                      aria-label={t("Tuỳ chọn")}
                    >
                      <MoreHorizontal size={15} />
                    </button>
                  )}
                </div>
              );
            })
          ) : (
            <div className="px-4 py-8 text-center text-sm" style={{ ...font, color: C.mute }}>
              {query.trim()
                ? searching ? t("Đang tìm...") : t("Không tìm thấy người dùng nào.")
                : folder === "archived"
                  ? t("Không có đoạn chat nào được lưu trữ.")
                  : folder === "spam"
                    ? t("Không có đoạn chat nào trong Spam.")
                    : t("Chưa có cuộc trò chuyện nào. Tìm một người ở ô phía trên hoặc bấm Tạo nhóm để bắt đầu.")}
            </div>
          )}
        </div>
      </div>

      {/* Khung chat */}
      <div className={`${selected ? "flex" : "hidden sm:flex"} flex-1 flex-col min-w-0`}>
        {!selected ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <EmptyState
              icon={MessageCircle}
              title={resolveError ? t("Không mở được cuộc trò chuyện") : t("Chọn một cuộc trò chuyện")}
              body={resolveError || t("Chọn một người ở danh sách bên trái hoặc tìm người mới để bắt đầu nhắn tin.")}
            />
          </div>
        ) : (
          <>
            <div className="px-4 py-3 flex items-center gap-3" style={{ borderBottom: `1px solid ${C.line}` }}>
              <button onClick={() => setSelected(null)} className="sm:hidden p-1 -ml-1 hover:opacity-70" style={{ color: C.ink }}>
                <ArrowLeft size={18} />
              </button>
              {selected.isGroup ? (
                <GroupAvatar members={selected.members} src={selected.avatarUrl} size={36} />
              ) : (
                <button type="button" onClick={() => goToPerson(selected)} className="shrink-0 hover:opacity-80" title={t("Xem trang cá nhân")}>
                  <WithPresence status={selectedPresence?.status} size={36}>
                    <Avatar label={selected.name} size={36} color={selected.avatarColor || C.mustard} src={selected.avatarUrl} />
                  </WithPresence>
                </button>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>
                  {selected.isGroup ? selected.name : (
                    <button type="button" onClick={() => goToPerson(selected)} className="hover:underline truncate max-w-full text-left">{selected.name}</button>
                  )}
                </div>
                <div className="text-xs truncate" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
                  {selected.isGroup ? (
                    t("{n} thành viên", { n: selected.memberCount })
                  ) : (
                    <>
                      @{selected.handle}
                      {selectedPresence && (
                        <span style={{ ...font, color: selectedPresence.status === "inactive" ? C.mute : PRESENCE[selectedPresence.status].color }}>
                          {" · "}
                          {lastActiveText(selectedPresence)}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
              <button onClick={() => (selected.isGroup ? startGroupCall(selected, "audio") : startCall(selected, "audio"))} disabled={inCall} className="p-2 rounded-full hover:bg-black/5 disabled:opacity-40" style={{ color: C.ink2 }} title={t("Gọi thoại")}>
                <Phone size={18} />
              </button>
              <button onClick={() => (selected.isGroup ? startGroupCall(selected, "video") : startCall(selected, "video"))} disabled={inCall} className="p-2 rounded-full hover:bg-black/5 disabled:opacity-40" style={{ color: C.ink2 }} title={t("Gọi video")}>
                <Video size={19} />
              </button>
              {selected.isGroup && (
                <button onClick={() => setShowGroupInfo(true)} className="p-2 rounded-full hover:bg-black/5" style={{ color: C.ink2 }} title={t("Thông tin nhóm")}>
                  <Info size={18} />
                </button>
              )}
              {selectedConv && (
                <button onClick={(e) => openMenu(e, selectedConv, false)} className="p-2 rounded-full hover:bg-black/5" style={{ color: C.ink2 }} title={t("Tuỳ chọn")}>
                  <MoreHorizontal size={19} />
                </button>
              )}
            </div>

            {selected.isGroup && groupCall && !inCall && (
              <div className="px-4 py-2 flex items-center gap-3" style={{ background: `${alpha(C.green, "14")}`, borderBottom: `1px solid ${C.line}` }}>
                <span className="relative flex w-2.5 h-2.5 shrink-0">
                  <span className="absolute inline-flex w-full h-full rounded-full animate-ping opacity-60" style={{ background: C.green }} />
                  <span className="relative inline-flex w-2.5 h-2.5 rounded-full" style={{ background: C.green }} />
                </span>
                <span className="flex-1 min-w-0 text-xs truncate" style={{ ...font, color: C.greenDeep }}>
                  <b>{groupCall.type === "video" ? t("Cuộc gọi video nhóm") : t("Cuộc gọi nhóm")}</b> {t("đang diễn ra")} · {t("{n} người", { n: groupCall.participants.length })}:{" "}
                  {groupCall.participants.map((p) => p.user.name).join(", ")}
                </span>
                <button
                  onClick={() => joinGroupCall(groupCall)}
                  className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-90"
                  style={{ ...font, background: C.green, color: "#fff" }}
                >
                  {groupCall.type === "video" ? <Video size={13} /> : <Phone size={13} />} Tham gia
                </button>
              </div>
            )}

            <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto px-4 py-3">
              {chatLoading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="animate-spin" color={C.mute} size={20} />
                </div>
              ) : messages.length ? (
                <>
                  {loadingOlder && (
                    <div className="flex justify-center py-2">
                      <Loader2 className="animate-spin" color={C.mute} size={16} />
                    </div>
                  )}
                  {messages.map((m, i) => {
                    const prev = messages[i - 1];
                    const next = messages[i + 1];
                    const mine = m.senderId === currentUser.id;
                    const newDay = !prev || formatDay(prev.createdAt) !== formatDay(m.createdAt);
                    const sameAsPrev = prev && !prev.system && !newDay && prev.senderId === m.senderId && new Date(m.createdAt) - new Date(prev.createdAt) < GROUP_GAP_MS;
                    const lastInGroup =
                      !next || next.system || next.senderId !== m.senderId || new Date(next.createdAt) - new Date(m.createdAt) >= GROUP_GAP_MS || formatDay(next.createdAt) !== formatDay(m.createdAt);
                    // Trong nhóm: tên người gửi ở tin đầu, ảnh đại diện ở tin cuối mỗi cụm
                    const showSender = selected.isGroup && !mine && !m.system;
                    const sender = m.sender || {};

                    return (
                      <React.Fragment key={m._id}>
                        {newDay && (
                          <div className="text-center text-[11px] my-3" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
                            {formatDay(m.createdAt)}
                          </div>
                        )}
                        {m.system ? (
                          <div className="text-center text-[11.5px] my-2 px-6" style={{ ...font, color: C.mute }}>
                            {translateSystem(m.content)}
                          </div>
                        ) : (
                        <div className={`group/msg flex items-end gap-2 ${mine ? "justify-end" : "justify-start"} ${sameAsPrev ? "mt-0.5" : "mt-3"} ${m.reactions?.length ? "mb-2" : ""}`}>
                          {showSender && (
                            <div className="w-7 shrink-0 mb-5">
                              {lastInGroup && (
                                <button type="button" onClick={() => goToPerson(sender)} className="hover:opacity-80">
                                  <Avatar label={sender.name || "?"} size={28} color={sender.avatarColor || C.mustard} src={sender.avatarUrl} />
                                </button>
                              )}
                            </div>
                          )}
                          <div className={`max-w-[75%] flex flex-col ${mine ? "items-end" : "items-start"}`}>
                            {showSender && !sameAsPrev && (
                              <button type="button" onClick={() => goToPerson(sender)} className="text-[11px] mb-0.5 px-1 hover:underline" style={{ ...font, color: C.mute }}>{sender.name || t("Thành viên cũ")}</button>
                            )}
                            {m.media && (
                              <div className={m.content ? "mb-0.5" : ""} style={{ opacity: m.pending ? 0.6 : 1, outline: m.failed && !m.content ? `1px solid ${C.coral}` : "none", borderRadius: 12 }}>
                                <MediaView media={m.media} maxWidth={300} maxHeight={320} />
                              </div>
                            )}
                            {m.content && (
                              <div
                                className="px-3 py-2 rounded-2xl text-sm whitespace-pre-wrap break-words"
                                style={{
                                  ...font,
                                  ...(mine ? { background: C.ink, color: C.paper } : { background: C.paper, color: C.ink2 }),
                                  opacity: m.pending ? 0.6 : 1,
                                  outline: m.failed ? `1px solid ${C.coral}` : "none",
                                }}
                              >
                                <RichText text={m.content} hashtags={false} />
                              </div>
                            )}
                            {/* Cảm xúc nằm đè mép dưới bong bóng (kiểu Messenger) */}
                            <ReactionSummary
                              reactions={m.reactions}
                              userId={currentUser.id}
                              names={names}
                              onPick={(e) => react(m, e)}
                              className={`-mt-2 relative z-[1] px-2 ${mine ? "justify-end" : ""}`}
                            />
                            {m.failed ? (
                              <button onClick={() => retry(m)} className="flex items-center gap-1 text-[11px] mt-0.5 hover:opacity-70" style={{ ...font, color: C.coral }}>
                                <RotateCw size={11} /> {t("Gửi lỗi · Thử lại")}
                              </button>
                            ) : (
                              lastInGroup && (
                                <span className="text-[10.5px] mt-0.5 px-1" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
                                  {m.pending ? t("Đang gửi...") : formatTime(m.createdAt)}
                                </span>
                              )
                            )}
                          </div>
                          {/* Nút thả cảm xúc: hiện khi rê chuột vào tin, nằm phía trong (giữa tin và lề) */}
                          {!m.pending && !m.failed && (
                            <div className={`self-center sm:opacity-0 sm:group-hover/msg:opacity-100 focus-within:opacity-100 ${mine ? "order-first" : ""}`}>
                              <ReactionButton current={myReaction(m.reactions, currentUser.id)} onPick={(e) => react(m, e)} align={mine ? "right" : "left"} size={16} custom />
                            </div>
                          )}
                        </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </>
              ) : (
                <div className="text-center text-xs mt-6" style={{ ...font, color: C.mute }}>
                  {selected.isGroup ? t("Hãy gửi tin nhắn đầu tiên cho cả nhóm!") : t("Hãy gửi lời chào đầu tiên tới {name}!", { name: selected.name })}
                </div>
              )}
            </div>

            {selectedPresence?.status === "busy" && (
              <div className="px-4 py-1.5 text-xs flex items-center gap-2" style={{ ...font, color: C.ink2, background: alpha(C.coral, "12"), borderTop: `1px solid ${C.line}` }}>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: PRESENCE.busy.color }} />
                {t("{name} đang bận, có thể sẽ trả lời chậm.", { name: selected.name })}
              </div>
            )}
            {(attachment.media || sendError) && (
              <div className="px-4 pt-3 flex items-end gap-3" style={{ borderTop: `1px solid ${C.line}` }}>
                <MediaPreview media={attachment.media} onRemove={attachment.clear} />
                {sendError && <span className="text-xs pb-1" style={{ ...font, color: C.coral }}>{sendError}</span>}
              </div>
            )}
            <div className="px-3 py-3 flex items-end gap-1.5" style={{ borderTop: attachment.media || sendError ? "none" : `1px solid ${C.line}` }}>
              <div className="pb-0.5">
                <MediaTools attachment={attachment} onEmoji={(emoji) => insertAtCursor(inputRef.current, emoji, draft, setDraft)} />
              </div>
              <textarea
                ref={inputRef}
                value={draft}
                rows={1}
                maxLength={2000}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={attachment.onPaste}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder={t("Nhập tin nhắn...")}
                title={t("Enter để gửi · Shift+Enter để xuống dòng · Ctrl+V để dán ảnh")}
                className="flex-1 min-w-0 px-4 py-2 rounded-2xl text-sm outline-none resize-none"
                style={{ ...font, background: C.paper, color: C.ink }}
              />
              <button
                onClick={send}
                disabled={!canSend}
                className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center disabled:opacity-40"
                style={{ background: C.ink, color: C.paper }}
              >
                <Send size={16} />
              </button>
            </div>
          </>
        )}
      </div>
      {menu && (
        <ChatMenu
          anchor={menu.anchor}
          conv={conversations.find((c) => targetOf(c)._id === targetOf(menu.conv)._id) || menu.conv}
          showCalls={menu.showCalls}
          inCall={inCall}
          onClose={() => setMenu(null)}
          onAction={(action) => chatAction(menu.conv, action)}
        />
      )}
      {creatingGroup && <CreateGroupModal onClose={() => setCreatingGroup(false)} onCreated={onGroupCreated} />}
      {showGroupInfo && selected?.isGroup && (
        <GroupInfoModal
          groupId={selected._id}
          currentUserId={currentUser.id}
          onClose={() => setShowGroupInfo(false)}
          onChanged={onGroupChanged}
          onLeft={onGroupLeft}
        />
      )}
    </div>
  );
}
