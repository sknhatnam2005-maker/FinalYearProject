import React, { useState, useEffect, useRef } from "react";
import { Search, Hash, Loader2, Users, FileText } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import PostCard from "./PostCard";
import EmptyState from "./EmptyState";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import FriendButton from "./FriendButton";
import { AskAIButton } from "./Assistant";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

const TABS = [
  { key: "posts", label: translate("Bài viết"), icon: FileText },
  { key: "people", label: translate("Mọi người"), icon: Users },
  { key: "tags", label: "Hashtag", icon: Hash },
];

// Trang kết quả tìm kiếm. query bắt đầu bằng "#" → trang của hashtag đó.
export default function SearchPage({ query, currentUser, onSearch, onOpenTopic, onOpenAuthor, onDeletePost, onPostUpdated }) {
  const q = query.trim();
  const isTag = q.startsWith("#");
  const [tab, setTab] = useState("posts");
  const [posts, setPosts] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [tags, setTags] = useState([]);
  const [people, setPeople] = useState([]);
  const [tagInfo, setTagInfo] = useState(null); // { tag, total } khi xem một hashtag
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const fetchPosts = (before) => (isTag ? api.getHashtag(q.slice(1), before) : api.search(q, { before }));

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    setTab("posts");
    Promise.all([fetchPosts(), isTag ? Promise.resolve([]) : api.searchUsers(q).catch(() => [])])
      .then(([r, users]) => {
        if (id !== requestId.current) return;
        setPosts(r.posts);
        setHasMore(r.hasMore);
        setTags(r.tags || []);
        setTagInfo(isTag ? { tag: r.tag, total: r.total } : null);
        setPeople(users);
      })
      .catch((err) => id === requestId.current && setError(err.message))
      .finally(() => id === requestId.current && setLoading(false));
  }, [q]);

  const loadMore = async () => {
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const r = await fetchPosts(posts[posts.length - 1].createdAt);
      if (id !== requestId.current) return;
      setPosts((ps) => [...ps, ...r.posts.filter((p) => !ps.some((x) => x._id === p._id))]);
      setHasMore(r.hasMore);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  };

  const patchPost = (postId, changes) => {
    setPosts((ps) => ps.map((p) => (p._id === postId ? { ...p, ...changes } : p)));
    onPostUpdated?.(postId, changes);
  };

  const toggleLike = async (postId) => {
    const p = posts.find((x) => x._id === postId);
    if (!p) return;
    patchPost(postId, { liked: !p.liked, likeCount: (p.likeCount || 0) + (p.liked ? -1 : 1) });
    try {
      await api.toggleLike(postId);
    } catch {
      patchPost(postId, { liked: p.liked, likeCount: p.likeCount });
    }
  };

  const updatePost = async (postId, content) => {
    const updated = await api.updatePost(postId, { content });
    patchPost(postId, { content, tags: updated.tags });
  };

  const deletePost = async (postId) => {
    await onDeletePost(postId);
    setPosts((ps) => ps.filter((p) => p._id !== postId));
  };

  const setFriendStatus = (id, friendStatus) => setPeople((us) => us.map((u) => (u._id === id ? { ...u, friendStatus } : u)));

  const counts = { posts: posts.length + (hasMore ? "+" : ""), people: people.length, tags: tags.length };

  const postList = posts.length ? (
    <>
      {posts.map((p) => (
        <PostCard
          key={p._id}
          post={p}
          currentUser={currentUser}
          onToggleLike={toggleLike}
          onOpenTopic={onOpenTopic}
          onUpdatePost={updatePost}
          onDeletePost={deletePost}
          onOpenAuthor={onOpenAuthor}
          onAcceptedChange={(postId, acceptedCommentId) => patchPost(postId, { acceptedCommentId })}
        />
      ))}
      {hasMore && (
        <div className="flex justify-center">
          <button
            onClick={loadMore}
            disabled={loadingMore}
            className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full disabled:opacity-50"
            style={{ ...font, background: C.card, color: C.ink, border: `1px solid ${C.line}` }}
          >
            {loadingMore && <Loader2 size={14} className="animate-spin" />} {translate("Xem thêm")}
          </button>
        </div>
      )}
    </>
  ) : (
    <EmptyState
      icon={isTag ? Hash : Search}
      title={isTag ? translate("Chưa có bài viết nào với hashtag này") : translate("Không tìm thấy bài viết")}
      body={isTag ? translate("Hãy là người đầu tiên đăng bài có {q}!", { q }) : translate("Thử từ khoá khác, hoặc gõ ít chữ hơn. Không cần gõ dấu.")}
    />
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        {isTag ? (
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0" style={{ background: `${alpha(C.green, "1a")}` }}>
              <Hash size={24} color={C.green} />
            </span>
            <div className="min-w-0">
              <div className="text-xl truncate" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}>
                #{tagInfo?.tag || q.slice(1)}
              </div>
              <div className="text-xs" style={{ ...mono, color: C.mute }}>
                {loading ? translate("Đang tải...") : translate("{v} bài viết", { v: tagInfo?.total ?? 0 })}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="text-xs mb-0.5" style={{ ...mono, color: C.mute }}>{translate("Kết quả tìm kiếm cho")}</div>
            <div className="text-xl break-words" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}>
              "{q}"
            </div>
          </>
        )}
      </div>

      {!isTag && (
        <AskAIButton className="w-full justify-center py-2.5" prompt={translate("Giải thích và tìm trên Góc Học về \"{q}\"", { q })} context={{ search: q }}>
          {translate("Hỏi trợ lý AI về “")}{q}”
        </AskAIButton>
      )}

      {!isTag && (
        <div className="flex gap-1.5 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full"
              style={{
                ...font,
                background: tab === t.key ? C.ink : C.card,
                color: tab === t.key ? C.paper : C.ink2,
                border: `1px solid ${tab === t.key ? C.ink : C.line}`,
              }}
            >
              <t.icon size={13} /> {t.label}
              {!loading && <span style={{ opacity: 0.7 }}>{counts[t.key]}</span>}
            </button>
          ))}
        </div>
      )}

      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="animate-spin" color={C.mute} size={22} />
        </div>
      ) : isTag || tab === "posts" ? (
        postList
      ) : tab === "people" ? (
        people.length ? (
          <div className="rounded-2xl py-1" style={{ background: C.card, border: `1px solid ${C.line}` }}>
            {people.map((u) => (
              <div key={u._id} className="flex items-center gap-3 px-4 py-2.5">
                <button onClick={() => onOpenAuthor(u)} className="flex items-center gap-3 flex-1 min-w-0 text-left hover:opacity-80">
                  <Avatar label={u.name} size={40} color={u.avatarColor || C.mustard} src={u.avatarUrl} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>
                      {u.name} <RoleBadge role={u.role} />
                    </div>
                    <div className="text-xs truncate" style={{ ...mono, color: C.mute }}>@{u.handle}</div>
                  </div>
                </button>
                <FriendButton small userId={u._id} name={u.name} status={u.friendStatus} onChange={(s) => setFriendStatus(u._id, s)} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon={Users} title={translate("Không tìm thấy người dùng")} body={translate("Không có ai tên hoặc username khớp với \"{q}\".", { q })} />
        )
      ) : tags.length ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {tags.map((t) => (
            <button
              key={t.key}
              onClick={() => onSearch(`#${t.tag}`)}
              className="flex items-center gap-3 p-3 rounded-2xl text-left hover:-translate-y-0.5 transition-transform"
              style={{ background: C.card, border: `1px solid ${C.line}` }}
            >
              <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${alpha(C.green, "1a")}` }}>
                <Hash size={17} color={C.green} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>#{t.tag}</span>
                <span className="block text-xs" style={{ ...mono, color: C.mute }}>{t.count} {translate("bài viết")}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState icon={Hash} title={translate("Không có hashtag phù hợp")} body={translate("Chưa có hashtag nào chứa \"{q}\".", { q })} />
      )}
    </div>
  );
}
