# Tazorixx Social Media Control Center

A local-first dashboard and chatbot for creating, scheduling and publishing Tazorixx content to **Instagram, Facebook, YouTube and LinkedIn**. It runs on one Windows PC.

**Project status and roadmap:** open [`docs/project-tracker.html`](docs/project-tracker.html) in a browser.

---

## Requirements

| | |
|---|---|
| OS | Windows 10/11 (also runs on Linux/macOS for development) |
| Node.js | **22.5 or newer** (the app uses Node's built-in SQLite) |
| FFmpeg | On `PATH`, for video rendering and checks (`winget install Gyan.FFmpeg`, then open a new terminal) |
| Chromium for Playwright | `npx playwright install chromium` once after `npm install`. Graphic rendering and browser automation need it. |
| Hermes Agent | The Hermes Gateway running at `http://127.0.0.1:8642`, for the AI chatbot |
| Optional | Python research lab (`yt-dlp`, video analysis), `edge-tts` for voice-overs, Tesseract OCR |

## First-time setup (Windows)

```powershell
git clone -b main https://github.com/tazorixx/social-control-center.git
cd social-control-center
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

`setup.ps1` checks Node.js and creates `.env.local` from `.env.example` the first time it runs. It then copies the Hermes API key from `%LOCALAPPDATA%\hermes\.env` without printing it. Running it again only updates the `HERMES_*` lines and keeps everything else in `.env.local`.

**Never commit `.env.local`.** It is gitignored.

## Run

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1     # installs dependencies if needed, then npm run dev
```

Or run it yourself:

| Command | What it does |
|---|---|
| `npm run dev` | Development server at http://127.0.0.1:3000 |
| `npm run build` then `npm run start` | Production build and server. If `npm run build` crashes on Windows, use `npx next build --webpack`. |
| `npm run worker` | Optional separate publishing worker. Without it, the app runs its own worker. |
| `npm test` | Unit and integration tests |
| `npm run test:video-render` | Slow real video render tests. Needs FFmpeg, Chromium and internet. |
| `npm run test:e2e` | Playwright browser tests |
| `npm run typecheck` | TypeScript check |
| `npm run db:backup` / `npm run db:restore` | Back up or restore the SQLite database |

When the app starts, `src/instrumentation.ts` sets up the database (`data/social_control.db`, migrations run automatically). It also starts the daily content scheduler and the publishing worker.

## Configuration (`.env.local`)

All settings are listed in [`.env.example`](.env.example). The most important ones:

| Variable | Purpose |
|---|---|
| `PUBLISHING_MODE` | `mock` (default, never posts) or `live` |
| `APP_ENCRYPTION_KEY` | 64 hex characters, used to encrypt OAuth tokens |
| `MEDIA_SIGNING_SECRET` | Signs temporary media URLs |
| `PUBLIC_BASE_URL` | Public HTTPS address of this PC, which Instagram needs to fetch media |
| `INSTAGRAM_*`, `FACEBOOK_*`, `YOUTUBE_*`, `LINKEDIN_*` | OAuth app credentials for each platform |
| `HERMES_API_BASE_URL`, `HERMES_API_KEY` | Hermes Gateway (filled in by `setup.ps1`) |

### Machine paths

Browser profiles, Gemini downloads and the research lab live outside the project folder. All their paths are set in [`src/lib/config/paths.ts`](src/lib/config/paths.ts):

- If the folder `D:\Hermes` exists on Windows, the original layout there is used, e.g. `D:\Hermes\gemini-creative-profile` and `D:\Hermes\gemini-downloads`.
- Otherwise (a PC without `D:\Hermes`, Linux, macOS) everything goes to `.\data\hermes\...` inside the project folder.
- Set `HERMES_ROOT` to move everything at once, or override single folders (`GEMINI_DOWNLOAD_DIR`, `CHROMIUM_EXECUTABLE`, …). See `.env.example`.

## Publishing rules

Set under **Settings → Publishing Rules** (stored in the database, changes are audit-logged):

| Rule | Default | Effect |
|---|---|---|
| Direct scheduling | ON | Posts you schedule go straight to the queue. When OFF, they wait in *Pending Approval*. |
| Auto-publish daily content | ON | Finished daily / Topic Mode content is scheduled automatically to every platform its format allows. Missing or wrong media blocks it. |
| Daily posting times | 10:00, 18:00 (Asia/Kolkata) | Used when no time is given. |

Failed posts retry automatically, up to 3 attempts. After the last failure an alert appears on the **Overview** page. Whatever the rules, the worker never publishes a post that is a draft, waiting for approval, rejected or archived.

## Project layout

```
src/app/            Next.js App Router pages and API routes (src/app/api/**)
src/components/     Dashboard views (Create Content, Media Library, Video Studio, …)
src/lib/db/         SQLite schema and migrations
src/lib/services/   Posts, approval, jobs, media, accounts
src/lib/publishing/ Publishing providers (Facebook, Instagram, YouTube, mock)
src/lib/oauth/      OAuth flows for the four platforms
src/lib/gemini/     Gemini / Google Flow browser automation and watermark processing
src/lib/studio/     Content studio, Topic Mode, brand assets
src/lib/video/      Local video rendering (FFmpeg) and QA
src/lib/growth/     Research agents
src/lib/config/     Machine-specific path settings
src/worker/         Publishing worker (lease, retry, heartbeat)
tests/              Vitest tests (tests/e2e = Playwright)
docs/               Design notes and the project tracker
```

## Tests that need the production PC

Some tests use real Gemini or Flow output files that only exist on the Tazorixx PC. **They show as skipped when the file is missing.** Point them at files with:

- `TEST_GEMINI_IMAGE`, `TEST_FLOW_VIDEO`, `TEST_OMNI_VIDEO`: real Gemini, Flow and Omni outputs
- `TEST_SAMPLE_MP4`: a sample clip for the video tests (otherwise one is generated with FFmpeg)

The voice-over test runs on Windows (SAPI5) or wherever `edge-tts` is installed.

## Security

- The dashboard binds to `127.0.0.1` only. Don't expose port 3000 or the Hermes port 8642 to the internet. Only media files are shared publicly, through `PUBLIC_BASE_URL`. Set `MEDIA_REQUIRE_SIGNED_EXTERNAL=true` to require signed links.
- OAuth tokens are stored encrypted (AES-256-GCM) in SQLite.
- `PUBLISHING_MODE=mock` is the default. Live publishing has to be switched on explicitly, and **Settings → Emergency Stop** halts it.
