import React from "react";
import { CheckCircle2, ChevronUp, X, Lightbulb } from "lucide-react";
import { C, alpha } from "../constants";
import SubjectTag from "./SubjectTag";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

// Gợi ý câu hỏi trùng khi đang gõ: các câu gần giống đã có lời giải (từ /api/subjects/check, xem BE/duplicates.js).
// Mở một câu → hiện ở đầu trang (khung "bài viết được chia sẻ"), bản nháp trong ô soạn vẫn giữ nguyên.
export default function SimilarQuestions({ items, onOpen, onDismiss }) {
  if (!items?.length) return null;
  return (
    <div className="mt-2 rounded-xl p-3" style={{ background: alpha(C.green, "0f"), border: `1px solid ${alpha(C.green, "40")}` }}>
      <div className="flex items-start gap-2">
        <Lightbulb size={16} color={C.green} className="mt-0.5 shrink-0" />
        <div className="flex-1 min-w-0 text-sm font-semibold" style={{ ...font, color: C.ink }}>
          {translate("Có thể đã có người hỏi rồi")}
          <div className="text-xs font-normal" style={{ color: C.mute }}>
            {items.length === 1 ? translate("Câu này") : translate("{length} câu này", { length: items.length })} {translate("đã có lời giải — xem thử trước khi đăng nhé.")}
          </div>
        </div>
        <button onClick={onDismiss} title={translate("Ẩn gợi ý")} className="shrink-0 p-0.5 rounded hover:opacity-70" style={{ color: C.mute }}>
          <X size={15} />
        </button>
      </div>

      <div className="mt-2 space-y-1.5">
        {items.map((q) => (
          <button
            key={q._id}
            onClick={() => onOpen?.(q._id)}
            className="w-full text-left rounded-lg px-3 py-2 hover:opacity-90"
            style={{ background: C.card, border: `1px solid ${C.line}` }}
          >
            <div className="flex items-center gap-2 flex-wrap">
              <SubjectTag name={q.subject} />
              {q.solved === "accepted" ? (
                <span className="flex items-center gap-0.5 text-[11px] font-semibold" style={{ ...font, color: C.green }}>
                  <CheckCircle2 size={12} /> {translate("Đã có lời giải")}
                </span>
              ) : (
                <span className="flex items-center gap-0.5 text-[11px] font-semibold" style={{ ...font, color: C.mustardDeep }}>
                  <ChevronUp size={13} /> {translate("Câu trả lời được")} {q.answer.score} {translate("bình chọn")}
                </span>
              )}
              <span className="text-[11px]" style={{ ...mono, color: C.mute }}>· {q.commentCount} {translate("trả lời")}</span>
            </div>
            <div className="mt-1 text-sm line-clamp-2" style={{ ...font, color: C.ink }}>{q.content}</div>
            <div className="mt-1 text-xs line-clamp-2 pl-2" style={{ ...font, color: C.ink2, borderLeft: `2px solid ${alpha(C.green, "66")}` }}>
              <b>{q.answer.authorName}:</b> {q.answer.content}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
