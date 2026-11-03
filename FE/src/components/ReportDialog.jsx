import React, { useState } from "react";
import { Flag, X, Loader2, CheckCircle2, ShieldAlert } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";

const font = { fontFamily: "'Inter', sans-serif" };

// Trùng với REPORT_REASONS / REASON_LABELS ở BE (reports.js)
export const REPORT_REASONS = [
  { key: "spam", label: "Spam / quảng cáo", desc: "Bán hàng, link lạ, đăng lặp lại" },
  { key: "harassment", label: "Quấy rối, xúc phạm", desc: "Chửi bới, công kích, bắt nạt người khác" },
  { key: "inappropriate", label: "Nội dung phản cảm", desc: "Bạo lực, khiêu dâm, gây sốc" },
  { key: "misinformation", label: "Thông tin sai lệch", desc: "Kiến thức sai, tin giả" },
  { key: "cheating", label: "Gian lận thi cử / lộ đề", desc: "Đáp án bài thi đang diễn ra, mua bán đề" },
  { key: "copyright", label: "Vi phạm bản quyền", desc: "Tài liệu, giáo trình chia sẻ trái phép" },
  { key: "other", label: "Lý do khác", desc: "Mô tả cụ thể ở bên dưới" },
];
export const reasonLabel = (key) => REPORT_REASONS.find((r) => r.key === key)?.label || "Vi phạm";

// Hộp thoại báo cáo một bài viết / bình luận
export function ReportDialog({ targetType, targetId, onClose }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const kind = targetType === "post" ? "bài viết" : "bình luận";

  const submit = async () => {
    setSending(true);
    setError("");
    try {
      await api.report(targetType, targetId, reason, note.trim());
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0" style={{ background: "rgba(28,37,65,0.45)" }} onClick={onClose} />
      <div
        className="relative w-full sm:max-w-md max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden"
        style={{ background: C.card, border: `1px solid ${C.line}` }}
      >
        <div className="flex items-center gap-2 px-5 py-4" style={{ borderBottom: `1px solid ${C.line}` }}>
          <Flag size={17} color={C.coral} />
          <span className="text-[17px]" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}>
            Báo cáo {kind}
          </span>
          <button onClick={onClose} className="ml-auto p-1 hover:opacity-70" style={{ color: C.mute }}>
            <X size={18} />
          </button>
        </div>

        {done ? (
          <div className="px-6 py-8 text-center space-y-2">
            <CheckCircle2 size={36} color={C.green} className="mx-auto" />
            <div className="text-[17px]" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 600 }}>Đã gửi báo cáo</div>
            <p className="text-sm" style={{ ...font, color: C.ink2 }}>
              Cảm ơn bạn! Ban kiểm duyệt sẽ xem xét và báo lại kết quả qua thông báo. Người đăng không biết ai đã báo cáo.
            </p>
            <button onClick={onClose} className="mt-3 text-sm font-semibold px-5 py-2 rounded-full" style={{ ...font, background: C.ink, color: C.paper }}>
              Đóng
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-y-auto px-5 py-4 space-y-1.5">
              <p className="text-sm mb-2" style={{ ...font, color: C.ink2 }}>{kind[0].toUpperCase() + kind.slice(1)} này vi phạm điều gì?</p>
              {REPORT_REASONS.map((r) => (
                <label
                  key={r.key}
                  className="flex items-start gap-3 px-3 py-2.5 rounded-xl cursor-pointer"
                  style={{ background: reason === r.key ? `${alpha(C.coral, "10")}` : "transparent", border: `1px solid ${reason === r.key ? `${alpha(C.coral, "66")}` : C.line}` }}
                >
                  <input type="radio" name="report-reason" checked={reason === r.key} onChange={() => setReason(r.key)} className="mt-1" style={{ accentColor: C.coral }} />
                  <span>
                    <span className="block text-sm font-semibold" style={{ ...font, color: C.ink }}>{r.label}</span>
                    <span className="block text-xs" style={{ ...font, color: C.mute }}>{r.desc}</span>
                  </span>
                </label>
              ))}
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder={reason === "other" ? "Mô tả vi phạm (bắt buộc)" : "Thêm chi tiết (không bắt buộc)"}
                className="w-full mt-2 px-3 py-2 rounded-xl text-sm outline-none resize-none"
                style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink }}
              />
              {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}
            </div>
            <div className="flex justify-end gap-2 px-5 py-3" style={{ borderTop: `1px solid ${C.line}` }}>
              <button onClick={onClose} className="text-sm px-4 py-2 hover:opacity-70" style={{ ...font, color: C.mute }}>Huỷ</button>
              <button
                onClick={submit}
                disabled={!reason || (reason === "other" && !note.trim()) || sending}
                className="flex items-center gap-1.5 text-sm font-semibold px-5 py-2 rounded-full disabled:opacity-40"
                style={{ ...font, background: C.coral, color: "#fff" }}
              >
                {sending && <Loader2 size={14} className="animate-spin" />} Gửi báo cáo
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Nhãn cho tác giả khi nội dung của mình đang bị ẩn / đã bị gỡ (người khác không thấy nội dung này)
export function ModerationNotice({ moderation, kind = "bài viết", compact = false }) {
  if (!moderation || !["hidden", "removed"].includes(moderation.status)) return null;
  const removed = moderation.status === "removed";
  return (
    <div
      className={`flex items-start gap-2 rounded-xl ${compact ? "px-2.5 py-1.5 text-[11.5px]" : "px-3 py-2.5 text-[13px]"}`}
      style={{ ...font, background: `${alpha(C.coral, "12")}`, border: `1px solid ${alpha(C.coral, "44")}`, color: C.ink2 }}
    >
      <ShieldAlert size={compact ? 13 : 16} color={C.coral} className="shrink-0 mt-0.5" />
      <span>
        <b style={{ color: C.coral }}>{removed ? `${kind[0].toUpperCase() + kind.slice(1)} đã bị gỡ` : "Đang tạm ẩn chờ kiểm duyệt"}</b>
        {" · "}
        {removed
          ? `Vi phạm: ${reasonLabel(moderation.reason)}.${moderation.note ? ` ${moderation.note}` : ""} Chỉ bạn còn thấy ${kind} này.`
          : `Nhiều người đã báo cáo ${kind} này. Người khác tạm thời không thấy cho đến khi ban kiểm duyệt xem xét.`}
      </span>
    </div>
  );
}
