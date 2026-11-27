import React, { useState, useEffect, useRef, createContext, useContext } from "react";
import {
  ListChecks, Plus, Search, X, Loader2, ArrowLeft, Pencil, Trash2, FileText, Users, Trophy, Timer, CheckCircle2, XCircle, ChevronRight, RotateCcw, Layers, Play,
} from "lucide-react";
import { C, alpha } from "../constants";
import { api, timeAgo } from "../api";
import { subjectColor } from "../data";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import EmptyState from "./EmptyState";
import SubjectTag from "./SubjectTag";
import SubjectPicker from "./SubjectPicker";
import { VisibilityIcon } from "./VisibilityPicker";
import { RichText } from "./Markup";
import QuizEditor from "./QuizEditor";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif", color: C.ink };
const LETTERS = "ABCDEF";

const formatDuration = (ms) => {
  if (ms == null) return "—";
  const s = Math.round(ms / 1000);
  return s < 60 ? translate("{s} giây", { s }) : translate("{v} phút {v2} giây", { v: Math.floor(s / 60), v2: String(s % 60).padStart(2, "0") });
};
const scoreColor = (s) => (s >= 80 ? C.green : s >= 50 ? C.mustardDeep : C.coral);

// ---------- Mở quiz từ bất kỳ đâu (bài tài liệu trong bảng tin / Thư viện) ----------
const QuizLinkContext = createContext({ openQuiz: null, createQuizFor: null });
export const QuizLinkProvider = ({ openQuiz, createQuizFor, children }) => (
  <QuizLinkContext.Provider value={{ openQuiz, createQuizFor }}>{children}</QuizLinkContext.Provider>
);

// Khối cuối bài tài liệu: các quiz cộng đồng soạn cho tài liệu này + nút soạn thêm
export function PostQuizzes({ post }) {
  const { openQuiz, createQuizFor } = useContext(QuizLinkContext);
  const [quizzes, setQuizzes] = useState(null);
  const count = post.quizCount || 0;
  useEffect(() => {
    if (!count) return setQuizzes([]);
    api.getQuizzes({ postId: post._id }).then((r) => setQuizzes(r.quizzes)).catch(() => setQuizzes([]));
  }, [post._id, count]);
  if (!openQuiz) return null;
  const doc = (post.attachments || []).find((a) => a.kind !== "photo");

  return (
    <div className="mt-3 rounded-xl px-3 py-2.5" style={{ background: alpha(C.mustard, "0f"), border: `1px solid ${alpha(C.mustard, "40")}` }}>
      <div className="flex items-center gap-2">
        <ListChecks size={15} color={C.mustardDeep} className="shrink-0" />
        <span className="flex-1 text-xs font-semibold" style={{ ...font, color: C.ink }}>
          {count ? translate("{count} quiz cho tài liệu này", { count }) : translate("Đọc xong rồi? Kiểm tra lại bằng quiz")}
        </span>
        <button
          onClick={() => createQuizFor({ postId: post._id, subject: post.subject, name: doc?.name || translate("tài liệu") })}
          className="flex items-center gap-1 text-xs font-semibold hover:opacity-70 shrink-0"
          style={{ ...font, color: C.mustardDeep }}
        >
          <Plus size={13} /> {translate("Soạn quiz")}
        </button>
      </div>
      {quizzes?.length > 0 && (
        <div className="mt-2 space-y-1">
          {quizzes.slice(0, 5).map((q) => (
            <button
              key={q._id}
              onClick={() => openQuiz(q._id)}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left hover:opacity-80"
              style={{ background: C.card, border: `1px solid ${C.line}` }}
            >
              <Play size={13} color={C.green} className="shrink-0" />
              <span className="flex-1 min-w-0 truncate text-sm" style={{ ...font, color: C.ink }}>{q.title}</span>
              <span className="text-[11px] shrink-0" style={{ ...mono, color: C.mute }}>
                {q.questionCount} {translate("câu")}{q.playerCount > 0 && translate(" · {playerCount} người làm", { playerCount: q.playerCount })}
              </span>
              {q.myBest != null && (
                <span className="text-[11px] font-semibold shrink-0" style={{ ...mono, color: scoreColor(q.myBest) }}>{q.myBest}%</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Danh sách ----------
const TABS = [
  { key: "all", label: translate("Khám phá") },
  { key: "mine", label: translate("Của tôi") },
  { key: "done", label: translate("Đã làm") },
];
const EMPTY = {
  all: [translate("Chưa có quiz nào"), translate("Soạn quiz đầu tiên cho môn bạn giỏi, hoặc cho một tài liệu trong Thư viện.")],
  mine: [translate("Bạn chưa soạn quiz nào"), translate("Bấm \"Soạn quiz\" — có thể dán nhanh cả đề trắc nghiệm có sẵn.")],
  done: [translate("Bạn chưa làm quiz nào"), translate("Vào Khám phá để thử sức.")],
};

function QuizCard({ quiz, onOpen }) {
  const a = quiz.authorId;
  return (
    <button
      onClick={onOpen}
      className="text-left rounded-2xl p-4 flex flex-col gap-2.5 transition-transform hover:-translate-y-0.5 min-w-0"
      style={{ background: C.card, border: `1px solid ${C.line}`, borderTop: `3px solid ${subjectColor(quiz.subject)}` }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <SubjectTag name={quiz.subject} />
        {quiz.myBest != null && (
          <span className="ml-auto text-[11px] font-semibold px-1.5 py-0.5 rounded-md shrink-0" style={{ ...mono, color: scoreColor(quiz.myBest), background: alpha(scoreColor(quiz.myBest), "14") }}>
            {translate("Bạn:")} {quiz.myBest}%
          </span>
        )}
        <span className={`${quiz.myBest != null ? "" : "ml-auto"} shrink-0`} style={{ color: C.mute }}><VisibilityIcon value={quiz.visibility} /></span>
      </div>
      <div className="leading-snug line-clamp-2" style={{ ...serif, fontWeight: 600 }}>{quiz.title}</div>
      {quiz.docName && (
        <div className="flex items-center gap-1 text-xs min-w-0" style={{ ...font, color: C.ink2 }}>
          <FileText size={12} className="shrink-0" /> <span className="truncate">{quiz.docName}</span>
        </div>
      )}
      <div className="flex items-center gap-2.5 text-xs" style={{ ...mono, color: C.mute }}>
        <span>{quiz.questionCount} {translate("câu")}</span>
        {quiz.playerCount > 0 && <span className="flex items-center gap-1"><Users size={11} /> {quiz.playerCount}</span>}
        {quiz.avgScore != null && <span>TB {quiz.avgScore}%</span>}
      </div>
      <div className="flex items-center gap-2 mt-auto pt-1 min-w-0">
        <Avatar label={a?.name || "?"} size={20} color={a?.avatarColor} src={a?.avatarUrl} />
        <span className="text-xs truncate" style={{ ...font, color: C.ink2 }}>{a?.name}</span>
        <span className="text-[11px] ml-auto shrink-0" style={{ ...mono, color: C.mute }}>{timeAgo(quiz.updatedAt)}</span>
      </div>
    </button>
  );
}

function QuizList({ filters, setFilters, onOpen, onCreate }) {
  const { tab, subject, query } = filters;
  const set = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }));
  const [quizzes, setQuizzes] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const params = { scope: tab, subject, q: query.trim() };

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .getQuizzes(params)
        .then((r) => {
          if (id !== requestId.current) return;
          setQuizzes(r.quizzes);
          setHasMore(r.hasMore);
          setError("");
        })
        .catch((err) => id === requestId.current && setError(err.message))
        .finally(() => id === requestId.current && setLoading(false));
    }, query ? 300 : 0);
    return () => clearTimeout(t);
  }, [tab, subject, query]);

  const loadMore = async () => {
    try {
      const r = await api.getQuizzes({ ...params, before: quizzes[quizzes.length - 1].updatedAt });
      setQuizzes((qs) => [...qs, ...r.quizzes.filter((x) => !qs.some((y) => y._id === x._id))]);
      setHasMore(r.hasMore);
    } catch (err) {
      setError(err.message);
    }
  };

  const [emptyTitle, emptyBody] = query.trim() || subject ? [translate("Không tìm thấy quiz"), translate("Thử từ khoá hoặc môn học khác.")] : EMPTY[tab];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2 mb-1">
          <ListChecks size={20} color={C.mustardDeep} />
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>Quiz nhanh</div>
          <button onClick={onCreate} className="ml-auto flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full hover:opacity-90" style={{ ...font, background: C.ink, color: C.paper }}>
            <Plus size={15} /> {translate("Soạn quiz")}
          </button>
        </div>
        <p className="text-sm" style={{ ...font, color: C.mute }}>
          {translate("Trắc nghiệm theo môn do cộng đồng soạn. Biết đúng sai ngay sau mỗi câu kèm giải thích, câu sai có thể đưa vào thẻ ôn tập.")}
        </p>
        <div className="mt-4 flex flex-col sm:flex-row gap-2">
          <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
            <Search size={15} color={C.mute} />
            <input value={query} onChange={(e) => set("query")(e.target.value)} placeholder={translate("Tìm quiz theo tên...")} className="flex-1 min-w-0 bg-transparent outline-none text-sm" style={{ ...font, color: C.ink }} />
            {query && <button onClick={() => set("query")("")} style={{ color: C.mute }}><X size={15} /></button>}
          </div>
          <div className="flex items-center gap-1">
            <SubjectPicker all placeholder={translate("Lọc theo môn")} value={subject} onChange={set("subject")} />
            {subject && <button onClick={() => set("subject")("")} className="p-1.5 hover:opacity-70" style={{ color: C.mute }}><X size={15} /></button>}
          </div>
        </div>
      </div>

      <div className="flex gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => set("tab")(t.key)}
            className="text-xs font-semibold px-3 py-1.5 rounded-full"
            style={{ ...font, background: tab === t.key ? C.ink : C.card, color: tab === t.key ? C.paper : C.ink2, border: `1px solid ${tab === t.key ? C.ink : C.line}` }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}
      {loading ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin" color={C.mute} size={22} /></div>
      ) : quizzes.length ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {quizzes.map((q) => <QuizCard key={q._id} quiz={q} onOpen={() => onOpen(q._id)} />)}
          </div>
          {hasMore && (
            <div className="flex justify-center">
              <button onClick={loadMore} className="text-sm font-semibold px-4 py-2 rounded-full" style={{ ...font, background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>{translate("Xem thêm")}</button>
            </div>
          )}
        </>
      ) : (
        <EmptyState icon={ListChecks} title={emptyTitle} body={emptyBody} />
      )}
    </div>
  );
}

// ---------- Bảng xếp hạng ----------
function Leaderboard({ rows, currentUserId }) {
  if (!rows?.length) return <p className="text-sm" style={{ ...font, color: C.mute }}>{translate("Chưa ai làm quiz này. Hãy là người đầu tiên!")}</p>;
  return (
    <div className="space-y-1">
      {rows.map((r) => {
        const me = r.user._id === currentUserId;
        return (
          <div key={r.user._id} className="flex items-center gap-3 px-2 py-1.5 rounded-xl" style={{ background: me ? C.highlight : "transparent" }}>
            <span className="w-5 text-center text-xs font-bold shrink-0" style={{ ...mono, color: r.rank <= 3 ? C.mustard : C.mute }}>{r.rank}</span>
            <Avatar label={r.user.name} size={28} color={r.user.avatarColor} src={r.user.avatarUrl} />
            <span className="flex-1 min-w-0 truncate text-sm font-medium" style={{ ...font, color: C.ink }}>
              {r.user.name} {me && <span className="text-[10px] font-semibold" style={{ color: C.mustardDeep }}>{translate("Bạn")}</span>}
            </span>
            <span className="text-[11px] shrink-0" style={{ ...mono, color: C.mute }}>{formatDuration(r.durationMs)}</span>
            <span className="text-sm font-semibold w-11 text-right shrink-0" style={{ ...font, color: scoreColor(r.score) }}>{r.score}%</span>
          </div>
        );
      })}
    </div>
  );
}

// ---------- Giới thiệu quiz ----------
function QuizIntro({ quizId, currentUser, onBack, onStart, onEdit, onDeleted, onOpenPost, onOpenPerson }) {
  const [quiz, setQuiz] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.getQuiz(quizId).then(setQuiz).catch((err) => setError(err.message));
  }, [quizId]);

  if (error) return <div className="space-y-4"><BackButton onClick={onBack} /><EmptyState icon={ListChecks} title={translate("Không mở được quiz")} body={error} /></div>;
  if (!quiz) return <div className="flex justify-center py-10"><Loader2 className="animate-spin" color={C.mute} size={22} /></div>;
  const a = quiz.authorId;
  const remove = async () => {
    if (!window.confirm(translate("Xoá quiz \"{title}\"? Kết quả của mọi người với quiz này cũng sẽ mất.", { title: quiz.title }))) return;
    try {
      await api.deleteQuiz(quiz._id);
      onDeleted();
    } catch (err) {
      alert(err.message);
    }
  };
  const canDelete = quiz.isAuthor || currentUser?.isModerator;

  return (
    <div className="space-y-4">
      <BackButton onClick={onBack} />
      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}`, borderTop: `3px solid ${subjectColor(quiz.subject)}` }}>
        <div className="flex items-center gap-2 mb-2">
          <SubjectTag name={quiz.subject} />
          <span style={{ color: C.mute }}><VisibilityIcon value={quiz.visibility} /></span>
          <span className="ml-auto flex gap-1.5">
            {quiz.isAuthor && (
              <button onClick={async () => onEdit(await api.getQuiz(quiz._id, true))} className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80" style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}>
                <Pencil size={13} /> {translate("Sửa")}
              </button>
            )}
            {canDelete && (
              <button onClick={remove} className="p-1.5 rounded-full hover:opacity-80" style={{ color: C.coral, border: `1px solid ${C.line}` }} title={translate("Xoá quiz")}><Trash2 size={14} /></button>
            )}
          </span>
        </div>
        <div className="text-2xl leading-tight" style={{ ...serif, fontWeight: 700 }}>{quiz.title}</div>
        {quiz.description && <p className="text-sm mt-1.5 whitespace-pre-wrap" style={{ ...font, color: C.ink2 }}>{quiz.description}</p>}
        {quiz.doc && (
          <button onClick={() => onOpenPost(quiz.doc.postId)} className="mt-3 flex items-center gap-1.5 text-sm hover:opacity-80 min-w-0 max-w-full" style={{ ...font, color: C.green }}>
            <FileText size={14} className="shrink-0" /> <span className="truncate">{translate("Quiz cho tài liệu:")} {quiz.doc.name}</span>
          </button>
        )}
        <button onClick={() => !quiz.isAuthor && onOpenPerson(a)} className="flex items-center gap-2 mt-3 hover:opacity-80">
          <Avatar label={a.name} size={24} color={a.avatarColor} src={a.avatarUrl} />
          <span className="text-sm font-medium" style={{ ...font, color: C.ink }}>{a.name}</span>
          <RoleBadge role={a.role} />
          <span className="text-[11px]" style={{ ...mono, color: C.mute }}>{translate("· cập nhật")} {timeAgo(quiz.updatedAt)}</span>
        </button>

        <div className="grid grid-cols-3 gap-2 mt-4">
          {[
            [translate("Số câu"), quiz.questionCount, C.ink],
            [translate("Người đã làm"), quiz.playerCount, C.ink],
            [translate("Điểm của bạn"), quiz.myBest ? `${quiz.myBest.score}%` : "—", quiz.myBest ? scoreColor(quiz.myBest.score) : C.ink],
          ].map(([label, value, color]) => (
            <div key={label} className="rounded-xl px-3 py-2.5" style={{ background: C.paper }}>
              <div className="text-lg font-semibold" style={{ ...font, color }}>{value}</div>
              <div className="text-[11px]" style={{ ...font, color: C.mute }}>{label}</div>
            </div>
          ))}
        </div>
        <button onClick={() => onStart(quiz)} className="w-full mt-4 flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-semibold hover:opacity-90" style={{ ...font, background: C.mustard, color: "#1C2541" }}>
          <Play size={16} /> {quiz.myBest ? translate("Làm lại") : translate("Bắt đầu")} · {quiz.questionCount} {translate("câu")}
        </button>
      </div>

      <div className="rounded-2xl p-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide mb-3" style={{ ...mono, color: C.mute }}>
          <Trophy size={14} color={C.mustard} /> {translate("Bảng xếp hạng")}{quiz.avgScore != null && <span className="normal-case font-normal tracking-normal"> {translate("· điểm trung bình")} {quiz.avgScore}%</span>}
        </div>
        <Leaderboard rows={quiz.leaderboard} currentUserId={currentUser?.id} />
      </div>
    </div>
  );
}

function BackButton({ onClick, label = "Quiz nhanh" }) {
  return (
    <button onClick={onClick} className="flex items-center gap-1.5 text-sm hover:opacity-70" style={{ ...font, color: C.ink2 }}>
      <ArrowLeft size={16} /> {label}
    </button>
  );
}

// ---------- Làm bài: biết đúng/sai ngay sau mỗi câu ----------
function QuizPlay({ quiz, onExit, onFinished }) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState([]);
  const [feedback, setFeedback] = useState(null); // { picked, correct, correctIndex, explanation }
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const started = useRef(Date.now());
  const q = quiz.questions[index];
  const last = index === quiz.questions.length - 1;
  const correctSoFar = answers.filter((a) => a.correct).length;

  useEffect(() => {
    const t = setInterval(() => setElapsed(Date.now() - started.current), 1000);
    return () => clearInterval(t);
  }, []);

  const pick = async (choice) => {
    if (feedback || checking) return;
    setChecking(true);
    setError("");
    try {
      const r = await api.checkQuiz(quiz._id, index, choice);
      setFeedback({ picked: choice, ...r });
      setAnswers((a) => [...a, { picked: choice, correct: r.correct, correctIndex: r.correctIndex, explanation: r.explanation }]);
    } catch (err) {
      setError(err.message);
    } finally {
      setChecking(false);
    }
  };

  const next = async () => {
    if (!feedback) return;
    if (!last) {
      setIndex((i) => i + 1);
      setFeedback(null);
      return;
    }
    setSubmitting(true);
    try {
      const result = await api.submitQuiz(quiz._id, answers.map((a) => a.picked), Date.now() - started.current);
      onFinished(result);
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  // Phím 1–6 / A–F chọn đáp án, Enter sang câu tiếp
  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      const k = e.key.toUpperCase();
      const n = /^[1-6]$/.test(k) ? Number(k) - 1 : LETTERS.indexOf(k);
      if (!feedback && n >= 0 && n < q.options.length && k.length === 1) pick(n);
      else if (feedback && (e.key === "Enter" || e.code === "Space")) {
        e.preventDefault();
        next();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button onClick={() => (answers.length && !window.confirm(translate("Thoát giữa chừng? Bài làm sẽ không được lưu.")) ? null : onExit())} className="flex items-center gap-1.5 text-sm hover:opacity-70 shrink-0" style={{ ...font, color: C.ink2 }}>
          <ArrowLeft size={16} /> {translate("Thoát")}
        </button>
        <span className="flex-1 min-w-0 text-sm font-semibold truncate text-center" style={{ ...font, color: C.ink }}>{quiz.title}</span>
        <span className="flex items-center gap-1 text-xs shrink-0" style={{ ...mono, color: C.mute }}><Timer size={13} /> {formatDuration(elapsed)}</span>
      </div>
      <div>
        <div className="flex justify-between text-xs mb-1.5" style={{ ...mono, color: C.mute }}>
          <span>{translate("Câu")} {index + 1}/{quiz.questions.length}</span>
          <span>{translate("Đúng")} {correctSoFar}</span>
        </div>
        <div className="h-1.5 rounded-full overflow-hidden flex gap-0.5">
          {quiz.questions.map((_, i) => (
            <div key={i} className="flex-1 h-full" style={{ background: i < answers.length ? (answers[i].correct ? C.green : C.coral) : i === index ? C.mustard : C.line }} />
          ))}
        </div>
      </div>

      <div className="rounded-3xl p-6" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="text-lg whitespace-pre-wrap break-words" style={{ ...serif, fontWeight: 600 }}><RichText text={q.text} hashtags={false} /></div>
      </div>

      <div className="space-y-2">
        {q.options.map((o, k) => {
          const isPicked = feedback?.picked === k;
          const isCorrect = feedback && feedback.correctIndex === k;
          const color = isCorrect ? C.green : isPicked ? C.coral : null;
          return (
            <button
              key={k}
              onClick={() => pick(k)}
              disabled={!!feedback || checking}
              className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-left text-sm transition-colors"
              style={{ ...font, color: C.ink, background: color ? alpha(color, "18") : C.card, border: `1px solid ${color || C.line}`, opacity: feedback && !color ? 0.6 : 1 }}
            >
              <span className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0" style={{ ...mono, background: color || C.paper, color: color ? "#fff" : C.mute }}>
                {isCorrect ? <CheckCircle2 size={14} /> : isPicked ? <XCircle size={14} /> : LETTERS[k]}
              </span>
              <span className="flex-1 whitespace-pre-wrap break-words"><RichText text={o} hashtags={false} /></span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div className="rounded-2xl px-4 py-3 space-y-1" style={{ background: alpha(feedback.correct ? C.green : C.coral, "10"), border: `1px solid ${alpha(feedback.correct ? C.green : C.coral, "50")}` }}>
          <div className="text-sm font-semibold" style={{ ...font, color: feedback.correct ? C.greenDeep : C.coral }}>
            {feedback.correct ? translate("Chính xác!") : translate("Chưa đúng — đáp án là {v}", { v: LETTERS[feedback.correctIndex] })}
          </div>
          {feedback.explanation && (
            <div className="text-sm whitespace-pre-wrap break-words" style={{ ...font, color: C.ink2 }}><RichText text={feedback.explanation} hashtags={false} /></div>
          )}
        </div>
      )}
      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: alpha(C.coral, "1a"), color: C.coral }}>{error}</div>}
      {feedback && (
        <div className="flex justify-end">
          <button onClick={next} disabled={submitting} className="flex items-center gap-1 text-sm font-semibold px-5 py-2 rounded-full disabled:opacity-50" style={{ ...font, background: C.ink, color: C.paper }}>
            {submitting ? <Loader2 size={14} className="animate-spin" /> : null}
            {last ? translate("Xem kết quả") : translate("Câu tiếp")} <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- Kết quả ----------
function QuizResult({ quiz, result, currentUser, onRetry, onDone }) {
  const wrong = quiz.questions.map((q, i) => ({ q, r: result.results[i] })).filter(({ r }) => r.picked !== r.correctIndex);
  const [cardState, setCardState] = useState(null); // null | "saving" | { deck, added } | { error }
  const myRank = result.leaderboard.find((r) => r.user._id === currentUser?.id)?.rank;
  const isBest = result.best && result.best.score === result.score;

  // Câu sai → thẻ ôn tập (mặt trước: câu hỏi, mặt sau: đáp án đúng + giải thích), vào bộ "Ôn tập <môn>"
  const toCards = async () => {
    setCardState("saving");
    let deck = null;
    let added = 0;
    try {
      for (const { q, r } of wrong) {
        const back = `${q.options[r.correctIndex]}${r.explanation ? `\n\n${r.explanation}` : ""}`;
        try {
          // Không gửi postId: nhiều câu cùng một tài liệu sẽ bị coi là thẻ trùng nguồn
          ({ deck } = await api.createCardFromPost({ front: q.text, back, subject: quiz.subject }));
          added++;
        } catch (err) {
          if (!/đã có thẻ/.test(err.message)) throw err;
        }
      }
      setCardState({ deck, added });
    } catch (err) {
      setCardState({ error: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <BackButton onClick={onDone} label={quiz.title} />
      <div className="rounded-2xl p-6 text-center space-y-2" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="text-5xl font-bold" style={{ ...font, color: scoreColor(result.score) }}>{result.score}%</div>
        <div className="text-sm" style={{ ...font, color: C.ink2 }}>
          {translate("Đúng")} <b>{result.correct}/{result.total}</b> {translate("câu")}{result.leaderboard.length > 0 && myRank && <> {translate("· hạng")} <b>#{myRank}</b></>}
        </div>
        {isBest && result.best && <div className="text-xs font-semibold" style={{ ...font, color: C.mustardDeep }}>{translate("🏆 Điểm cao nhất của bạn với quiz này")}</div>}
        <div className="flex justify-center gap-2 pt-2">
          <button onClick={onRetry} className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full hover:opacity-80" style={{ ...font, color: C.ink, border: `1px solid ${C.line}` }}>
            <RotateCcw size={14} /> {translate("Làm lại")}
          </button>
          <button onClick={onDone} className="text-sm font-semibold px-5 py-2 rounded-full" style={{ ...font, background: C.ink, color: C.paper }}>Xong</button>
        </div>
      </div>

      {wrong.length > 0 && (
        <div className="rounded-2xl p-4 space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>{translate("Câu sai (")}{wrong.length})</span>
            {cardState?.deck ? (
              <span className="text-xs" style={{ ...font, color: C.green }}>{translate("✓ Đã thêm")} {cardState.added} {translate("thẻ vào \"")}{cardState.deck.title}"</span>
            ) : (
              <button onClick={toCards} disabled={cardState === "saving"} className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-90 disabled:opacity-50" style={{ ...font, background: C.green, color: "#fff" }} title={translate("Góc Học sẽ nhắc bạn ôn lại các câu này đúng lúc sắp quên")}>
                {cardState === "saving" ? <Loader2 size={12} className="animate-spin" /> : <Layers size={12} />} {translate("Đưa vào thẻ ôn tập")}
              </button>
            )}
          </div>
          {cardState?.error && <div className="text-xs" style={{ color: C.coral }}>{cardState.error}</div>}
          {wrong.map(({ q, r }, i) => (
            <div key={i} className="text-sm pt-3" style={{ ...font, borderTop: `1px dashed ${C.line}` }}>
              <div className="font-semibold whitespace-pre-wrap" style={{ color: C.ink }}><RichText text={q.text} hashtags={false} /></div>
              {r.picked != null && <div className="mt-1" style={{ color: C.coral }}><XCircle size={12} className="inline mr-1" /><RichText text={q.options[r.picked]} hashtags={false} /></div>}
              <div style={{ color: C.greenDeep }}><CheckCircle2 size={12} className="inline mr-1" /><RichText text={q.options[r.correctIndex]} hashtags={false} /></div>
              {r.explanation && <div className="mt-1 text-xs whitespace-pre-wrap" style={{ color: C.ink2 }}><RichText text={r.explanation} hashtags={false} /></div>}
            </div>
          ))}
        </div>
      )}

      <div className="rounded-2xl p-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide mb-3" style={{ ...mono, color: C.mute }}>
          <Trophy size={14} color={C.mustard} /> {translate("Bảng xếp hạng")}
        </div>
        <Leaderboard rows={result.leaderboard} currentUserId={currentUser?.id} />
      </div>
    </div>
  );
}

// ---------- Trang ----------
// intent từ ngoài: { kind: "open", quizId } | { kind: "create", doc: { postId, subject, name } }, kèm nonce
export default function QuizPage({ currentUser, intent, onOpenPost, onOpenPerson }) {
  const fromIntent = (i) => (i?.kind === "open" ? { kind: "intro", id: i.quizId } : i?.kind === "create" ? { kind: "edit", quiz: null, doc: i.doc } : { kind: "list" });
  const [screen, setScreen] = useState(() => fromIntent(intent));
  const [filters, setFilters] = useState({ tab: "all", subject: "", query: "" });
  useEffect(() => {
    if (intent) setScreen(fromIntent(intent));
  }, [intent?.nonce]);
  const go = (s) => {
    setScreen(s);
    window.scrollTo({ top: 0 });
  };

  if (screen.kind === "edit") {
    return (
      <QuizEditor
        quiz={screen.quiz}
        doc={screen.doc}
        onCancel={() => go(screen.quiz ? { kind: "intro", id: screen.quiz._id } : { kind: "list" })}
        onSaved={(q) => go({ kind: "intro", id: q._id })}
      />
    );
  }
  if (screen.kind === "play") {
    return (
      <QuizPlay
        key={screen.round}
        quiz={screen.quiz}
        onExit={() => go({ kind: "intro", id: screen.quiz._id })}
        onFinished={(result) => go({ kind: "result", quiz: screen.quiz, result })}
      />
    );
  }
  if (screen.kind === "result") {
    return (
      <QuizResult
        quiz={screen.quiz}
        result={screen.result}
        currentUser={currentUser}
        onRetry={() => go({ kind: "play", quiz: screen.quiz, round: Date.now() })}
        onDone={() => go({ kind: "intro", id: screen.quiz._id })}
      />
    );
  }
  if (screen.kind === "intro") {
    return (
      <QuizIntro
        key={screen.id}
        quizId={screen.id}
        currentUser={currentUser}
        onBack={() => go({ kind: "list" })}
        onStart={(quiz) => go({ kind: "play", quiz, round: Date.now() })}
        onEdit={(quiz) => go({ kind: "edit", quiz })}
        onDeleted={() => go({ kind: "list" })}
        onOpenPost={onOpenPost}
        onOpenPerson={onOpenPerson}
      />
    );
  }
  return <QuizList filters={filters} setFilters={setFilters} onOpen={(id) => go({ kind: "intro", id })} onCreate={() => go({ kind: "edit", quiz: null })} />;
}
