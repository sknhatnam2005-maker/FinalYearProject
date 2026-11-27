import React, { useState, useEffect, useRef } from "react";
import {
  Languages,
  Home,
  Compass,
  MessageCircle,
  Bell,
  Search,
  BookOpen,
  Loader2,
  Library as LibraryIcon,
  Radio,
  Timer,
  ListChecks,
  NotebookPen,
  Layers,
  ShieldAlert,
  Sun,
  Moon,
} from "lucide-react";
import LibraryPage from "./components/LibraryPage";
import LivePage from "./components/LivePage";

import { C, FONTS, alpha } from "./constants";
import { subjectColor, notifications as fallbackNotifications } from "./data";
import { loadRecentSubjects } from "./components/SubjectPicker";
import { api, clearToken, timeAgo, fileUrl } from "./api";
import { loadTheme, applyTheme, isDarkNow } from "./theme";

import Avatar from "./components/Avatar";
import NavItem from "./components/NavItem";
import Composer from "./components/Composer";
import PostCard from "./components/PostCard";
import SectionLabel from "./components/SectionLabel";
import RightSidebar from "./components/RightSidebar";
import EmptyState from "./components/EmptyState";
import TopicPage from "./components/TopicPage";
import NotificationPanel from "./components/NotificationPanel";
import ProfileMenu from "./components/ProfileMenu";
import LoginPage from "./components/LoginPage";
import { CallProvider } from "./components/CallManager";
import { SavedProvider } from "./components/Saved";
import NotebookPage from "./components/NotebookPage";
import SearchPage from "./components/SearchPage";
import FocusPage from "./components/FocusPage";
import SettingsPage from "./components/SettingsPage";
import DecksPage from "./components/DecksPage";
import ModerationPage from "./components/ModerationPage";
import { TopExpertLine } from "./components/Reputation";
import { FocusProvider, FocusMini } from "./components/Focus";
import { PresenceProvider, MyPresence } from "./components/Presence";
import { HashtagProvider } from "./components/Hashtag";
import QuizPage, { QuizLinkProvider } from "./components/QuizPage";
import PersonProfile from "./components/PersonProfile";
import MyProfile from "./components/MyProfile";
import MessagesPage from "./components/MessagesPage";
import UserSearch from "./components/UserSearch";
import CompleteProfileModal from "./components/CompleteProfileModal";
import { translate, useLang } from "./i18n";
import { OPEN_PERSON_EVENT } from "./nav";
import { AssistantProvider, AssistantWidget, AssistantHeaderButton, postContext } from "./components/Assistant";

const MODERATION_NOTIFS = ["content_removed", "content_restored", "report_resolved"];

export default function GocHoc() {
  const { lang, setLang, t } = useLang();
  const [currentUser, setCurrentUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [posts, setPosts] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postsError, setPostsError] = useState("");

  const [view, setView] = useState("feed");
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [feedFilter, setFeedFilter] = useState("all");
  const [activeTopic, setActiveTopic] = useState(null);
  const [activePerson, setActivePerson] = useState(null);
  const [chatWithPerson, setChatWithPerson] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifs, setNotifs] = useState(fallbackNotifications);

  // Chế độ sáng/tối: "light" | "dark" | "system". Theo hệ thống thì nghe thêm lúc hệ điều hành đổi để cập nhật biểu tượng
  const [theme, setTheme] = useState(loadTheme);
  const [, setSystemTick] = useState(0);
  const changeTheme = (next) => {
    applyTheme(next);
    setTheme(next);
  };
  useEffect(() => {
    if (theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemTick((n) => n + 1);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);
  const dark = isDarkNow(theme);
  // Bài viết mở từ link chia sẻ (?post=<id>)
  const [sharedPostId, setSharedPostId] = useState(() => new URLSearchParams(window.location.search).get("post"));
  const [sharedPost, setSharedPost] = useState(null);
  const [sharedPostError, setSharedPostError] = useState("");
  // Mở từ thông báo: cuộn tới bình luận liên quan + đổi tiêu đề khung
  const [sharedCommentId, setSharedCommentId] = useState(null);
  const [sharedFrom, setSharedFrom] = useState("share");

  useEffect(() => {
    if (!currentUser || !sharedPostId) return;
    setSharedPost(null);
    setSharedPostError("");
    api
      .getPost(sharedPostId)
      .then(setSharedPost)
      .catch((err) => setSharedPostError(err.message));
  }, [currentUser, sharedPostId]);

  const closeSharedPost = () => {
    setSharedPostId(null);
    setSharedCommentId(null);
    setSharedFrom("share");
    window.history.replaceState(null, "", window.location.pathname);
  };

  // Các buổi đang phát trực tiếp (cho banner bảng tin + badge menu), cập nhật mỗi 20 giây
  const [liveStreams, setLiveStreams] = useState([]);
  const [openLiveId, setOpenLiveId] = useState(null);
  useEffect(() => {
    if (!currentUser) return;
    const load = () => api.getLiveStreams().then(setLiveStreams).catch(() => {});
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 20_000);
    return () => clearInterval(t);
  }, [currentUser]);

  const openLive = (id) => {
    setOpenLiveId(id);
    setView("live");
  };

  // Mở một bài viết ở đầu trang (dùng lại khung "bài viết được chia sẻ"), vd. từ Thư viện
  const openPost = (postId, { commentId = null, from = "share" } = {}) => {
    setSharedPostId(postId);
    setSharedCommentId(commentId);
    setSharedFrom(from);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Bấm một thông báo → mở đúng thứ nó nói tới
  const openNotification = (n) => {
    setNotifOpen(false);
    if (n.postId && n.type !== "live") return openPost(n.postId, { commentId: n.commentId, from: "notification" });
    if (sharedPostId) closeSharedPost();
    if (n.type === "srs_due") return openReview();
    if (n.type === "live" && n.liveId) openLive(n.liveId);
    else if (n.actorUser) openPerson(n.actorUser);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    api
      .me()
      .then((user) => setCurrentUser({ ...user, id: user.id || user._id }))
      .catch(() => setCurrentUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    loadPosts();
    loadNotifications();
  }, [currentUser]);

  async function loadNotifications() {
    try {
      const data = await api.getNotifications();
      setNotifs(
        data.map((n) => ({
          id: n._id,
          type: n.type,
          // Thông báo kiểm duyệt do hệ thống gửi, không có người gửi
          // srs_due: nhắc ôn tập của hệ thống, câu đã đủ nghĩa nên không có tên người gửi
          actor: n.actorId?.name || (MODERATION_NOTIFS.includes(n.type) ? t("Ban kiểm duyệt") : n.type === "srs_due" ? "" : t("Ai đó")),
          text: n.text,
          time: timeAgo(n.createdAt),
          read: n.isRead,
          liveId: n.liveId,
          postId: n.postId,
          commentId: n.commentId,
          actorUser: n.actorId || null,
        }))
      );
    } catch {
      setNotifs(fallbackNotifications);
    }
  }

  async function loadPosts(subject) {
    setLoadingPosts(true);
    setPostsError("");
    try {
      const data = await api.getPosts(subject);
      setPosts(data);
    } catch (err) {
      setPostsError(err.message);
    } finally {
      setLoadingPosts(false);
    }
  }

  const openTopic = (subjectName) => {
    setActiveTopic(subjectName);
    setView("topic");
  };

  // Trang kết quả tìm kiếm; "#abc" → trang hashtag
  const openSearch = (q) => {
    setSearchQuery(q.trim());
    setView("search");
    window.scrollTo({ top: 0 });
  };
  const openTag = (tag) => {
    setQuery(`#${tag}`);
    openSearch(`#${tag}`);
  };

  const openPerson = (person) => {
    if (!person) return;
    const id = person._id || person.id;
    if (sharedPostId) closeSharedPost();
    window.scrollTo({ top: 0 });
    // Bấm vào chính mình → trang hồ sơ của mình
    if (id && currentUser && String(id) === String(currentUser.id || currentUser._id)) {
      setView("profile");
      return;
    }
    setActivePerson(person);
    setView("person");
  };
  const openPersonRef = useRef(openPerson);
  openPersonRef.current = openPerson;
  useEffect(() => {
    const onOpen = (e) => openPersonRef.current(e.detail);
    window.addEventListener(OPEN_PERSON_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_PERSON_EVENT, onOpen);
  }, []);

  const goHome = () => {
    if (sharedPostId) closeSharedPost();
    openNav("feed");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openMessages = (person) => {
    setChatWithPerson(person);
    setView("messages");
  };

  const [unreadMessages, setUnreadMessages] = useState(0);

  // Thẻ ôn tập đến hạn (lặp lại ngắt quãng): badge menu + banner bảng tin, cập nhật mỗi 5 phút và khi quay lại tab
  const [srs, setSrs] = useState(null);
  const [decksIntent, setDecksIntent] = useState(null);
  const refreshSrs = () => api.srsSummary().then(setSrs).catch(() => {});
  useEffect(() => {
    if (!currentUser) return;
    refreshSrs();
    const id = setInterval(() => document.visibilityState === "visible" && refreshSrs(), 5 * 60_000);
    const onVisible = () => document.visibilityState === "visible" && refreshSrs();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [currentUser]);
  const srsDue = srs?.due || 0;

  // Quiz nhanh: mở một quiz / soạn quiz cho tài liệu từ bất kỳ bài viết nào
  const [quizIntent, setQuizIntent] = useState(null);
  // Bấm mục menu: Quiz nhanh luôn quay về danh sách (kể cả khi đang ở giữa một quiz)
  const openNav = (key) => {
    if (key === "quiz") setQuizIntent({ kind: "list", nonce: Date.now() });
    setView(key);
  };

  // Đang mở bài viết ở đầu trang (link chia sẻ / thông báo) thì đóng lại để quiz hiện ngay trên cùng
  const openQuiz = (quizId) => {
    if (sharedPostId) closeSharedPost();
    setQuizIntent({ kind: "open", quizId, nonce: Date.now() });
    setView("quiz");
    window.scrollTo({ top: 0 });
  };
  const createQuizFor = (doc) => {
    if (sharedPostId) closeSharedPost();
    setQuizIntent({ kind: "create", doc, nonce: Date.now() });
    setView("quiz");
    window.scrollTo({ top: 0 });
  };
  const openReview = () => {
    setDecksIntent({ kind: "review", nonce: Date.now() });
    setView("decks");
    window.scrollTo({ top: 0 });
  };

  // Số nội dung bị báo cáo đang chờ xử lý (chỉ kiểm duyệt viên), cập nhật mỗi phút
  const [pendingReports, setPendingReports] = useState(0);
  const refreshPendingReports = () =>
    api
      .getModerationCount()
      .then(({ count }) => setPendingReports(count))
      .catch(() => {});
  useEffect(() => {
    if (!currentUser?.isModerator) return;
    refreshPendingReports();
    const id = setInterval(() => document.visibilityState === "visible" && refreshPendingReports(), 60_000);
    return () => clearInterval(id);
  }, [currentUser?.isModerator]);

  const refreshUnreadMessages = () =>
    api
      .getUnreadMessageCount()
      .then(({ count }) => setUnreadMessages(count))
      .catch(() => {});

  useEffect(() => {
    if (!currentUser) return;
    refreshUnreadMessages();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refreshUnreadMessages();
    }, 15000);
    return () => clearInterval(id);
  }, [currentUser]);

  const toggleLike = async (postId) => {
    const flip = (p) =>
      p._id === postId ? { ...p, liked: !p.liked, likeCount: p.liked ? p.likeCount - 1 : p.likeCount + 1 } : p;
    setPosts((ps) => ps.map(flip));
    setSharedPost((sp) => sp && flip(sp));
    try {
      await api.toggleLike(postId);
    } catch (err) {
      loadPosts();
    }
  };

  const addPost = async (draft) => {
    const newPost = await api.createPost({ ...draft, tags: [] });
    const authorId = { ...currentUser, _id: currentUser.id || currentUser._id };
    setPosts((ps) => [{ ...newPost, authorId, liked: false }, ...ps]);
  };

  const updatePost = async (postId, content) => {
    await api.updatePost(postId, { content });
    setPosts((ps) => ps.map((p) => (p._id === postId ? { ...p, content } : p)));
  };

  const deletePost = async (postId) => {
    await api.deletePost(postId);
    setPosts((ps) => ps.filter((p) => p._id !== postId));
  };

  const openNotifications = () => {
    if (!notifOpen) loadNotifications();
    setNotifOpen((v) => !v);
    setProfileMenuOpen(false);
  };

  const markNotificationRead = (id) => {
    setNotifs((ns) => ns.map((n) => (n.id === id ? { ...n, read: true } : n)));
    api.markNotificationRead(id).catch(() => {});
  };

  const markAllNotificationsRead = () => {
    setNotifs((ns) => ns.map((n) => ({ ...n, read: true })));
    api.markAllNotificationsRead().catch(() => {});
  };

  const unreadCount = notifs.filter((n) => !n.read).length;

  const isMine = (p) => (p.authorId?._id || p.authorId) === currentUser?.id;
  const myPosts = posts.filter(isMine);

  // Các môn hợp với vai trò (BE đã lọc), xếp theo số bài — dùng cho trang Khám phá và cột trái.
  // Tải lại khi đổi vai trò/môn dạy hoặc số bài thay đổi.
  const [allowedSubjects, setAllowedSubjects] = useState([]);
  useEffect(() => {
    if (!currentUser?.role) return;
    api.getSubjects("", 50).then(setAllowedSubjects).catch(() => {});
  }, [currentUser?.role, currentUser?.teachingSubjects?.join("|"), posts.length]);
  const popularSubjects = allowedSubjects.slice(0, 12);

  // Người giỏi nhất từng môn cho trang Khám phá (theo điểm uy tín)
  const [topExperts, setTopExperts] = useState({});
  const popularKey = popularSubjects.map((s) => s.label).join("|");
  useEffect(() => {
    if (view !== "explore" || !popularKey) return;
    api.getTopBySubject(popularKey.split("|")).then(setTopExperts).catch(() => {});
  }, [view, popularKey]);

  // "Môn học của bạn": giảng viên = môn mình dạy; học sinh/sinh viên = môn chọn gần đây + môn đã đăng,
  // thiếu thì bù bằng môn phổ biến. Chỉ giữ môn hợp vai trò hiện tại.
  const allowedLabels = new Set(allowedSubjects.map((s) => s.label));
  const mySubjects =
    currentUser?.role === "giang_vien"
      ? currentUser.teachingSubjects
      : [
          ...new Set([
            ...loadRecentSubjects(),
            ...myPosts.map((p) => p.subject),
            ...popularSubjects.map((s) => s.label),
          ]),
        ]
          .filter((label) => allowedLabels.has(label))
          .slice(0, 6);

  // Cập nhật luôn tên/màu tác giả trên các bài đã tải để không phải tải lại bảng tin
  const handleProfileUpdated = (user) => {
    setCurrentUser(user);
    setPosts((ps) =>
      ps.map((p) =>
        isMine(p)
          ? { ...p, authorId: { ...p.authorId, name: user.name, handle: user.handle, avatarColor: user.avatarColor, avatarUrl: user.avatarUrl } }
          : p
      )
    );
  };

  const handleLogout = () => {
    clearToken();
    setCurrentUser(null);
    setPosts([]);
    setProfileMenuOpen(false);
  };

  // Đồng bộ giữa các tab: đăng xuất ở tab khác → tab này cũng về trang đăng nhập;
  // đăng nhập tài khoản khác ở tab khác → tải lại để không gửi request bằng phiên cũ ("Thiếu token xác thực")
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== "gochoc_token" && e.key !== null) return;
      if (!e.newValue) {
        setCurrentUser(null);
        setPosts([]);
        setProfileMenuOpen(false);
      } else if (e.newValue !== e.oldValue) {
        window.location.reload();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const nav = [
    { key: "feed", label: translate("Bảng tin"), icon: Home },
    { key: "explore", label: translate("Khám phá"), icon: Compass },
    { key: "live", label: translate("Trực tiếp"), icon: Radio, badge: liveStreams.length || 0 },
    { key: "library", label: translate("Thư viện"), icon: LibraryIcon },
    { key: "messages", label: translate("Tin nhắn"), icon: MessageCircle, badge: unreadMessages > 9 ? "9+" : unreadMessages },
    { key: "saved", label: translate("Sổ tay"), icon: NotebookPen },
    { key: "decks", label: translate("Thẻ ôn tập"), icon: Layers, badge: srsDue > 99 ? "99+" : srsDue },
    { key: "quiz", label: "Quiz nhanh", icon: ListChecks },
    { key: "focus", label: translate("Hẹn giờ"), icon: Timer },
    ...(currentUser?.isModerator
      ? [{ key: "moderation", label: translate("Kiểm duyệt"), icon: ShieldAlert, badge: pendingReports > 9 ? "9+" : pendingReports }]
      : []),
  ];

  const FEED_FILTERS = [
    { key: "all", label: translate("Tất cả"), match: () => true },
    { key: "questions", label: translate("Câu hỏi"), match: (p) => p.type === "question" },
  ];
  const activeFilter = FEED_FILTERS.find((f) => f.key === feedFilter);
  const filteredPosts = posts.filter(activeFilter.match);

  const setAccepted = (postId, acceptedCommentId) =>
    setPosts((ps) => ps.map((p) => (p._id === postId ? { ...p, acceptedCommentId } : p)));

  // Trợ lý AI: ngữ cảnh trang đang mở (để trả lời đúng bài / môn / tài liệu đang xem)
  // và điều hướng khi bấm liên kết gochoc:// trong câu trả lời (xem components/AssistantMarkdown.jsx)
  const assistantContext = {
    view,
    subject: view === "topic" ? activeTopic : undefined,
    post: sharedPostId && sharedPost ? postContext(sharedPost) : undefined,
    search: view === "search" ? searchQuery : undefined,
    person: view === "person" && activePerson ? { name: activePerson.name, handle: activePerson.handle } : undefined,
    mySubjects,
  };
  const navigateFromAssistant = async (target) => {
    const { kind, id, value } = target || {};
    if (kind === "post") return openPost(id);
    if (kind === "subject") return openTopic(value);
    if (kind === "quiz") return openQuiz(id);
    if (kind === "review") return openReview();
    if (kind === "search") return openSearch(value);
    if (kind === "tag") return openTag(value);
    if (kind === "file") return window.open(fileUrl(id), "_blank", "noopener");
    if (kind === "deck") {
      if (sharedPostId) closeSharedPost();
      setDecksIntent({ kind: "open", deckId: id, nonce: Date.now() });
      setView("decks");
      window.scrollTo({ top: 0 });
      return;
    }
    if (kind === "view") {
      if (!nav.some((n) => n.key === value) && value !== "settings" && value !== "profile") return;
      if (sharedPostId) closeSharedPost();
      openNav(value);
      window.scrollTo({ top: 0 });
      return;
    }
    if (kind === "user") {
      try {
        openPerson(await api.getProfile(id));
      } catch {
        // người dùng không tồn tại
      }
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: C.paper }}>
        <Loader2 className="animate-spin" color={C.ink} size={28} />
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onAuthed={(user) => setCurrentUser(user)} />;
  }

  return (
    <CallProvider currentUserId={currentUser.id}>
    <SavedProvider currentUserId={currentUser.id}>
    <HashtagProvider openTag={openTag}>
    <QuizLinkProvider openQuiz={openQuiz} createQuizFor={createQuizFor}>
    <FocusProvider currentUserId={currentUser.id}>
    <PresenceProvider currentUserId={currentUser.id}>
    <AssistantProvider currentUser={currentUser} pageContext={assistantContext} onNavigate={navigateFromAssistant}>
    <div style={{ background: C.paper, minHeight: "100vh" }}>
      <style>{FONTS}</style>
      {(!currentUser.role || !currentUser.birthDate || !currentUser.gender) && (
        <CompleteProfileModal user={currentUser} onDone={setCurrentUser} onLogout={handleLogout} />
      )}

      <div
        className="sticky top-0 z-20 flex items-center gap-4 px-5 py-3"
        style={{ background: C.paper, borderBottom: `1px solid ${C.line}` }}
      >
        <button type="button" onClick={goHome} title={translate("Trang chủ")} className="flex items-center gap-2 shrink-0 hover:opacity-80">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: C.ink }}>
            <BookOpen size={17} color={C.paper} />
          </div>
          <span
            style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}
            className="text-xl hidden sm:block"
          >
            {translate("Góc Học")}
          </span>
        </button>

        <UserSearch
          query={query}
          onQueryChange={setQuery}
          onOpenPerson={openPerson}
          onSubmit={openSearch}
        />

        <div className="flex items-center gap-1 ml-auto">
          <AssistantHeaderButton />
          {/* Đổi nhanh Tiếng Việt / English */}
          <button
            onClick={() => setLang(lang === "vi" ? "en" : "vi")}
            className="flex items-center gap-1 px-2 py-1.5 rounded-full hover:opacity-70"
            style={{ color: C.ink }}
            title={lang === "vi" ? "Switch to English" : translate("Chuyển sang Tiếng Việt")}
          >
            <Languages size={18} />
            <span className="text-[11px] font-bold" style={{ fontFamily: "'IBM Plex Mono', monospace" }}>{lang === "vi" ? "VI" : "EN"}</span>
          </button>
          <button
            onClick={() => changeTheme(dark ? "light" : "dark")}
            className="p-2 rounded-full hover:opacity-70"
            style={{ color: C.ink }}
            title={dark ? t("Chuyển sang giao diện sáng") : t("Chuyển sang giao diện tối")}
          >
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <div className="relative">
            <button
              onClick={openNotifications}
              className="p-2 rounded-full hover:opacity-70 relative"
              style={{ color: C.ink }}
            >
              <Bell size={19} />
              {unreadCount > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold flex items-center justify-center"
                  style={{ background: C.coral, color: "#fff", fontFamily: "'Inter', sans-serif" }}
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <NotificationPanel
                notifications={notifs}
                onClose={() => setNotifOpen(false)}
                onMarkRead={markNotificationRead}
                onMarkAllRead={markAllNotificationsRead}
                onOpen={openNotification}
              />
            )}
          </div>

          <div className="relative">
            <button onClick={() => { setProfileMenuOpen((v) => !v); setNotifOpen(false); }}>
              <MyPresence size={34} dotSize={11} ring={C.paper}>
                <Avatar label={currentUser.name} size={34} color={C.ink} src={currentUser.avatarUrl} />
              </MyPresence>
            </button>
            {profileMenuOpen && (
              <ProfileMenu
                onClose={() => setProfileMenuOpen(false)}
                onViewProfile={() => {
                  setView("profile");
                  setProfileMenuOpen(false);
                }}
                onOpenSettings={() => {
                  setView("settings");
                  setProfileMenuOpen(false);
                  window.scrollTo({ top: 0 });
                }}
                onLogout={handleLogout}
                theme={theme}
                onThemeChange={changeTheme}
              />
            )}
          </div>
        </div>
      </div>

      {/* Cột gợi ý kết bạn chỉ hiện ở Bảng tin; trang live rộng hơn để màn hình phát to */}
      <div className={`${view === "live" ? "max-w-7xl" : "max-w-6xl"} mx-auto grid grid-cols-1 md:grid-cols-[220px_1fr] ${view === "feed" ? "lg:grid-cols-[220px_1fr_280px]" : ""} gap-6 px-5 py-6`}>
        <aside className="hidden md:block">
          <nav className="space-y-1 sticky top-20">
            {nav.map((n) => (
              <NavItem
                key={n.key}
                icon={n.icon}
                label={t(n.label)}
                badge={n.badge}
                active={view === n.key}
                onClick={() => openNav(n.key)}
              />
            ))}

            <div className="pt-4 mt-4" style={{ borderTop: `1px dashed ${C.line}` }}>
              <SectionLabel>{currentUser.role === "giang_vien" ? t("Môn bạn dạy") : t("Môn học của bạn")}</SectionLabel>
              <div className="flex flex-col gap-1.5">
                {mySubjects.map((name) => (
                  <button
                    key={name}
                    onClick={() => openTopic(name)}
                    className="flex items-center gap-2 px-1 hover:opacity-70 min-w-0"
                    title={name}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: subjectColor(name) }} />
                    <span className="text-[13.5px] truncate" style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}>
                      {name}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </nav>
        </aside>

        <main className="min-w-0">
          {sharedPostId && (
            <div className="mb-6">
              <div className="flex items-center justify-between mb-2">
                <SectionLabel>{sharedFrom === "notification" ? t("Từ thông báo") : t("Bài viết được chia sẻ")}</SectionLabel>
                <button
                  onClick={closeSharedPost}
                  className="text-xs font-medium hover:opacity-70"
                  style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}
                >
                  {t("Đóng")} ✕
                </button>
              </div>
              {sharedPostError ? (
                <EmptyState icon={Search} title={t("Không mở được bài viết")} body={sharedPostError} />
              ) : sharedPost ? (
                <PostCard
                  post={sharedPost}
                  currentUser={currentUser}
                  onToggleLike={toggleLike}
                  onOpenTopic={openTopic}
                  onUpdatePost={updatePost}
                  onDeletePost={async (id) => {
                    await deletePost(id);
                    closeSharedPost();
                  }}
                  onOpenAuthor={openPerson}
                  defaultShowComments
                  highlightCommentId={sharedCommentId}
                />
              ) : (
                <div className="flex justify-center py-6">
                  <Loader2 className="animate-spin" color={C.mute} size={20} />
                </div>
              )}
            </div>
          )}

          {view === "feed" && (
            <>
              {srsDue > 0 && (
                <button
                  onClick={openReview}
                  className="w-full mb-4 flex items-center gap-3 px-4 py-3 rounded-2xl text-left hover:opacity-90"
                  style={{ background: alpha(C.green, "12"), border: `1px solid ${alpha(C.green, "55")}` }}
                >
                  <Layers size={18} color={C.green} className="shrink-0" />
                  <span className="flex-1 min-w-0 text-sm" style={{ color: C.ink, fontFamily: "'Inter', sans-serif" }}>
                    <b>{t("{n} thẻ", { n: srsDue })}</b> {t("sắp quên cần ôn hôm nay")}
                    {srs.newToday > 0 && <span style={{ color: C.mute }}> · {t("{n} thẻ mới", { n: srs.newToday })}</span>}
                  </span>
                  <span className="text-xs font-semibold shrink-0" style={{ color: C.green, fontFamily: "'Inter', sans-serif" }}>{t("Ôn ngay")} →</span>
                </button>
              )}
              {liveStreams.length > 0 && (
                <button
                  onClick={() => openLive(liveStreams[0]._id)}
                  className="w-full mb-4 flex items-center gap-3 px-4 py-3 rounded-2xl text-left hover:opacity-90"
                  style={{ background: `${alpha(C.coral, "12")}`, border: `1px solid ${alpha(C.coral, "55")}` }}
                >
                  <span className="flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0" style={{ background: C.coral, color: "#fff", fontFamily: "'Inter', sans-serif" }}>
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> LIVE
                  </span>
                  <span className="flex-1 min-w-0 text-sm truncate" style={{ color: C.ink, fontFamily: "'Inter', sans-serif" }}>
                    <b>{liveStreams[0].host?.name}</b> {t("đang phát:")} {liveStreams[0].title}
                    {liveStreams.length > 1 && <span style={{ color: C.mute }}> · {t("và {n} buổi khác", { n: liveStreams.length - 1 })}</span>}
                  </span>
                  <span className="text-xs font-semibold shrink-0" style={{ color: C.coral, fontFamily: "'Inter', sans-serif" }}>{t("Xem")} →</span>
                </button>
              )}
              <Composer onPost={addPost} user={currentUser} onOpenPost={openPost} />
              <div className="flex gap-1.5 mb-4 overflow-x-auto">
                {FEED_FILTERS.map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setFeedFilter(f.key)}
                    className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full"
                    style={{
                      fontFamily: "'Inter', sans-serif",
                      background: feedFilter === f.key ? C.ink : C.card,
                      color: feedFilter === f.key ? C.paper : C.ink2,
                      border: `1px solid ${feedFilter === f.key ? C.ink : C.line}`,
                    }}
                  >
                    {t(f.label)}
                  </button>
                ))}
              </div>
              {loadingPosts ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="animate-spin" color={C.mute} size={22} />
                </div>
              ) : postsError ? (
                <EmptyState icon={Search} title={t("Không tải được bài viết")} body={postsError} />
              ) : filteredPosts.length ? (
                filteredPosts.map((p) => (
                  <PostCard
                    key={p._id}
                    post={p}
                    currentUser={currentUser}
                    onToggleLike={toggleLike}
                    onOpenTopic={openTopic}
                    onUpdatePost={updatePost}
                    onDeletePost={deletePost}
                    onOpenAuthor={openPerson}
                    onAcceptedChange={setAccepted}
                  />
                ))
              ) : feedFilter === "all" ? (
                <EmptyState icon={Search} title={t("Chưa có bài viết nào")} body={t("Hãy là người đầu tiên đăng bài trong cộng đồng.")} />
              ) : (
                <EmptyState
                  icon={Search}
                  title={t("Chưa có câu hỏi nào")}
                  body={t("Bấm \"Đặt câu hỏi\" ở ô phía trên để hỏi cộng đồng.")}
                />
              )}
            </>
          )}

          {view === "topic" && (
            <TopicPage
              subjectName={activeTopic}
              posts={posts}
              currentUser={currentUser}
              onBack={() => setView("explore")}
              onToggleLike={toggleLike}
              onOpenTopic={openTopic}
              onUpdatePost={updatePost}
              onDeletePost={deletePost}
              onOpenPerson={openPerson}
            />
          )}

          {view === "person" && activePerson && (
            <PersonProfile
              person={activePerson}
              currentUser={currentUser}
              onBack={() => setView("feed")}
              onMessage={openMessages}
              postProps={{ onToggleLike: toggleLike, onOpenTopic: openTopic, onUpdatePost: updatePost, onDeletePost: deletePost, onOpenAuthor: openPerson }}
            />
          )}

          {view === "explore" && (
            <div className="space-y-4">
              <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
                <div style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }} className="text-xl mb-1">
                  {t("Khám phá cộng đồng học tập")}
                </div>
                <p className="text-sm" style={{ color: C.mute, fontFamily: "'Inter', sans-serif" }}>
                  {t("Duyệt bài viết theo môn học đang được quan tâm nhiều nhất tuần này. Mỗi môn hiện người có điểm uy tín cao nhất để bạn biết nên hỏi ai.")}
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {popularSubjects.map((s) => (
                  <button
                    key={s._id}
                    onClick={() => openTopic(s.label)}
                    className="text-left rounded-2xl p-4 flex flex-col gap-2 transition-transform hover:-translate-y-0.5 min-w-0"
                    style={{ background: C.card, border: `1px solid ${C.line}` }}
                  >
                    <span className="w-3 h-3 rounded-full" style={{ background: subjectColor(s.label) }} />
                    <span className="leading-snug" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 600 }}>{s.name}</span>
                    <span className="mt-auto flex flex-col gap-1.5">
                      <span className="text-xs" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
                        {t("{n} bài viết", { n: s.postCount })}
                      </span>
                      <TopExpertLine top={topExperts[s.label]} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {view === "library" && <LibraryPage onOpenPost={openPost} />}

          {/* Luôn giữ trang live: sang mục khác thì buổi live vẫn chạy, thu nhỏ thành cửa sổ nổi ở góc */}
          <LivePage
            currentUser={currentUser}
            openStreamId={openLiveId}
            onOpened={() => setOpenLiveId(null)}
            minimized={view !== "live"}
            onExpand={() => setView("live")}
          />

          {view === "messages" && (
            <MessagesPage
              currentUser={currentUser}
              initialPerson={chatWithPerson}
              onUnreadChange={refreshUnreadMessages}
            />
          )}

          {view === "search" && searchQuery && (
            <SearchPage
              query={searchQuery}
              currentUser={currentUser}
              onSearch={(q) => {
                setQuery(q);
                openSearch(q);
              }}
              onOpenTopic={openTopic}
              onOpenAuthor={openPerson}
              onDeletePost={deletePost}
              onPostUpdated={(postId, changes) => setPosts((ps) => ps.map((p) => (p._id === postId ? { ...p, ...changes } : p)))}
            />
          )}

          {view === "saved" && (
            <NotebookPage
              currentUser={currentUser}
              onOpenTopic={openTopic}
              onOpenAuthor={openPerson}
              onDeletePost={deletePost}
              onPostUpdated={(postId, changes) => setPosts((ps) => ps.map((p) => (p._id === postId ? { ...p, ...changes } : p)))}
            />
          )}

          {view === "quiz" && <QuizPage currentUser={currentUser} intent={quizIntent} onOpenPost={openPost} onOpenPerson={openPerson} />}
          {view === "decks" && <DecksPage onOpenPerson={openPerson} onOpenPost={openPost} intent={decksIntent} onSrsChanged={setSrs} />}

          {view === "moderation" && currentUser.isModerator && (
            <ModerationPage onOpenPerson={openPerson} onCountChange={refreshPendingReports} />
          )}

          {view === "focus" && (
            <FocusPage currentUser={currentUser} subjects={mySubjects} onOpenPerson={openPerson} />
          )}
          {view !== "focus" && <FocusMini onOpen={() => setView("focus")} />}

          {view === "settings" && (
            <SettingsPage
              user={currentUser}
              theme={theme}
              onThemeChange={changeTheme}
              // Bật/tắt loại thông báo → tải lại chuông cho khớp
              onUserUpdated={(u) => {
                setCurrentUser((cur) => ({ ...cur, ...u }));
                loadNotifications();
              }}
              onEditProfile={() => setView("profile")}
              onLogout={handleLogout}
            />
          )}

          {view === "profile" && (
            <MyProfile user={currentUser} postCount={myPosts.length} onUpdated={handleProfileUpdated} onOpenPerson={openPerson} onOpenTopic={openTopic}>
              <SectionLabel>{t("Bài viết của bạn")}</SectionLabel>
              {myPosts.length ? (
                myPosts.map((p) => (
                  <PostCard
                    key={p._id}
                    post={p}
                    currentUser={currentUser}
                    onToggleLike={toggleLike}
                    onOpenTopic={openTopic}
                    onUpdatePost={updatePost}
                    onDeletePost={deletePost}
                  />
                ))
              ) : (
                <EmptyState icon={BookOpen} title={t("Bạn chưa đăng bài nào")} body={t("Chia sẻ điều bạn đang học ở Bảng tin nhé.")} />
              )}
            </MyProfile>
          )}
        </main>

        {view === "feed" && (
        <aside className="hidden lg:block">
          <RightSidebar
            key={currentUser.id}
            currentUserId={currentUser.id}
            onViewPerson={openPerson}
            onOpenTag={openTag}
            onMessage={openMessages}
          />
        </aside>
        )}
      </div>

      <div
        className="md:hidden fixed bottom-0 left-0 right-0 flex items-center justify-around py-2 z-20"
        style={{ background: C.card, borderTop: `1px solid ${C.line}` }}
      >
        {nav.map((n) => (
          <button key={n.key} onClick={() => openNav(n.key)} className="p-2 relative">
            <n.icon size={21} color={view === n.key ? C.ink : C.mute} />
            {n.badge ? <span className="absolute top-0 right-0 w-2 h-2 rounded-full" style={{ background: C.coral }} /> : null}
          </button>
        ))}
        <AssistantHeaderButton />
      </div>
    </div>
    <AssistantWidget />
    </AssistantProvider>
    </PresenceProvider>
    </FocusProvider>
    </QuizLinkProvider>
    </HashtagProvider>
    </SavedProvider>
    </CallProvider>
  );
}
