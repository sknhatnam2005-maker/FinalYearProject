import mongoose from "mongoose";
import StudySession from "./models/StudySession.js";
import StudyStats from "./models/StudyStats.js";
import User from "./models/User.js";

// Pomodoro, chuỗi ngày học (streak) và bảng xếp hạng.
// - FE gọi /start khi bắt đầu một phiên tập trung, /finish khi hết giờ hoặc dừng sớm.
//   Số phút được cộng = min(thời gian FE báo đã tập trung, thời gian thật kể từ lúc start, số phút đã đặt)
//   để không thể "hack" thêm phút bằng cách sửa request.
// - Một ngày được tính vào chuỗi khi học đủ STREAK_MINUTES phút. Ngày tính theo giờ Việt Nam.

const STREAK_MINUTES = 25;
const MIN_PLAN = 5;
const MAX_PLAN = 90;
const HISTORY_DAYS = 28;
const BOARD_SIZE = 50;
const AUTHOR_PUBLIC = "name handle avatarColor avatarUrl role";
const VN_OFFSET_MS = 7 * 3600_000;

const vnDay = (date = new Date()) => new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

function periodStart(period, today) {
  if (period === "week") return addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7)); // thứ Hai
  if (period === "month") return `${today.slice(0, 8)}01`;
  return null;
}

// Chuỗi đã đứt nếu hôm qua và hôm nay đều chưa đạt → hiện 0
function liveStreak(stats, today = vnDay()) {
  if (!stats) return { current: 0, longest: 0, studiedToday: false };
  const alive = stats.lastStreakDay === today || stats.lastStreakDay === addDays(today, -1);
  return {
    current: alive ? stats.currentStreak : 0,
    longest: stats.longestStreak,
    studiedToday: stats.lastStreakDay === today,
  };
}

async function minutesOnDay(userId, day) {
  const [row] = await StudySession.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), status: "done", day } },
    { $group: { _id: null, minutes: { $sum: "$minutes" }, sessions: { $sum: 1 } } },
  ]);
  return { minutes: row?.minutes || 0, sessions: row?.sessions || 0 };
}

async function myFocusStats(userId) {
  const today = vnDay();
  const since = addDays(today, -(HISTORY_DAYS - 1));
  const [stats, rows] = await Promise.all([
    StudyStats.findOne({ userId }),
    StudySession.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(userId), status: "done", day: { $gte: since } } },
      { $group: { _id: "$day", minutes: { $sum: "$minutes" }, sessions: { $sum: 1 } } },
    ]),
  ]);
  const byDay = new Map(rows.map((r) => [r._id, r]));
  const days = Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const day = addDays(since, i);
    return { day, minutes: byDay.get(day)?.minutes || 0, sessions: byDay.get(day)?.sessions || 0 };
  });
  const todayRow = days[days.length - 1];
  return {
    goalMinutes: STREAK_MINUTES,
    today: { minutes: todayRow.minutes, sessions: todayRow.sessions },
    streak: liveStreak(stats, today),
    totalMinutes: stats?.totalMinutes || 0,
    totalSessions: stats?.totalSessions || 0,
    days,
  };
}

export function registerFocusRoutes(app, { requireAuth, friendIdsOf }) {
  app.get("/api/focus/me", requireAuth, async (req, res) => {
    res.json(await myFocusStats(req.userId));
  });

  // Bắt đầu phiên mới; phiên cũ còn chạy (vd. mở ở tab khác) bị huỷ
  app.post("/api/focus/start", requireAuth, async (req, res) => {
    const plannedMinutes = Math.round(Number(req.body.minutes));
    if (!(plannedMinutes >= MIN_PLAN && plannedMinutes <= MAX_PLAN)) {
      return res.status(400).json({ message: `Thời gian tập trung phải từ ${MIN_PLAN} đến ${MAX_PLAN} phút` });
    }
    await StudySession.updateMany(
      { userId: req.userId, status: "active" },
      { $set: { status: "abandoned", endedAt: new Date() } }
    );
    const session = await StudySession.create({
      userId: req.userId,
      plannedMinutes,
      subject: String(req.body.subject || "").trim().slice(0, 80),
      startedAt: new Date(),
    });
    res.status(201).json({ sessionId: session._id, startedAt: session.startedAt, plannedMinutes });
  });

  // Kết thúc phiên (hết giờ hoặc dừng sớm). body.focusedSeconds = số giây thực sự chạy (không tính lúc tạm dừng)
  app.post("/api/focus/:id/finish", requireAuth, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ message: "Không tìm thấy phiên học" });
    const session = await StudySession.findOne({ _id: req.params.id, userId: req.userId });
    if (!session) return res.status(404).json({ message: "Không tìm thấy phiên học" });
    if (session.status !== "active") return res.status(409).json({ message: "Phiên học này đã kết thúc" });

    const now = new Date();
    const wallSeconds = (now - session.startedAt) / 1000 + 5; // chừa vài giây trễ mạng
    const focused = Math.min(Math.max(Number(req.body.focusedSeconds) || 0, 0), wallSeconds, session.plannedMinutes * 60);
    const minutes = Math.floor(focused / 60);
    const today = vnDay(now);

    // Điều kiện status: "active" để hai request finish cùng lúc không cộng phút hai lần
    const done = await StudySession.updateOne(
      { _id: session._id, status: "active" },
      { $set: { status: minutes > 0 ? "done" : "abandoned", endedAt: now, minutes, day: today } }
    );
    if (!done.modifiedCount) return res.status(409).json({ message: "Phiên học này đã kết thúc" });

    let streakExtended = false;
    if (minutes > 0) {
      const stats = await StudyStats.findOneAndUpdate(
        { userId: req.userId },
        { $inc: { totalMinutes: minutes, totalSessions: 1 } },
        { upsert: true, new: true }
      );
      const { minutes: todayMinutes } = await minutesOnDay(req.userId, today);
      if (todayMinutes >= STREAK_MINUTES && stats.lastStreakDay !== today) {
        const current = stats.lastStreakDay === addDays(today, -1) ? stats.currentStreak + 1 : 1;
        const r = await StudyStats.updateOne(
          { userId: req.userId, lastStreakDay: { $ne: today } },
          { $set: { currentStreak: current, lastStreakDay: today }, $max: { longestStreak: current } }
        );
        streakExtended = r.modifiedCount > 0;
      }
    }

    res.json({ minutes, streakExtended, stats: await myFocusStats(req.userId) });
  });

  // ?period=week|month|all, ?scope=all|friends, ?by=minutes|streak
  app.get("/api/focus/leaderboard", requireAuth, async (req, res) => {
    const period = ["week", "month", "all"].includes(req.query.period) ? req.query.period : "week";
    const by = req.query.by === "streak" ? "streak" : "minutes";
    const today = vnDay();
    const me = new mongoose.Types.ObjectId(req.userId);
    const userFilter = req.query.scope === "friends" ? { $in: [me, ...(await friendIdsOf(req.userId))] } : null;

    // rows: [{ userId, minutes, sessions }] đã sắp xếp
    let rows;
    if (by === "streak") {
      const stats = await StudyStats.find({
        ...(userFilter && { userId: userFilter }),
        currentStreak: { $gt: 0 },
        lastStreakDay: { $gte: addDays(today, -1) },
      })
        .sort({ currentStreak: -1, longestStreak: -1, totalMinutes: -1 })
        .limit(500);
      rows = stats.map((s) => ({ userId: s.userId, minutes: s.totalMinutes, sessions: s.totalSessions, stats: s }));
    } else if (period === "all") {
      const stats = await StudyStats.find({ ...(userFilter && { userId: userFilter }), totalMinutes: { $gt: 0 } })
        .sort({ totalMinutes: -1 })
        .limit(500);
      rows = stats.map((s) => ({ userId: s.userId, minutes: s.totalMinutes, sessions: s.totalSessions, stats: s }));
    } else {
      const grouped = await StudySession.aggregate([
        { $match: { status: "done", day: { $gte: periodStart(period, today) }, ...(userFilter && { userId: userFilter }) } },
        { $group: { _id: "$userId", minutes: { $sum: "$minutes" }, sessions: { $sum: 1 } } },
        { $sort: { minutes: -1, sessions: -1 } },
        { $limit: 500 },
      ]);
      rows = grouped.map((g) => ({ userId: g._id, minutes: g.minutes, sessions: g.sessions }));
    }

    // Chỉ lấy hồ sơ cho top + bản thân; streak của các dòng theo phút lấy thêm từ StudyStats
    const myIndex = rows.findIndex((r) => r.userId.equals(me));
    const shown = rows.slice(0, BOARD_SIZE);
    const ids = shown.map((r) => r.userId).concat(myIndex >= BOARD_SIZE ? [me] : []);
    const [users, statsList] = await Promise.all([
      User.find({ _id: { $in: ids } }).select(AUTHOR_PUBLIC),
      StudyStats.find({ userId: { $in: ids } }),
    ]);
    const userMap = new Map(users.map((u) => [String(u._id), u]));
    const statsMap = new Map(statsList.map((s) => [String(s.userId), s]));

    const toEntry = (r, i) => ({
      rank: i + 1,
      user: userMap.get(String(r.userId)),
      minutes: r.minutes,
      sessions: r.sessions,
      streak: liveStreak(statsMap.get(String(r.userId)), today).current,
    });
    const entries = shown.map(toEntry).filter((e) => e.user);
    const mine = myIndex >= 0 ? toEntry(rows[myIndex], myIndex) : null;

    res.json({ period, by, since: by === "minutes" ? periodStart(period, today) : null, entries, me: mine });
  });
}
