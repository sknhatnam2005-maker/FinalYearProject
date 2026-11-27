import React, { useEffect, useRef, useState } from "react";
import { MessageCircle } from "lucide-react";
import { C } from "../constants";
import { api } from "../api";
import Avatar from "./Avatar";
import SectionLabel from "./SectionLabel";
import { WithPresence, PRESENCE } from "./Presence";
import { useT } from "../i18n";

// Bạn bè đang online (người chọn "Ẩn trạng thái" không hiện). Làm mới 30 giây/lần khi tab đang mở.
const REFRESH_MS = 30 * 1000;
const font = { fontFamily: "'Inter', sans-serif" };

export function useOnlineFriends() {
  const [friends, setFriends] = useState(null); // null = đang tải
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const load = () =>
      api
        .getOnlineFriends()
        .then((list) => alive.current && setFriends(list))
        .catch(() => alive.current && setFriends((f) => f || []));
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => {
      alive.current = false;
      clearInterval(id);
    };
  }, []);
  return friends;
}

const firstName = (name = "") => name.trim().split(/\s+/).pop();

// Hàng ngang trên đầu trang Tin nhắn (kiểu Messenger)
export function OnlineFriendsStrip({ onOpen }) {
  const t = useT();
  const friends = useOnlineFriends();
  if (!friends?.length) return null;
  return (
    <div className="px-3 pt-2 pb-1" style={{ borderBottom: `1px solid ${C.line}` }}>
      <div className="px-1 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
        {t("Đang hoạt động")} · {friends.length}
      </div>
      <div className="flex gap-1 overflow-x-auto pb-1.5 pt-1.5 [scrollbar-width:thin]">
        {friends.map((f) => (
          <button
            key={f._id}
            onClick={() => onOpen(f)}
            className="shrink-0 w-14 flex flex-col items-center gap-1 rounded-lg py-1 hover:brightness-95"
            style={{ background: C.card }}
            title={`${f.name} · ${t(PRESENCE[f.status].label)}`}
          >
            <WithPresence status={f.status} size={42}>
              <Avatar label={f.name} size={42} color={f.avatarColor || C.mustard} src={f.avatarUrl} />
            </WithPresence>
            <span className="w-full truncate text-[11px] text-center" style={{ ...font, color: C.ink2 }}>
              {firstName(f.name)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// Danh sách dọc ở cột phải trang chủ
export function OnlineFriendsList({ onMessage, limit = 12 }) {
  const t = useT();
  const friends = useOnlineFriends();
  if (!friends) return null;
  return (
    <div className="rounded-2xl p-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <SectionLabel>
        {t("Bạn bè đang hoạt động")}
        {friends.length ? ` (${friends.length})` : ""}
      </SectionLabel>
      {friends.length ? (
        <div className="space-y-0.5">
          {friends.slice(0, limit).map((f) => (
            <button
              key={f._id}
              onClick={() => onMessage(f)}
              className="group w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left hover:brightness-95"
              style={{ background: C.card }}
              title={t("Nhắn tin")}
            >
              <WithPresence status={f.status} size={34}>
                <Avatar label={f.name} size={34} color={f.avatarColor || C.mustard} src={f.avatarUrl} />
              </WithPresence>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>
                  {f.name}
                </span>
                <span className="block text-[11px] truncate" style={{ ...font, color: PRESENCE[f.status].color }}>
                  {t(PRESENCE[f.status].label)}
                </span>
              </span>
              <MessageCircle size={15} className="opacity-0 group-hover:opacity-100 shrink-0" style={{ color: C.mute }} />
            </button>
          ))}
          {friends.length > limit && (
            <div className="px-2 pt-1 text-[11px]" style={{ ...font, color: C.mute }}>
              {t("và {n} người khác", { n: friends.length - limit })}
            </div>
          )}
        </div>
      ) : (
        <div className="px-2 py-2 text-xs" style={{ ...font, color: C.mute }}>
          {t("Chưa có bạn bè nào đang online.")}
        </div>
      )}
    </div>
  );
}
