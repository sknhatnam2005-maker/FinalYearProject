import React, { useState, useEffect } from "react";
import { ShieldAlert, Loader2, Trash2, ShieldCheck, ChevronDown, ChevronUp, Paperclip, EyeOff, RotateCcw } from "lucide-react";
import { C, alpha } from "../constants";
import { api, timeAgo, fileUrl } from "../api";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import EmptyState from "./EmptyState";
import SubjectTag from "./SubjectTag";
import { MediaView } from "./MediaPicker";
import { REPORT_REASONS, reasonLabel } from "./ReportDialog";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

const TABS = [
  { key: "pending", label: translate("Chờ xử lý") },
  { key: "closed", label: translate("Đã xử lý") },
];

function Chip({ color, children }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ ...font, background: `${alpha(color, "1c")}`, color }}>
      {children}
    </span>
  );
}

function AuthorLine({ user, onOpenPerson, suffix }) {
  if (!user) return null;
  return (
    <button onClick={() => onOpenPerson(user)} className="flex items-center gap-2 min-w-0 hover:opacity-80">
      <Avatar label={user.name} size={26} color={user.avatarColor} src={user.avatarUrl} />
      <span className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>{user.name}</span>
      <RoleBadge role={user.role} />
      {suffix && <span className="text-[11px] shrink-0" style={{ ...mono, color: C.mute }}>{suffix}</span>}
    </button>
  );
}

function CaseCard({ item, closed, onOpenPerson, onDone }) {
  const { target, targetType } = item;
  const topReason = Object.entries(item.reasonCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "other";
  const [reason, setReason] = useState(topReason);
  const [note, setNote] = useState("");
  const [showReports, setShowReports] = useState(!closed && item.reports.some((r) => r.note));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const status = target?.moderation?.status;
  const kind = targetType === "post" ? translate("Bài viết") : translate("Bình luận");

  const act = async (action) => {
    if (action === "remove" && !window.confirm(translate("Gỡ {v} này? Tác giả sẽ nhận thông báo kèm lý do.", { v: kind.toLowerCase() }))) return;
    setBusy(action);
    setError("");
    try {
      await api.moderate(targetType, item.targetId, { action, reason, note: note.trim() });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy("");
    }
  };

  const btn = "flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full disabled:opacity-50";

  return (
    <div className="rounded-2xl p-5 space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip color={C.ink2}>{kind}</Chip>
        <Chip color={C.coral}>{item.count} {translate("báo cáo")}</Chip>
        {Object.entries(item.reasonCounts).map(([r, n]) => (
          <Chip key={r} color={C.mustard}>{reasonLabel(r)}{n > 1 && ` ×${n}`}</Chip>
        ))}
        {status === "hidden" && <Chip color={C.coral}><EyeOff size={11} /> {translate("Đang tạm ẩn")}</Chip>}
        {closed && status === "removed" && <Chip color={C.coral}><Trash2 size={11} /> {translate("Đã gỡ")}</Chip>}
        {closed && status === "kept" && <Chip color={C.green}><ShieldCheck size={11} /> {translate("Giữ lại")}</Chip>}
        <span className="ml-auto text-[11px]" style={{ ...mono, color: C.mute }}>{timeAgo(closed ? item.resolvedAt : item.lastAt)}</span>
      </div>

      {target ? (
        <div className="rounded-xl p-3.5 space-y-2" style={{ background: C.paper }}>
          <div className="flex items-center gap-2 flex-wrap">
            <AuthorLine user={target.authorId} onOpenPerson={onOpenPerson} suffix={`· ${timeAgo(target.createdAt)}`} />
            {targetType === "post" && <SubjectTag name={target.subject} />}
          </div>
          {target.content && (
            <p className="text-sm whitespace-pre-line break-words max-h-60 overflow-y-auto" style={{ ...font, color: C.ink }}>{target.content}</p>
          )}
          {target.media && <MediaView media={target.media} />}
          {target.attachments?.length > 0 && (
            <div className="text-xs flex flex-wrap gap-x-3 gap-y-1" style={{ ...font, color: C.ink2 }}>
              {target.attachments.map((a) => (
                <a key={a.fileId} href={fileUrl(a.fileId)} target="_blank" rel="noreferrer" className="flex items-center gap-1 hover:underline">
                  <Paperclip size={12} /> {a.name}
                </a>
              ))}
            </div>
          )}
          {item.post && (
            <div className="text-xs pt-2" style={{ ...font, color: C.mute, borderTop: `1px dashed ${C.line}` }}>
              {translate("Trong bài của")} <b style={{ color: C.ink2 }}>{item.post.authorId?.name}</b>: “{item.post.content.slice(0, 120)}{item.post.content.length > 120 ? "…" : ""}”
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl p-3.5 text-sm" style={{ ...font, background: C.paper, color: C.mute }}>
          {translate("Nội dung đã bị tác giả xoá.")}
        </div>
      )}

      <div>
        <button onClick={() => setShowReports((v) => !v)} className="flex items-center gap-1 text-xs font-semibold hover:opacity-70" style={{ ...font, color: C.ink2 }}>
          {showReports ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {translate("Chi tiết")} {item.reports.length} {translate("báo cáo")}
        </button>
        {showReports && (
          <div className="mt-2 space-y-1.5">
            {item.reports.map((r, i) => (
              <div key={i} className="text-xs flex gap-2" style={{ ...font, color: C.ink2 }}>
                <span className="font-semibold shrink-0">{r.reporter?.name || translate("Người dùng")}</span>
                <span className="min-w-0">
                  <span style={{ color: C.mustard }}>{reasonLabel(r.reason)}</span>
                  {r.note && <> — “{r.note}”</>}
                  <span style={{ ...mono, color: C.mute }}> · {timeAgo(r.at)}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {closed && (
        <div className="text-xs" style={{ ...font, color: C.mute }}>
          {translate("Xử lý bởi")} <b style={{ color: C.ink2 }}>{item.resolvedBy?.name || "?"}</b>
          {item.moderatorNote && <> {translate("· Ghi chú: “")}{item.moderatorNote}”</>}
        </div>
      )}

      {target && (!closed || status) && (
        <div className="pt-3 space-y-2" style={{ borderTop: `1px solid ${C.line}` }}>
          {(!closed || status !== "removed") && (
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="px-3 py-2 rounded-xl text-sm outline-none"
                style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.key} value={r.key}>{r.label}</option>
                ))}
              </select>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                placeholder={translate("Ghi chú gửi tác giả (không bắt buộc)")}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl text-sm outline-none"
                style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
              />
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {closed ? (
              status === "removed" ? (
                <button onClick={() => act("keep")} disabled={!!busy} className={btn} style={{ ...font, color: C.ink, border: `1px solid ${C.line}` }}>
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />} {translate("Khôi phục")}
                </button>
              ) : (
                <button onClick={() => act("remove")} disabled={!!busy} className={btn} style={{ ...font, background: C.coral, color: "#fff" }}>
                  {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} {translate("Gỡ nội dung")}
                </button>
              )
            ) : (
              <>
                <button onClick={() => act("keep")} disabled={!!busy} className={btn} style={{ ...font, color: C.greenDeep, border: `1px solid ${alpha(C.green, "66")}` }}>
                  {busy === "keep" ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />} {translate("Không vi phạm, giữ lại")}
                </button>
                <button onClick={() => act("remove")} disabled={!!busy} className={btn} style={{ ...font, background: C.coral, color: "#fff" }}>
                  {busy === "remove" ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} {translate("Gỡ nội dung")}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {!target && !closed && (
        <div className="flex justify-end">
          <button onClick={() => act("keep")} disabled={!!busy} className={btn} style={{ ...font, color: C.ink, border: `1px solid ${C.line}` }}>
            {busy && <Loader2 size={14} className="animate-spin" />} {translate("Đóng báo cáo")}
          </button>
        </div>
      )}
      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}
    </div>
  );
}

// Trang "Kiểm duyệt" (chỉ kiểm duyệt viên): nội dung bị báo cáo, nhiều báo cáo nhất ở trên
export default function ModerationPage({ onOpenPerson, onCountChange }) {
  const [tab, setTab] = useState("pending");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .getModerationQueue(tab)
      .then((list) => {
        if (!alive) return;
        setItems(list);
        setError("");
      })
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [tab, reloadKey]);

  const handleDone = (item) => {
    if (tab === "pending") setItems((list) => list.filter((x) => x.targetId !== item.targetId));
    else setReloadKey((k) => k + 1);
    onCountChange?.();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2 mb-1">
          <ShieldAlert size={20} color={C.coral} />
          <div className="text-xl" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}>{translate("Kiểm duyệt")}</div>
        </div>
        <p className="text-sm" style={{ ...font, color: C.mute }}>
          {translate("Bài viết và bình luận bị cộng đồng báo cáo. Nội dung có từ 3 báo cáo trở lên đã được tạm ẩn. Gỡ nội dung chỉ ẩn khỏi người khác, có thể khôi phục ở mục Đã xử lý.")}
        </p>
      </div>

      <div className="flex gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className="shrink-0 text-xs font-semibold px-3 py-1.5 rounded-full"
            style={{
              ...font,
              background: tab === t.key ? C.ink : C.card,
              color: tab === t.key ? C.paper : C.ink2,
              border: `1px solid ${tab === t.key ? C.ink : C.line}`,
            }}
          >
            {t.label}
            {t.key === "pending" && tab === "pending" && !loading && items.length > 0 && <span style={{ opacity: 0.7 }}> {items.length}</span>}
          </button>
        ))}
      </div>

      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="animate-spin" color={C.mute} size={22} />
        </div>
      ) : items.length ? (
        items.map((item) => (
          <CaseCard key={`${item.targetId}-${tab}`} item={item} closed={tab === "closed"} onOpenPerson={onOpenPerson} onDone={() => handleDone(item)} />
        ))
      ) : (
        <EmptyState
          icon={ShieldCheck}
          title={tab === "pending" ? translate("Không có báo cáo nào") : translate("Chưa xử lý báo cáo nào")}
          body={tab === "pending" ? translate("Cộng đồng đang rất văn minh 🎉") : translate("Các báo cáo đã gỡ / giữ lại sẽ hiện ở đây.")}
        />
      )}
    </div>
  );
}
