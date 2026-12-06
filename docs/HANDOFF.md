# Handoff: Tazorixx Social Media Control Center

Give this file to a new Claude session as its first message. It contains everything needed to continue the project without the earlier conversation. Read it fully before doing anything.

Last updated: 2026-12-05. Latest commit on `main` at handoff: `ac8f102` ("Phase 0: run on Windows PCs without D:\Hermes"), plus this file.

---

## 1. What the project is

A local-first dashboard + AI chatbot that **creates, schedules and publishes Tazorixx's social media content** to **Instagram, Facebook, YouTube and LinkedIn**. It runs on **one Windows PC** at `http://127.0.0.1:3000`.

- Repository: https://github.com/tazorixx/social-control-center
- The original code was built by the owner's friend (Roshan Bhuruk) on the branch `stage-4-video-automation`. **Never overwrite or push to that branch.**
- All new work goes on **`main`** (created from `stage-4-video-automation`). The owner asked for this explicitly: "keep working on main branch".
- Visual progress tracker: **`docs/project-tracker.html`** (open in a browser). The owner wants this, not README updates, to see what is done and what remains. **Update it after every phase / meaningful step.**

**Scope:** create and publish content only. **No DM or comment management** (an Engagement phase was removed on purpose). **X/Twitter is out of scope.**

## 2. Rules the owner set (follow strictly)

From the original brief, still in force:

1. Complete the existing project; do **not** rebuild it.
2. Process: audit → interview → gap analysis → phases → **explicit roadmap approval** → implement phase by phase with testing, documentation and progress tracking. (Audit, interview and approval are already done. The 8-phase roadmap below is approved.)
3. "Use separate Git branches for substantial changes and never overwrite my friend's work." → Superseded only to the extent the owner said work on `main`; still never touch `stage-4-video-automation`.
4. "Do not expose secrets, API keys, access tokens or credentials in code, logs or documentation."
5. "Do not claim that a feature works unless it has actually been tested." Always say what was tested, where (container vs owner's PC), and what was not.
6. "Do not assume my approval." Ask before outward-facing or irreversible actions (live posting, creating cloud apps, etc.).
7. Keep recurring costs near **₹0**. Verify official API capabilities before promising anything.
8. Ask the owner one topic at a time; explain things simply (the owner is not a developer).

## 3. Decisions already made (do not re-ask)

| Topic | Decision |
|---|---|
| Where it runs | One Windows PC only |
| Chat channels | Dashboard **and** Telegram |
| AI | Keep **Hermes Agent** (gateway at `127.0.0.1:8642`, OpenAI-style `/v1/chat/completions`, model Gemini Flash per old README) |
| Chat instructions | Schedule posts **directly, no approval** (option B) |
| Daily automatic content | Publishes **without approval** |
| Posting times | Bot picks them itself (defaults 10:00 and 18:00 Asia/Kolkata) |
| Failures | Retry automatically; alert after final failure |
| Platforms | All 4 by default, where the format allows |
| LinkedIn | Tazorixx **Company Page**; personal profile as fallback |
| Accounts | Instagram is a **Business** account; YouTube channel exists; owner is admin on all 4 |
| Main metric | **Enquiries** (they arrive via Instagram/Facebook DMs and email). Owner manages tazorixx.in |
| Reports | Weekly report on Telegram with suggestions; bot auto-adjusts its content plan |
| AI media | Keep browser automation (Gemini / Flow / ChatGPT) and watermark removal, **but label AI content** where platforms support it (option B): Instagram `is_ai_generated`, YouTube `containsSyntheticMedia`, Facebook caption disclosure if no API flag |
| Alerts | Should be sent to Telegram (Phase 4) |

**Open questions** (ask when the relevant phase starts):
- Phase 4: Is Hermes' Gemini key free-tier or paid? (check on the PC)
- Phase 2: Is the Instagram Business account linked to the Tazorixx Facebook Page?
- Which PC is production? Friend's original paths assumed Windows user `ASUS` with a `D:\Hermes` folder. The owner tested on a PC named `DESKTOP-B2BMMBO`, user `suraj`, no `D:\Hermes`, project folder `C:\Users\suraj\Desktop\madhu`. The code works on both; browser logins (Gemini/ChatGPT/Instagram profiles) are per-PC.

## 4. Tech stack and architecture

- **Next.js 16.4.6** App Router, React 19, TypeScript. `AGENTS.md` warns: "This is NOT the Next.js you know" → read `node_modules/next/dist/docs` before using Next APIs.
- **Database:** Node's built-in `node:sqlite` (needs **Node ≥ 22.5**), WAL mode. File `data/social_control.db` (override `DATABASE_PATH`). Migrations in `src/lib/db/index.ts`, run automatically at startup (currently **28** migrations).
- **Startup:** `src/instrumentation.ts` → `src/lib/worker/embedded.ts` starts the embedded publishing worker and `DailyProductionScheduler` (`src/lib/video/daily-scheduler.ts`).
- **Publishing:** `PUBLISHING_MODE=mock|live` (default mock, never posts). Live mode registers only Instagram and Facebook providers. The YouTube provider exists but is **not registered**; **no LinkedIn provider exists**. Providers in `src/lib/publishing/`, OAuth in `src/lib/oauth/`, tokens encrypted with AES-256-GCM (`APP_ENCRYPTION_KEY`).
- **Worker:** `src/worker/` (lease, retry with backoff, 3 attempts, heartbeat).
- **Media generation:** Playwright persistent Chromium profiles automate Gemini, Google Flow, ChatGPT; Instagram research browser. FFmpeg for video, `sharp` for images, `@pilio/gemini-watermark-remover`.
- **Instagram** needs a **public HTTPS media URL** (`PUBLIC_BASE_URL`, route `/api/media/serve`, signed with `MEDIA_SIGNING_SECRET`).
- **Chat today:** pass-through to Hermes with **no tools, no memory**, not in the sidebar.
- **Turbopack:** dynamic `fs`/`path` calls on runtime paths need `/*turbopackIgnore: true*/` or the build warns ("Dynamic filesystem access causes tracing of the whole project"). Build currently has **0 warnings**; keep it that way.
- **Security:** dashboard binds to 127.0.0.1. Local-only APIs use `assertLocalBrowserRequest` (blocks cross-site requests → 403).

Layout:
```
src/app/            pages and API routes (src/app/api/**)
src/components/     dashboard views
src/lib/db/         schema + migrations
src/lib/services/   posts, approval, jobs, media, accounts, policy, notifications
src/lib/publishing/ providers (facebook, instagram, youtube, mock)
src/lib/oauth/      OAuth for the 4 platforms
src/lib/gemini/ chatgpt/ instagram/  browser automation
src/lib/studio/     content studio, Topic Mode, brand assets
src/lib/video/      FFmpeg rendering, QA, daily scheduler
src/lib/growth/     research agents
src/lib/config/     machine paths (paths.ts)
src/worker/         publishing worker
tests/              Vitest (tests/e2e = Playwright)
docs/               design notes, project-tracker.html, this file
```

## 5. Roadmap (approved) and status

| Phase | Name | Status |
|---|---|---|
| 0 | Baseline, portability & docs cleanup | **7/8 done**; waiting for the owner's PC test run on `main` |
| 1 | Publishing rules & safety | **Done** |
| 2 | Live: Facebook + Instagram | **Next** |
| 3 | Live: YouTube + LinkedIn | Todo |
| 4 | Chatbot that can act (dashboard + Telegram) | Todo |
| 5 | AI content planning via chat | Todo |
| 6 | Real analytics & reports (enquiries) | Todo |
| 7 | Reliability & daily operations | Todo |

### Phase 0 (done in code)
- `src/lib/config/paths.ts`: all machine paths in one place, env-overridable. `hermesRoot()` = `HERMES_ROOT`, else `D:\Hermes` **only if that folder exists** on Windows, else `<project>/data/hermes`. Also `geminiProfileDir`, `geminiProfilesRoot`, `geminiDownloadDir`, `chatgptProfileDir`, `instagramProfileDir`, `researchLabDir`, `researchLabPython`, `ytDlpExecutable`, `edgeTtsExecutable`, `chromiumExecutable` (`CHROMIUM_EXECUTABLE` or legacy `IG_CHROMIUM_EXECUTABLE`), `tesseractCandidates`, and `ensureDir()` (never throws).
- Browser managers (gemini/chatgpt/instagram) use these paths; folder creation at module load and status saves can no longer crash the app/build.
- `setup.ps1` rewritten: checks Node ≥ 22.5, creates `.env.local` from `.env.example` once, only updates `HERMES_API_BASE_URL` / `HERMES_API_KEY` / `HERMES_DEFAULT_MODEL` (key copied from `%LOCALAPPDATA%\hermes\.env`, never printed). **Never tested** (no PowerShell in the container). It throws if the Hermes env file is missing; may need a graceful fallback.
- `.env.example` fixed (Hermes URL without `/v1`; path variables; `DATABASE_PATH`). `.env.local.example` removed.
- README rewritten. Tests no longer need PC-only files (`tests/helpers/sample-media.ts` generates a sample MP4 with FFmpeg; PC-only tests skip unless `TEST_GEMINI_IMAGE`, `TEST_FLOW_VIDEO`, `TEST_OMNI_VIDEO`, `TEST_SAMPLE_MP4` are set; TTS test skips without SAPI5/edge-tts).

**Remaining Phase 0 task:** the owner runs on the Windows PC, inside the cloned `main`:
```
git clone -b main https://github.com/tazorixx/social-control-center.git
cd social-control-center
ffmpeg -version            (if missing: winget install Gyan.FFmpeg, reopen terminal)
npm install
npx playwright install chromium     (already done once on DESKTOP-B2BMMBO)
powershell -ExecutionPolicy Bypass -File .\setup.ps1
npm test
npm run build
```
History: the owner's first run used the **old stage-4 ZIP** (6 failed / 132 passed; build crashed on `mkdir D:\Hermes\gemini-downloads`). That crash is fixed on `main`. The second attempt ran commands in `C:\Users\suraj\Desktop\madhu` (not inside the repo folder) so npm found no `package.json`. On that PC: FFmpeg not on PATH, edge-tts / yt-dlp / Hermes CLI possibly absent; Playwright Chromium v1255 is now installed.

### Phase 1 (done, tested)
- Migration 28: `publishing_controls` gets `approval_mode` (`DIRECT` default | `REQUIRED`), `auto_publish_daily` (1), `auto_publish_since`, `timezone` (`Asia/Kolkata`), `daily_slots_json` (`["10:00","18:00"]`). New `notifications` table (kind, severity INFO/WARNING/ERROR, title, body, entity, `dedupe_key` UNIQUE, read_at, `delivered_telegram_at` for Phase 4).
- `src/lib/services/publishing-policy.ts` (get/isDirect/update, validated, audit `PUBLISHING_POLICY_UPDATED`).
- `src/lib/services/notification.ts` (notify with dedupe, list, unreadCount, markRead).
- `src/lib/services/slot-picker.ts` (`pickNextSlot` in a time zone, skips taken slots).
- `src/lib/services/post.ts`: clients may only set DRAFT/SCHEDULED/ARCHIVED (else `PostStatusError` → HTTP 409). DIRECT mode schedules directly (audit `DIRECT_SCHEDULE`); REQUIRED mode sends to PENDING_APPROVAL.
- `approval.ts`: submit/reject cancel jobs; approve reschedules jobs to the post's current time. `job.ts` requeues a cancelled job with the same idempotency key.
- `src/worker/lease-manager.ts`: never claims jobs whose post is DRAFT / PENDING_APPROVAL / REJECTED / ARCHIVED; creates a `PUBLISH_FAILED` alert only after the final failure.
- `src/lib/services/daily-auto-publisher.ts`: each scheduler tick schedules finished daily/Topic Mode items (created after auto-publish was enabled) to platforms by format (IMAGE_POST/CAROUSEL → IG, FB, LinkedIn; REEL → all 4; STORY → not auto-published), after a media check; sets `aiGenerated: true` in variant metadata; leaves an alert.
- APIs: `GET/PATCH /api/publishing/policy`, `GET/POST /api/notifications` (local-only).
- UI: `PublishingRulesCard` (Settings), `AlertsPanel` (Overview).
- Docs: README "Publishing rules"; `docs/APPROVAL_WORKFLOW.md` Phase 1 section.

### Test status (Linux container, latest)
- `npm test`: **174 passed, 4 skipped** (skips need PC-only files / TTS). Needs Playwright Chromium installed; without it 3 graphic-render tests fail.
- `npm run typecheck`: passes. `next build` (Turbopack): passes, 0 warnings. Webpack build also passed earlier.
- Phase 1 verified end to end in the running app in mock mode.
- **Not run anywhere yet:** `npm run test:video-render` (slow, needs internet/Instagram), `setup.ps1`, any **live** publishing, any test on the owner's Windows PC with `main`.

## 6. Next steps (in order)

1. **Finish Phase 0:** get the owner's `npm test` + `npm run build` output from the PC on `main`; fix Windows-only failures; mark the tracker task done.
2. **Phase 2: Facebook + Instagram live.** Tasks:
   - Write a simple step-by-step guide for creating a Meta app (Development mode, owner as admin; no App Review needed for own accounts). Ask whether IG Business is linked to the FB Page.
   - Free public HTTPS tunnel (e.g. Cloudflare Tunnel) so Instagram can fetch media. **It must expose only `/api/media/serve`**; all other APIs must stay local-only.
   - Connect accounts via OAuth; verify token storage/refresh.
   - Live tests (ask before each): IG image, carousel, Reel; FB text, image, video.
   - Set IG `is_ai_generated` on AI media; check whether the FB Pages API has an AI label, else add a caption disclosure.
3. **Phase 3:** register the YouTube provider in live mode; Google Cloud project + OAuth + free compliance audit (unaudited uploads are locked private); `containsSyntheticMedia`; apply for LinkedIn Community Management API (Development tier, 500 calls/day); build a LinkedIn provider; live tests.
4. **Phase 4:** Hermes tool-calling for app actions (create/schedule/list/stats), server-side rules on every action, chat history in SQLite, Tazorixx brand profile in every chat, multi-step instructions, Telegram bot (free Bot API, long polling, restricted to the owner's account) with a Cancel button before publish time, send `notifications` to Telegram, AI Assistant in the sidebar.
5. **Phase 5:** captions/hashtags per platform, weekly/monthly calendars, adapt one idea per platform, connect research agents/Topic Mode, track which media is AI-generated.
6. **Phase 6:** IG/FB insights, YouTube Analytics, LinkedIn stats, snapshot job (table exists, nothing writes it), UTM links to tazorixx.in, enquiry counting (site traffic + Telegram command for DM/email enquiries), weekly Telegram report with suggestions, auto-adjust plan.
7. **Phase 7:** auto-start app + Hermes on Windows login, scheduled DB/media backups, health alerts on Telegram, final docs. Done = one week unattended with no missed posts.

## 7. Working conventions

- After each phase: run `npm run typecheck`, `npm test`, `npx next build`; update `docs/project-tracker.html` (edit only the `const PROJECT = {...}` block: phase task states `done`/`doing`/`todo`, `log`, `next`, `banner`, `decisions`, `open`); commit and push to `main`.
- Commit messages: `feat(phase-N): ...`, `fix(phase-N): ...`, `chore(phase-N): ...`, `docs(tracker): ...`.
- Never commit `.env.local` or anything with keys/tokens. Never print secrets.
- Keep `PUBLISHING_MODE=mock` until the owner approves a live test.
- Give the owner PowerShell commands one per code block, and remind them to run them **inside the project folder**.
- Remote Control from a cloud session to the owner's PC did not work (the PC lists folders but does not offer them to cloud sessions; the Claude app may need updating). Running Claude Code **directly on the PC** in the project folder is the reliable way to run Windows tests.
