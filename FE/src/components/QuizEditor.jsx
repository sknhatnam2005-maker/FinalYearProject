import React, { useState } from "react";
import { ArrowLeft, Plus, Trash2, Loader2, FileText, ClipboardPaste, ChevronUp, ChevronDown, Check, Sparkles } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import { translate, useLang } from "../i18n";
import { useAssistant } from "./Assistant";
import SubjectPicker, { rememberSubject } from "./SubjectPicker";
import VisibilityPicker, { loadLastVisibility } from "./VisibilityPicker";
import { MarkupPreview, RichText } from "./Markup";

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const inputStyle = { ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink };
const LETTERS = "ABCDEF";
const blankQuestion = () => ({ text: "", options: ["", "", "", ""], correct: null, explanation: "" });

// Dán nhanh: mỗi câu cách nhau 1 dòng trống. Dòng lựa chọn bắt đầu bằng "A." / "B)" / "-"; dấu * ở đầu = đáp án đúng.
// Dòng bắt đầu bằng ">" là giải thích. Ví dụ:
//   Đạo hàm của sin x là?
//   A. -cos x
//   *B. cos x
//   > Công thức cơ bản
export function parseQuizText(text) {
  const OPTION = /^(\*)?\s*(?:[A-Fa-f][.)]|[-•])\s*(\*)?\s*(.+)$/;
  return text
    .split(/\n\s*\n/)
    .map((block) => {
      const q = { text: [], options: [], correct: null, explanation: [] };
      for (const raw of block.split("\n")) {
        const line = raw.trim();
        if (!line) continue;
        const m = line.match(OPTION);
        if (line.startsWith(">")) q.explanation.push(line.slice(1).trim());
        else if (m && (q.text.length || q.options.length)) {
          if (m[1] || m[2]) q.correct = q.options.length;
          q.options.push(m[3].trim());
        } else if (!q.options.length) q.text.push(line.replace(/^(câu\s*)?\d+[.):]\s*/i, ""));
      }
      return { text: q.text.join("\n"), options: q.options, correct: q.correct, explanation: q.explanation.join("\n") };
    })
    .filter((q) => q.text && q.options.length >= 2);
}

// quiz: null = tạo mới; doc: { postId, name, subject } khi soạn quiz cho một tài liệu
export default function QuizEditor({ quiz, doc, onCancel, onSaved }) {
  const [title, setTitle] = useState(quiz?.title || (doc ? `Quiz: ${doc.name.replace(/\.[a-z0-9]+$/i, "")}` : ""));
  const [description, setDescription] = useState(quiz?.description || "");
  const [subject, setSubject] = useState(quiz?.subject || doc?.subject || "");
  const [visibility, setVisibility] = useState(quiz?.visibility || loadLastVisibility);
  const [questions, setQuestions] = useState(() =>
    quiz?.questions?.length ? quiz.questions.map((q) => ({ ...q, options: [...q.options] })) : [blankQuestion(), blankQuestion()]
  );
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const attachedDoc = quiz?.doc || doc;

  // Soạn câu hỏi bằng AI (BE/assistant.js, tác vụ generate_quiz): từ chủ đề tự nhập hoặc từ tài liệu đang gắn
  const assistant = useAssistant();
  const { lang, t } = useLang();
  const [ai, setAi] = useState({ open: false, topic: "", count: 5, difficulty: "medium", source: attachedDoc?.postId ? "doc" : "topic", busy: false, error: "", result: null, picked: new Set() });
  const generateAi = async () => {
    setAi((s) => ({ ...s, busy: true, error: "" }));
    try {
      const useDoc = ai.source === "doc" && attachedDoc?.postId;
      const r = await api.assistantQuick("generate_quiz", { topic: ai.topic, subject, count: ai.count, difficulty: ai.difficulty, postId: useDoc ? attachedDoc.postId : undefined, lang });
      setAi((s) => ({ ...s, busy: false, result: r, picked: new Set(r.questions.map((_, i) => i)) }));
      if (!title.trim() && r.title) setTitle(r.title);
      if (!description.trim() && r.description) setDescription(r.description);
    } catch (err) {
      setAi((s) => ({ ...s, busy: false, error: t(err.message) }));
    }
  };
  const toggleAiPick = (i) =>
    setAi((s) => {
      const picked = new Set(s.picked);
      picked.has(i) ? picked.delete(i) : picked.add(i);
      return { ...s, picked };
    });
  const applyAi = () => {
    const chosen = ai.result.questions.filter((_, i) => ai.picked.has(i)).map((q) => ({ text: q.text, options: [...q.options], correct: q.correct, explanation: q.explanation || "" }));
    setQuestions((qs) => [...qs.filter((q) => q.text.trim() || q.options.some((o) => o.trim())), ...chosen]);
    setAi((s) => ({ ...s, open: false, result: null, picked: new Set() }));
  };

  const patch = (i, p) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const setOption = (i, k, v) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, options: q.options.map((o, x) => (x === k ? v : o)) } : q)));
  const removeOption = (i, k) =>
    setQuestions((qs) =>
      qs.map((q, j) => {
        if (j !== i) return q;
        const correct = q.correct === k ? null : q.correct > k ? q.correct - 1 : q.correct;
        return { ...q, options: q.options.filter((_, x) => x !== k), correct };
      })
    );
  const move = (i, d) =>
    setQuestions((qs) => {
      const a = [...qs];
      [a[i], a[i + d]] = [a[i + d], a[i]];
      return a;
    });

  const parsed = pasteText.trim() ? parseQuizText(pasteText) : [];
  const applyPaste = () => {
    // Bỏ các câu trống đang có rồi nối câu dán vào
    setQuestions((qs) => [...qs.filter((q) => q.text.trim() || q.options.some((o) => o.trim())), ...parsed.map((q) => ({ ...q, options: [...q.options, ...Array(Math.max(0, 2 - q.options.length)).fill("")] }))]);
    setPasteText("");
    setPasteOpen(false);
  };

  const save = async () => {
    // Câu trống hoàn toàn thì bỏ qua (như dòng trống trong bộ thẻ)
    const filled = questions.filter((q) => q.text.trim() || q.options.some((o) => o.trim()));
    const body = {
      title,
      description,
      subject,
      visibility,
      questions: filled.map((q) => ({ ...q, correct: q.correct ?? -1 })),
      ...(!quiz && doc && { postId: doc.postId }),
    };
    setSaving(true);
    setError("");
    try {
      const saved = quiz ? await api.updateQuiz(quiz._id, body) : await api.createQuiz(body);
      rememberSubject(subject);
      onSaved(saved);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <button onClick={onCancel} className="flex items-center gap-1.5 text-sm hover:opacity-70" style={{ ...font, color: C.ink2 }}>
        <ArrowLeft size={16} /> {translate("Quay lại")}
      </button>

      <div className="rounded-2xl p-5 space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="text-xl" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}>{quiz ? translate("Sửa quiz") : translate("Soạn quiz mới")}</div>
        {attachedDoc && (
          <div className="flex items-center gap-2 text-sm px-3 py-2 rounded-xl" style={{ ...font, background: alpha(C.green, "10"), color: C.ink2 }}>
            <FileText size={15} color={C.green} className="shrink-0" />
            <span className="truncate">{translate("Gắn vào tài liệu")} <b style={{ color: C.ink }}>{attachedDoc.name}</b> {translate("— quiz hiện ở cuối bài tài liệu trong Thư viện")}</span>
          </div>
        )}
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={translate("Tên quiz, vd. Kiểm tra nhanh chương 3 – Đạo hàm")} className="w-full px-3 py-2.5 rounded-xl text-[15px] font-semibold outline-none" style={inputStyle} />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} placeholder={translate("Mô tả (không bắt buộc)")} className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-none" style={inputStyle} />
        <div className="flex flex-wrap items-center gap-2">
          <SubjectPicker value={subject} onChange={setSubject} />
          <VisibilityPicker value={visibility} onChange={setVisibility} />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>{questions.length} {translate("câu hỏi")}</span>
        <div className="flex gap-2">
          <button onClick={() => setPasteOpen((v) => !v)} className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}`, background: pasteOpen ? C.highlight : C.card }}>
            <ClipboardPaste size={13} /> {translate("Dán nhanh")}
          </button>
          {assistant?.enabled && (
            <button
              onClick={() => setAi((s) => ({ ...s, open: !s.open, topic: s.topic || [title.replace(/^Quiz:\s*/i, ""), description].filter(Boolean).join(" — ") }))}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80"
              style={{ ...font, color: ai.open ? C.paper : C.greenDeep, background: ai.open ? C.green : alpha(C.green, "14"), border: `1px solid ${alpha(C.green, "66")}` }}
            >
              <Sparkles size={13} /> {t("Soạn bằng AI")}
            </button>
          )}
        </div>
      </div>

      {ai.open && (
        <div className="rounded-2xl p-4 space-y-3" style={{ background: C.card, border: `1px dashed ${alpha(C.green, "88")}` }}>
          <div className="flex items-center gap-2 text-sm font-semibold" style={{ ...font, color: C.ink }}>
            <Sparkles size={15} style={{ color: C.green }} /> {t("Soạn câu hỏi bằng AI")}
          </div>
          {attachedDoc?.postId && (
            <div className="flex gap-1">
              {[
                { key: "doc", label: t("Từ tài liệu đính kèm") },
                { key: "topic", label: t("Từ chủ đề tự nhập") },
              ].map((o) => (
                <button
                  key={o.key}
                  onClick={() => setAi((s) => ({ ...s, source: o.key }))}
                  className="flex-1 text-xs font-semibold px-2 py-1.5 rounded-lg"
                  style={{ ...font, background: ai.source === o.key ? C.ink : C.paper, color: ai.source === o.key ? C.paper : C.ink2, border: `1px solid ${ai.source === o.key ? C.ink : C.line}` }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
          <textarea
            value={ai.topic}
            onChange={(e) => setAi((s) => ({ ...s, topic: e.target.value }))}
            rows={3}
            maxLength={12000}
            placeholder={ai.source === "doc" && attachedDoc?.postId ? t("Chủ đề / yêu cầu thêm (không bắt buộc khi đã có tài liệu)") : t("Chủ đề hoặc dán nội dung, vd. 'Chương 3: Đạo hàm – Toán 11'")}
            className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-y"
            style={inputStyle}
          />
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs" style={{ ...font, color: C.ink2 }}>
              {t("Số câu")}
              <select value={ai.count} onChange={(e) => setAi((s) => ({ ...s, count: Number(e.target.value) }))} className="px-2 py-1 rounded-lg text-xs outline-none" style={inputStyle}>
                {[3, 5, 10, 15, 20].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-xs" style={{ ...font, color: C.ink2 }}>
              {t("Độ khó")}
              <select value={ai.difficulty} onChange={(e) => setAi((s) => ({ ...s, difficulty: e.target.value }))} className="px-2 py-1 rounded-lg text-xs outline-none" style={inputStyle}>
                {[
                  ["easy", t("Dễ")],
                  ["medium", t("Vừa")],
                  ["hard", t("Khó")],
                  ["mixed", t("Trộn")],
                ].map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            <button
              onClick={generateAi}
              disabled={ai.busy || (!(ai.source === "doc" && attachedDoc?.postId) && ai.topic.trim().length < 3)}
              className="ml-auto flex items-center gap-1.5 text-xs font-semibold px-4 py-1.5 rounded-full disabled:opacity-40"
              style={{ ...font, background: C.ink, color: C.paper }}
            >
              {ai.busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} {ai.result ? t("Tạo lại") : t("Soạn câu hỏi")}
            </button>
          </div>
          {ai.error && <div className="text-xs" style={{ ...font, color: C.coral }}>{ai.error}</div>}
          {ai.result && (
            <div className="space-y-2">
              <div className="text-xs" style={{ ...mono, color: C.mute }}>{t("Bỏ chọn câu không muốn thêm")}</div>
              <div className="max-h-80 overflow-y-auto space-y-1.5 pr-1">
                {ai.result.questions.map((q, i) => (
                  <label key={i} className="flex items-start gap-2 p-2.5 rounded-xl cursor-pointer" style={{ background: C.paper, border: `1px solid ${C.line}`, opacity: ai.picked.has(i) ? 1 : 0.5 }}>
                    <input type="checkbox" checked={ai.picked.has(i)} onChange={() => toggleAiPick(i)} className="mt-1" />
                    <span className="flex-1 min-w-0 text-[13px] space-y-1" style={font}>
                      <span className="block font-medium break-words" style={{ color: C.ink }}>{i + 1}. <RichText text={q.text} hashtags={false} /></span>
                      <span className="grid sm:grid-cols-2 gap-x-3">
                        {q.options.map((o, k) => (
                          <span key={k} className="break-words" style={{ color: k === q.correct ? C.green : C.ink2, fontWeight: k === q.correct ? 600 : 400 }}>
                            <span style={mono}>{LETTERS[k]}.</span> <RichText text={o} hashtags={false} />
                          </span>
                        ))}
                      </span>
                      {q.explanation && <span className="block text-xs" style={{ color: C.mute }}>→ <RichText text={q.explanation} hashtags={false} /></span>}
                    </span>
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-end gap-2">
                <button onClick={() => setAi((s) => ({ ...s, open: false, result: null }))} className="text-sm px-3 py-1.5 hover:opacity-70" style={{ ...font, color: C.mute }}>{translate("Huỷ")}</button>
                <button onClick={applyAi} disabled={!ai.picked.size} className="text-sm font-semibold px-4 py-1.5 rounded-full disabled:opacity-40" style={{ ...font, background: C.ink, color: C.paper }}>
                  {t("Thêm {n} câu", { n: ai.picked.size })}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {pasteOpen && (
        <div className="rounded-2xl p-4 space-y-2" style={{ background: C.card, border: `1px dashed ${C.line}` }}>
          <p className="text-xs" style={{ ...font, color: C.mute }}>
            {translate("Mỗi câu cách nhau một dòng trống. Lựa chọn bắt đầu bằng")} <code style={mono}>A.</code> <code style={mono}>B.</code>{translate("… — thêm")} <code style={mono}>*</code> {translate("ở đầu đáp án đúng. Dòng bắt đầu bằng")} <code style={mono}>&gt;</code> {translate("là giải thích.")}
          </p>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={8}
            placeholder={translate("1. Đạo hàm của sin x là?\nA. -cos x\n*B. cos x\nC. sin x\n> Công thức đạo hàm cơ bản\n\n2. ...")}
            className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-y"
            style={{ ...inputStyle, ...mono }}
          />
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ ...font, color: C.mute }}>
              {translate("Nhận được")} <b style={{ color: C.ink }}>{parsed.length}</b> {translate("câu")}{parsed.some((q) => q.correct == null) && <span style={{ color: C.coral }}> · {parsed.filter((q) => q.correct == null).length} {translate("câu chưa đánh dấu đáp án đúng")}</span>}
            </span>
            <button onClick={applyPaste} disabled={!parsed.length} className="text-xs font-semibold px-4 py-1.5 rounded-full disabled:opacity-40" style={{ ...font, background: C.ink, color: C.paper }}>
              {translate("Thêm")} {parsed.length || ""} {translate("câu")}
            </button>
          </div>
        </div>
      )}

      {questions.map((q, i) => (
        <div key={i} className="rounded-2xl p-4 space-y-2.5" style={{ background: C.card, border: `1px solid ${q.correct == null && q.text.trim() ? alpha(C.mustard, "88") : C.line}` }}>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold" style={{ ...mono, color: C.mute }}>{translate("Câu")} {i + 1}</span>
            <span className="ml-auto flex items-center gap-0.5" style={{ color: C.mute }}>
              <button onClick={() => move(i, -1)} disabled={i === 0} className="p-1 hover:opacity-70 disabled:opacity-30" title={translate("Lên")}><ChevronUp size={15} /></button>
              <button onClick={() => move(i, 1)} disabled={i === questions.length - 1} className="p-1 hover:opacity-70 disabled:opacity-30" title={translate("Xuống")}><ChevronDown size={15} /></button>
              <button onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} disabled={questions.length === 1} className="p-1 hover:opacity-70 disabled:opacity-30" style={{ color: C.coral }} title={translate("Xoá câu này")}><Trash2 size={14} /></button>
            </span>
          </div>
          <textarea value={q.text} onChange={(e) => patch(i, { text: e.target.value })} rows={2} maxLength={1000} placeholder={translate("Nội dung câu hỏi (hỗ trợ $công thức$ và code)")} className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-y" style={inputStyle} />
          <MarkupPreview text={q.text} />
          <div className="space-y-1.5">
            {q.options.map((o, k) => {
              const isCorrect = q.correct === k;
              return (
                <div key={k} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => patch(i, { correct: k })}
                    title={translate("Đánh dấu là đáp án đúng")}
                    className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-bold"
                    style={{ ...mono, background: isCorrect ? C.green : C.paper, color: isCorrect ? "#fff" : C.mute, border: `1px solid ${isCorrect ? C.green : C.line}` }}
                  >
                    {isCorrect ? <Check size={14} /> : LETTERS[k]}
                  </button>
                  <input value={o} onChange={(e) => setOption(i, k, e.target.value)} maxLength={300} placeholder={translate("Lựa chọn {k}", { k: LETTERS[k] })} className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-sm outline-none" style={{ ...inputStyle, ...(isCorrect && { borderColor: C.green }) }} />
                  <button onClick={() => removeOption(i, k)} disabled={q.options.length <= 2} className="p-1 hover:opacity-70 disabled:opacity-20" style={{ color: C.mute }} title={translate("Bỏ lựa chọn")}><Trash2 size={13} /></button>
                </div>
              );
            })}
            {q.options.length < 6 && (
              <button onClick={() => patch(i, { options: [...q.options, ""] })} className="text-xs ml-9 hover:opacity-70" style={{ ...font, color: C.ink2 }}>
                {translate("+ Thêm lựa chọn")}
              </button>
            )}
          </div>
          {q.correct == null && q.text.trim() && <div className="text-[11px]" style={{ ...font, color: C.mustardDeep }}>{translate("Bấm vào chữ cái để chọn đáp án đúng.")}</div>}
          <textarea value={q.explanation} onChange={(e) => patch(i, { explanation: e.target.value })} rows={1} maxLength={1000} placeholder={translate("Giải thích đáp án (không bắt buộc, hiện sau khi trả lời)")} className="w-full px-3 py-2 rounded-xl text-xs outline-none resize-y" style={inputStyle} />
        </div>
      ))}

      <button onClick={() => setQuestions((qs) => [...qs, blankQuestion()])} className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-sm font-semibold hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px dashed ${C.line}` }}>
        <Plus size={15} /> {translate("Thêm câu hỏi")}
      </button>

      {error && <div className="text-sm px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="text-sm font-semibold px-4 py-2 rounded-full hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>{translate("Huỷ")}</button>
        <button onClick={save} disabled={saving} className="flex items-center gap-1.5 text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-50" style={{ ...font, background: C.ink, color: C.paper }}>
          {saving && <Loader2 size={14} className="animate-spin" />} {quiz ? translate("Lưu thay đổi") : translate("Đăng quiz")}
        </button>
      </div>
    </div>
  );
}
