(() => {
  "use strict";

  const DB_NAME = "streakup-local";
  const DB_VERSION = 1;
  const STATE_KEY = "primary";
  const GRACE_HOUR = 1;
  const state = {
    activities: [],
    days: {},
    settings: { reminderEnabled: false, reminderTime: "20:00" },
    xp: 0
  };

  const elements = {
    activityList: document.querySelector("#activity-list"),
    emptyState: document.querySelector("#empty-state"),
    progressCopy: document.querySelector("#progress-copy"),
    progressCount: document.querySelector("#progress-count"),
    progressbar: document.querySelector("#day-progressbar"),
    progressFill: document.querySelector("#day-progress-fill"),
    streak: document.querySelector("#current-streak"),
    best: document.querySelector("#best-streak"),
    xp: document.querySelector("#total-xp"),
    level: document.querySelector("#level-number"),
    todayLabel: document.querySelector("#today-label"),
    routineDate: document.querySelector("#routine-date"),
    calendarGrid: document.querySelector("#calendar-grid"),
    calendarMonth: document.querySelector("#calendar-month"),
    achievements: document.querySelector("#achievement-list"),
    dialog: document.querySelector("#activity-dialog"),
    form: document.querySelector("#activity-form"),
    toast: document.querySelector("#toast"),
    reminderForm: document.querySelector("#reminder-form")
  };

  let database;
  let activeDate = "";
  let calendarDate = new Date();
  let toastTimer;
  let reminderTimer;
  let dateChangeTimer;
  let installPrompt;
  const stateChannel = "BroadcastChannel" in window ? new BroadcastChannel("streakup-state") : null;

  function freshState() {
    return {
      activities: [],
      days: {},
      settings: { reminderEnabled: false, reminderTime: "20:00" },
      xp: 0
    };
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("This browser does not support local database storage."));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("state")) {
          request.result.createObjectStore("state");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open local storage."));
      request.onblocked = () => reject(new Error("Close other StreakUp tabs to finish updating storage."));
    });
  }

  function readState() {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("state", "readonly");
      const request = transaction.objectStore("state").get(STATE_KEY);
      request.onsuccess = () => resolve(request.result || freshState());
      request.onerror = () => reject(request.error || new Error("Could not read your saved data."));
    });
  }

  function replaceState(savedState) {
    let next = savedState && typeof savedState === "object" ? savedState : freshState();
    if (!Array.isArray(next.activities) || !next.days || typeof next.days !== "object" || Array.isArray(next.days)
      || !Number.isSafeInteger(next.xp) || next.xp < 0) next = freshState();
    Object.keys(state).forEach((key) => delete state[key]);
    Object.assign(state, next);
    if (!state.settings || typeof state.settings.reminderEnabled !== "boolean"
      || typeof state.settings.reminderTime !== "string") {
      state.settings = { reminderEnabled: false, reminderTime: "20:00" };
    }
  }

  function updateState(mutator) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("state", "readwrite");
      const store = transaction.objectStore("state");
      const request = store.get(STATE_KEY);
      let result;
      request.onsuccess = () => {
        try {
          replaceState(request.result || freshState());
          result = mutator();
          store.put(state, STATE_KEY);
        } catch (error) {
          try {
            transaction.abort();
          } catch {
            reject(error);
            return;
          }
          reject(error);
        }
      };
      transaction.oncomplete = () => {
        try {
          stateChannel?.postMessage("updated");
        } catch {
          return resolve(result);
        }
        resolve(result);
      };
      transaction.onerror = () => reject(transaction.error || new Error("Could not save your changes."));
      transaction.onabort = () => reject(transaction.error || new Error("Saving your changes was interrupted."));
    });
  }

  function localDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function dateFromKey(key) {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day, 12);
  }

  function shiftDate(key, amount) {
    const date = dateFromKey(key);
    date.setDate(date.getDate() + amount);
    return localDateKey(date);
  }

  function effectiveDate(now = new Date()) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
    if (now.getHours() < GRACE_HOUR) date.setDate(date.getDate() - 1);
    return localDateKey(date);
  }

  function dayRecord(key = activeDate) {
    if (!state.days[key]) state.days[key] = { completedIds: [], awardedIds: [], complete: false, bonusAwarded: false };
    if (!Array.isArray(state.days[key].awardedIds)) state.days[key].awardedIds = [...state.days[key].completedIds];
    return state.days[key];
  }

  function isDayComplete(key) {
    return Boolean(state.days[key]?.complete);
  }

  function currentStreak() {
    if (state.activities.length === 0) return 0;
    const date = effectiveDate();
    let cursor = date;
    if (!isDayComplete(cursor)) {
      cursor = shiftDate(cursor, -1);
      if (!isDayComplete(cursor)) return 0;
    }
    let count = 0;
    while (isDayComplete(cursor)) {
      count += 1;
      cursor = shiftDate(cursor, -1);
    }
    return count;
  }

  function bestStreak() {
    let best = 0;
    let run = 0;
    let previous = "";
    Object.keys(state.days).sort().forEach((key) => {
      if (!isDayComplete(key)) return;
      run = previous && shiftDate(previous, 1) === key ? run + 1 : 1;
      previous = key;
      best = Math.max(best, run);
    });
    return best;
  }

  function allDone(record = dayRecord()) {
    return state.activities.length > 0 && state.activities.every((activity) => record.completedIds.includes(activity.id));
  }

  function maybeAwardDailyBonus(record) {
    record.complete = allDone(record);
    if (record.complete && !record.bonusAwarded) {
      record.bonusAwarded = true;
      state.xp += 25;
      showToast("Routine complete! +25 bonus XP ✨");
    }
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function renderActivities() {
    const record = dayRecord();
    elements.activityList.replaceChildren();
    elements.emptyState.hidden = state.activities.length > 0;
    elements.activityList.hidden = state.activities.length === 0;
    state.activities.forEach((activity) => {
      const done = record.completedIds.includes(activity.id);
      const row = createElement("article", `activity-item${done ? " is-done" : ""}`);
      const check = createElement("button", "activity-check", done ? "✓" : "");
      check.type = "button";
      check.setAttribute("aria-label", `${done ? "Mark incomplete" : "Mark complete"}: ${activity.name}`);
      check.setAttribute("aria-pressed", String(done));
      check.addEventListener("click", () => toggleActivity(activity.id));
      const emoji = createElement("span", "activity-emoji", activity.emoji);
      emoji.setAttribute("aria-hidden", "true");
      const details = createElement("div", "activity-details");
      details.append(createElement("strong", "", activity.name));
      details.append(createElement("span", "", `${activity.duration} min · daily habit`));
      const edit = createElement("button", "activity-edit", "···");
      edit.type = "button";
      edit.setAttribute("aria-label", `Edit ${activity.name}`);
      edit.addEventListener("click", () => openActivityDialog(activity));
      row.append(check, emoji, details, edit);
      elements.activityList.append(row);
    });

    const completed = state.activities.filter((item) => record.completedIds.includes(item.id)).length;
    const percentage = state.activities.length ? Math.round((completed / state.activities.length) * 100) : 0;
    elements.progressCopy.textContent = percentage === 100
      ? "Every habit, one proud you!"
      : completed ? "Nice work—keep your momentum!" : "Let’s get started!";
    elements.progressCount.textContent = `${completed} / ${state.activities.length}`;
    elements.progressbar.setAttribute("aria-valuenow", String(percentage));
    elements.progressFill.style.width = `${percentage}%`;
  }

  function renderCalendar() {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    elements.calendarMonth.textContent = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(calendarDate);
    elements.calendarGrid.replaceChildren();
    ["M", "T", "W", "T", "F", "S", "S"].forEach((day) => {
      const heading = createElement("span", "weekday", day);
      heading.setAttribute("role", "columnheader");
      elements.calendarGrid.append(heading);
    });

    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = localDateKey(new Date());
    const finalCell = Math.ceil((offset + daysInMonth) / 7) * 7;
    for (let cell = 0; cell < finalCell; cell += 1) {
      const number = cell - offset + 1;
      if (number < 1 || number > daysInMonth) {
        const blank = createElement("span", "calendar-blank");
        blank.setAttribute("aria-hidden", "true");
        elements.calendarGrid.append(blank);
        continue;
      }
      const key = localDateKey(new Date(year, month, number, 12));
      const day = createElement("span", "calendar-day", String(number));
      day.setAttribute("role", "gridcell");
      const record = state.days[key];
      if (key === today) day.classList.add("today");
      if (key > today) day.classList.add("future");
      else if (record?.complete) day.classList.add("completed");
      else if (record?.completedIds?.length) day.classList.add("partial");
      const stateLabel = record?.complete ? "all habits complete" : record?.completedIds?.length ? "habits in progress" : "no completion recorded";
      day.setAttribute("aria-label", `${key}: ${stateLabel}`);
      elements.calendarGrid.append(day);
    }
  }

  const achievementData = [
    { title: "First little win", description: "Complete your first habit", icon: "🌟", unlocked: () => state.xp >= 10 },
    { title: "Three-day spark", description: "Build a 3-day streak", icon: "🔥", unlocked: () => bestStreak() >= 3 },
    { title: "Week of wins", description: "Build a 7-day streak", icon: "🗓️", unlocked: () => bestStreak() >= 7 },
    { title: "Centurion", description: "Earn 100 XP", icon: "⚡", unlocked: () => state.xp >= 100 },
    { title: "A whole month", description: "Build a 30-day streak", icon: "🏅", unlocked: () => bestStreak() >= 30 }
  ];

  function renderAchievements() {
    elements.achievements.replaceChildren();
    achievementData.forEach((achievement) => {
      const unlocked = achievement.unlocked();
      const row = createElement("div", `achievement${unlocked ? " unlocked" : ""}`);
      const icon = createElement("span", "achievement-icon", achievement.icon);
      icon.setAttribute("aria-hidden", "true");
      const details = document.createElement("div");
      details.append(createElement("strong", "", achievement.title));
      details.append(createElement("span", "", unlocked ? "Unlocked — keep it up!" : achievement.description));
      row.append(icon, details);
      elements.achievements.append(row);
    });
  }

  function render() {
    activeDate = effectiveDate();
    const now = new Date();
    elements.todayLabel.textContent = now.getHours() < GRACE_HOUR ? "YOUR ONE-HOUR GRACE WINDOW" : "YOUR DAILY RESET";
    elements.routineDate.textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "long", day: "numeric"
    }).format(dateFromKey(activeDate)).toUpperCase();
    elements.streak.textContent = String(currentStreak());
    elements.best.textContent = String(bestStreak());
    elements.xp.textContent = String(state.xp);
    elements.level.textContent = String(Math.floor(state.xp / 100) + 1);
    document.querySelector("#reminder-enabled").checked = state.settings.reminderEnabled;
    document.querySelector("#reminder-time").value = state.settings.reminderTime;
    renderActivities();
    renderCalendar();
    renderAchievements();
  }

  async function toggleActivity(id) {
    try {
      await updateState(() => {
        activeDate = effectiveDate();
        const record = dayRecord();
        const index = record.completedIds.indexOf(id);
        if (index >= 0) {
          record.completedIds.splice(index, 1);
          record.complete = allDone(record);
          return;
        }
        if (!state.activities.some((activity) => activity.id === id)) return;
        record.completedIds.push(id);
        if (!record.awardedIds.includes(id)) {
          record.awardedIds.push(id);
          state.xp += 10;
        }
        maybeAwardDailyBonus(record);
      });
      render();
    } catch (error) {
      showToast(error.message);
    }
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 3200);
  }

  function openActivityDialog(activity) {
    elements.form.reset();
    document.querySelector("#form-error").textContent = "";
    document.querySelector("#activity-id").value = activity?.id || "";
    document.querySelector("#dialog-title").textContent = activity ? "Edit your habit" : "New daily habit";
    document.querySelector("#dialog-eyebrow").textContent = activity ? "TUNE YOUR ROUTINE" : "MAKE IT YOURS";
    document.querySelector("#activity-name").value = activity?.name || "";
    document.querySelector("#activity-duration").value = String(activity?.duration || 10);
    document.querySelector("#activity-emoji").value = activity?.emoji || "✨";
    document.querySelector("#delete-activity").hidden = !activity;
    elements.dialog.showModal();
    document.querySelector("#activity-name").focus();
  }

  function safeId() {
    return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function handleActivitySave(event) {
    event.preventDefault();
    const name = document.querySelector("#activity-name").value.trim();
    const duration = Number(document.querySelector("#activity-duration").value);
    const emoji = document.querySelector("#activity-emoji").value.trim();
    const error = document.querySelector("#form-error");
    if (!name || name.length > 48 || !Number.isInteger(duration) || duration < 1 || duration > 1440 || !emoji) {
      error.textContent = "Add a name, an emoji, and a duration between 1 and 1,440 minutes.";
      return;
    }
    const id = document.querySelector("#activity-id").value;
    const activity = { id: id || safeId(), name, duration, emoji };
    updateState(() => {
      activeDate = effectiveDate();
      const existingIndex = state.activities.findIndex((item) => item.id === id);
      if (id && existingIndex < 0) return false;
      if (existingIndex >= 0) state.activities[existingIndex] = activity;
      else {
        state.activities.push(activity);
        dayRecord().complete = false;
      }
      return true;
    }).then((saved) => {
      if (!saved) {
        elements.dialog.close();
        render();
        showToast("That habit changed in another open StreakUp. Please reopen it.");
        return;
      }
      elements.dialog.close();
      render();
      showToast(id ? "Habit updated." : "A new habit is in your routine.");
    }).catch((saveError) => showToast(saveError.message));
  }

  function deleteCurrentActivity() {
    const id = document.querySelector("#activity-id").value;
    const activity = state.activities.find((item) => item.id === id);
    if (!activity || !window.confirm(`Delete “${activity.name}” from your routine? Past progress stays in your calendar.`)) return;
    updateState(() => {
      activeDate = effectiveDate();
      const existing = state.activities.find((item) => item.id === id);
      if (!existing) return false;
      const record = dayRecord();
      const wasCompleted = record.completedIds.includes(id);
      const wasDayComplete = record.complete;
      state.activities = state.activities.filter((item) => item.id !== id);
      record.completedIds = record.completedIds.filter((completedId) => completedId !== id);
      record.complete = wasDayComplete && wasCompleted && allDone(record);
      return true;
    }).then((deleted) => {
      if (!deleted) {
        elements.dialog.close();
        render();
        showToast("That habit was already removed in another open StreakUp.");
        return;
      }
      elements.dialog.close();
      render();
      showToast("Habit removed. Your past progress is still here.");
    }).catch((error) => showToast(error.message));
  }

  function scheduleReminder() {
    clearTimeout(reminderTimer);
    if (!state.settings.reminderEnabled) return;
    const [hours, minutes] = state.settings.reminderTime.split(":").map(Number);
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    reminderTimer = setTimeout(() => {
      const message = state.activities.length ? "A little time for your daily habits?" : "Ready to add a small habit to your day?";
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          new Notification("A little StreakUp nudge", { body: message, icon: "icon.svg", tag: "streakup-reminder" });
        } catch {
          showToast(message);
        }
      } else {
        showToast(message);
      }
      scheduleReminder();
    }, Math.min(next.getTime() - now.getTime(), 2147480000));
  }

  function scheduleDateChange() {
    clearTimeout(dateChangeTimer);
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), GRACE_HOUR, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    dateChangeTimer = setTimeout(() => {
      activeDate = effectiveDate();
      render();
      scheduleDateChange();
    }, Math.min(next.getTime() - now.getTime(), 2147480000));
  }

  async function saveReminder(event) {
    event.preventDefault();
    const reminderEnabled = document.querySelector("#reminder-enabled").checked;
    const reminderTime = document.querySelector("#reminder-time").value || "20:00";
    let notice = "Reminder settings saved.";
    if (reminderEnabled && "Notification" in window && Notification.permission === "default") {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") notice = "Saved. Browser notifications are off; the in-app reminder works while StreakUp is open.";
      } catch {
        notice = "Saved. This browser could not enable notifications.";
      }
    } else if (reminderEnabled && !("Notification" in window)) {
      notice = "Saved. This browser does not support notifications; the reminder works while StreakUp is open.";
    }
    try {
      await updateState(() => {
        state.settings = { reminderEnabled, reminderTime };
      });
      render();
      scheduleReminder();
      showToast(notice);
    } catch (error) {
      showToast(error.message);
    }
  }

  async function exportBackup() {
    try {
      replaceState(await readState());
      activeDate = effectiveDate();
      render();
      const backup = {
        format: "StreakUpBackup",
        version: 1,
        exportedAt: new Date().toISOString(),
        data: {
          activities: state.activities,
          days: state.days,
          settings: state.settings,
          xp: state.xp
        }
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `streakup-backup-${localDateKey(new Date())}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast("Your backup file is ready.");
    } catch (error) {
      showToast(error.message);
    }
  }

  function validateBackup(input) {
    if (!input || input.format !== "StreakUpBackup" || input.version !== 1 || !input.data || typeof input.data !== "object") {
      throw new Error("This file is not a supported StreakUp backup.");
    }
    const data = input.data;
    if (!Array.isArray(data.activities) || data.activities.length > 500 || !data.days || typeof data.days !== "object" || Array.isArray(data.days)) {
      throw new Error("The backup data is incomplete or invalid.");
    }
    const ids = new Set();
    const activities = data.activities.map((item) => {
      if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id)
        || typeof item.name !== "string" || !item.name.trim() || item.name.length > 48
        || !Number.isInteger(item.duration) || item.duration < 1 || item.duration > 1440
        || typeof item.emoji !== "string" || !item.emoji.trim() || item.emoji.length > 8) {
        throw new Error("The backup contains an invalid habit.");
      }
      ids.add(item.id);
      return { id: item.id, name: item.name, duration: item.duration, emoji: item.emoji };
    });
    const dayKeys = Object.keys(data.days);
    if (dayKeys.length > 10000) throw new Error("The backup contains too much calendar history.");
    const days = {};
    dayKeys.forEach((key) => {
      const record = data.days[key];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !record || !Array.isArray(record.completedIds)
        || record.completedIds.length > 500
        || (record.awardedIds !== undefined && (!Array.isArray(record.awardedIds) || record.awardedIds.length > 500
          || record.awardedIds.some((id) => typeof id !== "string" || id.length > 100)))
        || record.completedIds.some((id) => typeof id !== "string" || id.length > 100)
        || typeof record.complete !== "boolean" || typeof record.bonusAwarded !== "boolean") {
        throw new Error("The backup contains invalid calendar data.");
      }
      days[key] = {
        completedIds: [...new Set(record.completedIds)],
        awardedIds: [...new Set(record.awardedIds || record.completedIds)],
        complete: record.complete,
        bonusAwarded: record.bonusAwarded
      };
    });
    if (!Number.isSafeInteger(data.xp) || data.xp < 0 || data.xp > 1000000000) {
      throw new Error("The backup contains an invalid XP total.");
    }
    const reminderTime = data.settings?.reminderTime;
    if (typeof reminderTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)
      || typeof data.settings?.reminderEnabled !== "boolean") {
      throw new Error("The backup contains invalid reminder settings.");
    }
    return {
      activities,
      days,
      xp: data.xp,
      settings: { reminderEnabled: data.settings.reminderEnabled, reminderTime }
    };
  }

  async function restoreBackup(file) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast("That backup is larger than 2 MB.");
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      const restored = validateBackup(parsed);
      if (!window.confirm("Restore this backup? It will replace the data saved on this device.")) return;
      await updateState(() => {
        state.activities = restored.activities;
        state.days = restored.days;
        state.xp = restored.xp;
        state.settings = restored.settings;
      });
      render();
      scheduleReminder();
      showToast("Backup restored successfully.");
    } catch (error) {
      showToast(error instanceof SyntaxError ? "That file is not valid JSON." : error.message);
    } finally {
      document.querySelector("#import-file").value = "";
    }
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("./service-worker.js").catch(() => {
        showToast("Offline support could not be enabled in this browser.");
      });
    }
  }

  function handleInstallPrompt(event) {
    event.preventDefault();
    installPrompt = event;
    document.querySelector("#install-button").hidden = false;
  }

  async function installApp() {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    document.querySelector("#install-button").hidden = true;
  }

  function setCalendarMonth(offset) {
    calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + offset, 1);
    renderCalendar();
  }

  async function initialize() {
    try {
      database = await openDatabase();
      activeDate = effectiveDate();
      await updateState(() => {
        dayRecord();
      });
      render();
      scheduleReminder();
      scheduleDateChange();
      registerServiceWorker();
    } catch (error) {
      Object.assign(state, freshState());
      activeDate = effectiveDate();
      render();
      showToast(`${error.message} Your changes may not be saved.`);
    }
  }

  document.querySelector("#add-activity").addEventListener("click", () => openActivityDialog());
  document.querySelectorAll("[data-open-activity]").forEach((button) => button.addEventListener("click", () => openActivityDialog()));
  document.querySelector(".close-dialog").addEventListener("click", () => elements.dialog.close());
  elements.form.addEventListener("submit", handleActivitySave);
  document.querySelector("#delete-activity").addEventListener("click", deleteCurrentActivity);
  document.querySelector("#previous-month").addEventListener("click", () => setCalendarMonth(-1));
  document.querySelector("#next-month").addEventListener("click", () => setCalendarMonth(1));
  elements.reminderForm.addEventListener("submit", saveReminder);
  document.querySelector("#export-data").addEventListener("click", exportBackup);
  document.querySelector("#import-data").addEventListener("click", () => document.querySelector("#import-file").click());
  document.querySelector("#import-file").addEventListener("change", (event) => restoreBackup(event.target.files[0]));
  document.querySelector("#install-button").addEventListener("click", installApp);
  window.addEventListener("beforeinstallprompt", handleInstallPrompt);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      readState().then((savedState) => {
        replaceState(savedState);
        activeDate = effectiveDate();
        render();
        scheduleReminder();
        scheduleDateChange();
      }).catch((error) => showToast(error.message));
    }
  });
  stateChannel?.addEventListener("message", () => {
    readState().then((savedState) => {
      replaceState(savedState);
      activeDate = effectiveDate();
      render();
      scheduleReminder();
    }).catch((error) => showToast(error.message));
  });
  window.addEventListener("pagehide", () => {
    clearTimeout(reminderTimer);
    clearTimeout(dateChangeTimer);
    stateChannel?.close();
  });

  initialize();
})();
