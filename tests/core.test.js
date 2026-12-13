"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../core.js");

const IST = Date.UTC(2026, 11, 7, 0, 0) - 330 * 60 * 1000;
const at = (hours, minutes = 0, day = 7) => Date.UTC(2026, 11, day, hours, minutes) - 330 * 60 * 1000;
const add = (state, name, order, timestamp = IST + 9 * 60 * 60 * 1000) => core.addActivity(
  state, { id: `${name}-${state.activities.length}`, name, order }, timestamp
);

test("the IST calendar day and 9:30 PM deadline are independent of device timezone", () => {
  assert.equal(core.dateKeyAt(Date.UTC(2026, 11, 6, 18, 30)), "2026-12-07");
  assert.equal(core.dateKeyAt(at(23, 59)), "2026-12-07");
  assert.equal(core.dateKeyAt(at(0, 0, 8)), "2026-12-08");
  assert.equal(core.minutesOfIstDay(at(21, 29)), 21 * 60 + 29);
  assert.equal(core.isPastDeadline(at(21, 29)), false);
  assert.equal(core.isPastDeadline(at(21, 30)), true);
  assert.equal(core.editableDate(at(21, 29)), "2026-12-07");
  assert.equal(core.editableDate(at(21, 30)), "2026-12-08");
});

test("fresh data defaults the configurable reminder to 9:00 PM IST", () => {
  assert.equal(core.makeFreshState(IST).settings.reminderTime, "21:00");
  assert.equal(core.makeFreshState(IST).settings.soundEnabled, false);
});

test("reminders are capped at 9:15 PM for both migrated and saved data", () => {
  const allowed = core.migrateLegacy({
    activities: [],
    days: {},
    xp: 0,
    settings: { reminderTime: "21:15" }
  }, IST);
  assert.equal(allowed.settings.reminderTime, "21:15");

  const migrated = core.migrateLegacy({
    activities: [],
    days: {},
    xp: 0,
    settings: { reminderTime: "21:16" }
  }, IST);
  assert.equal(migrated.settings.reminderTime, "21:00");

  const saved = core.makeFreshState(IST);
  saved.settings.reminderTime = "21:30";
  core.reconcile(saved, IST);
  assert.equal(saved.settings.reminderTime, "21:00");
  assert.equal(core.isPastDeadline(IST + 21 * 60 * 60 * 1000 + 15 * 60 * 1000), false);
});

test("activities added after the deadline are assigned to tomorrow", () => {
  const state = core.makeFreshState(at(21, 30));
  const activity = add(state, "Read", 0, at(21, 30));
  assert.equal(activity.availableFrom, "2026-12-08");
  assert.equal(core.ensureCurrentDay(state, at(21, 30)).tasks.length, 0);
  assert.deepEqual(core.createDayRecord(state, "2026-12-08").tasks.map((task) => task.id), [activity.id]);
});

test("activity snapshots omit duration and emoji fields", () => {
  const timestamp = at(10, 0);
  const state = core.makeFreshState(timestamp);
  core.addActivity(state, { id: "read", name: "Read", order: 0 }, timestamp);
  const [task] = core.ensureCurrentDay(state, timestamp).tasks;
  assert.deepEqual(Object.keys(task).sort(), ["id", "name", "order", "status", "xpAllocation", "xpAwarded"].sort());
});

test("pause, resume, rename, and delete after the deadline update only tomorrow's unlocked snapshot", () => {
  const state = core.makeFreshState(IST);
  add(state, "Read", 0, at(10));
  add(state, "Walk", 1, at(10));
  const today = core.ensureCurrentDay(state, at(10));
  const tomorrow = core.createDayRecord(state, "2026-12-08");
  core.reconcile(state, at(22, 0));

  core.setPaused(state, "Read-0", true, at(22, 0));
  assert.equal(today.locked, true);
  assert.equal(today.tasks.find((task) => task.id === "Read-0").status, "pending");
  assert.equal(tomorrow.tasks.find((task) => task.id === "Read-0").status, "paused");

  core.setPaused(state, "Read-0", false, at(22, 0));
  core.updateActivity(state, "Read-0", { name: "Read a chapter" }, at(22, 0));
  assert.equal(tomorrow.tasks.find((task) => task.id === "Read-0").status, "pending");
  assert.equal(tomorrow.tasks.find((task) => task.id === "Read-0").name, "Read a chapter");
  core.deleteActivity(state, "Walk-1", at(22, 0));
  assert.equal(tomorrow.tasks.find((task) => task.id === "Walk-1").status, "removed");
  assert.equal(today.tasks.find((task) => task.id === "Walk-1").status, "pending");
});

test("XP is split equally and leftover points are assigned without exceeding 100", () => {
  const state = core.makeFreshState(IST);
  for (let index = 0; index < 5; index += 1) add(state, `Habit ${index}`, index);
  const record = core.ensureCurrentDay(state, IST + 9 * 60 * 60 * 1000);
  assert.deepEqual(core.allocateRemainingXp(record).map((task) => task.xpAllocation), [20, 20, 20, 20, 20]);
  core.awardTask(state, record.date, record.tasks[0].id);
  core.awardTask(state, record.date, record.tasks[1].id);
  add(state, "Added A", 5, IST + 10 * 60 * 60 * 1000);
  add(state, "Added B", 6, IST + 10 * 60 * 60 * 1000);
  assert.deepEqual(core.allocateRemainingXp(record).map((task) => task.xpAllocation), [12, 12, 12, 12, 12]);
  assert.equal(record.earnedXP, 40);
  assert.equal(state.lifetimeXP, 40);

  const odd = { earnedXP: 0, tasks: [0, 1, 2].map((index) => ({ id: String(index), order: index, status: "pending" })) };
  const allocations = core.allocateRemainingXp(odd).map((task) => task.xpAllocation);
  assert.deepEqual(allocations, [34, 33, 33]);
  assert.equal(allocations.reduce((sum, amount) => sum + amount, 0), 100);
});

test("paused and deleted activities leave earned XP and historical task snapshots intact", () => {
  const state = core.makeFreshState(IST);
  const activity = add(state, "Walk", 0);
  const date = core.dateKeyAt(IST + 9 * 60 * 60 * 1000);
  const record = core.ensureCurrentDay(state, IST + 9 * 60 * 60 * 1000);
  core.awardTask(state, date, activity.id);
  const earned = state.lifetimeXP;
  core.setPaused(state, activity.id, true, IST + 10 * 60 * 60 * 1000);
  assert.equal(core.activeActivitiesOn(state, date).length, 0);
  assert.equal(record.tasks[0].status, "complete");
  assert.equal(state.lifetimeXP, earned);
  core.setPaused(state, activity.id, false, IST + 11 * 60 * 60 * 1000);
  assert.equal(core.activeActivitiesOn(state, date).length, 1);
  const next = core.addDays(date, 1);
  core.deleteActivity(state, activity.id, IST + 12 * 60 * 60 * 1000);
  assert.equal(core.activeActivitiesOn(state, next).length, 0);
  assert.equal(record.tasks[0].name, "Walk");
  assert.equal(state.lifetimeXP, earned);
});

test("deadline reconciliation locks finished days, resets missed streaks, and is idempotent", () => {
  const morning = IST + 9 * 60 * 60 * 1000;
  const state = core.makeFreshState(morning);
  add(state, "Stretch", 0, morning);
  const record = core.ensureCurrentDay(state, morning);
  core.awardTask(state, record.date, record.tasks[0].id);
  const afterDeadline = at(22, 0);
  const first = core.reconcile(state, afterDeadline);
  assert.equal(first.newlyLocked.length, 1);
  assert.equal(state.currentStreak, 1);
  assert.equal(record.locked, true);
  assert.throws(() => core.awardTask(state, record.date, record.tasks[0].id), /locked/);
  assert.equal(core.reconcile(state, afterDeadline).newlyLocked.length, 0);
  const followingDay = at(22, 0, 10);
  core.reconcile(state, followingDay);
  assert.equal(state.currentStreak, 0);
  assert.equal(state.bestStreak, 1);
  assert.equal(state.days["2026-12-08"].locked, true);
  assert.equal(state.days["2026-12-09"].locked, true);
  assert.equal(state.days["2026-12-10"].locked, true);
});

test("rank unlocks require both thresholds and stay unlocked after a streak reset", () => {
  const state = core.makeFreshState(IST);
  state.lifetimeXP = 250;
  state.bestStreak = 1;
  assert.deepEqual(core.unlockProgress(state).newlyUnlockedRanks.map((rank) => rank.name), ["Beginner"]);
  state.bestStreak = 2;
  assert.deepEqual(core.unlockProgress(state).newlyUnlockedRanks.map((rank) => rank.name), ["Novice"]);
  state.currentStreak = 0;
  core.unlockProgress(state);
  assert.deepEqual(state.ranksUnlocked, [1, 2]);
  assert.equal(core.nextRank(state).name, "Rookie");
});

test("legacy version-one data migrates without losing lifetime XP or completed-day history", () => {
  const migrated = core.migrateLegacy({
    activities: [{ id: "legacy-id", name: "Read a book" }],
    days: {
      "2026-12-06": { completedIds: ["legacy-id"], awardedIds: ["legacy-id"], complete: true, bonusAwarded: true }
    },
    xp: 123,
    settings: { reminderEnabled: true, reminderTime: "20:00" }
  }, Date.UTC(2026, 11, 6, 20, 0));
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.lifetimeXP, 123);
  assert.equal(migrated.days["2026-12-06"].tasks[0].status, "complete");
  assert.equal(migrated.days["2026-12-06"].locked, true);
  assert.equal(migrated.settings.reminderEnabled, true);
  assert.equal(migrated.settings.reminderTime, "20:00");
});

test("legacy sparse history does not count a streak through an unrecorded day", () => {
  const migrated = core.migrateLegacy({
    activities: [{ id: "read", name: "Read" }],
    days: {
      "2026-12-03": { completedIds: ["read"], awardedIds: ["read"], complete: true },
      "2026-12-05": { completedIds: ["read"], awardedIds: ["read"], complete: true }
    },
    xp: 20
  }, at(12, 0, 7));
  assert.equal(migrated.currentStreak, 0);
  assert.equal(migrated.bestStreak, 1);
});
