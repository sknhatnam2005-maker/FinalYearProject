import React, { useState, useEffect, useMemo, useRef } from "react";
import { ArrowLeft, RotateCcw, Check, X, ArrowLeftRight, Shuffle, Trophy, ChevronRight } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import { RichText } from "./Markup";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif", color: C.ink };

export const QUIZ_MIN_CARDS = 4;

export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Số đáp án khác nhau đủ để làm câu hỏi 4 lựa chọn không
export const canQuiz = (cards) => new Set(cards.map((c) => c.back)).size >= QUIZ_MIN_CARDS;

function Header({ title, onExit, children }) {
  return (
    <div className="flex items-center gap-3">
      <button onClick={onExit} className="flex items-center gap-1.5 text-sm hover:opacity-70 shrink-0" style={{ ...font, color: C.ink2 }}>
        <ArrowLeft size={16} /> {translate("Thoát")}
      </button>
      <span className="flex-1 min-w-0 text-sm font-semibold truncate text-center" style={{ ...font, color: C.ink }}>{title}</span>
      <span className="shrink-0 flex gap-1">{children}</span>
    </div>
  );
}

function ProgressBar({ value, color = C.ink }) {
  return (
    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: C.line }}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, value * 100)}%`, background: color, transition: "width .3s" }} />
    </div>
  );
}

function IconToggle({ active, onClick, title, children }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="p-2 rounded-full hover:opacity-80"
      style={{ color: active ? C.paper : C.ink2, background: active ? C.ink : "transparent", border: `1px solid ${active ? C.ink : C.line}` }}
    >
      {children}
    </button>
  );
}

// Lật xem cả bộ (luyện tự do, không ảnh hưởng lịch ôn — lịch ôn dùng ReviewSession trong SrsReview.jsx).
// Thẻ "Chưa nhớ" được đưa xuống cuối hàng để gặp lại ngay trong lượt này
export function StudySession({ deck, onExit }) {
  const startCards = deck.cards;
  const [shuffled, setShuffled] = useState(true);
  const [reversed, setReversed] = useState(false);
  const [queue, setQueue] = useState(() => shuffle(startCards));
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [knownIds, setKnownIds] = useState(() => new Set());
  const [againCount, setAgainCount] = useState(0);
  const [error, setError] = useState("");
  const changed = useRef(false);

  const card = queue[index];
  const done = !card;

  const restart = (order = shuffled) => {
    setQueue(order ? shuffle(startCards) : startCards);
    setIndex(0);
    setFlipped(false);
    setKnownIds(new Set());
    setAgainCount(0);
  };

  const answer = (known) => {
    if (!card || !flipped) return;
    changed.current = true;
    if (known) setKnownIds((s) => new Set(s).add(card._id));
    else {
      setAgainCount((n) => n + 1);
      setQueue((q) => [...q, card]);
    }
    setFlipped(false);
    setIndex((i) => i + 1);
  };

  // Phím tắt: Space lật thẻ, ← / 1 chưa nhớ, → / 2 đã nhớ
  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if (e.code === "Space") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "ArrowLeft" || e.key === "1") answer(false);
      else if (e.key === "ArrowRight" || e.key === "2") answer(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const exit = () => onExit(changed.current);
  const front = reversed ? card?.back : card?.front;
  const back = reversed ? card?.front : card?.back;

  if (done) {
    return (
      <div className="space-y-4">
        <Header title={deck.title} onExit={exit} />
        <div className="rounded-2xl p-8 text-center space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
          <div className="text-4xl">🎉</div>
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>{translate("Xong lượt lật thẻ!")}</div>
          <p className="text-sm" style={{ ...font, color: C.ink2 }}>
            {translate("Bạn đã nhớ")} <b>{knownIds.size}</b> {translate("thẻ")}{againCount > 0 && <>{translate(", ôn lại")} <b>{againCount}</b> {translate("lần những thẻ chưa nhớ")}</>}.
          </p>
          <p className="text-xs" style={{ ...font, color: C.mute }}>{translate("Lượt lật thẻ tự do không đổi lịch ôn. Dùng \"Ôn tập\" để Góc Học nhắc lại đúng lúc sắp quên.")}</p>
          <div className="flex justify-center gap-2 pt-2">
            <button onClick={() => restart()} className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full hover:opacity-80" style={{ ...font, color: C.ink, border: `1px solid ${C.line}` }}>
              <RotateCcw size={14} /> {translate("Ôn lại")}
            </button>
            <button onClick={exit} className="text-sm font-semibold px-5 py-2 rounded-full" style={{ ...font, background: C.ink, color: C.paper }}>
              Xong
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Header title={deck.title} onExit={exit}>
        <IconToggle
          active={shuffled}
          title={translate("Xáo trộn thẻ")}
          onClick={() => {
            setShuffled(!shuffled);
            restart(!shuffled);
          }}
        >
          <Shuffle size={15} />
        </IconToggle>
        <IconToggle active={reversed} title={translate("Hiện mặt sau trước")} onClick={() => { setReversed(!reversed); setFlipped(false); }}>
          <ArrowLeftRight size={15} />
        </IconToggle>
      </Header>

      <div>
        <div className="flex justify-between text-xs mb-1.5" style={{ ...mono, color: C.mute }}>
          <span>{translate("Thẻ")} {Math.min(index + 1, queue.length)}/{queue.length}</span>
          <span>{translate("Đã nhớ")} {knownIds.size}/{startCards.length}</span>
        </div>
        <ProgressBar value={knownIds.size / startCards.length} color={C.green} />
      </div>

      <div style={{ perspective: 1200 }}>
        {/* div thay vì button: Space trên nút đang focus sẽ lật thêm lần nữa */}
        <div
          role="button"
          onClick={() => setFlipped((f) => !f)}
          className="relative w-full block cursor-pointer select-none"
          style={{ height: 300, transformStyle: "preserve-3d", transition: "transform .45s", transform: flipped ? "rotateY(180deg)" : "none" }}
        >
          {[front, back].map((text, side) => (
            <div
              key={side}
              className="absolute inset-0 rounded-3xl p-6 flex flex-col items-center justify-center overflow-auto"
              style={{
                background: side ? C.paper : C.card,
                border: `1px solid ${C.line}`,
                boxShadow: "0 6px 24px rgba(28,37,65,.08)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                transform: side ? "rotateY(180deg)" : "none",
              }}
            >
              <span className="absolute top-4 left-5 text-[10px] font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>
                {side ? translate("Mặt sau") : translate("Mặt trước")}
              </span>
              <span className="text-xl sm:text-2xl whitespace-pre-wrap break-words max-w-full" style={{ ...serif, fontWeight: 600 }}>
                <RichText text={text} hashtags={false} />
              </span>
              {!side && <span className="absolute bottom-4 text-xs" style={{ ...font, color: C.mute }}>{translate("Bấm vào thẻ hoặc phím Space để lật")}</span>}
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => answer(false)}
          disabled={!flipped}
          className="flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-semibold disabled:opacity-40"
          style={{ ...font, background: `${alpha(C.coral, "14")}`, color: C.coral, border: `1px solid ${alpha(C.coral, "55")}` }}
        >
          <X size={16} /> {translate("Chưa nhớ")} <span className="hidden sm:inline text-[11px] opacity-60" style={mono}>←</span>
        </button>
        <button
          onClick={() => answer(true)}
          disabled={!flipped}
          className="flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-semibold disabled:opacity-40"
          style={{ ...font, background: `${alpha(C.green, "14")}`, color: C.greenDeep, border: `1px solid ${alpha(C.green, "55")}` }}
        >
          <Check size={16} /> {translate("Đã nhớ")} <span className="hidden sm:inline text-[11px] opacity-60" style={mono}>→</span>
        </button>
      </div>
      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}
    </div>
  );
}

// Tạo câu hỏi trắc nghiệm 4 đáp án từ các thẻ trong bộ
function buildQuiz(cards, count, reversed) {
  const ask = (c) => (reversed ? c.back : c.front);
  const ans = (c) => (reversed ? c.front : c.back);
  const answers = [...new Set(cards.map(ans))];
  return shuffle(cards)
    .slice(0, count)
    .map((c) => {
      const correct = ans(c);
      const options = shuffle([correct, ...shuffle(answers.filter((a) => a !== correct)).slice(0, 3)]);
      return { card: c, prompt: ask(c), options, correct };
    });
}

const COUNTS = [10, 20, 0]; // 0 = tất cả

export function QuizSession({ deck, onExit }) {
  const [setup, setSetup] = useState({ count: 10, reversed: false });
  const [questions, setQuestions] = useState(null);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState(null);
  const [answers, setAnswers] = useState([]); // { question, picked }
  const [result, setResult] = useState(null); // { score, best }
  const [error, setError] = useState("");
  const changed = useRef(false);

  const reversedOk = setup.reversed ? new Set(deck.cards.map((c) => c.front)).size >= QUIZ_MIN_CARDS : true;

  const begin = () => {
    const n = setup.count ? Math.min(setup.count, deck.cards.length) : deck.cards.length;
    setQuestions(buildQuiz(deck.cards, n, setup.reversed));
    setIndex(0);
    setPicked(null);
    setAnswers([]);
    setResult(null);
    setError("");
  };

  const q = questions?.[index];
  const finished = questions && index >= questions.length;

  const pick = (option) => {
    if (picked !== null) return;
    setPicked(option);
    setAnswers((a) => [...a, { question: q, picked: option }]);
  };

  const next = () => {
    if (picked === null) return;
    setPicked(null);
    setIndex((i) => i + 1);
  };

  // Hết câu: lưu điểm; câu sai tính như bấm "Lại" trong lịch ôn để gặp lại sớm
  useEffect(() => {
    if (!finished || result) return;
    const correct = answers.filter((a) => a.picked === a.question.correct).length;
    changed.current = true;
    api
      .saveQuizResult(deck._id, correct, answers.length)
      .then(setResult)
      .catch((err) => {
        setError(err.message);
        setResult({ score: Math.round((correct / answers.length) * 100) });
      });
    answers.filter((a) => a.picked !== a.question.correct).forEach((a) => api.srsReview(deck._id, a.question.card._id, 1).catch(() => {}));
  }, [finished]);

  // Phím tắt: 1–4 chọn đáp án, Enter sang câu tiếp
  useEffect(() => {
    if (!q) return;
    const onKey = (e) => {
      const n = Number(e.key);
      if (n >= 1 && n <= q.options.length) pick(q.options[n - 1]);
      else if (e.key === "Enter") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const exit = () => onExit(changed.current);

  if (!questions) {
    return (
      <div className="space-y-4">
        <Header title={deck.title} onExit={exit} />
        <div className="rounded-2xl p-6 space-y-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>{translate("Quiz trắc nghiệm")}</div>
          <div>
            <div className="text-xs font-semibold mb-2" style={{ ...mono, color: C.mute }}>{translate("SỐ CÂU")}</div>
            <div className="flex gap-1.5">
              {COUNTS.filter((n) => n === 0 || n < deck.cards.length).map((n) => (
                <Choice key={n} active={setup.count === n} onClick={() => setSetup((s) => ({ ...s, count: n }))}>
                  {n || translate("Tất cả ({length})", { length: deck.cards.length })}
                </Choice>
              ))}
            </div>
          </div>
          <div>
            <div className="text-xs font-semibold mb-2" style={{ ...mono, color: C.mute }}>{translate("HỎI BẰNG")}</div>
            <div className="flex gap-1.5">
              <Choice active={!setup.reversed} onClick={() => setSetup((s) => ({ ...s, reversed: false }))}>{translate("Mặt trước → chọn mặt sau")}</Choice>
              <Choice active={setup.reversed} onClick={() => setSetup((s) => ({ ...s, reversed: true }))}>{translate("Mặt sau → chọn mặt trước")}</Choice>
            </div>
            {!reversedOk && <p className="text-xs mt-2" style={{ ...font, color: C.coral }}>{translate("Bộ này chưa đủ")} {QUIZ_MIN_CARDS} {translate("mặt trước khác nhau để hỏi ngược.")}</p>}
          </div>
          <button
            onClick={begin}
            disabled={!reversedOk}
            className="w-full py-3 rounded-2xl text-sm font-semibold disabled:opacity-40"
            style={{ ...font, background: C.ink, color: C.paper }}
          >
            {translate("Bắt đầu")}
          </button>
        </div>
      </div>
    );
  }

  if (finished) {
    const wrong = answers.filter((a) => a.picked !== a.question.correct);
    const score = result?.score;
    return (
      <div className="space-y-4">
        <Header title={deck.title} onExit={exit} />
        <div className="rounded-2xl p-8 text-center space-y-2" style={{ background: C.card, border: `1px solid ${C.line}` }}>
          <Trophy size={34} className="mx-auto" color={C.mustard} fill={score >= 80 ? C.mustard : "none"} />
          <div className="text-4xl" style={{ ...serif, fontWeight: 700 }}>{score ?? "…"}%</div>
          <p className="text-sm" style={{ ...font, color: C.ink2 }}>
            {translate("Đúng")} <b>{answers.length - wrong.length}</b>/{answers.length} {translate("câu")}
            {result?.best != null && <> {translate("· Cao nhất:")} <b>{result.best}%</b></>}
          </p>
          {error && <p className="text-xs" style={{ ...font, color: C.coral }}>{translate("Không lưu được điểm:")} {error}</p>}
          <div className="flex justify-center gap-2 pt-3">
            <button onClick={begin} className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full hover:opacity-80" style={{ ...font, color: C.ink, border: `1px solid ${C.line}` }}>
              <RotateCcw size={14} /> {translate("Làm lại")}
            </button>
            <button onClick={exit} className="text-sm font-semibold px-5 py-2 rounded-full" style={{ ...font, background: C.ink, color: C.paper }}>
              Xong
            </button>
          </div>
        </div>
        {wrong.length > 0 && (
          <div className="rounded-2xl p-5 space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
            <div className="text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>{translate("Câu trả lời sai (")}{wrong.length})</div>
            {wrong.map((a, i) => (
              <div key={i} className="text-sm pb-3 last:pb-0" style={{ ...font, borderBottom: i < wrong.length - 1 ? `1px dashed ${C.line}` : "none" }}>
                <div className="font-semibold whitespace-pre-wrap" style={{ color: C.ink }}><RichText text={a.question.prompt} hashtags={false} /></div>
                <div className="mt-1 whitespace-pre-wrap" style={{ color: C.coral }}><X size={12} className="inline mr-1" /><RichText text={a.picked} hashtags={false} /></div>
                <div className="whitespace-pre-wrap" style={{ color: C.greenDeep }}><Check size={12} className="inline mr-1" /><RichText text={a.question.correct} hashtags={false} /></div>
              </div>
            ))}
            <p className="text-xs" style={{ ...font, color: C.mute }}>{translate("Những thẻ này đã được đưa vào lịch ôn lại sớm (như bấm \"Lại\").")}</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Header title={deck.title} onExit={exit} />
      <div>
        <div className="flex justify-between text-xs mb-1.5" style={{ ...mono, color: C.mute }}>
          <span>{translate("Câu")} {index + 1}/{questions.length}</span>
          <span>{translate("Đúng")} {answers.filter((a) => a.picked === a.question.correct).length}</span>
        </div>
        <ProgressBar value={index / questions.length} />
      </div>

      <div className="rounded-3xl p-6 min-h-[140px] flex items-center justify-center text-center" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <span className="text-xl sm:text-2xl whitespace-pre-wrap break-words" style={{ ...serif, fontWeight: 600 }}><RichText text={q.prompt} hashtags={false} /></span>
      </div>

      <div className="grid sm:grid-cols-2 gap-2">
        {q.options.map((o, i) => {
          const isCorrect = o === q.correct;
          const reveal = picked !== null;
          const color = reveal && isCorrect ? C.green : reveal && o === picked ? C.coral : null;
          return (
            <button
              key={o}
              onClick={() => pick(o)}
              disabled={reveal}
              className="flex items-start gap-3 p-4 rounded-2xl text-left text-sm"
              style={{
                ...font,
                background: color ? `${alpha(color, "18")}` : C.card,
                border: `1.5px solid ${color || C.line}`,
                color: C.ink,
                opacity: reveal && !color ? 0.6 : 1,
              }}
            >
              <span className="w-5 h-5 rounded-md flex items-center justify-center text-[11px] font-semibold shrink-0" style={{ ...mono, background: C.paper, color: C.mute }}>
                {i + 1}
              </span>
              <span className="flex-1 whitespace-pre-wrap break-words"><RichText text={o} hashtags={false} /></span>
              {reveal && isCorrect && <Check size={16} color={C.green} className="shrink-0" />}
              {reveal && !isCorrect && o === picked && <X size={16} color={C.coral} className="shrink-0" />}
            </button>
          );
        })}
      </div>

      {picked !== null && (
        <div className="flex justify-end">
          <button onClick={next} className="flex items-center gap-1 text-sm font-semibold px-5 py-2 rounded-full" style={{ ...font, background: C.ink, color: C.paper }}>
            {index + 1 < questions.length ? translate("Câu tiếp") : translate("Xem kết quả")} <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

function Choice({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className="text-xs font-semibold px-3 py-1.5 rounded-full"
      style={{ ...font, background: active ? C.ink : C.card, color: active ? C.paper : C.ink2, border: `1px solid ${active ? C.ink : C.line}` }}
    >
      {children}
    </button>
  );
}
