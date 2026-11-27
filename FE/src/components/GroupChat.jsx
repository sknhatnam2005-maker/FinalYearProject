import React, { useState, useEffect, useRef } from "react";
import { X, Search, Loader2, Check, Users, Pencil, UserPlus, LogOut, Crown, Camera, Trash2 } from "lucide-react";
import { C, alpha, BRAND } from "../constants";
import { api, resizeImage } from "../api";
import { translate, useT } from "../i18n";
import { goToPerson } from "../nav";
import Avatar from "./Avatar";

// Nhóm chat trong trang Tin nhắn: ảnh nhóm, chọn thành viên, tạo nhóm, thông tin nhóm.

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif" };

// Ảnh nhóm; chưa đặt ảnh thì ghép 2 ảnh thành viên chồng lên nhau (kiểu Messenger)
export function GroupAvatar({ members = [], size = 42, src }) {
  if (src) return <img src={src} alt={translate("Ảnh nhóm")} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />;
  const shown = members.slice(0, 2);
  if (shown.length < 2) {
    return (
      <div className="rounded-full flex items-center justify-center shrink-0" style={{ width: size, height: size, background: C.mustard }}>
        <Users size={size * 0.45} color={BRAND.navy} />
      </div>
    );
  }
  const small = Math.round(size * 0.68);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div className="absolute right-0 top-0">
        <Avatar label={shown[1].name} size={small} color={shown[1].avatarColor || C.mustard} src={shown[1].avatarUrl} />
      </div>
      <div className="absolute left-0 bottom-0 rounded-full" style={{ boxShadow: `0 0 0 2px ${C.card}` }}>
        <Avatar label={shown[0].name} size={small} color={shown[0].avatarColor || C.green} src={shown[0].avatarUrl} />
      </div>
    </div>
  );
}

function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0" style={{ background: "rgba(28,37,65,0.45)" }} onClick={onClose} />
      <div
        className="relative w-full sm:max-w-md flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden"
        style={{ background: C.card, maxHeight: "85vh", boxShadow: "0 16px 48px rgba(28,37,65,0.25)" }}
      >
        <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: `1px solid ${C.line}` }}>
          <span className="text-base font-semibold" style={{ ...serif, color: C.ink }}>{title}</span>
          <button onClick={onClose} className="p-1 rounded-full hover:opacity-70" style={{ color: C.mute }}>
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="px-4 py-3" style={{ borderTop: `1px solid ${C.line}` }}>{footer}</div>}
      </div>
    </div>
  );
}

// Bỏ dấu + chữ thường để gõ "minh khoa" vẫn ra "Minh Khoa"
const fold = (s) => (s || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase();

// Chọn nhiều người trong danh sách bạn bè (BE chỉ cho thêm bạn bè vào nhóm); gõ để lọc
function MemberPicker({ selected, onChange, excludeIds = [] }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getFriends().then(setFriends).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const exclude = new Set(excludeIds.map(String));
  const q = fold(query.trim().replace(/^@/, ""));
  const available = friends.filter((u) => !exclude.has(String(u._id)));
  const list = q ? available.filter((u) => fold(u.name).includes(q) || fold(u.handle).includes(q)) : available;
  const isPicked = (u) => selected.some((s) => s._id === u._id);
  const toggle = (u) => onChange(isPicked(u) ? selected.filter((s) => s._id !== u._id) : [...selected, u]);

  return (
    <div>
      <div className="px-4 pt-3 space-y-2">
        {selected.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {selected.map((u) => (
              <span key={u._id} className="flex items-center gap-1 text-xs font-medium pl-1 pr-1.5 py-0.5 rounded-full" style={{ ...font, background: C.paper, color: C.ink, border: `1px solid ${C.line}` }}>
                <Avatar label={u.name} size={18} color={u.avatarColor || C.mustard} src={u.avatarUrl} />
                {u.name}
                <button type="button" onClick={() => toggle(u)} className="hover:opacity-70" style={{ color: C.mute }}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
          <Search size={14} color={C.mute} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Tìm trong bạn bè")}
            className="flex-1 bg-transparent outline-none text-sm"
            style={{ ...font, color: C.ink }}
          />
          {loading && <Loader2 size={14} className="animate-spin" color={C.mute} />}
        </div>
        <div className="text-[10.5px] font-semibold uppercase tracking-wide pt-1" style={{ ...mono, color: C.mute }}>
          {t("Bạn bè · chỉ thêm được người đã kết bạn")}
        </div>
      </div>
      <div className="py-1">
        {list.map((u) => {
          const picked = isPicked(u);
          return (
            <button key={u._id} type="button" onClick={() => toggle(u)} className="w-full flex items-center gap-3 px-4 py-2 text-left hover:brightness-95" style={{ background: picked ? C.highlight : C.card }}>
              <Avatar label={u.name} size={36} color={u.avatarColor || C.mustard} src={u.avatarUrl} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>{u.name}</div>
                <div className="text-xs truncate" style={{ ...mono, color: C.mute }}>@{u.handle}</div>
              </div>
              <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0" style={{ background: picked ? C.green : "transparent", border: `1.5px solid ${picked ? C.green : C.line}` }}>
                {picked && <Check size={12} color="#fff" />}
              </span>
            </button>
          );
        })}
        {!loading && !list.length && (
          <div className="px-4 py-6 text-center text-xs" style={{ ...font, color: C.mute }}>
            {q
              ? t("Không có bạn bè nào khớp. Muốn thêm người khác thì kết bạn với họ trước.")
              : friends.length
              ? t("Tất cả bạn bè của bạn đã ở trong nhóm.")
              : t("Bạn chưa có bạn bè nào. Kết bạn trước rồi mới thêm vào nhóm được.")}
          </div>
        )}
      </div>
    </div>
  );
}

const primaryBtn = "w-full flex items-center justify-center gap-2 text-sm font-semibold py-2.5 rounded-xl disabled:opacity-40";

export function CreateGroupModal({ onClose, onCreated }) {
  const t = useT();
  const [name, setName] = useState("");
  const [members, setMembers] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const create = async () => {
    setSaving(true);
    setError("");
    try {
      const group = await api.createChatGroup({ name, memberIds: members.map((m) => m._id) });
      onCreated(group);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal
      title={t("Tạo nhóm chat")}
      onClose={onClose}
      footer={
        <>
          {error && <div className="text-xs mb-2" style={{ ...font, color: C.coral }}>{error}</div>}
          <button onClick={create} disabled={members.length < 2 || saving} className={primaryBtn} style={{ ...font, background: C.ink, color: C.paper }}>
            {saving && <Loader2 size={15} className="animate-spin" />}
            {members.length < 2 ? t("Chọn thêm {n} người nữa", { n: 2 - members.length }) : t("Tạo nhóm ({n} người)", { n: members.length + 1 })}
          </button>
        </>
      }
    >
      <div className="px-4 pt-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          autoFocus
          placeholder={t("Tên nhóm (không bắt buộc), vd. Ôn thi Giải tích")}
          className="w-full px-3 py-2.5 rounded-xl text-sm outline-none"
          style={{ ...font, background: C.card, border: `1px solid ${C.line}`, color: C.ink }}
        />
      </div>
      <MemberPicker selected={members} onChange={setMembers} />
    </Modal>
  );
}

// Đổi tên, xem / thêm / mời ra thành viên, rời nhóm
export function GroupInfoModal({ groupId, currentUserId, onClose, onChanged, onLeft }) {
  const t = useT();
  const [group, setGroup] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [toAdd, setToAdd] = useState([]);

  useEffect(() => {
    api.getChatGroup(groupId).then(setGroup).catch((err) => setError(err.message));
  }, [groupId]);

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      const updated = await fn();
      if (updated?._id) {
        setGroup(updated);
        onChanged(updated);
      }
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveName = async () => {
    if (await run(() => api.updateChatGroup(groupId, { name }))) setEditingName(false);
  };

  const addMembers = async () => {
    if (await run(() => api.addChatGroupMembers(groupId, toAdd.map((u) => u._id)))) {
      setAdding(false);
      setToAdd([]);
    }
  };

  const photoInput = useRef(null);

  const changePhoto = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const avatarUrl = await resizeImage(file, 256, 256);
      await run(() => api.updateChatGroup(groupId, { avatarUrl }));
    } catch (err) {
      setError(err.message);
    }
  };

  const removePhoto = () => confirm(t("Xoá ảnh nhóm?")) && run(() => api.updateChatGroup(groupId, { avatarUrl: "" }));

  const kick = (u) => confirm(t("Mời {name} ra khỏi nhóm?", { name: u.name })) && run(() => api.removeChatGroupMember(groupId, u._id));

  const leave = async () => {
    if (!confirm(t("Rời khỏi nhóm này? Bạn sẽ không nhận được tin nhắn của nhóm nữa."))) return;
    if (await run(() => api.removeChatGroupMember(groupId, currentUserId))) onLeft();
  };

  if (!group) {
    return (
      <Modal title={t("Thông tin nhóm")} onClose={onClose}>
        <div className="py-10 flex justify-center text-sm" style={{ ...font, color: C.coral }}>
          {error || <Loader2 className="animate-spin" color={C.mute} size={20} />}
        </div>
      </Modal>
    );
  }

  const isOwner = String(group.ownerId) === String(currentUserId);

  if (adding) {
    return (
      <Modal
        title={t("Thêm thành viên")}
        onClose={() => setAdding(false)}
        footer={
          <>
            {error && <div className="text-xs mb-2" style={{ ...font, color: C.coral }}>{error}</div>}
            <button onClick={addMembers} disabled={!toAdd.length || busy} className={primaryBtn} style={{ ...font, background: C.ink, color: C.paper }}>
              {busy && <Loader2 size={15} className="animate-spin" />}
              {toAdd.length ? t("Thêm {n} người", { n: toAdd.length }) : t("Chọn người để thêm")}
            </button>
          </>
        }
      >
        <MemberPicker selected={toAdd} onChange={setToAdd} excludeIds={group.members.map((m) => m._id)} />
      </Modal>
    );
  }

  return (
    <Modal title={t("Thông tin nhóm")} onClose={onClose}>
      <div className="px-4 py-4 flex flex-col items-center gap-2" style={{ borderBottom: `1px solid ${C.line}` }}>
        <div className="relative">
          <button onClick={() => photoInput.current?.click()} disabled={busy} className="block rounded-full relative group/photo" title={t("Đổi ảnh nhóm")}>
            <GroupAvatar members={group.members} src={group.avatarUrl} size={72} />
            <span className="absolute inset-0 rounded-full flex items-center justify-center opacity-0 group-hover/photo:opacity-100 transition-opacity" style={{ background: "rgba(28,37,65,0.45)" }}>
              {busy ? <Loader2 size={20} className="animate-spin" color="#fff" /> : <Camera size={20} color="#fff" />}
            </span>
          </button>
          <span className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full flex items-center justify-center pointer-events-none" style={{ background: C.ink, color: C.paper, boxShadow: `0 0 0 2px ${C.card}` }}>
            <Camera size={12} />
          </span>
          <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={changePhoto} />
        </div>
        {group.avatarUrl && (
          <button onClick={removePhoto} disabled={busy} className="flex items-center gap-1 text-[11px] hover:opacity-70" style={{ ...font, color: C.mute }}>
            <Trash2 size={11} /> {t("Xoá ảnh nhóm")}
          </button>
        )}
        {editingName ? (
          <div className="w-full flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveName();
                if (e.key === "Escape") setEditingName(false);
              }}
              maxLength={60}
              autoFocus
              className="flex-1 min-w-0 px-3 py-2 rounded-xl text-sm outline-none"
              style={{ ...font, background: C.card, border: `1px solid ${C.line}`, color: C.ink }}
            />
            <button onClick={saveName} disabled={!name.trim() || busy} className="px-3 rounded-xl text-sm font-semibold disabled:opacity-40" style={{ ...font, background: C.ink, color: C.paper }}>
              {t("Lưu")}
            </button>
          </div>
        ) : (
          <button
            onClick={() => {
              setName(group.name);
              setEditingName(true);
            }}
            className="flex items-center gap-1.5 text-base font-semibold hover:opacity-70 text-center"
            style={{ ...serif, color: C.ink }}
            title={t("Đổi tên nhóm")}
          >
            {group.name} <Pencil size={13} color={C.mute} />
          </button>
        )}
        <div className="text-xs" style={{ ...font, color: C.mute }}>{t("{n} thành viên", { n: group.members.length })}</div>
      </div>

      {error && <div className="px-4 pt-3 text-xs" style={{ ...font, color: C.coral }}>{error}</div>}

      <div className="py-1">
        <button onClick={() => setAdding(true)} className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:brightness-95" style={{ background: C.card }}>
          <span className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: C.paper }}>
            <UserPlus size={16} color={C.ink} />
          </span>
          <span className="text-sm font-semibold" style={{ ...font, color: C.ink }}>{t("Thêm thành viên")}</span>
        </button>
        {group.members.map((u) => {
          const owner = String(u._id) === String(group.ownerId);
          const me = String(u._id) === String(currentUserId);
          return (
            <div key={u._id} className="flex items-center gap-3 px-4 py-2 group">
              <button type="button" onClick={() => goToPerson(u)} className="shrink-0 hover:opacity-80">
                <Avatar label={u.name} size={36} color={u.avatarColor || C.mustard} src={u.avatarUrl} />
              </button>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold truncate flex items-center gap-1.5" style={{ ...font, color: C.ink }}>
                  <button type="button" onClick={() => goToPerson(u)} className="hover:underline truncate">{u.name}</button>
                  {me && <span className="text-xs font-normal" style={{ color: C.mute }}>({t("bạn")})</span>}
                </div>
                <div className="text-xs truncate flex items-center gap-1" style={{ ...mono, color: owner ? C.mustard : C.mute }}>
                  {owner ? <><Crown size={11} /> {t("Trưởng nhóm")}</> : `@${u.handle}`}
                </div>
              </div>
              {isOwner && !me && (
                <button onClick={() => kick(u)} disabled={busy} className="text-xs px-2.5 py-1 rounded-full hover:opacity-70 sm:opacity-0 sm:group-hover:opacity-100" style={{ ...font, color: C.coral, border: `1px solid ${alpha(C.coral, "55")}` }}>
                  {t("Mời ra")}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="px-4 py-3" style={{ borderTop: `1px solid ${C.line}` }}>
        <button onClick={leave} disabled={busy} className="w-full flex items-center justify-center gap-2 text-sm font-semibold py-2.5 rounded-xl hover:opacity-80" style={{ ...font, color: C.coral, background: `${alpha(C.coral, "12")}` }}>
          <LogOut size={15} /> {t("Rời nhóm")}
        </button>
      </div>
    </Modal>
  );
}
