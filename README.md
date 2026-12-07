# StreakUp

A personal, offline-friendly daily habit tracker built with HTML, CSS, and vanilla JavaScript. Your habits and progress are stored in IndexedDB on this device. StreakUp has no account, backend, analytics, or external runtime dependencies.

## Run locally

The service worker and install prompt need a secure context (`https://` or `localhost`); opening `index.html` as a file does not enable offline support. From this folder, run:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Deploy with GitHub Pages

1. Push these static files to the repository's default branch.
2. In GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select the default branch and the repository root (`/`), then save.
4. Open the published Pages URL over HTTPS. The service worker caches the app shell after the first visit so it can load offline.

No build step or secrets are required. If the site is published under a project path, the relative manifest, icon, and service-worker URLs keep the app within that path.

## Install on Android

1. Visit the published HTTPS URL in Chrome on Android and allow the first page load to finish.
2. Tap **Install** if StreakUp offers it, or open Chrome's menu and choose **Install app** / **Add to Home screen**.
3. Open StreakUp from the home screen. After the first successful load, the app shell is available offline.

## Use your tracker

- Choose **Add habit** to set a name, an emoji, and an estimated duration in minutes. Use the edit button to change or delete a habit.
- Tap a habit's check button when you complete it. Each completion gives 10 XP, and completing the whole routine for the first time that day gives a 25 XP bonus.
- The current streak counts consecutive days with every active habit completed. The best streak and calendar keep your completed-day history; achievements unlock from XP and streak milestones.
- The daily tracking day changes at 1:00 a.m. local time. Before 1:00 a.m., StreakUp still shows the previous day, giving a one-hour grace period after midnight to finish it. A missed day breaks the current streak; completing a later day starts it again.
- Set a reminder time in the reminder panel. Browser notifications require permission and are best-effort: a browser timer cannot reliably notify when the browser or app is closed, suspended, or the device is off. The in-app reminder only appears while the app is open.
- Use **Export backup** to download a JSON copy, and **Restore backup** to replace this device's saved data with a valid StreakUp backup. Keep the downloaded backup somewhere safe if you change or reset devices.

## Privacy and troubleshooting

All personal tracker data stays in this browser's local IndexedDB storage; it is not sent to a server. Clearing the browser's site data also deletes the local tracker, so export a backup first. A backup can contain personal habit names and history—store it somewhere private.

Offline loading starts after the app shell has been successfully cached from the published HTTPS site. If it does not work, reopen StreakUp while online, wait for the page to finish loading, and check that browser storage is available. If a browser blocks notifications, the reminder remains saved and the app explains that only its in-app reminder is available.
