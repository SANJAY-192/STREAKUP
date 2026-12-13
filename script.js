(() => {
  "use strict";

  const Core = window.StreakUpCore;
  const DB_NAME = "streakup-local";
  const STORE_NAME = "state";
  const STATE_KEY = "primary";
  const BACKUP_VERSION = 2;
  const MESSAGES = [
    "Keep the promise you made to yourself, one checked box at a time.",
    "Discipline is choosing what matters again today.",
    "Small actions, repeated honestly, become a life you are proud of.",
    "Your progress is built by showing up when nobody is keeping score.",
    "Take responsibility for the next step. That is where momentum begins.",
    "Consistency is not perfection; it is returning to the work.",
    "Make today a little stronger than yesterday.",
    "Achievement starts with the task you choose to finish now.",
    "You do not need a perfect day to make meaningful progress.",
    "Be the person who follows through on one more promise today.",
    "Every deliberate effort is proof that you are moving forward.",
    "A focused ten minutes can change the direction of your day.",
    "Own your choices, celebrate your effort, and keep building.",
    "Progress belongs to people who keep going after motivation fades.",
    "Today is another chance to become someone you respect."
  ];

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const elements = {
    nav: $(".bottom-nav"),
    views: $$(".view"),
    date: $("#home-date"),
    streak: $("#current-streak"),
    best: $("#best-streak"),
    rank: $("#current-rank"),
    rankIcon: $("#current-rank span"),
    rankProgress: $("#rank-xp-fill"),
    rankNext: $("#rank-progress-copy"),
    dailyXp: $("#today-xp"),
    lifetimeXp: $("#lifetime-xp"),
    xpBar: $("#xp-progress"),
    xpFill: $("#xp-fill"),
    checklist: $("#activity-list"),
    empty: $("#empty-state"),
    emptyTitle: $("#empty-title"),
    emptyCopy: $("#empty-copy"),
    activeCount: $("#progress-count"),
    progressCopy: $("#progress-copy"),
    dayProgress: $("#day-progressbar"),
    dayProgressFill: $("#day-progress-fill"),
    deadline: $("#deadline-copy"),
    motivation: $("#motivation-message"),
    motivationDate: $("#home-date"),
    addButton: $("#add-activity"),
    activityDialog: $("#activity-dialog"),
    activityForm: $("#activity-form"),
    activityName: $("#activity-name"),
    activityDialogTitle: $("#dialog-title"),
    activityId: $("#activity-id"),
    cancelActivity: $(".close-dialog"),
    calendarTitle: $("#calendar-month"),
    calendarGrid: $("#calendar-grid"),
    calendarPrevious: $("#previous-month"),
    calendarNext: $("#next-month"),
    selectedDay: $("#history-panel"),
    achievementList: $("#achievement-list"),
    profileRank: $("#profile-rank-name"),
    profileRankIcon: $("#profile-rank-icon"),
    profileLifetime: $("#profile-lifetime-xp"),
    profileCurrentStreak: $("#profile-current-streak"),
    profileBestStreak: $("#profile-best-streak"),
    profileCompleted: $("#completed-activities"),
    profileAchievements: $("#profile-achievements"),
    profileRankProgress: $("#rank-progress-copy"),
    settingsButton: $("#open-settings"),
    settingsDialog: $("#settings-dialog"),
    reminderToggle: $("#notification-enabled"),
    reminderTime: $("#reminder-time"),
    soundToggle: $("#sound-enabled"),
    notificationPermission: $("#notification-status"),
    notificationButton: $("#request-notification"),
    emailStatus: $("#email-status"),
    exportButton: $("#export-data"),
    importButton: $("#import-data"),
    backupInput: $("#import-file"),
    toast: $("#toast"),
    rankDialog: $("#rank-celebration"),
    rankClose: $("#celebration-done"),
    pausedList: $("#paused-list"),
    pausedSection: $("#paused-section"),
    pausedSummary: $("#paused-summary"),
    pausedCount: $("#paused-count"),
    lockedNote: $("#locked-note"),
    rankBadges: $("#rank-badges"),
    rankCount: $("#rank-count"),
    achievementProgress: $("#achievement-progress-copy"),
    profileRankCaption: $("#profile-rank-caption"),
    profileRankList: $("#profile-rank-list"),
    nextRankPanel: $("#next-rank-panel"),
    warningBanner: $("#warning-banner"),
    clock: $("#clock-time")
  };

  let database;
  let state;
  let selectedDate;
  let calendarMonth;
  let toastTimer;
  let deadlineTimer;
  let reminderTimer;
  let reconcileTimer;
  let audioContext;
  let rankQueue = [];
  let rankDialogOpen = false;

  const nowMs = () => Date.now();
  const todayKey = () => Core.dateKeyAt(nowMs());
  const editableDate = () => Core.editableDate(nowMs());
  const asDate = (key) => new Date(`${key}T12:00:00+05:30`);
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open local storage."));
      request.onblocked = () => reject(new Error("Close other StreakUp tabs and try again."));
    });
  }

  function persistState(nextState) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(nextState, STATE_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error || new Error("Could not save your progress."));
      transaction.onabort = () => reject(transaction.error || new Error("Saving your progress was cancelled."));
    });
  }

  function initializeSavedState() {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(STATE_KEY);
      let reconciliation;
      request.onsuccess = () => {
        try {
          const saved = request.result;
          state = saved?.schemaVersion === 2
            ? saved
            : saved ? Core.migrateLegacy(saved, nowMs()) : Core.makeFreshState(nowMs());
          reconciliation = Core.reconcile(state, nowMs());
          if (state.motivationDate !== todayKey()) {
            state.motivationDate = todayKey();
            state.motivation = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];
          }
          store.put(state, STATE_KEY);
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      };
      request.onerror = () => {
        transaction.abort();
        reject(request.error || new Error("Could not read your saved progress."));
      };
      transaction.oncomplete = () => resolve(reconciliation);
      transaction.onerror = () => reject(transaction.error || new Error("Could not initialize local data."));
      transaction.onabort = () => reject(transaction.error || new Error("Initializing local data was interrupted."));
    });
  }

  function mutate(mutator, { broadcast = true } = {}) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(STATE_KEY);
      let result;
      request.onsuccess = () => {
        try {
          const saved = request.result;
          state = saved?.schemaVersion === 2
            ? saved
            : saved ? Core.migrateLegacy(saved, nowMs()) : Core.makeFreshState(nowMs());
          if (state.motivationDate !== todayKey()) {
            state.motivationDate = todayKey();
            state.motivation = MESSAGES[Math.floor(Math.random() * MESSAGES.length)];
          }
          result = mutator(state);
          const reconciliation = Core.reconcile(state, nowMs());
          const newlyUnlocked = [
            ...(reconciliation.newlyUnlockedRanks || []),
            ...(result?.newlyUnlockedRanks || [])
          ];
          if (newlyUnlocked.length) {
            result = { result, unlockedRanks: newlyUnlocked };
          }
          store.put(state, STATE_KEY);
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      };
      request.onerror = () => {
        transaction.abort();
        reject(request.error || new Error("Could not update your progress."));
      };
      transaction.oncomplete = () => {
        if (broadcast) {
          try {
            localStorage.setItem("streakup-updated-at", `${nowMs()}-${Math.random().toString(36).slice(2)}`);
          } catch (_) {
            // IndexedDB remains the source of truth when storage events are unavailable.
          }
        }
        render();
        if (result?.unlockedRanks) {
          queueRankCelebrations(result.unlockedRanks);
        }
        resolve(result?.result ?? result);
      };
      transaction.onerror = () => reject(transaction.error || new Error("Could not update your progress."));
      transaction.onabort = () => reject(transaction.error || new Error("The update could not be saved."));
    });
  }

  async function reloadState() {
    await mutate(() => null, { broadcast: false });
  }

  function toast(message, kind = "info") {
    elements.toast.textContent = message;
    elements.toast.dataset.kind = kind;
    elements.toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { elements.toast.hidden = true; }, 3200);
  }

  function runAction(action) {
    return action().catch((error) => {
      console.error("StreakUp action failed:", error);
      toast(error.message || "That action could not be completed. Your saved data is safe.", "error");
    });
  }

  function setView(viewName) {
    elements.views.forEach((view) => {
      const active = view.id === `${viewName}-view`;
      view.hidden = !active;
      view.classList.toggle("is-active", active);
    });
    $$(".bottom-nav [data-view], [data-view]").forEach((button) => {
      const active = button.dataset.view === viewName;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-current", active ? "page" : "false");
    });
    if (viewName === "home") renderHome();
    if (viewName === "calendar") renderCalendar();
    if (viewName === "achievements") renderAchievements();
    if (viewName === "profile") renderProfile();
  }

  function currentRank() {
    return Core.RANKS.filter((rank) => state.ranksUnlocked.includes(rank.id)).at(-1) || null;
  }

  function nextRank() {
    const rank = currentRank();
    const index = rank ? Core.RANKS.findIndex((item) => item.id === rank.id) : -1;
    return Core.RANKS[index + 1] || null;
  }

  function rankProgressText() {
    const next = nextRank();
    if (!next) return "All 20 ranks unlocked";
    const xpRemaining = Math.max(0, next.xp - state.lifetimeXP);
    const streakRemaining = Math.max(0, next.streak - state.bestStreak);
    return `Next: ${next.name} · ${xpRemaining} XP and ${streakRemaining} best-streak days to go`;
  }

  function renderRankProgress(target, bar) {
    const next = nextRank();
    if (!next) {
      if (target) target.textContent = "All 20 ranks unlocked. Keep your progress growing.";
      if (bar) bar.style.width = "100%";
      return;
    }
    const xpRatio = Math.min(1, state.lifetimeXP / next.xp);
    const streakRatio = Math.min(1, state.bestStreak / next.streak);
    const progress = (xpRatio + streakRatio) / 2;
    if (target) target.textContent = rankProgressText();
    if (bar) bar.style.width = `${Math.round(progress * 100)}%`;
  }

  function todayRecord() {
    return state.days[todayKey()] || null;
  }

  function activeTasks(record) {
    return (record?.tasks || []).filter((task) => task.status !== "paused" && task.status !== "removed");
  }

  function taskById(record, id) {
    return record?.tasks.find((task) => task.id === id);
  }

  function renderTasks() {
    const record = todayRecord();
    const tasks = activeTasks(record);
    const locked = Boolean(record?.locked);
    elements.checklist.innerHTML = "";
    const completed = tasks.filter((task) => task.status === "complete").length;
    const percentage = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
    elements.activeCount.textContent = `${completed} / ${tasks.length}`;
    elements.progressCopy.textContent = percentage === 100 && tasks.length
      ? "Every activity complete. That’s a promise kept."
      : completed ? "Nice work—keep your momentum!" : "Start with one small win.";
    elements.dayProgress.setAttribute("aria-valuenow", String(percentage));
    elements.dayProgressFill.style.width = `${percentage}%`;
    elements.empty.hidden = tasks.length > 0;
    if (!tasks.length) {
      elements.emptyTitle.textContent = locked ? "Nothing was scheduled for this day." : "Start with one promise to yourself.";
      elements.emptyCopy.textContent = locked
        ? "Add an activity now and it will appear on tomorrow’s checklist."
        : "Your activities repeat each day until you pause or delete them.";
    }
    tasks.forEach((task, index) => {
      const item = document.createElement("article");
      item.className = `activity-card${task.status === "complete" ? " is-complete" : ""}`;
      const completed = task.status === "complete";
      item.innerHTML = `
        <label class="activity-check">
          <input type="checkbox" data-action="complete" data-id="${escapeHtml(task.id)}" ${completed ? "checked" : ""} ${locked ? "disabled" : ""} aria-label="Mark ${escapeHtml(task.name)} complete">
          <span class="custom-check" aria-hidden="true"></span>
        </label>
        <div class="activity-copy">
          <span class="activity-name">${escapeHtml(task.name)}</span>
          <span class="activity-xp">${completed ? `+${task.xpAwarded || 0} XP earned` : `Up to ${task.xpAllocation || 0} XP`}</span>
        </div>
        <div class="activity-actions">
          <button type="button" class="icon-button move-button" data-action="move-up" data-id="${escapeHtml(task.id)}" aria-label="Move ${escapeHtml(task.name)} up" ${index === 0 || locked ? "disabled" : ""}>↑</button>
          <button type="button" class="icon-button move-button" data-action="move-down" data-id="${escapeHtml(task.id)}" aria-label="Move ${escapeHtml(task.name)} down" ${index === tasks.length - 1 || locked ? "disabled" : ""}>↓</button>
          <button type="button" class="icon-button" data-action="edit" data-id="${escapeHtml(task.id)}" aria-label="Edit ${escapeHtml(task.name)}">✎</button>
          <button type="button" class="icon-button" data-action="pause" data-id="${escapeHtml(task.id)}" aria-label="Pause ${escapeHtml(task.name)}">Ⅱ</button>
          <button type="button" class="icon-button danger-button" data-action="delete" data-id="${escapeHtml(task.id)}" aria-label="Delete ${escapeHtml(task.name)}">×</button>
        </div>`;
      elements.checklist.append(item);
    });

    const paused = state.activities.filter((activity) => Core.activityStateOn(activity, editableDate()) === "paused");
    elements.pausedList.innerHTML = "";
    elements.pausedSection.hidden = paused.length === 0;
    elements.pausedSummary.hidden = paused.length === 0;
    elements.pausedCount.textContent = String(paused.length);
    paused.forEach((activity) => {
      const item = document.createElement("li");
      item.className = "paused-card";
      item.innerHTML = `<span>${escapeHtml(activity.name)}</span><button type="button" class="text-button" data-action="resume" data-id="${escapeHtml(activity.id)}">Resume</button>`;
      elements.pausedList.append(item);
    });

    const currentDayXp = record?.earnedXP || 0;
    elements.dailyXp.textContent = String(currentDayXp);
    elements.xpBar.setAttribute("aria-valuenow", String(currentDayXp));
    elements.xpFill.style.width = `${currentDayXp}%`;
    elements.deadline.innerHTML = locked
      ? "Today’s checklist is locked. New activity changes start tomorrow."
      : "Checklist locks at <strong>9:30 PM IST</strong>.";
    elements.addButton.disabled = false;
    elements.lockedNote.hidden = !locked;
    elements.empty.hidden = tasks.length > 0;
  }

  function renderHome() {
    const now = nowMs();
    const today = asDate(todayKey());
    const record = todayRecord();
    const rank = currentRank();
    elements.date.textContent = new Intl.DateTimeFormat("en-IN", {
      weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata"
    }).format(today);
    elements.streak.textContent = String(state.currentStreak);
    elements.best.textContent = String(state.bestStreak);
    elements.rank.innerHTML = `<span>${rank?.icon || "✦"}</span><b>${escapeHtml(rank?.name || "Unranked")}</b>`;
    elements.rankIcon.textContent = rank?.icon || "✦";
    elements.lifetimeXp.textContent = String(state.lifetimeXP);
    renderRankProgress(elements.rankNext, elements.rankProgress);
    const next = nextRank();
    const progress = next ? Math.round((Math.min(1, state.lifetimeXP / next.xp) +
      Math.min(1, state.bestStreak / next.streak)) * 50) : 100;
    $("#home-rank-card").innerHTML = `
      <div class="rank-overview">
        <span class="rank-overview-icon">${rank?.icon || "✦"}</span>
        <span class="rank-overview-copy"><strong>${escapeHtml(rank?.name || "Your first rank is ahead")}</strong>
        <small>${escapeHtml(rankProgressText())}</small></span>
        <span class="rank-overview-progress" aria-label="Rank progress"><span style="width:${progress}%"></span></span>
      </div>`;
    elements.motivation.textContent = state.motivation || MESSAGES[0];
    elements.motivationDate.textContent = `${elements.date.textContent} · IST`;
    renderTasks();
    if (now > 0) setReminderStatus();
  }

  function recordColor(record, date) {
    if (!record || !activeTasks(record).length) return "empty";
    if (!record.locked) return date === todayKey() ? "today" : "empty";
    return record.complete ? "complete" : "missed";
  }

  function renderCalendar() {
    const monthDate = new Date(Date.UTC(calendarMonth.year, calendarMonth.month, 1, 12));
    elements.calendarTitle.textContent = new Intl.DateTimeFormat("en-IN", {
      month: "long", year: "numeric", timeZone: "UTC"
    }).format(monthDate);
    const firstWeekday = monthDate.getUTCDay();
    const daysInMonth = new Date(Date.UTC(calendarMonth.year, calendarMonth.month + 1, 0)).getUTCDate();
    const cells = ["S", "M", "T", "W", "T", "F", "S"]
      .map((weekday) => `<span class="weekday" role="columnheader">${weekday}</span>`);
    for (let blank = 0; blank < firstWeekday; blank += 1) {
      cells.push('<span class="calendar-blank" aria-hidden="true"></span>');
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = `${calendarMonth.year}-${String(calendarMonth.month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const record = state.days[key];
      const color = recordColor(record, key);
      const current = key === todayKey();
      cells.push(`<button type="button" class="calendar-day is-${color}${current ? " is-today" : ""}${key === selectedDate ? " is-selected" : ""}" data-date="${key}" aria-label="${key}${record ? `, ${color}` : ", no activity data"}" aria-pressed="${key === selectedDate}">${day}</button>`);
    }
    elements.calendarGrid.innerHTML = cells.join("");
    renderSelectedDay();
  }

  function renderSelectedDay() {
    const record = state.days[selectedDate];
    if (!record || !record.tasks?.length) {
      elements.selectedDay.innerHTML = `<h3>${escapeHtml(selectedDate)}</h3><p class="muted-copy">No activity data was recorded for this day.</p>`;
      return;
    }
    const tasks = record.tasks.filter((task) => task.status !== "paused" && task.status !== "removed");
    const completed = tasks.filter((task) => task.status === "complete").length;
    const percentage = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
    const taskLines = record.tasks.map((task) => {
      const status = task.status === "complete" ? "Completed" : task.status === "paused" ? "Paused" : task.status === "removed" ? "Removed" : "Incomplete";
      return `<li><span>${escapeHtml(task.name)}</span><span class="history-status status-${task.status}">${status}</span></li>`;
    }).join("");
    const result = record.locked ? (record.complete ? "Streak increased" : "Streak reset") : "Not locked yet";
    elements.selectedDay.innerHTML = `
      <h3>${escapeHtml(selectedDate)}</h3>
      <p class="history-summary">${completed} of ${tasks.length} completed · ${percentage}% · ${record.earnedXP || 0} XP</p>
      <ul class="history-list">${taskLines}</ul>
      <p class="history-result">${result}</p>`;
  }

  function renderAchievements() {
    const unlocked = new Set(state.achievementsUnlocked);
    elements.achievementList.innerHTML = Core.ACHIEVEMENTS.map((achievement) => {
      const isUnlocked = unlocked.has(achievement.id);
      return `<article class="achievement-card${isUnlocked ? " is-unlocked" : " is-locked"}">
        <span class="achievement-icon" aria-hidden="true">${achievement.icon}</span>
        <span class="achievement-copy"><strong>${escapeHtml(achievement.name)}</strong><small>${escapeHtml(achievement.description)}</small></span>
        <span class="achievement-status">${isUnlocked ? "Unlocked" : "Locked"}</span>
      </article>`;
    }).join("");
    elements.achievementProgress.textContent = `${unlocked.size} of ${Core.ACHIEVEMENTS.length} milestones unlocked`;
    elements.rankCount.textContent = `${state.ranksUnlocked.length} / ${Core.RANKS.length}`;
    elements.rankBadges.innerHTML = Core.RANKS.map((rank) => {
      const isUnlocked = state.ranksUnlocked.includes(rank.id);
      return `<span class="rank-badge${isUnlocked ? " is-unlocked" : " is-locked"}" title="${escapeHtml(rank.name)} · ${rank.xp} XP · ${rank.streak}-day best streak">${rank.icon}<small>${escapeHtml(rank.name)}</small></span>`;
    }).join("");
  }

  function renderProfile() {
    const rank = currentRank();
    elements.profileRank.textContent = rank?.name || "Unranked";
    elements.profileRankIcon.textContent = rank?.icon || "✦";
    elements.profileLifetime.textContent = String(state.lifetimeXP);
    elements.profileCurrentStreak.textContent = String(state.currentStreak);
    elements.profileBestStreak.textContent = String(state.bestStreak);
    elements.profileCompleted.textContent = String(Object.values(state.days).reduce((sum, record) => (
      sum + record.tasks.filter((task) => task.status === "complete").length
    ), 0));
    elements.profileAchievements.textContent = `${state.achievementsUnlocked.length} / ${Core.ACHIEVEMENTS.length}`;
    elements.profileRankCaption.textContent = rankProgressText();
    renderRankProgress(elements.profileRankProgress, elements.rankProgress);
    elements.profileRankList.innerHTML = Core.RANKS.filter((item) => state.ranksUnlocked.includes(item.id))
      .map((item) => `<span class="profile-rank-chip">${item.icon} ${escapeHtml(item.name)}</span>`).join("");
    const next = nextRank();
    elements.nextRankPanel.innerHTML = next
      ? `<p class="eyebrow">NEXT MILESTONE</p><h2>${next.icon} ${escapeHtml(next.name)}</h2><p>${Math.max(0, next.xp - state.lifetimeXP)} XP and ${Math.max(0, next.streak - state.bestStreak)} best-streak days remaining.</p>`
      : "<p>All 20 ranks unlocked. Keep your progress growing.</p>";
  }

  function render() {
    if (!state) return;
    renderHome();
    renderCalendar();
    renderAchievements();
    renderProfile();
  }

  function setReminderStatus() {
    const minutes = Core.minutesOfIstDay(nowMs());
    const record = todayRecord();
    const [hour, minute] = (state.settings.reminderTime || "21:00").split(":").map(Number);
    const reminderAt = hour * 60 + minute;
    const minutesSinceReminder = (minutes - reminderAt + 1440) % 1440;
    const shouldWarn = state.settings.reminderEnabled === true &&
      minutesSinceReminder < 15 && !record?.locked;
    elements.warningBanner.hidden = !shouldWarn;
    elements.warningBanner.textContent = shouldWarn
      ? `Your daily reminder is set for ${formatReminderTime(state.settings.reminderTime || "21:00")} IST. Complete the checklist before it locks at 9:30 PM.`
      : "";
    elements.reminderToggle.checked = state.settings.reminderEnabled === true;
    elements.reminderTime.value = state.settings.reminderTime || "21:00";
    elements.soundToggle.checked = state.settings.soundEnabled === true;
    elements.notificationPermission.textContent = `Browser notification permission: ${("Notification" in window) ? Notification.permission : "not supported"}`;
    elements.emailStatus.textContent = "Optional scheduled email reminders require the GitHub Actions setup and secrets described in the README. This app cannot verify delivery.";
  }

  function getAudioContext() {
    if (!("AudioContext" in window)) return null;
    try {
      audioContext ||= new window.AudioContext();
      if (audioContext.state === "suspended") {
        audioContext.resume().catch((error) => {
          console.warn("StreakUp sound could not be enabled:", error);
        });
      }
      return audioContext;
    } catch (error) {
      console.warn("StreakUp sound is unavailable:", error);
      return null;
    }
  }

  function playSound(effect) {
    if (state.settings.soundEnabled !== true) return;
    const context = getAudioContext();
    if (!context) return;
    try {
      const notes = effect === "rank" ? [523.25, 659.25, 783.99] : [659.25, 880];
      const start = context.currentTime;
      notes.forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const noteStart = start + index * 0.09;
        const noteEnd = noteStart + (effect === "rank" ? 0.2 : 0.11);
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, noteStart);
        gain.gain.setValueAtTime(0.0001, noteStart);
        gain.gain.exponentialRampToValueAtTime(0.075, noteStart + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.addEventListener("ended", () => {
          oscillator.disconnect();
          gain.disconnect();
        }, { once: true });
        oscillator.start(noteStart);
        oscillator.stop(noteEnd);
      });
    } catch (error) {
      console.warn("StreakUp sound could not be played:", error);
    }
  }

  function formatReminderTime(value = "21:00") {
    const [hour, minute] = value.split(":").map(Number);
    const suffix = hour < 12 ? "AM" : "PM";
    return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${suffix}`;
  }

  function reminderTimeInMinutes() {
    const [hour, minute] = (state.settings.reminderTime || "21:00").split(":").map(Number);
    return hour * 60 + minute;
  }

  function openActivityDialog(activity = null) {
    elements.activityForm.reset();
    elements.activityId.value = activity?.id || "";
    elements.activityName.value = activity?.name || "";
    elements.activityDialogTitle.textContent = activity ? "Edit activity" : "Add activity";
    elements.activityDialog.showModal();
    elements.activityName.focus();
  }

  async function saveActivity(event) {
    event.preventDefault();
    const name = elements.activityName.value.trim();
    if (!name || name.length > 48) {
      elements.activityName.setCustomValidity("Use a name between 1 and 48 characters.");
      elements.activityName.reportValidity();
      return;
    }
    elements.activityName.setCustomValidity("");
    const id = elements.activityId.value;
    await mutate((nextState) => {
      if (id) {
        Core.updateActivity(nextState, id, { name }, nowMs());
      } else {
        const idForNewActivity = window.crypto?.randomUUID?.() || `activity-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        Core.addActivity(nextState, { id: idForNewActivity, name }, nowMs());
      }
    });
    elements.activityDialog.close();
    toast(id ? "Activity updated." : "Activity added.");
  }

  async function handleActivityAction(event) {
    const target = event.target.closest("[data-action]");
    if (!target) return;
    const { action, id } = target.dataset;
    const record = todayRecord();
    if (action === "complete") {
      if (target.checked) {
        if (state.settings.soundEnabled) getAudioContext();
        await mutate((nextState) => {
          const award = Core.awardTask(nextState, todayKey(), id);
          return award;
        }).then((result) => {
          if (result?.awarded) {
            playSound("complete");
            toast(`Activity complete · +${result.awarded} XP`);
          }
        });
      } else {
        target.checked = true;
        toast("Completed activities cannot be unchecked; your earned XP stays yours.");
      }
      return;
    }
    if (action === "edit") {
      const task = taskById(record, id);
      if (task) openActivityDialog({ id, name: task.name });
      return;
    }
    if (action === "delete") {
      if (!window.confirm("Delete this activity? Its past records will stay in your history.")) return;
      await mutate((nextState) => Core.deleteActivity(nextState, id, nowMs()));
      toast("Activity deleted. Historical records are unchanged.");
      return;
    }
    if (action === "pause" || action === "resume") {
      await mutate((nextState) => Core.setPaused(nextState, id, action === "pause", nowMs()));
      toast(action === "pause" ? "Activity paused; it will not earn XP while paused." : "Activity resumed.");
      return;
    }
    if (action === "move-up" || action === "move-down") {
      await mutate((nextState) => {
        Core.reorderActivity(nextState, id, action === "move-up" ? -1 : 1, nowMs());
      });
    }
  }

  function queueRankCelebrations(rankIds) {
    if (!rankIds?.length) return;
    rankQueue.push(...rankIds.map((value) => typeof value === "object"
      ? value : Core.RANKS.find((rank) => rank.id === value)).filter(Boolean));
    showNextRankCelebration();
  }

  function showNextRankCelebration() {
    if (rankDialogOpen || !rankQueue.length) return;
    const rank = rankQueue.shift();
    rankDialogOpen = true;
    playSound("rank");
    $("#celebration-icon").textContent = rank.icon;
    $("#celebration-rank").textContent = rank.name;
    $("#celebration-copy").textContent = "You earned your place through consistent effort.";
    $("#celebration-milestones").textContent = `${rank.xp.toLocaleString("en-IN")} lifetime XP · ${rank.streak}-day best streak`;
    elements.rankDialog.showModal();
  }

  function closeRankCelebration() {
    if (elements.rankDialog.open) elements.rankDialog.close();
    rankDialogOpen = false;
    window.setTimeout(showNextRankCelebration, 80);
  }

  function setupReminderTimers() {
    window.clearTimeout(deadlineTimer);
    window.clearInterval(reconcileTimer);
    const delay = Math.max(1000, Core.timeUntil(nowMs(), Core.DEADLINE_MINUTES));
    deadlineTimer = window.setTimeout(() => {
      runAction(() => reloadState()).then(() => setupReminderTimers());
    }, delay);
    reconcileTimer = window.setInterval(() => {
      runAction(() => reloadState());
    }, 60_000);
    scheduleWarningNotification();
  }

  async function requestNotificationPermission() {
    if (!("Notification" in window)) {
      toast("This browser does not support notifications.", "error");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      await mutate((nextState) => { nextState.settings.browserNotificationsEnabled = true; });
      toast("Browser notifications enabled. Delivery is best effort while StreakUp is open.");
    } else {
      toast("Notification permission was not granted.");
    }
    setReminderStatus();
  }

  function scheduleWarningNotification() {
    window.clearTimeout(reminderTimer);
    const millis = Core.timeUntil(nowMs(), reminderTimeInMinutes());
    reminderTimer = window.setTimeout(() => {
      const record = todayRecord();
      const currentMinutes = Core.minutesOfIstDay(nowMs());
      if (state.settings.reminderEnabled && state.settings.browserNotificationsEnabled && !record?.locked &&
          (currentMinutes - reminderTimeInMinutes() + 1440) % 1440 < 15 &&
          "Notification" in window && Notification.permission === "granted") {
        new Notification("StreakUp · daily reminder", {
          body: "Finish your checklist before the 9:30 PM IST deadline.",
          tag: `streakup-warning-${todayKey()}`
        });
      }
      setReminderStatus();
    }, millis);
  }

  function downloadBackup() {
    const backup = {
      app: "StreakUp",
      backupVersion: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      data: state
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `streakup-backup-${todayKey()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast("Backup exported to this device.");
  }

  function validateBackup(input) {
    const data = input?.app === "StreakUp" ? input.data : input;
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("This file is not a valid StreakUp backup.");
    if (data.schemaVersion !== 2) {
      if (Array.isArray(data.activities) && Number.isSafeInteger(data.xp) && typeof data.days === "object") {
        return Core.migrateLegacy(data, nowMs());
      }
      throw new Error("Unsupported backup version. Choose a StreakUp JSON backup.");
    }
    if (!Array.isArray(data.activities) || data.activities.length > 500 ||
        !data.days || typeof data.days !== "object" || Object.keys(data.days).length > 10000 ||
        !Number.isSafeInteger(data.lifetimeXP) || data.lifetimeXP < 0 ||
        !Array.isArray(data.ranksUnlocked) || !Array.isArray(data.achievementsUnlocked)) {
      throw new Error("The backup contains invalid or incomplete progress data.");
    }
    const ids = new Set();
    for (const activity of data.activities) {
      if (!activity || typeof activity.id !== "string" || ids.has(activity.id) ||
          typeof activity.name !== "string" || !activity.name.trim() || activity.name.length > 60 ||
          !Array.isArray(activity.events) || activity.events.some((event) =>
            !event || !["active", "paused", "deleted"].includes(event.status) ||
            !/^\d{4}-\d{2}-\d{2}$/.test(event.effectiveDate))) {
        throw new Error("The backup contains an invalid activity.");
      }
      ids.add(activity.id);
    }
    for (const [key, record] of Object.entries(data.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !record || !Array.isArray(record.tasks) ||
      !Number.isSafeInteger(record.earnedXP) || record.earnedXP < 0 || record.earnedXP > 100 ||
          typeof record.locked !== "boolean" ||
          record.tasks.some((task) => !task || typeof task.id !== "string" ||
            typeof task.name !== "string" ||
            !["pending", "complete", "paused", "removed"].includes(task.status))) {
        throw new Error("The backup contains an invalid daily history record.");
      }
    }
    data.settings = data.settings && typeof data.settings === "object" ? data.settings : {};
    if (data.settings.reminderTime !== undefined &&
        (!/^([01]\d|2[0-3]):[0-5]\d$/.test(data.settings.reminderTime) || data.settings.reminderTime > "21:15")) {
      throw new Error("The backup contains an invalid reminder time.");
    }
    return data;
  }

  async function restoreBackup(file) {
    if (!file) return;
    if (file.size > 2_000_000) throw new Error("Backup files must be smaller than 2 MB.");
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (_) {
      throw new Error("This file is not valid JSON.");
    }
    const restored = validateBackup(parsed);
    if (!window.confirm("Restore this backup and replace the progress currently stored on this device? This cannot be undone.")) return;
    restored.restoredAt = new Date().toISOString();
    state = restored;
    const reconciled = Core.reconcile(state, nowMs());
    await persistState(state);
    try {
      localStorage.setItem("streakup-updated-at", `${nowMs()}-${Math.random().toString(36).slice(2)}`);
    } catch (_) {
      // IndexedDB remains the source of truth when storage events are unavailable.
    }
    render();
    if (reconciled.newlyUnlockedRanks?.length) queueRankCelebrations(reconciled.newlyUnlockedRanks);
    toast("Backup restored successfully.");
  }

  function bindEvents() {
    elements.nav.addEventListener("click", (event) => {
      const button = event.target.closest("[data-view]");
      if (button) setView(button.dataset.view);
    });
    elements.addButton.addEventListener("click", () => openActivityDialog());
    elements.empty.addEventListener("click", (event) => {
      if (event.target.closest("[data-open-activity]")) openActivityDialog();
    });
    elements.activityForm.addEventListener("submit", (event) => runAction(() => saveActivity(event)));
    elements.cancelActivity.addEventListener("click", () => elements.activityDialog.close());
    elements.checklist.addEventListener("change", (event) => {
      if (event.target.matches('[data-action="complete"]')) runAction(() => handleActivityAction(event));
    });
    elements.checklist.addEventListener("click", (event) => {
      if (!event.target.closest('[data-action="complete"]')) runAction(() => handleActivityAction(event));
    });
    elements.pausedList.addEventListener("click", (event) => runAction(() => handleActivityAction(event)));
    elements.calendarGrid.addEventListener("click", (event) => {
      const day = event.target.closest("[data-date]");
      if (!day) return;
      selectedDate = day.dataset.date;
      renderCalendar();
    });
    elements.calendarPrevious.addEventListener("click", () => {
      calendarMonth = calendarMonth.month === 0
        ? { year: calendarMonth.year - 1, month: 11 }
        : { year: calendarMonth.year, month: calendarMonth.month - 1 };
      renderCalendar();
    });
    elements.calendarNext.addEventListener("click", () => {
      const next = calendarMonth.month === 11
        ? { year: calendarMonth.year + 1, month: 0 }
        : { year: calendarMonth.year, month: calendarMonth.month + 1 };
      const [currentYear, currentMonth] = todayKey().split("-").map(Number);
      const current = { year: currentYear, month: currentMonth - 1 };
      if (next.year < current.year || (next.year === current.year && next.month <= current.month)) {
        calendarMonth = next;
        renderCalendar();
      }
    });
    elements.settingsButton.addEventListener("click", () => {
      setReminderStatus();
      elements.settingsDialog.showModal();
    });
    $(".close-settings").addEventListener("click", () => elements.settingsDialog.close());
    elements.reminderToggle.addEventListener("change", () => runAction(() => mutate((nextState) => {
      nextState.settings.reminderEnabled = elements.reminderToggle.checked;
    })));
    elements.soundToggle.addEventListener("change", () => {
      if (elements.soundToggle.checked) getAudioContext();
      runAction(() => mutate((nextState) => {
        nextState.settings.soundEnabled = elements.soundToggle.checked;
      }));
    });
    elements.reminderTime.addEventListener("change", () => {
      const value = elements.reminderTime.value;
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value) || value > "21:15") {
        toast("Choose a reminder time at or before 9:15 PM IST.", "error");
        elements.reminderTime.value = state.settings.reminderTime || "21:00";
        return;
      }
      runAction(async () => {
        await mutate((nextState) => { nextState.settings.reminderTime = value; });
        setupReminderTimers();
        toast("Daily reminder time updated.");
      });
    });
    elements.notificationButton.addEventListener("click", () => runAction(() => requestNotificationPermission()));
    $("#show-paused").addEventListener("click", () => {
      elements.pausedSection.hidden = !elements.pausedSection.hidden;
    });
    elements.exportButton.addEventListener("click", downloadBackup);
    elements.importButton.addEventListener("click", () => elements.backupInput.click());
    elements.backupInput.addEventListener("change", () => {
      const [file] = elements.backupInput.files || [];
      runAction(() => restoreBackup(file)).finally(() => { elements.backupInput.value = ""; });
    });
    elements.rankClose.addEventListener("click", closeRankCelebration);
    $(".celebration-close").addEventListener("click", closeRankCelebration);
    elements.rankDialog.addEventListener("close", () => {
      rankDialogOpen = false;
      window.setTimeout(showNextRankCelebration, 80);
    });
    window.addEventListener("storage", (event) => {
      if (event.key === "streakup-updated-at") runAction(() => reloadState());
    });
    window.addEventListener("focus", () => runAction(() => reloadState()));
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) runAction(() => reloadState());
    });
    document.addEventListener("click", (event) => {
      const button = event.target.closest("[data-view]");
      if (button && !elements.nav.contains(button)) setView(button.dataset.view);
    });
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      const installButton = $("#install-button");
      installButton.hidden = false;
      installButton.onclick = async () => {
        await event.prompt();
        installButton.hidden = true;
      };
    });
    window.setInterval(() => {
      updateClock();
      setReminderStatus();
      if (state.motivationDate !== todayKey()) runAction(() => reloadState());
    }, 30_000);
  }

  function updateClock() {
    elements.clock.textContent = new Intl.DateTimeFormat("en-IN", {
      hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata"
    }).format(new Date());
  }

  async function initialize() {
    if (!("indexedDB" in window)) throw new Error("This browser does not support IndexedDB, which StreakUp needs to save your progress.");
    database = await openDatabase();
    const reconciliation = await initializeSavedState();
    selectedDate = todayKey();
    const [currentYear, currentMonth] = todayKey().split("-").map(Number);
    calendarMonth = { year: currentYear, month: currentMonth - 1 };
    bindEvents();
    updateClock();
    render();
    if (reconciliation.newlyUnlockedRanks?.length) queueRankCelebrations(reconciliation.newlyUnlockedRanks);
    setupReminderTimers();
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("./service-worker.js").catch((error) => {
        console.warn("Offline support could not be registered:", error);
      });
    }
  }

  initialize().catch((error) => {
    console.error("StreakUp could not start:", error);
    document.body.innerHTML = `<main class="fatal-error"><h1>StreakUp could not start</h1><p>${escapeHtml(error.message || "Your local app data could not be opened.")}</p><p>Try reopening the app in Chrome. Your saved data has not been intentionally cleared.</p></main>`;
  });
})();
