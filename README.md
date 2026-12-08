# StreakUp

StreakUp is a personal daily checklist, streak, and achievement tracker built with HTML, CSS, and vanilla JavaScript. Activities, settings, and history stay in this browser's IndexedDB. There are no accounts, analytics, app server, cloud sync, or runtime dependencies.

## Run locally

The service worker and install support require a secure context (`https://` or `localhost`); opening `index.html` directly as a file will not enable offline support. From the repository directory, run:

```sh
python3 -m http.server 8000
```

Open <http://localhost:8000>. The app creates its local database on first launch. Existing version-one StreakUp records are migrated the first time this version opens; export a backup before clearing site data or changing browsers.

## Deploy with GitHub Pages

1. Push the static files to the repository's default branch.
2. In GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select the default branch and repository root (`/`), then save.
4. Open the published HTTPS URL once while online. The service worker caches the app shell for later offline launches.

There is no build step. Relative URLs support GitHub Pages project sites. IndexedDB data belongs to that browser and site origin; it is not automatically shared across devices.

## Install on Android

1. Open the HTTPS Pages URL in Chrome on Android and let it finish loading once.
2. Choose Chrome's **Install app** / **Add to Home screen** menu item (or the install button if Chrome offers it).
3. Open StreakUp from the home screen. After the first successful online load, the app shell works offline.

## Daily checklist, deadline, and XP

- Add an activity by name. It repeats daily until paused or deleted; use the arrow controls to change its order.
- A new StreakUp day starts at **12:00 AM Indian Standard Time (IST)**. At **9:30 PM IST**, the app locks that day's snapshot: completing every active assigned activity adds one to the streak; leaving any incomplete resets it to zero. There are no grace days or freezes.
- If the app is closed or the phone is off at the deadline, the next launch reconciles every elapsed IST deadline from saved dates. This recovery is based on stored timestamps and is not dependent on a running browser timer.
- Activity edits, pauses, deletions, and additions made after 9:30 PM apply from the next day's checklist. Paused activities are omitted from the active checklist and earn no XP. Past daily snapshots remain locked.
- A day has at most **100 XP**. XP is divided into integer shares among pending activities; completing one earns its current share, then remaining unearned XP is redistributed among the remaining activities. Previously earned XP and lifetime XP are never taken back.
- Ranks require both the listed lifetime-XP and best-streak milestones. Once a rank unlocks, it stays unlocked. Achievements, daily XP, streak results, and activity snapshots are shown in the Calendar, Wins, and Profile sections.

## Reminders: what works and what does not

- The **9:15 PM IST in-app warning** is enabled by default and appears while StreakUp is open. The optional browser notification asks for permission only after you press **Enable browser notifications**.
- Browsers can suspend timers and notifications when the app is closed, the device is asleep, or power is unavailable. Neither the warning nor a normal browser notification is a reliable closed-app alarm.
- The optional **9:00 PM IST email** uses a GitHub Actions scheduled workflow and Resend. It is not enabled just by deploying this static site. Configure the secrets, put the workflow on the repository's default branch, and manually test a real delivery before relying on it. The app cannot verify whether email delivery has been configured.

### Optional secure email reminder

The workflow file `.github/workflows/email-reminder.yml` sends a generic deadline reminder; it has no access to the checklist or local progress.

1. Create a Resend account and an API key with the minimum permissions that can send email. Verify a sender domain in Resend and choose a sender such as `StreakUp <no-reply@your-verified-domain.example>`.
2. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `RESEND_API_KEY`: the Resend API key.
   - `REMINDER_TO`: the recipient email address.
   - `RESEND_FROM`: the verified sender string, for example `StreakUp <no-reply@your-verified-domain.example>`.
3. Add the workflow to the repository's **default branch**. GitHub only starts scheduled workflows from that branch. The cron expression `30 15 * * *` is **15:30 UTC = 9:00 PM IST**; GitHub Actions schedules are best-effort and can be delayed or skipped during high load or when Actions is disabled.
4. After the workflow is on the default branch and secrets are set, open **Actions → StreakUp email reminder → Run workflow** once. This sends a real email to `REMINDER_TO`; check the workflow run and inbox/spam folder. Do not treat email reminders as working until this succeeds.

The workflow serializes runs and sends a date-based Resend idempotency key (Resend documents a 24-hour key lifetime) so retries or duplicate runs on that date do not ordinarily send a second message. The GitHub workflow and provider each have their own availability, quota, and policy limits. Check the current [Resend pricing and sending limits](https://resend.com/pricing), [email API](https://resend.com/docs/api-reference/emails/send-email), [idempotency documentation](https://resend.com/docs/dashboard/emails/idempotency-keys), and [GitHub Actions schedule documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) before relying on the service. A free plan may be sufficient for one daily personal email, but quotas and verification rules can change; there is no guarantee of exact delivery time.

The API key, recipient, and sender must only be stored in GitHub Actions secrets. Never put them in the PWA, this README, workflow literals, or public configuration. GitHub Pages cannot send email by itself. Because this branch is a pull request, the scheduled workflow is **not live** until the workflow is merged into the default branch and configured; this pull request is not being merged here.

## Backup, restore, and privacy

Open **Settings** to export or restore a JSON backup. Import validates the file before asking for confirmation to replace the current local data. Backups can contain private activity names and progress, so store them somewhere private. Clearing site data removes the local database; export first if you need to keep it.

## Test the business logic

There is no build or dependency-install step. With Node.js installed, run:

```sh
node --test tests/core.test.js
```

## Known limitations

- Data is local to one browser/site installation. There is no account, cloud backup, or device synchronization.
- Email and browser reminders depend on external provider/browser configuration and availability. GitHub Actions does not guarantee an exact schedule; browser timers are not reliable when the app is closed.
- A browser backup is the only way to transfer local history between devices.
