// Unit tests for the pure (database-free) modules of Góc Học.
// Run: node --test tests/
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { schedule, freshState, previews, isDueState, isMature, vnDayStart, SRS } from "../srs.js";
import { findProfanity, maskProfanity } from "../profanity.js";
import { checkSubject } from "../subjectClassifier.js";
import { triage } from "../triage.js";
import { effectivePresence } from "../presence.js";
import { ageFromBirthDate, ROLES } from "../roles.js";

const MIN = 60_000;
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 27, 3, 0, 0); // 10:00 Vietnam time
const opts = { random: false };

describe("SRS scheduler (SM-2 with Anki learning steps)", () => {
  test("new card rated Good enters learning step 2 (10 min)", () => {
    const s = schedule(freshState(), 3, NOW, opts);
    assert.equal(s.state, "learning");
    assert.equal(s.step, 1);
    assert.equal(s.delayMs, 10 * MIN);
  });
  test("new card rated Again repeats after 1 min", () => {
    const s = schedule(freshState(), 1, NOW, opts);
    assert.equal(s.state, "learning");
    assert.equal(s.delayMs, 1 * MIN);
  });
  test("new card rated Hard waits the average of the first two steps", () => {
    assert.equal(schedule(freshState(), 2, NOW, opts).delayMs, 5.5 * MIN);
  });
  test("new card rated Easy graduates straight to 4 days", () => {
    const s = schedule(freshState(), 4, NOW, opts);
    assert.equal(s.state, "review");
    assert.equal(s.interval, SRS.easyInterval);
  });
  test("learning card at last step rated Good graduates to 1 day", () => {
    const s = schedule({ state: "learning", step: 1 }, 3, NOW, opts);
    assert.equal(s.state, "review");
    assert.equal(s.interval, 1);
  });
  test("review due date is midnight Vietnam time", () => {
    const s = schedule({ state: "learning", step: 1 }, 3, NOW, opts);
    const vnHour = new Date(s.due.getTime() + 7 * 3600_000).getUTCHours();
    assert.equal(vnHour, 0);
  });
  test("review card rated Good multiplies interval by ease", () => {
    const card = { state: "review", interval: 10, ease: 2.5, due: new Date(NOW) };
    assert.equal(schedule(card, 3, NOW, opts).interval, 25);
  });
  test("Hard lowers ease by 0.15, Easy raises it by 0.15", () => {
    const card = { state: "review", interval: 10, ease: 2.5, due: new Date(NOW) };
    assert.equal(schedule(card, 2, NOW, opts).ease, 2.35);
    assert.ok(Math.abs(schedule(card, 4, NOW, opts).ease - 2.65) < 1e-9);
  });
  test("lapse: Again on review card enters relearning, ease -0.2, lapses +1", () => {
    const card = { state: "review", interval: 30, ease: 2.5, due: new Date(NOW), lapses: 0 };
    const s = schedule(card, 1, NOW, opts);
    assert.equal(s.state, "relearning");
    assert.equal(s.lapses, 1);
    assert.equal(s.ease, 2.3);
    assert.equal(s.delayMs, 10 * MIN);
  });
  test("ease never falls below the 1.3 floor", () => {
    const card = { state: "review", interval: 5, ease: 1.35, due: new Date(NOW) };
    assert.equal(schedule(card, 1, NOW, opts).ease, SRS.minEase);
  });
  test("interval is capped at 3650 days", () => {
    const card = { state: "review", interval: 3000, ease: 3, due: new Date(NOW) };
    assert.equal(schedule(card, 4, NOW, opts).interval, SRS.maxInterval);
  });
  test("answer buttons are strictly ordered Again < Hard < Good < Easy", () => {
    for (const card of [freshState(), { state: "review", interval: 7, ease: 2.5, due: new Date(NOW) }]) {
      const p = previews(card, NOW);
      assert.ok(p[1] < p[2] && p[2] < p[3] && p[3] < p[4], JSON.stringify(p));
    }
  });
  test("late reviews earn a longer interval than on-time reviews", () => {
    const onTime = schedule({ state: "review", interval: 10, ease: 2.5, due: new Date(NOW) }, 3, NOW, opts);
    const late = schedule({ state: "review", interval: 10, ease: 2.5, due: new Date(NOW - 6 * DAY) }, 3, NOW, opts);
    assert.ok(late.interval > onTime.interval);
  });
  test("fuzz keeps long intervals within ±5%", () => {
    const card = { state: "review", interval: 40, ease: 2.5, due: new Date(NOW) };
    for (let i = 0; i < 200; i++) {
      const ivl = schedule(card, 3, NOW).interval;
      assert.ok(ivl >= 95 && ivl <= 105, `interval ${ivl}`);
    }
  });
  test("due / mature helpers", () => {
    assert.equal(isDueState(freshState(), NOW), false);
    assert.equal(isDueState({ state: "review", due: new Date(NOW + 3600_000) }, NOW), true);
    assert.equal(isDueState({ state: "review", due: new Date(NOW + 2 * DAY) }, NOW), false);
    assert.equal(isMature({ state: "review", interval: 21 }), true);
    assert.equal(isMature({ state: "review", interval: 20 }), false);
  });
  test("Vietnam day starts at 17:00 UTC", () => {
    assert.equal(vnDayStart(NOW).toISOString(), "2026-11-26T17:00:00.000Z");
  });
});

describe("Profanity filter (Vietnamese + English)", () => {
  const blocked = ["đm thằng này", "dit me may", "đ.m", "what the fuck", "f4ck you", "f u c k"];
  const clean = [
    "Buổi học hôm nay về đạo hàm",
    "Các bạn giúp mình bài này với",
    "Lon nước ngọt có thể tích 330ml",
    "Đeo khẩu trang khi vào phòng thí nghiệm",
    "Class assignment: analyse the Scunthorpe problem",
  ];
  for (const t of blocked) test(`blocks: "${t}"`, () => assert.ok(findProfanity(t)));
  // Known limitation found by testing: insults without swear words are not detected
  test("blocks insults such as \"đồ ngu\"", { todo: "insult detection not implemented" }, () => assert.ok(findProfanity("đồ ngu")));
  for (const t of clean) test(`allows: "${t}"`, () => assert.equal(findProfanity(t), null));
  test("mask keeps message length and hides the word", () => {
    const out = maskProfanity("bài này khó vãi, đm");
    assert.equal(out.length, "bài này khó vãi, đm".length);
    assert.ok(!out.includes("đm"));
  });
});

describe("Subject classifier", () => {
  test("maths question under Toán học is accepted", () => {
    assert.equal(checkSubject("Tính đạo hàm của hàm số y = x^3 - 3x + 1 và tìm cực trị", "Toán học").ok, true);
  });
  test("programming question posted under Ngữ văn is flagged", () => {
    const r = checkSubject("Vòng lặp for trong Java bị lỗi NullPointerException khi duyệt mảng, sửa thế nào?", "Ngữ văn");
    assert.equal(r.ok, false);
    assert.equal(r.groupName, "Tin học / Lập trình");
  });
  test("short or ambiguous text is never flagged", () => {
    assert.equal(checkSubject("Giúp mình bài này với", "Hoá học").ok, true);
  });
});

describe("AI triage (small-talk filter)", () => {
  for (const t of ["chào bạn", "cảm ơn nhiều nhé", "ok", "hello", "haha"]) {
    test(`answers "${t}" without calling the model`, () => assert.ok(triage(t, "vi")));
  }
  for (const t of ["chào bạn, giải giúp mình phương trình x^2 - 5x + 6 = 0", "Giải thích định luật Ohm", "What is recursion?"]) {
    test(`forwards "${t}" to the model`, () => assert.equal(triage(t, "vi"), null));
  }
});

describe("Presence", () => {
  test("no heartbeat for >150 s means inactive", () => {
    const u = { presence: "active", lastActiveAt: new Date(NOW - 151_000) };
    assert.equal(effectivePresence(u, NOW).status, "inactive");
  });
  test("one missed heartbeat still counts as online", () => {
    const u = { presence: "active", lastActiveAt: new Date(NOW - 90_000) };
    assert.equal(effectivePresence(u, NOW).status, "active");
  });
  test("invisible users hide last-active time", () => {
    const u = { presence: "inactive", lastActiveAt: new Date(NOW) };
    assert.deepEqual(effectivePresence(u, NOW), { status: "inactive", lastActiveAt: null });
  });
});

describe("Role and age rules", () => {
  test("age is computed from YYYY-MM-DD", () => {
    const y = new Date().getFullYear();
    assert.equal(ageFromBirthDate(`${y - 20}-01-01`), 20);
  });
  test("invalid dates return null", () => {
    assert.equal(ageFromBirthDate("2005-13-40"), null);
  });
  test("lecturers must be at least 22", () => assert.equal(ROLES.giang_vien.minAge, 22));
});
