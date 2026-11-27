import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MailOpen, Mail, Bell, BellOff, Phone, Video, Archive, ArchiveRestore, Trash2, ShieldAlert, ShieldCheck } from "lucide-react";
import { C } from "../constants";
import { useT } from "../i18n";

const font = { fontFamily: "'Inter', sans-serif" };
const WIDTH = 236;

// Menu của một đoạn chat (kiểu Messenger). Vẽ bằng portal + position: fixed để không bị khung danh sách cuộn cắt mất.
// conv: dòng trong danh sách hội thoại ({ unread, markedUnread, muted, archived, ... }).
export default function ChatMenu({ anchor, conv, onClose, onAction, inCall, showCalls = true }) {
  const t = useT();
  const box = useRef(null);
  const [pos, setPos] = useState(null);

  // Đặt menu dưới nút bấm, sát mép phải; gần đáy màn hình thì lật lên trên
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const h = box.current?.offsetHeight || 300;
    const top = r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, r.top - 4 - h) : r.bottom + 4;
    const left = Math.min(Math.max(8, r.right - WIDTH), window.innerWidth - WIDTH - 8);
    setPos({ top, left });
  }, [anchor]);

  const isUnread = conv.unread > 0 || conv.markedUnread;
  const Item = ({ icon: Icon, label, action, danger, disabled }) => (
    <button
      disabled={disabled}
      onClick={() => {
        onClose();
        onAction(action);
      }}
      className="w-full flex items-center gap-3 px-3 py-2 text-left text-sm rounded-lg hover:brightness-95 disabled:opacity-40"
      style={{ ...font, background: C.card, color: danger ? C.coral : C.ink }}
    >
      <Icon size={17} strokeWidth={1.8} /> {label}
    </button>
  );
  const Divider = () => <div className="my-1 mx-2" style={{ borderTop: `1px solid ${C.line}` }} />;

  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())} />
      <div
        ref={box}
        role="menu"
        className="fixed z-50 rounded-xl p-1"
        style={{ width: WIDTH, top: pos?.top ?? -9999, left: pos?.left ?? -9999, background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 12px 32px rgba(28,37,65,0.18)" }}
      >
        {isUnread ? <Item icon={MailOpen} label={t("Đánh dấu là đã đọc")} action="read" /> : <Item icon={Mail} label={t("Đánh dấu là chưa đọc")} action="unread" />}
        {conv.muted ? <Item icon={Bell} label={t("Bật thông báo")} action="unmute" /> : <Item icon={BellOff} label={t("Tắt thông báo")} action="mute" />}
        {showCalls && (
          <>
            <Divider />
            <Item icon={Phone} label={t("Gọi thoại")} action="audio" disabled={inCall} />
            <Item icon={Video} label={t("Gọi video")} action="video" disabled={inCall} />
          </>
        )}
        <Divider />
        {!conv.spam &&
          (conv.archived ? (
            <Item icon={ArchiveRestore} label={t("Bỏ lưu trữ đoạn chat")} action="unarchive" />
          ) : (
            <Item icon={Archive} label={t("Lưu trữ đoạn chat")} action="archive" />
          ))}
        {conv.spam ? (
          <Item icon={ShieldCheck} label={t("Không phải spam")} action="unspam" />
        ) : (
          <Item icon={ShieldAlert} label={t("Chuyển vào spam")} action="spam" />
        )}
        <Item icon={Trash2} label={t("Xoá đoạn chat")} action="delete" danger />
      </div>
    </>,
    document.body
  );
}
