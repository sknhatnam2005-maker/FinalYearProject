import React, { useState, useEffect } from "react";
import { Award, CheckCircle2, Loader2 } from "lucide-react";
import { C, alpha } from "../constants";
import { subjectColor } from "../data";
import { api } from "../api";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

// Cách tính điểm (khớp BE/reputation.js)
export const REP_RULES =
  translate("Câu trả lời được chấp nhận +15 · mỗi bình chọn ▲ +5 · mỗi ▼ −1 · mỗi câu trả lời không bị chê +2 (tối đa 5 câu / môn)");

// Danh hiệu theo điểm trong một môn — mốc thấp vì cộng đồng còn nhỏ.
// Khá ≈ 1 câu được chấp nhận + vài lượt ▲; Giỏi ≈ 4 câu; Chuyên gia ≈ 10 câu được chấp nhận
export const TIER_MIN = 25;
export function repTier(points) {
  if (points >= 200) return { label: translate("Chuyên gia"), color: C.coral };
  if (points >= 75) return { label: translate("Giỏi"), color: C.mustardDeep };
  if (points >= TIER_MIN) return { label: translate("Khá"), color: C.green };
  return { label: translate("Đang lên"), color: C.ink2 };
}

// Chip nhỏ cạnh tên người trả lời: "★ 120" + danh hiệu khi đủ điểm
export function RepChip({ points, subject }) {
  if (!points) return null;
  const tier = repTier(points);
  return (
    <span
      title={translate("{points} điểm uy tín môn {subject} · {label}", { points, subject, label: tier.label })}
      className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold px-1.5 py-[1px] rounded-md shrink-0"
      style={{ ...font, background: alpha(tier.color, "1a"), color: tier.color }}
    >
      <Award size={11} /> {points}
      {points >= TIER_MIN && <span className="font-medium"> · {tier.label}</span>}
    </span>
  );
}

// Thế mạnh của một người (trang cá nhân): điểm từng môn + hạng trong môn
export function SubjectStrengths({ userId, name, onOpenTopic }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    api.getUserReputation(userId).then(setData).catch(() => setData({ subjects: [] }));
  }, [userId]);

  if (!data) return null;
  if (!data.subjects.length) {
    return (
      <p className="mt-3 text-xs" style={{ ...font, color: C.mute }} title={REP_RULES}>
        <Award size={12} className="inline mr-1 -mt-0.5" />
        {name ? translate("{name} chưa có", { name }) : translate("Bạn chưa có")} {translate("điểm uy tín. Trả lời câu hỏi ở một môn để bắt đầu ghi điểm; được người hỏi chấp nhận +15.")}
      </p>
    );
  }
  return (
    <div className="mt-4">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide mb-2" style={{ ...mono, color: C.mute }} title={REP_RULES}>
        <Award size={13} /> {translate("Thế mạnh ·")} {data.total} {translate("điểm ·")} {data.accepted} {translate("câu được chấp nhận")}
      </div>
      <div className="flex flex-wrap gap-2">
        {data.subjects.slice(0, 8).map((s) => {
          const tier = repTier(s.points);
          const color = subjectColor(s.subject);
          return (
            <button
              key={s.subject}
              onClick={() => onOpenTopic?.(s.subject)}
              className="text-left rounded-xl px-3 py-2 hover:opacity-80 min-w-0"
              style={{ background: alpha(color, "14"), border: `1px solid ${alpha(color, "40")}` }}
              title={translate("{answers} câu trả lời · {accepted} được chấp nhận · {upvotes} bình chọn ▲", { answers: s.answers, accepted: s.accepted, upvotes: s.upvotes })}
            >
              <div className="flex items-center gap-1.5 text-sm font-semibold" style={{ ...font, color: C.ink }}>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color }} />
                <span className="truncate max-w-[160px]">{s.subject}</span>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-[11px]" style={{ ...mono, color: C.ink2 }}>
                <b style={{ color: tier.color }}>{s.points}</b> {translate("điểm")}
                <span style={{ color: tier.color }}>· {tier.label}</span>
                {s.rank <= 10 && <span style={{ color: C.mute }}>· #{s.rank}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// "Người giỏi môn này" ở trang môn học: để biết nên hỏi ai
export function ExpertsCard({ subject, currentUserId, onOpenPerson }) {
  const [experts, setExperts] = useState(null);
  useEffect(() => {
    setExperts(null);
    api.getExperts(subject, 5).then(setExperts).catch(() => setExperts([]));
  }, [subject]);

  return (
    <div className="rounded-2xl p-4 mb-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide mb-3" style={{ ...mono, color: C.mute }} title={REP_RULES}>
        <Award size={14} color={C.mustard} /> {translate("Người giỏi môn này")}
      </div>
      {!experts ? (
        <div className="flex justify-center py-2">
          <Loader2 className="animate-spin" color={C.mute} size={18} />
        </div>
      ) : experts.length ? (
        <div className="space-y-1">
          {experts.map((e) => {
            const tier = repTier(e.points);
            const me = e.user._id === currentUserId;
            return (
              <button
                key={e.user._id}
                onClick={() => !me && onOpenPerson?.(e.user)}
                className="w-full flex items-center gap-3 px-2 py-1.5 rounded-xl text-left hover:opacity-80"
                style={{ background: me ? C.highlight : "transparent" }}
              >
                <span className="w-5 text-center text-xs font-bold shrink-0" style={{ ...mono, color: e.rank === 1 ? C.mustard : C.mute }}>{e.rank}</span>
                <Avatar label={e.user.name} size={32} color={e.user.avatarColor} src={e.user.avatarUrl} />
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold truncate" style={{ ...font, color: C.ink }}>{e.user.name}</span>
                    <RoleBadge role={e.user.role} />
                    {me && <span className="text-[10px] font-semibold" style={{ ...font, color: C.mustardDeep }}>{translate("Bạn")}</span>}
                  </span>
                  <span className="flex items-center gap-2 text-[11px]" style={{ ...mono, color: C.mute }}>
                    <span className="flex items-center gap-0.5"><CheckCircle2 size={11} color={C.green} /> {e.accepted} {translate("được chấp nhận")}</span>
                    <span>· {e.answers} {translate("trả lời")}</span>
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block text-sm font-semibold" style={{ ...font, color: tier.color }}>{e.points}</span>
                  <span className="block text-[10px]" style={{ ...font, color: tier.color }}>{tier.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-sm" style={{ ...font, color: C.mute }}>
          {translate("Chưa ai có điểm uy tín ở môn này. Trả lời các câu hỏi bên dưới để trở thành người đầu tiên!")}
        </p>
      )}
    </div>
  );
}

// Dòng nhỏ "Giỏi nhất: ..." trên thẻ môn ở trang Khám phá
export function TopExpertLine({ top }) {
  if (!top?.length) return null;
  const best = top[0];
  return (
    <span className="flex items-center gap-1.5 min-w-0 text-[11px]" style={{ ...font, color: C.ink2 }} title={top.map((t) => translate("{name}: {points} điểm", { name: t.user.name, points: t.points })).join("\n")}>
      <Avatar label={best.user.name} size={18} color={best.user.avatarColor} src={best.user.avatarUrl} />
      <span className="truncate">{best.user.name}</span>
      <span className="flex items-center shrink-0" style={{ color: C.mustardDeep }}>
        <Award size={11} />
        {best.points}
      </span>
    </span>
  );
}
