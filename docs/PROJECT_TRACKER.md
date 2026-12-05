# Tazorixx Social Media Control Center — Project Tracker

> **This is the single source of truth for project status.**
> It is updated at the end of every phase. A new session should read this file first and resume from **Next Recommended Task**.

| | |
|---|---|
| **Last updated** | 2026-12-05 |
| **Working branch** | `main` (created from `stage-4-video-automation` @ `2dd7de7`) |
| **Runs on** | One Windows PC, local only (`127.0.0.1:3000`) |
| **Roadmap status** | 🟡 **DRAFT: awaiting owner approval.** No phase work has started. |
| **Current phase** | Phase 0 (not started, waiting for approval) |

Status legend: ✅ Done & verified · 🟢 Works, needs live test · 🟡 Partial · 🔵 UI only / not wired · ⚪ Not started · 🔴 Blocked (external) · ⚠️ Risk/decision needed

---

## 1. Phase Progress

| # | Phase | Status | Depends on | Complexity | Completed on |
|---|---|---|---|---|---|
| 0 | Baseline, portability & docs cleanup | ⚪ Not started | — | Small | — |
| 1 | Publishing correctness & approval safety | ⚪ Not started | 0 | Medium | — |
| 2 | Live connections: Facebook + Instagram | ⚪ Not started | 1 | Medium | — |
| 3 | Live connections: YouTube + LinkedIn | ⚪ Not started | 1 (parallel with 2) | Medium | — |
| 4 | Chatbot that can act (tools, memory, brand) | ⚪ Not started | 1 | Large | — |
| 5 | AI content planning via chat (captions, hashtags, calendar) | ⚪ Not started | 4 | Medium | — |
| 6 | Real analytics & reports | ⚪ Not started | 2, 3 | Medium | — |
| 7 | Engagement: comments (and DMs if approved) | ⚪ Not started | 2, 3, 4 | Medium–Large | — |
| 8 | Reliability & daily operations on the Windows PC | ⚪ Not started | all | Small–Medium | — |

Sequence: `0 → 1 → (2 ∥ 3 ∥ 4) → 5 → 6 → 7 → 8`

---

## 2. Audit Summary (2026-12-05, commit `2dd7de7`)

Verified by reading code and running checks in a Linux container, **not** on the Windows PC and **not** against live platform APIs.

**Checks run:**
- `tsc --noEmit`: ✅ passes
- `next build --webpack`: ✅ passes
- `vitest` (default suite): 146 / 151 pass. All 5 failures are environment-specific: hardcoded `D:\Hermes\…` fixture paths, a PC-specific Playwright browser build, and Windows TTS. No logic failures were found, but they must be re-run on the Windows PC.

### Feature status

| Module | Status | Evidence / notes |
|---|---|---|
| SQLite DB, 27 migrations, backups | ✅ | `src/lib/db/index.ts`, tests pass |
| Embedded worker + scheduler on boot | ✅ | `src/instrumentation.ts` → `src/lib/worker/embedded.ts` |
| Publishing queue (lease, retry, cancel, reconcile) | ✅ (mock) | `src/worker/*`, tests pass. Has only ever run with the **mock** provider. |
| Approval gate | 🟡 ⚠️ | See Known Issues 1–2: it can be bypassed. |
| Facebook Page publishing | 🟢 | `providers/facebook-provider.ts`, OAuth done, never run live |
| Instagram publishing | 🟢 | `providers/instagram-provider.ts`. Needs a **public HTTPS media URL** (`PUBLIC_BASE_URL`) and currently has none. |
| YouTube publishing | 🟡 | Provider + OAuth exist, but the provider is **not registered** in live mode (`src/worker/index.ts`, `embedded.ts`) |
| LinkedIn publishing | ⚪ | OAuth only (`w_member_social` = personal profile). **No publishing provider.** |
| AI chatbot ("Hermes Assistant") | 🟡 | `/api/hermes/chat` is a plain pass-through to the external Hermes Agent at `127.0.0.1:8642`. It **cannot act on the app**: no tools, no saved conversation history, no brand context. It isn't in the sidebar either. |
| Create Content studio (3 modes, brand logo) | 🟢 | Works locally. Generation depends on the browser automation below. |
| Content generation (images/video) | 🟢 ⚠️ | Automates consumer **Gemini / Google Flow / ChatGPT web sessions** through Playwright. Free, but fragile and against those sites' terms. |
| Gemini watermark auto-removal | 🟢 ⚠️ | Works, but it is a policy decision (see Decisions). |
| Growth research agents (6) | 🟢 | Public sources + optional Hermes. Instagram research uses an automated logged-in browser ⚠️ |
| Topic Mode / Mission 60 daily pipeline | 🟢 | The Omni 30s live run is still pending (needs Flow credits). |
| Media Library | ✅ | Tests pass |
| Calendar | 🟢 | UI + PATCH reschedule |
| Analytics | 🔵 | It reads `analytics_snapshots`, but **nothing in the code writes to that table**, and no platform insights are fetched. It only shows internal post counts. |
| Comments / DMs | ⚪ | Not implemented |
| Dashboard login / auth | ⚪ | None. It relies on binding to `127.0.0.1`. That's acceptable for a single PC. |
| Portability | 🟡 | Hardcoded `D:\Hermes\…` and `C:\Users\ASUS\…` paths in 7+ files |
| README | 🔵 | Outdated: it still describes the first MVP ("placeholders only", Postiz) |

---

## 3. Known Issues

| # | Issue | Severity | Fix in phase |
|---|---|---|---|
| 1 | `PostService.createPost` sets any post with a `scheduledAt` straight to `SCHEDULED` and queues jobs **without approval** (`src/lib/services/post.ts:132`). | High | 1 |
| 2 | `PATCH /api/posts/[id]` accepts any `status` from the request body, so a client can set `SCHEDULED` and skip approval. | High | 1 |
| 3 | Approving an AI-generated post (created without a schedule) then scheduling it later needs end-to-end verification that publishing jobs are actually created. `approvePost` only re-activates *cancelled* jobs. | High | 1 |
| 4 | The YouTube provider is not registered in live mode. | Medium | 3 |
| 5 | Nothing writes to `analytics_snapshots`, so the Analytics page has no platform data. | Medium | 6 |
| 6 | Hardcoded Windows user and drive paths. Running tests on another machine creates junk folders like `D:\Hermes\…` in the repo root. | Low | 0 |
| 7 | The README is out of date. | Low | 0 |

---

## 4. External Dependencies & API Status

| Platform / Service | What we need | Approval needed? | Cost | Status |
|---|---|---|---|---|
| Meta app (FB + IG) | Your own Tazorixx Page + IG Business account. App stays in **Development mode** with you as admin. | No App Review while only your own accounts are used | ₹0 | ⚪ App not created / not verified |
| Instagram media URL | A public HTTPS URL to the PC for images and videos (e.g. a free Cloudflare Tunnel) | No | ₹0 | ⚪ |
| YouTube Data API | Google Cloud project + OAuth consent | **Yes:** uploads from an unaudited project are **locked to Private**. The API compliance audit is free but takes time. In "Testing" mode, refresh tokens expire every 7 days. | ₹0 (10k units/day ≈ 6 uploads) | ⚪ |
| LinkedIn | Personal profile posting: self-serve. **Company Page** posting/analytics: Community Management API | Company Page: **yes**, and LinkedIn may reject small apps | ₹0 | ⚪ Decision needed |
| LLM for chatbot | Currently through the Hermes Agent gateway (README says Gemini Flash). Need to confirm which key and tier. | — | Free tier possible | ⚠️ To confirm |
| Image/video generation | Consumer Gemini / Flow / ChatGPT accounts through browser automation | — | Subscription credits | ⚠️ Risk |

---

## 5. Decisions Log

| Date | Decision | By |
|---|---|---|
| 2026-12-05 | App runs on one Windows PC only | Owner |
| 2026-12-05 | Work continues on `main` (created from `stage-4-video-automation`) | Owner |
| 2026-12-05 | X/Twitter out of scope | Owner |

### Open decisions (needed before or during the relevant phase)
1. **LinkedIn:** post to your personal profile (easy) or the Tazorixx Company Page (needs LinkedIn approval)? → Phase 3
2. **Chatbot LLM:** keep Hermes Agent as the brain, or call an LLM API directly from the app? → Phase 4
3. **Chat channel:** dashboard only, or also Telegram/WhatsApp on your phone? → Phase 4
4. **Auto-publish:** should anything ever publish without your click, e.g. pre-approved recurring posts? → Phase 1
5. **Browser automation & watermark removal:** keep as is, keep with AI labels, or replace? → Phase 5
6. **DMs:** in scope or comments only? → Phase 7

---

## 6. Phase Log

_Each completed phase adds an entry: what changed, files, tests run + results, what remains._

(none yet)

---

## 7. Next Recommended Task

1. Owner reviews the roadmap (Section 1) and answers the open decisions.
2. After approval: **Phase 0**: replace hardcoded paths with env config, refresh the README, and make the test suite pass on the Windows PC.
