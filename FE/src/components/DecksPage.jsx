import React, { useState, useEffect, useRef } from "react";
import { Layers, Plus, Search, X, Loader2, ArrowLeft, Pencil, Trash2, Copy, BookOpenCheck, ListChecks, Users, ExternalLink, RotateCw } from "lucide-react";
import { C, alpha, BRAND } from "../constants";
import { api, timeAgo } from "../api";
import { subjectColor } from "../data";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import EmptyState from "./EmptyState";
import SubjectTag from "./SubjectTag";
import SubjectPicker from "./SubjectPicker";
import { VisibilityIcon } from "./VisibilityPicker";
import DeckEditor from "./DeckEditor";
import { StudySession, QuizSession, canQuiz, QUIZ_MIN_CARDS } from "./DeckStudy";
import { ReviewSession, TodayPanel, formatInterval, formatDue } from "./SrsReview";
import { RichText } from "./Markup";

import { translate } from "../i18n";
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const serif = { fontFamily: "'Fraunces', serif", color: C.ink };

const TABS = [
  { key: "all", label: translate("Khám phá") },
  { key: "mine", label: translate("Của tôi") },
  { key: "studied", label: translate("Đang học") },
];
const EMPTY = {
  all: [translate("Chưa có bộ thẻ nào"), translate("Hãy tạo bộ thẻ đầu tiên cho môn bạn đang học.")],
  mine: [translate("Bạn chưa tạo bộ thẻ nào"), translate("Bấm \"Tạo bộ thẻ\" để soạn thẻ ôn tập, hoặc dán nhanh danh sách từ vựng có sẵn.")],
  studied: [translate("Chưa ôn bộ thẻ nào của người khác"), translate("Vào mục Khám phá để tìm bộ thẻ theo môn.")],
};

function MasteryBar({ progress }) {
  const { total, mastered, learning } = progress;
  return (
    <div className="h-1.5 rounded-full overflow-hidden flex" style={{ background: C.line }}>
      <div style={{ width: `${(mastered / total) * 100}%`, background: C.green }} />
      <div style={{ width: `${(learning / total) * 100}%`, background: C.mustard }} />
    </div>
  );
}

function DeckCard({ deck, onOpen }) {
  const owner = deck.ownerId;
  const p = deck.progress;
  return (
    <button
      onClick={onOpen}
      className="text-left rounded-2xl p-4 flex flex-col gap-2.5 transition-transform hover:-translate-y-0.5 min-w-0"
      style={{ background: C.card, border: `1px solid ${C.line}`, borderTop: `3px solid ${subjectColor(deck.subject)}` }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <SubjectTag name={deck.subject} />
        <span className="ml-auto shrink-0" style={{ color: C.mute }}><VisibilityIcon value={deck.visibility} /></span>
      </div>
      <div className="leading-snug line-clamp-2" style={{ ...serif, fontWeight: 600 }}>{deck.title}</div>
      <div className="flex items-center gap-2 text-xs" style={{ ...mono, color: C.mute }}>
        <span>{deck.cardCount} {translate("thẻ")}</span>
        {deck.studyCount > 0 && <span className="flex items-center gap-1"><Users size={11} /> {deck.studyCount}</span>}
      </div>
      {p.started && (
        <div className="space-y-1">
          <MasteryBar progress={p} />
          <div className="flex justify-between text-[11px]" style={{ ...font, color: C.mute }}>
            <span>{translate("Đã thuộc")} {p.mastered}/{p.total}</span>
            {p.due > 0 ? <span style={{ color: C.coral }}>{p.due} {translate("thẻ đến hạn")}</span> : p.new > 0 && <span>{p.new} {translate("thẻ mới")}</span>}
          </div>
        </div>
      )}
      <div className="flex items-center gap-2 mt-auto pt-1 min-w-0">
        <Avatar label={owner?.name || "?"} size={20} color={owner?.avatarColor} src={owner?.avatarUrl} />
        <span className="text-xs truncate" style={{ ...font, color: C.ink2 }}>{owner?.name}</span>
        <span className="text-[11px] ml-auto shrink-0" style={{ ...mono, color: C.mute }}>{timeAgo(deck.updatedAt)}</span>
      </div>
    </button>
  );
}

// Bộ lọc nằm ở DecksPage để mở chi tiết rồi quay lại vẫn giữ nguyên tab / môn / từ khoá
function DeckList({ filters, setFilters, onOpen, onCreate, summary, onReviewAll, onReviewDeck }) {
  const { tab, subject, query } = filters;
  const setTab = (tab) => setFilters((f) => ({ ...f, tab }));
  const setSubject = (subject) => setFilters((f) => ({ ...f, subject }));
  const setQuery = (query) => setFilters((f) => ({ ...f, query }));
  const [decks, setDecks] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const params = { scope: tab, subject, q: query.trim() };

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    const t = setTimeout(() => {
      api
        .getDecks(params)
        .then((r) => {
          if (id !== requestId.current) return;
          setDecks(r.decks);
          setHasMore(r.hasMore);
          setError("");
        })
        .catch((err) => id === requestId.current && setError(err.message))
        .finally(() => id === requestId.current && setLoading(false));
    }, query ? 300 : 0);
    return () => clearTimeout(t);
  }, [tab, subject, query]);

  const loadMore = async () => {
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const r = await api.getDecks({ ...params, before: decks[decks.length - 1].updatedAt });
      if (id !== requestId.current) return;
      setDecks((ds) => [...ds, ...r.decks.filter((d) => !ds.some((x) => x._id === d._id))]);
      setHasMore(r.hasMore);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingMore(false);
    }
  };

  const [emptyTitle, emptyBody] = query.trim() || subject ? [translate("Không tìm thấy bộ thẻ"), translate("Thử từ khoá hoặc môn học khác.")] : EMPTY[tab];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2 mb-1">
          <Layers size={20} color={C.green} />
          <div className="text-xl" style={{ ...serif, fontWeight: 700 }}>{translate("Thẻ ôn tập")}</div>
          <button
            onClick={onCreate}
            className="ml-auto flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full hover:opacity-90"
            style={{ ...font, background: C.ink, color: C.paper }}
          >
            <Plus size={15} /> <span className="hidden sm:inline">{translate("Tạo bộ thẻ")}</span><span className="sm:hidden">{translate("Tạo")}</span>
          </button>
        </div>
        <p className="text-sm" style={{ ...font, color: C.mute }}>
          {translate("Soạn flashcard theo môn hoặc tạo thẻ từ bài viết, câu trả lời hay. Góc Học tính lịch ôn kiểu Anki và nhắc bạn ôn lại đúng lúc sắp quên.")}
        </p>
        <div className="mt-4 flex flex-col sm:flex-row gap-2">
          <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: C.paper, border: `1px solid ${C.line}` }}>
            <Search size={15} color={C.mute} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={translate("Tìm bộ thẻ theo tên...")}
              className="flex-1 min-w-0 bg-transparent outline-none text-sm"
              style={{ ...font, color: C.ink }}
            />
            {query && (
              <button onClick={() => setQuery("")} className="hover:opacity-70" style={{ color: C.mute }} title={translate("Xoá tìm kiếm")}>
                <X size={15} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <SubjectPicker all placeholder={translate("Lọc theo môn")} value={subject} onChange={setSubject} />
            {subject && (
              <button onClick={() => setSubject("")} className="p-1.5 hover:opacity-70" style={{ color: C.mute }} title={translate("Bỏ lọc môn")}>
                <X size={15} />
              </button>
            )}
          </div>
        </div>
      </div>

      <TodayPanel summary={summary} onReviewAll={onReviewAll} onReviewDeck={onReviewDeck} />

      <div className="flex gap-1.5 overflow-x-auto">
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
          </button>
        ))}
      </div>

      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="animate-spin" color={C.mute} size={22} />
        </div>
      ) : decks.length ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {decks.map((d) => (
              <DeckCard key={d._id} deck={d} onOpen={() => onOpen(d._id)} />
            ))}
          </div>
          {hasMore && (
            <div className="flex justify-center">
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="flex items-center gap-1.5 text-sm font-semibold px-4 py-2 rounded-full disabled:opacity-50"
                style={{ ...font, background: C.card, color: C.ink, border: `1px solid ${C.line}` }}
              >
                {loadingMore && <Loader2 size={14} className="animate-spin" />} {translate("Xem thêm")}
              </button>
            </div>
          )}
        </>
      ) : (
        <EmptyState icon={Layers} title={emptyTitle} body={emptyBody} />
      )}
    </div>
  );
}

// Trạng thái ôn của một thẻ: Mới / Đang học / interval hiện tại (≥ 21 ngày = đã thuộc)
function CardStatus({ p }) {
  const [label, color, title] = !p || p.state === "new"
    ? [translate("Mới"), C.mute, translate("Chưa học")]
    : p.state !== "review"
    ? [translate("Đang học"), C.coral, p.lapses ? translate("Quên {lapses} lần, đang học lại", { lapses: p.lapses }) : translate("Đang học các bước đầu")]
    : [formatInterval(p.interval * 86_400_000), p.interval >= 21 ? C.green : C.mustardDeep, translate("Ôn lại {v}{v2}", { v: formatDue(p.due), v2: p.lapses ? translate(" · đã quên {lapses} lần", { lapses: p.lapses }) : "" })];
  return (
    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap" style={{ ...mono, color, background: alpha(color, "14") }} title={title}>
      {label}
    </span>
  );
}

function DeckDetail({ deckId, reloadKey, onBack, onEdit, onReview, onStudy, onQuiz, onDeleted, onCopied, onOpenPerson, onOpenPost }) {
  const [deck, setDeck] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.getDeck(deckId).then(setDeck).catch((err) => setError(err.message));
  }, [deckId, reloadKey]);

  if (error) {
    return (
      <div className="space-y-4">
        <BackButton onClick={onBack} />
        <EmptyState icon={Layers} title={translate("Không mở được bộ thẻ")} body={error} />
      </div>
    );
  }
  if (!deck) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="animate-spin" color={C.mute} size={22} />
      </div>
    );
  }

  const p = deck.progress;
  const dueCount = p.due;
  const reviewCount = p.due + p.new; // số mới thực tế còn tuỳ giới hạn 20 thẻ mới / ngày
  const quizOk = canQuiz(deck.cards);
  const owner = deck.ownerId;

  const remove = async () => {
    if (!window.confirm(translate("Xoá bộ thẻ \"{title}\"? Tiến độ ôn của mọi người với bộ này cũng sẽ mất.", { title: deck.title }))) return;
    setBusy(true);
    try {
      await api.deleteDeck(deck._id);
      onDeleted();
    } catch (err) {
      alert(err.message);
      setBusy(false);
    }
  };

  const copy = async () => {
    setBusy(true);
    try {
      onCopied(await api.copyDeck(deck._id));
    } catch (err) {
      alert(err.message);
      setBusy(false);
    }
  };

  const actionBtn = { ...font, color: C.ink2, border: `1px solid ${C.line}` };

  return (
    <div className="space-y-4">
      <BackButton onClick={onBack} />

      <div className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}`, borderTop: `3px solid ${subjectColor(deck.subject)}` }}>
        <div className="flex items-center gap-2 mb-2">
          <SubjectTag name={deck.subject} />
          <span style={{ color: C.mute }}><VisibilityIcon value={deck.visibility} /></span>
          <span className="ml-auto flex gap-1.5">
            {deck.isOwner ? (
              <>
                <button onClick={() => onEdit(deck)} disabled={busy} className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80" style={actionBtn}>
                  <Pencil size={13} /> {translate("Sửa")}
                </button>
                <button onClick={remove} disabled={busy} className="p-1.5 rounded-full hover:opacity-80" style={{ ...actionBtn, color: C.coral }} title={translate("Xoá bộ thẻ")}>
                  <Trash2 size={14} />
                </button>
              </>
            ) : (
              <button onClick={copy} disabled={busy} className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80" style={actionBtn} title={translate("Lưu một bản về mục Của tôi để tự chỉnh sửa")}>
                <Copy size={13} /> {translate("Lưu bản sao")}
              </button>
            )}
          </span>
        </div>
        <div className="text-2xl leading-tight" style={{ ...serif, fontWeight: 700 }}>{deck.title}</div>
        {deck.description && <p className="text-sm mt-1.5 whitespace-pre-wrap" style={{ ...font, color: C.ink2 }}>{deck.description}</p>}
        <button onClick={() => onOpenPerson(owner)} className="flex items-center gap-2 mt-3 hover:opacity-80">
          <Avatar label={owner.name} size={24} color={owner.avatarColor} src={owner.avatarUrl} />
          <span className="text-sm font-medium" style={{ ...font, color: C.ink }}>{owner.name}</span>
          <RoleBadge role={owner.role} />
          <span className="text-[11px]" style={{ ...mono, color: C.mute }}>· {deck.cardCount} {translate("thẻ · cập nhật")} {timeAgo(deck.updatedAt)}</span>
        </button>

        <div className="grid grid-cols-3 gap-2 mt-4">
          {[
            [translate("Đã thuộc"), `${p.mastered}/${p.total}`, C.green],
            [translate("Đến hạn"), dueCount, dueCount ? C.coral : C.ink],
            [translate("Thẻ mới"), p.new, p.new ? "#3B82F6" : C.ink],
          ].map(([label, value, color]) => (
            <div key={label} className="rounded-xl px-3 py-2.5" style={{ background: C.paper }}>
              <div className="text-lg font-semibold" style={{ ...font, color }}>{value}</div>
              <div className="text-[11px]" style={{ ...font, color: C.mute }}>{label}</div>
            </div>
          ))}
        </div>
        {p.started && <div className="mt-3"><MasteryBar progress={p} /></div>}

        <div className="grid sm:grid-cols-2 gap-2 mt-4">
          <button
            onClick={() => onReview(deck)}
            className="flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-semibold hover:opacity-90"
            style={{ ...font, background: C.ink, color: C.paper }}
            title={translate("Lịch ôn kiểu Anki: thẻ đến hạn + thẻ mới (tối đa 20 thẻ mới mỗi ngày)")}
          >
            <BookOpenCheck size={16} />
            {reviewCount ? translate("Ôn tập · {v}{v2}{v3}", { v: dueCount ? translate("{dueCount} đến hạn", { dueCount }) : "", v2: dueCount && p.new ? " + " : "", v3: p.new ? translate("{new} mới", { new: p.new }) : "" }) : translate("Ôn tập")}
          </button>
          <button
            onClick={() => onQuiz(deck)}
            disabled={!quizOk}
            title={quizOk ? "" : translate("Cần ít nhất {QUIZ_MIN_CARDS} thẻ có mặt sau khác nhau", { QUIZ_MIN_CARDS })}
            className="flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-semibold hover:opacity-90 disabled:opacity-40"
            style={{ ...font, background: C.mustard, color: BRAND.navy }}
          >
            <ListChecks size={16} /> {translate("Làm quiz")}
          </button>
        </div>
        <div className="flex justify-between items-center mt-2 text-xs" style={{ ...font, color: C.mute }}>
          <span>{p.quizBest != null ? translate("Quiz cao nhất {quizBest}%", { quizBest: p.quizBest }) : ""}</span>
          <button onClick={() => onStudy(deck)} className="flex items-center gap-1 hover:opacity-70" title={translate("Luyện tự do, không đổi lịch ôn")}>
            <RotateCw size={12} /> {translate("Lật xem cả")} {deck.cards.length} {translate("thẻ")}
          </button>
        </div>
      </div>

      <div className="rounded-2xl overflow-hidden" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        {deck.cards.map((c, i) => (
          <div key={c._id} className="grid grid-cols-[1fr_1fr_auto] gap-3 px-4 py-3 items-center text-sm" style={{ ...font, borderTop: i ? `1px solid ${C.line}` : "none" }}>
            <span className="font-semibold whitespace-pre-wrap break-words line-clamp-6" style={{ color: C.ink }}><RichText text={c.front} hashtags={false} /></span>
            <span className="whitespace-pre-wrap break-words line-clamp-6" style={{ color: C.ink2 }}><RichText text={c.back} hashtags={false} /></span>
            <span className="flex flex-col items-end gap-1">
              <CardStatus p={deck.cardProgress[c._id]} />
              {c.source?.postId && onOpenPost && (
                <button onClick={() => onOpenPost(c.source.postId, { commentId: c.source.commentId })} className="flex items-center gap-0.5 text-[11px] hover:opacity-70" style={{ color: C.green }} title={translate("Mở bài viết gốc")}>
                  <ExternalLink size={11} /> {translate("Bài gốc")}
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function BackButton({ onClick }) {
  return (
    <button onClick={onClick} className="flex items-center gap-1.5 text-sm hover:opacity-70" style={{ ...font, color: C.ink2 }}>
      <ArrowLeft size={16} /> {translate("Thẻ ôn tập")}
    </button>
  );
}

// Trang "Thẻ ôn tập". screen: list | detail | edit | review | study | quiz
// intent: { kind: "review", nonce } từ thông báo nhắc ôn / banner bảng tin → mở thẳng lượt ôn tất cả
export default function DecksPage({ onOpenPerson, onOpenPost, intent, onSrsChanged }) {
  // intent: { kind: "review" } mở lượt ôn; { kind: "open", deckId } mở thẳng một bộ (vd. từ liên kết của Trợ lý AI)
  const fromIntent = (i) => (i?.kind === "review" ? { kind: "review", deckId: null } : i?.kind === "open" ? { kind: "detail", id: i.deckId } : { kind: "list" });
  const [screen, setScreen] = useState(() => fromIntent(intent));
  const [summary, setSummary] = useState(null);
  const loadSummary = () =>
    api
      .srsSummary()
      .then((s) => {
        setSummary(s);
        onSrsChanged?.(s);
      })
      .catch(() => {});
  useEffect(() => {
    if (screen.kind === "list") loadSummary();
  }, [screen.kind]);
  useEffect(() => {
    if (intent) setScreen(fromIntent(intent));
  }, [intent?.nonce]);
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState({ tab: "all", subject: "", query: "" });
  const go = (next) => {
    setScreen(next);
    window.scrollTo({ top: 0 });
  };
  // Thoát phiên ôn / quiz → về chi tiết, có thay đổi tiến độ thì tải lại
  const backToDetail = (deckId) => (changed) => {
    if (changed) setReloadKey((k) => k + 1);
    go({ kind: "detail", id: deckId });
  };

  if (screen.kind === "edit") {
    return (
      <DeckEditor
        deck={screen.deck}
        onCancel={() => go(screen.deck ? { kind: "detail", id: screen.deck._id } : { kind: "list" })}
        onSaved={(d) => {
          setReloadKey((k) => k + 1);
          go({ kind: "detail", id: d._id });
        }}
      />
    );
  }
  if (screen.kind === "review") {
    return (
      <ReviewSession
        key={screen.deckId || "all"}
        deckId={screen.deckId}
        title={screen.title}
        onOpenPost={onOpenPost}
        onExit={(changed) => {
          if (changed) setReloadKey((k) => k + 1);
          go(screen.deckId ? { kind: "detail", id: screen.deckId } : { kind: "list" });
        }}
      />
    );
  }
  if (screen.kind === "study") return <StudySession deck={screen.deck} onExit={backToDetail(screen.deck._id)} />;
  if (screen.kind === "quiz") return <QuizSession deck={screen.deck} onExit={backToDetail(screen.deck._id)} />;
  if (screen.kind === "detail") {
    return (
      <DeckDetail
        deckId={screen.id}
        reloadKey={reloadKey}
        onBack={() => go({ kind: "list" })}
        onEdit={(deck) => go({ kind: "edit", deck })}
        onReview={(deck) => go({ kind: "review", deckId: deck._id, title: deck.title })}
        onStudy={(deck) => go({ kind: "study", deck })}
        onQuiz={(deck) => go({ kind: "quiz", deck })}
        onDeleted={() => go({ kind: "list" })}
        onCopied={(copy) => go({ kind: "detail", id: copy._id })}
        onOpenPerson={onOpenPerson}
        onOpenPost={onOpenPost}
      />
    );
  }
  return (
    <DeckList
      filters={filters}
      setFilters={setFilters}
      onOpen={(id) => go({ kind: "detail", id })}
      onCreate={() => go({ kind: "edit", deck: null })}
      summary={summary}
      onReviewAll={() => go({ kind: "review", deckId: null })}
      onReviewDeck={(d) => go({ kind: "review", deckId: d.deckId, title: d.title })}
    />
  );
}
