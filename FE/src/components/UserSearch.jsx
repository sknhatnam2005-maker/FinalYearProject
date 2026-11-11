import React, { useState, useEffect, useRef } from "react";
import { Search, Loader2, AtSign, Hash, FileText, ArrowRight, Sparkles } from "lucide-react";
import { C, alpha } from "../constants";
import { api, timeAgo } from "../api";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import FriendButton from "./FriendButton";
import { useT } from "../i18n";
import { useAssistant } from "./Assistant";

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

function SectionTitle({ children }) {
  return (
    <div className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>
      {children}
    </div>
  );
}

// Ô tìm kiếm trên thanh header, gợi ý ngay khi gõ:
// - "@abc": chỉ tìm người theo username
// - "#abc": hashtag + bài viết có hashtag đó
// - còn lại: hashtag, bài viết và người dùng. Enter → trang kết quả đầy đủ.
export default function UserSearch({ query, onQueryChange, onOpenPerson, onSubmit }) {
  const tr = useT();
  const assistant = useAssistant();
  const [focused, setFocused] = useState(false);
  const [people, setPeople] = useState([]);
  const [posts, setPosts] = useState([]);
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  const q = query.trim();
  const byHandle = q.startsWith("@");
  const byTag = q.startsWith("#");
  const empty = !q || q === "@" || q === "#";

  useEffect(() => {
    if (empty) {
      setPeople([]);
      setPosts([]);
      setTags([]);
      return;
    }
    let active = true;
    setLoading(true);
    const t = setTimeout(() => {
      Promise.all([
        byTag ? [] : api.searchUsers(q).catch(() => []),
        byHandle ? { posts: [], tags: [] } : api.search(q, { preview: 1 }).catch(() => ({ posts: [], tags: [] })),
      ])
        .then(([users, r]) => {
          if (!active) return;
          setPeople(users.slice(0, byHandle ? 10 : 4));
          setPosts(r.posts);
          setTags(r.tags);
        })
        .finally(() => active && setLoading(false));
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q]);

  const close = () => {
    setFocused(false);
    inputRef.current?.blur();
  };

  const openPerson = (user) => {
    close();
    onQueryChange("");
    onOpenPerson(user);
  };

  const submit = (value = q) => {
    if (!value || value === "@" || value === "#") return;
    close();
    if (value !== q) onQueryChange(value);
    onSubmit(value);
  };

  const setStatus = (id, friendStatus) => setPeople((rs) => rs.map((u) => (u._id === id ? { ...u, friendStatus } : u)));

  const nothing = !people.length && !posts.length && !tags.length;
  const showDropdown = focused && q;

  return (
    <div className="relative flex-1 max-w-md">
      <div className="flex items-center gap-2 px-3 py-2 rounded-full" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        {byHandle ? <AtSign size={16} style={{ color: C.green }} /> : byTag ? <Hash size={16} style={{ color: C.green }} /> : <Search size={16} style={{ color: C.mute }} />}
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              if (byHandle) people[0] && openPerson(people[0]);
              else submit();
            }
          }}
          placeholder={tr("Tìm bài viết, #hashtag, @bạn bè...")}
          className="bg-transparent outline-none text-sm flex-1 min-w-0 placeholder:opacity-60"
          style={{ ...font, color: C.ink }}
        />
        {loading && <Loader2 size={14} className="animate-spin" color={C.mute} />}
      </div>

      {showDropdown && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setFocused(false)} />
          <div
            className="absolute left-0 right-0 top-12 rounded-2xl overflow-hidden z-40 max-h-[70vh] overflow-y-auto"
            style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 8px 24px rgba(28,37,65,0.12)" }}
          >
            {empty ? (
              <div className="px-4 py-3 text-sm" style={{ ...font, color: C.mute }}>
                {q === "@" ? (
                  <>{tr("Gõ username sau dấu @, ví dụ")} <span style={{ ...mono, color: C.ink2 }}>@nhatnam</span></>
                ) : (
                  <>{tr("Gõ tên hashtag sau dấu #, ví dụ")} <span style={{ ...mono, color: C.ink2 }}>#daoham</span></>
                )}
              </div>
            ) : nothing ? (
              <div className="px-4 py-3 text-sm" style={{ ...font, color: C.mute }}>
                {loading ? tr("Đang tìm...") : tr("Không tìm thấy kết quả cho \"{q}\".", { q })}
              </div>
            ) : (
              <div className="pb-1">
                {tags.length > 0 && (
                  <>
                    <SectionTitle>Hashtag</SectionTitle>
                    {tags.map((t) => (
                      <button key={t.key} onClick={() => submit(`#${t.tag}`)} className="w-full flex items-center gap-3 px-4 py-2 text-left hover:brightness-95" style={{ background: C.card }}>
                        <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `${alpha(C.green, "1a")}` }}>
                          <Hash size={16} color={C.green} />
                        </span>
                        <span className="flex-1 min-w-0 text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>#{t.tag}</span>
                        <span className="text-[11px] shrink-0" style={{ ...mono, color: C.mute }}>{tr("{n} bài", { n: t.count })}</span>
                      </button>
                    ))}
                  </>
                )}

                {posts.length > 0 && (
                  <>
                    <SectionTitle>{tr("Bài viết")}</SectionTitle>
                    {posts.map((p) => (
                      <button key={p._id} onClick={() => submit()} className="w-full flex items-start gap-3 px-4 py-2 text-left hover:brightness-95" style={{ background: C.card }}>
                        <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: C.paper }}>
                          <FileText size={16} color={C.ink2} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm line-clamp-2" style={{ ...font, color: C.ink }}>{p.content}</span>
                          <span className="block text-[11px] truncate" style={{ ...font, color: C.mute }}>
                            {p.authorId?.name} · {p.subject} · {timeAgo(p.createdAt)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </>
                )}

                {people.length > 0 && (
                  <>
                    <SectionTitle>{byHandle ? tr("Tìm theo username") : tr("Mọi người")}</SectionTitle>
                    {people.map((u) => (
                      <div key={u._id} className="flex items-center gap-3 px-4 py-2 hover:brightness-95" style={{ background: C.card }}>
                        <button onClick={() => openPerson(u)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                          <Avatar label={u.name} size={36} color={u.avatarColor || C.mustard} src={u.avatarUrl} />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>{u.name} <RoleBadge role={u.role} /></div>
                            <div className="text-xs truncate" style={{ ...mono, color: C.mute }}>@{u.handle}</div>
                          </div>
                        </button>
                        <FriendButton small userId={u._id} name={u.name} status={u.friendStatus} onChange={(s) => setStatus(u._id, s)} />
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {!byHandle && !empty && (
              <button
                onClick={() => submit()}
                className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-semibold hover:brightness-95"
                style={{ ...font, background: C.paper, color: C.ink, borderTop: `1px solid ${C.line}` }}
              >
                <Search size={14} /> {byTag ? tr("Xem tất cả bài viết có {q}", { q }) : tr("Xem tất cả kết quả cho \"{q}\"", { q })}
                <ArrowRight size={14} className="ml-auto" />
              </button>
            )}
            {!byHandle && !byTag && !empty && assistant?.enabled && (
              <button
                onClick={() => {
                  close();
                  assistant.ask(q, { context: { search: q } });
                }}
                className="w-full flex items-center gap-2 px-4 py-2.5 text-sm font-semibold hover:brightness-95"
                style={{ ...font, background: C.paper, color: C.green, borderTop: `1px solid ${C.line}` }}
              >
                <Sparkles size={14} /> {tr("Hỏi trợ lý AI: \"{q}\"", { q })}
                <ArrowRight size={14} className="ml-auto" />
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
