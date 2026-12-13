(() => {
  "use strict";

  const DAY_MS = 24 * 60 * 60 * 1000;
  const IST_OFFSET_MINUTES = 330;
  const DAILY_XP_LIMIT = 100;
  const DEADLINE_MINUTES = 21 * 60 + 30;

  function isValidReminderTime(value) {
    return typeof value === "string" &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(value) && value <= "21:15";
  }

  const RANKS = [
    ["Beginner", 100, 1, "🌱"], ["Novice", 250, 2, "🪵"], ["Rookie", 450, 3, "🥉"],
    ["Amateur", 700, 5, "🎯"], ["Skilled", 1000, 7, "🛡️"], ["Pro", 1400, 10, "⚔️"],
    ["Expert", 1900, 14, "🧭"], ["Master", 2500, 21, "🔮"], ["Elite", 3200, 30, "💎"],
    ["Legend", 4000, 45, "🪽"], ["Champion", 5000, 60, "🏆"], ["Veteran", 6200, 75, "🦅"],
    ["Grandmaster", 7600, 90, "♟️"], ["Hero", 9200, 120, "🦸"], ["Immortal", 11000, 150, "🪷"],
    ["Mythic", 13000, 180, "🐉"], ["Titan", 15300, 210, "🗿"], ["Supreme", 17800, 240, "👑"],
    ["Conqueror", 20500, 270, "🗡️"], ["Transcendent", 23500, 365, "🌌"]
  ].map(([name, xp, streak, icon], index) => ({ id: index + 1, name, xp, streak, icon }));

  const ACHIEVEMENTS = [
    ["first-task", "First step", "Complete your first activity", "🌟", (stats) => stats.completedActivities >= 1],
    ["streak-3", "Three in a row", "Reach a 3-day best streak", "🔥", (stats) => stats.bestStreak >= 3],
    ["streak-7", "A full week", "Reach a 7-day best streak", "🗓️", (stats) => stats.bestStreak >= 7],
    ["streak-30", "Monthly momentum", "Reach a 30-day best streak", "🌙", (stats) => stats.bestStreak >= 30],
    ["tasks-50", "Fifty little wins", "Complete 50 activities", "✨", (stats) => stats.completedActivities >= 50],
    ["tasks-250", "Unstoppable", "Complete 250 activities", "🚀", (stats) => stats.completedActivities >= 250],
    ["xp-1000", "Four digits", "Earn 1,000 lifetime XP", "⚡", (stats) => stats.lifetimeXP >= 1000],
    ["xp-5000", "High voltage", "Earn 5,000 lifetime XP", "🔋", (stats) => stats.lifetimeXP >= 5000],
    ["rank-1", "A new rank", "Unlock your first rank", "🥇", (stats) => stats.ranksUnlocked.length >= 1],
    ["rank-10", "Hall of fame", "Unlock 10 ranks", "🏅", (stats) => stats.ranksUnlocked.length >= 10],
    ["rank-20", "Beyond the stars", "Unlock all 20 ranks", "🌠", (stats) => stats.ranksUnlocked.length >= 20]
  ].map(([id, name, description, icon, unlocked]) => ({ id, name, description, icon, unlocked }));

  function dateKeyAt(timestamp = Date.now()) {
    return new Date(civilDateKeyTimestamp(timestamp)).toISOString().slice(0, 10);
  }

  function civilDateKeyTimestamp(timestamp) {
    return timestamp + IST_OFFSET_MINUTES * 60 * 1000;
  }

  function dateKeyToUtc(key) {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  }

  function addDays(key, amount) {
    return new Date(dateKeyToUtc(key) + amount * DAY_MS).toISOString().slice(0, 10);
  }

  function minutesOfIstDay(timestamp = Date.now()) {
    const ist = new Date(timestamp + IST_OFFSET_MINUTES * 60 * 1000);
    return ist.getUTCHours() * 60 + ist.getUTCMinutes();
  }

  function isPastDeadline(timestamp = Date.now()) {
    return minutesOfIstDay(timestamp) >= DEADLINE_MINUTES;
  }

  function editableDate(timestamp = Date.now()) {
    const today = dateKeyAt(timestamp);
    return isPastDeadline(timestamp) ? addDays(today, 1) : today;
  }

  function timeUntil(timestamp, targetMinutes) {
    const today = new Date(civilDateKeyTimestamp(timestamp)).toISOString().slice(0, 10);
    const startUtc = dateKeyToUtc(today) - IST_OFFSET_MINUTES * 60 * 1000;
    let target = startUtc + targetMinutes * 60 * 1000;
    if (target <= timestamp) target += DAY_MS;
    return target - timestamp;
  }

  function activityStateOn(activity, date) {
    if (activity.availableFrom > date) return "not-created";
    let status = "active";
    for (const event of activity.events || []) {
      if (event.effectiveDate > date) continue;
      status = event.status;
    }
    return status;
  }

  function activeActivitiesOn(state, date) {
    return state.activities
      .filter((activity) => activityStateOn(activity, date) === "active")
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  }

  function makeTask(activity) {
    return {
      id: activity.id,
      name: activity.name,
      order: activity.order,
      status: "pending",
      xpAwarded: 0,
      xpAllocation: 0
    };
  }

  function createDayRecord(state, date) {
    if (!state.days[date]) {
      state.days[date] = {
        date,
        tasks: activeActivitiesOn(state, date).map(makeTask),
        earnedXP: 0,
        locked: false,
        complete: false,
        streakAfter: null,
        lockedAt: null
      };
    }
    return state.days[date];
  }

  function getPendingTasks(record) {
    return record.tasks.filter((task) => task.status === "pending");
  }

  function allocateRemainingXp(record) {
    const pending = getPendingTasks(record).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const remaining = Math.max(0, DAILY_XP_LIMIT - record.earnedXP);
    const base = pending.length ? Math.floor(remaining / pending.length) : 0;
    const remainder = pending.length ? remaining % pending.length : 0;
    pending.forEach((task, index) => {
      task.xpAllocation = base + (index < remainder ? 1 : 0);
    });
    return pending;
  }

  function refreshTaskOrder(record, state) {
    record.tasks.forEach((task) => {
      const activity = state.activities.find((item) => item.id === task.id);
      if (activity) task.order = activity.order;
    });
    record.tasks.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    allocateRemainingXp(record);
  }

  function ensureCurrentDay(state, timestamp = Date.now()) {
    const today = dateKeyAt(timestamp);
    if (isPastDeadline(timestamp)) return createDayRecord(state, today);
    const record = createDayRecord(state, today);
    const active = activeActivitiesOn(state, today);
    for (const activity of active) {
      if (!record.tasks.some((task) => task.id === activity.id)) record.tasks.push(makeTask(activity));
    }
    record.tasks.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    refreshTaskOrder(record, state);
    return record;
  }

  function completedCount(state) {
    return Object.values(state.days).reduce((total, record) => (
      total + record.tasks.filter((task) => task.status === "complete").length
    ), 0);
  }

  function rankRequirement(rank, state) {
    return state.lifetimeXP >= rank.xp && state.bestStreak >= rank.streak;
  }

  function unlockProgress(state) {
    if (!Array.isArray(state.ranksUnlocked)) state.ranksUnlocked = [];
    if (!Array.isArray(state.achievementsUnlocked)) state.achievementsUnlocked = [];
    const newlyUnlockedRanks = [];
    RANKS.forEach((rank) => {
      if (rankRequirement(rank, state) && !state.ranksUnlocked.includes(rank.id)) {
        state.ranksUnlocked.push(rank.id);
        newlyUnlockedRanks.push(rank);
      }
    });
    const stats = {
      completedActivities: completedCount(state),
      bestStreak: state.bestStreak,
      lifetimeXP: state.lifetimeXP,
      ranksUnlocked: state.ranksUnlocked
    };
    const newlyUnlockedAchievements = [];
    ACHIEVEMENTS.forEach((achievement) => {
      if (achievement.unlocked(stats) && !state.achievementsUnlocked.includes(achievement.id)) {
        state.achievementsUnlocked.push(achievement.id);
        newlyUnlockedAchievements.push(achievement.id);
      }
    });
    return { newlyUnlockedRanks, newlyUnlockedAchievements };
  }

  function lockRecord(state, record, timestamp) {
    if (record.locked) return;
    const activeTasks = record.tasks.filter((task) => task.status !== "paused" && task.status !== "removed");
    const complete = activeTasks.length > 0 && activeTasks.every((task) => task.status === "complete");
    record.complete = complete;
    record.locked = true;
    record.lockedAt = timestamp;
    state.currentStreak = complete ? state.currentStreak + 1 : 0;
    state.bestStreak = Math.max(state.bestStreak, state.currentStreak);
    record.streakAfter = state.currentStreak;
  }

  function reconcile(state, timestamp = Date.now()) {
    state.settings ||= {};
    if (!isValidReminderTime(state.settings.reminderTime)) state.settings.reminderTime = "21:00";
    const today = dateKeyAt(timestamp);
    const throughDate = isPastDeadline(timestamp) ? today : addDays(today, -1);
    let cursor = state.lastEvaluatedDate || addDays(throughDate, -1);
    const newlyLocked = [];
    while (cursor < throughDate) {
      cursor = addDays(cursor, 1);
      const record = createDayRecord(state, cursor);
      lockRecord(state, record, dateKeyToUtc(cursor) - IST_OFFSET_MINUTES * 60 * 1000 + DEADLINE_MINUTES * 60 * 1000);
      state.lastEvaluatedDate = cursor;
      newlyLocked.push(record);
    }
    if (!state.lastEvaluatedDate || state.lastEvaluatedDate < throughDate) state.lastEvaluatedDate = throughDate;
    const currentRecord = ensureCurrentDay(state, timestamp);
    if (isPastDeadline(timestamp) && !currentRecord.locked) {
      lockRecord(state, currentRecord, timestamp);
      state.lastEvaluatedDate = today;
      newlyLocked.push(currentRecord);
    }
    const unlocks = unlockProgress(state);
    return { today, throughDate, currentRecord, newlyLocked, ...unlocks };
  }

  function awardTask(state, date, activityId) {
    const record = createDayRecord(state, date);
    if (record.locked) throw new Error("This day is locked. Its history cannot be changed.");
    const task = record.tasks.find((item) => item.id === activityId);
    if (!task || task.status !== "pending") return { awarded: 0, ...unlockProgress(state) };
    allocateRemainingXp(record);
    const earned = task.xpAllocation;
    task.status = "complete";
    task.xpAwarded = earned;
    record.earnedXP = Math.min(DAILY_XP_LIMIT, record.earnedXP + earned);
    state.lifetimeXP += earned;
    allocateRemainingXp(record);
    const unlocks = unlockProgress(state);
    return { awarded: earned, ...unlocks };
  }

  function effectiveDateForMutation(timestamp = Date.now()) {
    return editableDate(timestamp);
  }

  function addActivity(state, { id, name, order }, timestamp = Date.now()) {
    const effectiveDate = effectiveDateForMutation(timestamp);
    const nextOrder = order ?? state.activities.reduce((max, activity) => Math.max(max, activity.order), -1) + 1;
    const activity = {
      id,
      name,
      order: nextOrder,
      createdAt: timestamp,
      availableFrom: effectiveDate,
      events: [{ effectiveDate, status: "active" }]
    };
    state.activities.push(activity);
    const record = createDayRecord(state, effectiveDate);
    if (!record.locked && effectiveDate === dateKeyAt(timestamp) &&
        !record.tasks.some((task) => task.id === activity.id)) {
      record.tasks.push(makeTask(activity));
      refreshTaskOrder(record, state);
    }
    return activity;
  }

  function updateActivity(state, id, updates, timestamp = Date.now()) {
    const activity = state.activities.find((item) => item.id === id);
    if (!activity || activity.events.at(-1)?.status === "deleted") throw new Error("Activity not found.");
    if (typeof updates.name === "string") activity.name = updates.name;
    const effectiveDate = effectiveDateForMutation(timestamp);
    const current = state.days[dateKeyAt(timestamp)];
    const task = current?.tasks.find((item) => item.id === id);
    if (task && !current.locked && effectiveDate === current.date) task.name = activity.name;
    const scheduled = state.days[effectiveDate];
    const scheduledTask = scheduled?.tasks.find((item) => item.id === id);
    if (scheduledTask && !scheduled.locked && effectiveDate !== current?.date) scheduledTask.name = activity.name;
    return activity;
  }

  function setPaused(state, id, paused, timestamp = Date.now()) {
    const activity = state.activities.find((item) => item.id === id);
    if (!activity || activity.events.at(-1)?.status === "deleted") throw new Error("Activity not found.");
    const currentStatus = activityStateOn(activity, editableDate(timestamp));
    if (paused === (currentStatus === "paused")) return null;
    const effectiveDate = effectiveDateForMutation(timestamp);
    activity.events.push({ effectiveDate, status: paused ? "paused" : "active" });
    const record = state.days[dateKeyAt(timestamp)];
    if (record && !record.locked && effectiveDate === record.date) {
      const task = record.tasks.find((item) => item.id === id);
      if (paused && task?.status === "pending") task.status = "paused";
      else if (!paused && !task) record.tasks.push(makeTask(activity));
      else if (!paused && task?.status === "paused") task.status = "pending";
      refreshTaskOrder(record, state);
    }
    const scheduled = state.days[effectiveDate];
    if (scheduled && !scheduled.locked && effectiveDate !== record?.date) {
      const task = scheduled.tasks.find((item) => item.id === id);
      if (paused && task?.status === "pending") task.status = "paused";
      else if (!paused && !task) scheduled.tasks.push(makeTask(activity));
      else if (!paused && task?.status === "paused") task.status = "pending";
      refreshTaskOrder(scheduled, state);
    }
    return activity;
  }

  function deleteActivity(state, id, timestamp = Date.now()) {
    const activity = state.activities.find((item) => item.id === id);
    if (!activity || activity.events.at(-1)?.status === "deleted") throw new Error("Activity not found.");
    const effectiveDate = effectiveDateForMutation(timestamp);
    activity.events.push({ effectiveDate, status: "deleted" });
    const record = state.days[dateKeyAt(timestamp)];
    if (record && !record.locked && effectiveDate === record.date) {
      const task = record.tasks.find((item) => item.id === id);
      if (task?.status === "pending" || task?.status === "paused") task.status = "removed";
      refreshTaskOrder(record, state);
    }
    const scheduled = state.days[effectiveDate];
    if (scheduled && !scheduled.locked && effectiveDate !== record?.date) {
      const task = scheduled.tasks.find((item) => item.id === id);
      if (task?.status === "pending" || task?.status === "paused") task.status = "removed";
      refreshTaskOrder(scheduled, state);
    }
    return activity;
  }

  function reorderActivity(state, id, direction, timestamp = Date.now()) {
    if (isPastDeadline(timestamp)) throw new Error("Today’s checklist is locked. Reordering starts tomorrow.");
    const ordered = activeActivitiesOn(state, dateKeyAt(timestamp));
    const index = ordered.findIndex((item) => item.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return false;
    [ordered[index].order, ordered[target].order] = [ordered[target].order, ordered[index].order];
    const record = state.days[dateKeyAt(timestamp)];
    if (record && !record.locked) refreshTaskOrder(record, state);
    return true;
  }

  function nextRank(state) {
    return RANKS.find((rank) => !state.ranksUnlocked.includes(rank.id)) || null;
  }

  function migrateLegacy(legacy, timestamp = Date.now()) {
    const today = dateKeyAt(timestamp);
    const state = {
      schemaVersion: 2,
      activities: [],
      days: {},
      currentStreak: 0,
      bestStreak: 0,
      lifetimeXP: Number.isSafeInteger(legacy?.xp) && legacy.xp > 0 ? legacy.xp : 0,
      lastEvaluatedDate: null,
      ranksUnlocked: [],
      achievementsUnlocked: [],
      settings: {
        reminderEnabled: legacy?.settings?.reminderEnabled !== false,
        reminderTime: isValidReminderTime(legacy?.settings?.reminderTime)
          ? legacy.settings.reminderTime
          : "21:00",
        soundEnabled: false
      },
      motivationDate: "",
      motivation: ""
    };
    const activities = Array.isArray(legacy?.activities) ? legacy.activities : [];
    state.activities = activities.map((item, index) => ({
      id: String(item.id || `legacy-${index}`),
      name: String(item.name || "Untitled activity").slice(0, 48),
      order: index,
      createdAt: timestamp,
      availableFrom: today,
      events: [{ effectiveDate: today, status: "active" }]
    }));
    const activityById = new Map(state.activities.map((item) => [item.id, item]));
    for (const [date, oldRecord] of Object.entries(legacy?.days || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !oldRecord || !Array.isArray(oldRecord.completedIds)) continue;
      const ids = [...new Set([...oldRecord.completedIds, ...(oldRecord.awardedIds || [])])];
      state.days[date] = {
        date,
        tasks: ids.map((id, index) => {
          const activity = activityById.get(id);
          const completed = oldRecord.completedIds.includes(id);
          return {
            id,
            name: activity?.name || "Archived activity",
            order: activity?.order ?? index,
            status: completed ? "complete" : "removed",
            xpAwarded: oldRecord.awardedIds?.includes(id) ? 10 : 0,
            xpAllocation: 0
          };
        }),
        earnedXP: Math.min(DAILY_XP_LIMIT, (oldRecord.awardedIds?.length || 0) * 10 + (oldRecord.bonusAwarded ? 25 : 0)),
        locked: date < today || (date === today && isPastDeadline(timestamp)),
        complete: Boolean(oldRecord.complete),
        streakAfter: null,
        lockedAt: date < today || (date === today && isPastDeadline(timestamp)) ? timestamp : null
      };
    }
    const dates = Object.keys(state.days).filter((date) => state.days[date].locked).sort();
    if (dates.length) {
      state.lastEvaluatedDate = addDays(dates[0], -1);
      let previousDate = null;
      for (const date of dates) {
        const record = state.days[date];
        if (previousDate && addDays(previousDate, 1) !== date) state.currentStreak = 0;
        state.currentStreak = record.complete ? state.currentStreak + 1 : 0;
        state.bestStreak = Math.max(state.bestStreak, state.currentStreak);
        record.streakAfter = state.currentStreak;
        state.lastEvaluatedDate = date;
        previousDate = date;
      }
    } else {
      state.lastEvaluatedDate = addDays(today, -1);
    }
    const evaluatedThrough = isPastDeadline(timestamp) ? today : addDays(today, -1);
    if (state.lastEvaluatedDate < evaluatedThrough) state.currentStreak = 0;
    state.ranksUnlocked = RANKS.filter((rank) => rankRequirement(rank, state)).map((rank) => rank.id);
    unlockProgress(state);
    return state;
  }

  function makeFreshState(timestamp = Date.now()) {
    const today = dateKeyAt(timestamp);
    return {
      schemaVersion: 2,
      activities: [],
      days: {},
      currentStreak: 0,
      bestStreak: 0,
      lifetimeXP: 0,
      lastEvaluatedDate: addDays(today, -1),
      ranksUnlocked: [],
      achievementsUnlocked: [],
      settings: {
        reminderEnabled: true,
        reminderTime: "21:00",
        soundEnabled: false
      },
      motivationDate: "",
      motivation: ""
    };
  }

  const api = {
    ACHIEVEMENTS,
    DAILY_XP_LIMIT,
    DEADLINE_MINUTES,
    IST_OFFSET_MINUTES,
    RANKS,
    addActivity,
    addDays,
    activityStateOn,
    activeActivitiesOn,
    allocateRemainingXp,
    awardTask,
    createDayRecord,
    dateKeyAt,
    editableDate,
    ensureCurrentDay,
    isPastDeadline,
    makeFreshState,
    migrateLegacy,
    minutesOfIstDay,
    nextRank,
    reconcile,
    reorderActivity,
    setPaused,
    timeUntil,
    unlockProgress,
    updateActivity,
    deleteActivity
  };
  globalThis.StreakUpCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
