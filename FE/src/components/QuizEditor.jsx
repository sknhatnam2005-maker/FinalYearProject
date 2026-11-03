import React, { useState } from "react";
import { ArrowLeft, Plus, Trash2, Loader2, FileText, ClipboardPaste, ChevronUp, ChevronDown, Check } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import SubjectPicker, { rememberSubject } from "./SubjectPicker";
import VisibilityPicker, { loadLastVisibility } from "./VisibilityPicker";
import { MarkupPreview } from "./Markup";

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
        <ArrowLeft size={16} /> Quay lại
      </button>

      <div className="rounded-2xl p-5 space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="text-xl" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}>{quiz ? "Sửa quiz" : "Soạn quiz mới"}</div>
        {attachedDoc && (
          <div className="flex items-center gap-2 text-sm px-3 py-2 rounded-xl" style={{ ...font, background: alpha(C.green, "10"), color: C.ink2 }}>
            <FileText size={15} color={C.green} className="shrink-0" />
            <span className="truncate">Gắn vào tài liệu <b style={{ color: C.ink }}>{attachedDoc.name}</b> — quiz hiện ở cuối bài tài liệu trong Thư viện</span>
          </div>
        )}
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Tên quiz, vd. Kiểm tra nhanh chương 3 – Đạo hàm" className="w-full px-3 py-2.5 rounded-xl text-[15px] font-semibold outline-none" style={inputStyle} />
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={2} placeholder="Mô tả (không bắt buộc)" className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-none" style={inputStyle} />
        <div className="flex flex-wrap items-center gap-2">
          <SubjectPicker value={subject} onChange={setSubject} />
          <VisibilityPicker value={visibility} onChange={setVisibility} />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>{questions.length} câu hỏi</span>
        <button onClick={() => setPasteOpen((v) => !v)} className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}`, background: pasteOpen ? C.highlight : C.card }}>
          <ClipboardPaste size={13} /> Dán nhanh
        </button>
      </div>

      {pasteOpen && (
        <div className="rounded-2xl p-4 space-y-2" style={{ background: C.card, border: `1px dashed ${C.line}` }}>
          <p className="text-xs" style={{ ...font, color: C.mute }}>
            Mỗi câu cách nhau một dòng trống. Lựa chọn bắt đầu bằng <code style={mono}>A.</code> <code style={mono}>B.</code>… — thêm <code style={mono}>*</code> ở đầu đáp án đúng. Dòng bắt đầu bằng <code style={mono}>&gt;</code> là giải thích.
          </p>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={8}
            placeholder={"1. Đạo hàm của sin x là?\nA. -cos x\n*B. cos x\nC. sin x\n> Công thức đạo hàm cơ bản\n\n2. ..."}
            className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-y"
            style={{ ...inputStyle, ...mono }}
          />
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ ...font, color: C.mute }}>
              Nhận được <b style={{ color: C.ink }}>{parsed.length}</b> câu{parsed.some((q) => q.correct == null) && <span style={{ color: C.coral }}> · {parsed.filter((q) => q.correct == null).length} câu chưa đánh dấu đáp án đúng</span>}
            </span>
            <button onClick={applyPaste} disabled={!parsed.length} className="text-xs font-semibold px-4 py-1.5 rounded-full disabled:opacity-40" style={{ ...font, background: C.ink, color: C.paper }}>
              Thêm {parsed.length || ""} câu
            </button>
          </div>
        </div>
      )}

      {questions.map((q, i) => (
        <div key={i} className="rounded-2xl p-4 space-y-2.5" style={{ background: C.card, border: `1px solid ${q.correct == null && q.text.trim() ? alpha(C.mustard, "88") : C.line}` }}>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold" style={{ ...mono, color: C.mute }}>Câu {i + 1}</span>
            <span className="ml-auto flex items-center gap-0.5" style={{ color: C.mute }}>
              <button onClick={() => move(i, -1)} disabled={i === 0} className="p-1 hover:opacity-70 disabled:opacity-30" title="Lên"><ChevronUp size={15} /></button>
              <button onClick={() => move(i, 1)} disabled={i === questions.length - 1} className="p-1 hover:opacity-70 disabled:opacity-30" title="Xuống"><ChevronDown size={15} /></button>
              <button onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} disabled={questions.length === 1} className="p-1 hover:opacity-70 disabled:opacity-30" style={{ color: C.coral }} title="Xoá câu này"><Trash2 size={14} /></button>
            </span>
          </div>
          <textarea value={q.text} onChange={(e) => patch(i, { text: e.target.value })} rows={2} maxLength={1000} placeholder="Nội dung câu hỏi (hỗ trợ $công thức$ và code)" className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-y" style={inputStyle} />
          <MarkupPreview text={q.text} />
          <div className="space-y-1.5">
            {q.options.map((o, k) => {
              const isCorrect = q.correct === k;
              return (
                <div key={k} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => patch(i, { correct: k })}
                    title="Đánh dấu là đáp án đúng"
                    className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-bold"
                    style={{ ...mono, background: isCorrect ? C.green : C.paper, color: isCorrect ? "#fff" : C.mute, border: `1px solid ${isCorrect ? C.green : C.line}` }}
                  >
                    {isCorrect ? <Check size={14} /> : LETTERS[k]}
                  </button>
                  <input value={o} onChange={(e) => setOption(i, k, e.target.value)} maxLength={300} placeholder={`Lựa chọn ${LETTERS[k]}`} className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-sm outline-none" style={{ ...inputStyle, ...(isCorrect && { borderColor: C.green }) }} />
                  <button onClick={() => removeOption(i, k)} disabled={q.options.length <= 2} className="p-1 hover:opacity-70 disabled:opacity-20" style={{ color: C.mute }} title="Bỏ lựa chọn"><Trash2 size={13} /></button>
                </div>
              );
            })}
            {q.options.length < 6 && (
              <button onClick={() => patch(i, { options: [...q.options, ""] })} className="text-xs ml-9 hover:opacity-70" style={{ ...font, color: C.ink2 }}>
                + Thêm lựa chọn
              </button>
            )}
          </div>
          {q.correct == null && q.text.trim() && <div className="text-[11px]" style={{ ...font, color: C.mustardDeep }}>Bấm vào chữ cái để chọn đáp án đúng.</div>}
          <textarea value={q.explanation} onChange={(e) => patch(i, { explanation: e.target.value })} rows={1} maxLength={1000} placeholder="Giải thích đáp án (không bắt buộc, hiện sau khi trả lời)" className="w-full px-3 py-2 rounded-xl text-xs outline-none resize-y" style={inputStyle} />
        </div>
      ))}

      <button onClick={() => setQuestions((qs) => [...qs, blankQuestion()])} className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-sm font-semibold hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px dashed ${C.line}` }}>
        <Plus size={15} /> Thêm câu hỏi
      </button>

      {error && <div className="text-sm px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}
      <div className="flex justify-end gap-2">
        <button onClick={onCancel} className="text-sm font-semibold px-4 py-2 rounded-full hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>Huỷ</button>
        <button onClick={save} disabled={saving} className="flex items-center gap-1.5 text-sm font-semibold px-5 py-2 rounded-full hover:opacity-90 disabled:opacity-50" style={{ ...font, background: C.ink, color: C.paper }}>
          {saving && <Loader2 size={14} className="animate-spin" />} {quiz ? "Lưu thay đổi" : "Đăng quiz"}
        </button>
      </div>
    </div>
  );
}
