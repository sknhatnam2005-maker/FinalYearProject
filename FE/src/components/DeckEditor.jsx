import React, { useState } from "react";
import { ArrowLeft, Plus, Trash2, Loader2, ClipboardPaste, ArrowLeftRight } from "lucide-react";
import { C, alpha } from "../constants";
import { api } from "../api";
import SubjectPicker, { rememberSubject } from "./SubjectPicker";
import VisibilityPicker, { loadLastVisibility } from "./VisibilityPicker";

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };
const inputStyle = { ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink };

const blank = () => ({ key: Math.random().toString(36).slice(2), front: "", back: "" });

// Mỗi dòng một thẻ: "mặt trước<Tab>mặt sau" (dán từ Quizlet / Excel), hoặc "mặt trước - mặt sau", hoặc "mặt trước: mặt sau"
export function parseCardLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const m = line.match(/^(.*?)\t(.*)$/) || line.match(/^(.*?)\s+[-–—]\s+(.*)$/) || line.match(/^(.*?):\s*(.*)$/);
      return m ? { front: m[1].trim(), back: m[2].trim() } : null;
    })
    .filter((c) => c && c.front && c.back);
}

function ImportBox({ onImport, onClose }) {
  const [text, setText] = useState("");
  const parsed = parseCardLines(text);
  return (
    <div className="rounded-xl p-4 space-y-2" style={{ background: C.paper, border: `1px dashed ${C.line}` }}>
      <div className="text-sm font-semibold" style={{ ...font, color: C.ink }}>Nhập nhanh nhiều thẻ</div>
      <p className="text-xs" style={{ ...font, color: C.mute }}>
        Mỗi dòng một thẻ, ngăn cách mặt trước và mặt sau bằng phím Tab (dán từ Excel/Quizlet), dấu “ - ” hoặc dấu “:”.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder={"photosynthesis - quang hợp\nmitochondria - ti thể"}
        className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y"
        style={{ ...mono, background: C.card, border: `1px solid ${C.line}`, color: C.ink }}
      />
      <div className="flex items-center justify-end gap-2">
        <span className="text-xs mr-auto" style={{ ...mono, color: C.mute }}>Nhận được {parsed.length} thẻ</span>
        <button onClick={onClose} className="text-sm px-3 py-1.5 hover:opacity-70" style={{ ...font, color: C.mute }}>Huỷ</button>
        <button
          onClick={() => onImport(parsed)}
          disabled={!parsed.length}
          className="text-sm font-semibold px-4 py-1.5 rounded-full disabled:opacity-40"
          style={{ ...font, background: C.ink, color: C.paper }}
        >
          Thêm {parsed.length || ""} thẻ
        </button>
      </div>
    </div>
  );
}

// Tạo mới (deck = null) hoặc sửa bộ thẻ của mình
export default function DeckEditor({ deck, onCancel, onSaved }) {
  const [title, setTitle] = useState(deck?.title || "");
  const [description, setDescription] = useState(deck?.description || "");
  const [subject, setSubject] = useState(deck?.subject || "");
  const [visibility, setVisibility] = useState(deck?.visibility || loadLastVisibility());
  const [cards, setCards] = useState(() =>
    deck?.cards?.length ? deck.cards.map((c) => ({ key: c._id, _id: c._id, front: c.front, back: c.back })) : [blank(), blank(), blank()]
  );
  const [showImport, setShowImport] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const patch = (key, changes) => setCards((cs) => cs.map((c) => (c.key === key ? { ...c, ...changes } : c)));
  const filled = cards.filter((c) => c.front.trim() || c.back.trim()).length;

  const importCards = (list) => {
    // Bỏ các dòng trống ở cuối rồi nối thẻ mới vào
    setCards((cs) => [...cs.filter((c) => c.front.trim() || c.back.trim()), ...list.map((c) => ({ ...blank(), ...c }))]);
    setShowImport(false);
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const body = { title, description, subject, visibility, cards: cards.map(({ _id, front, back }) => ({ _id, front, back })) };
      const saved = deck ? await api.updateDeck(deck._id, body) : await api.createDeck(body);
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
        <ArrowLeft size={16} /> {deck ? "Quay lại bộ thẻ" : "Thẻ ôn tập"}
      </button>

      <div className="rounded-2xl p-5 space-y-3" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="text-xl" style={{ fontFamily: "'Fraunces', serif", color: C.ink, fontWeight: 700 }}>
          {deck ? "Sửa bộ thẻ" : "Tạo bộ thẻ mới"}
        </div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          placeholder="Tên bộ thẻ, vd. Từ vựng Unit 5 – Tiếng Anh 10"
          className="w-full px-3 py-2.5 rounded-xl text-[15px] font-semibold outline-none"
          style={inputStyle}
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder="Mô tả (không bắt buộc)"
          className="w-full px-3 py-2 rounded-xl text-sm outline-none resize-none"
          style={inputStyle}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SubjectPicker value={subject} onChange={setSubject} />
          <VisibilityPicker value={visibility} onChange={setVisibility} />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide" style={{ ...mono, color: C.mute }}>{filled} thẻ</span>
        <div className="flex gap-2">
          <button
            onClick={() => setCards((cs) => cs.map((c) => ({ ...c, front: c.back, back: c.front })))}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80"
            style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}
            title="Đổi mặt trước và mặt sau của mọi thẻ"
          >
            <ArrowLeftRight size={13} /> Đảo mặt
          </button>
          <button
            onClick={() => setShowImport((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full hover:opacity-80"
            style={{ ...font, color: C.ink2, border: `1px solid ${C.line}` }}
          >
            <ClipboardPaste size={13} /> Nhập nhanh
          </button>
        </div>
      </div>

      {showImport && <ImportBox onImport={importCards} onClose={() => setShowImport(false)} />}

      <div className="space-y-2">
        {cards.map((c, i) => (
          <div key={c.key} className="rounded-2xl p-3 flex gap-3 items-start" style={{ background: C.card, border: `1px solid ${C.line}` }}>
            <span className="text-xs pt-2.5 w-6 text-right shrink-0" style={{ ...mono, color: C.mute }}>{i + 1}</span>
            <div className="flex-1 grid sm:grid-cols-2 gap-2 min-w-0">
              <textarea
                value={c.front}
                onChange={(e) => patch(c.key, { front: e.target.value })}
                maxLength={500}
                rows={2}
                placeholder="Mặt trước (thuật ngữ, câu hỏi)"
                className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y"
                style={inputStyle}
              />
              <textarea
                value={c.back}
                onChange={(e) => patch(c.key, { back: e.target.value })}
                maxLength={500}
                rows={2}
                placeholder="Mặt sau (định nghĩa, đáp án)"
                className="w-full px-3 py-2 rounded-lg text-sm outline-none resize-y"
                style={inputStyle}
              />
            </div>
            <button
              onClick={() => setCards((cs) => cs.filter((x) => x.key !== c.key))}
              className="p-2 hover:opacity-70 shrink-0"
              style={{ color: C.mute }}
              title="Xoá thẻ"
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button
          onClick={() => setCards((cs) => [...cs, blank()])}
          className="w-full flex items-center justify-center gap-1.5 py-3 rounded-2xl text-sm font-semibold hover:opacity-80"
          style={{ ...font, color: C.ink2, border: `1px dashed ${C.line}` }}
        >
          <Plus size={15} /> Thêm thẻ
        </button>
      </div>

      {error && <div className="text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.coral, "1a")}`, color: C.coral }}>{error}</div>}

      <div className="flex justify-end gap-2 pb-6">
        <button onClick={onCancel} className="text-sm px-4 py-2 hover:opacity-70" style={{ ...font, color: C.mute }}>Huỷ</button>
        <button
          onClick={save}
          disabled={saving}
          className="flex items-center gap-1.5 text-sm font-semibold px-5 py-2 rounded-full disabled:opacity-50"
          style={{ ...font, background: C.ink, color: C.paper }}
        >
          {saving && <Loader2 size={14} className="animate-spin" />} {deck ? "Lưu thay đổi" : "Tạo bộ thẻ"}
        </button>
      </div>
    </div>
  );
}
