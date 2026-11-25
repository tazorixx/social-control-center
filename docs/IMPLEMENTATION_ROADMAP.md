# Social Media Control Center — Implementation Roadmap

**Document Version**: 1.0.0  
**Status**: ACTIVE EXECUTION ROADMAP  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  

---

## 1. Milestone Overview & Execution Phases

```mermaid
flowchart LR
    M1["M1: App Foundation"] --> M2["M2: Persistent Content"]
    M2 --> M3["M3: Calendar & Approvals"]
    M3 --> M4["M4: Publishing Engine"]
    M4 --> M5["M5: 1st Platform Adapter"]
    M5 --> M6["M6: Extended Adapters"]
    M6 --> M7["M7: Analytics & AI"]
    M7 --> M8["M8: Release Readiness"]
```

---

## 2. Milestone Breakdown & Acceptance Criteria

### Milestone 1 — Application Foundation & Resilient Dashboard [COMPLETED & COMMITTED: `7d0d624`]
- **Objective**: Deliver a rock-solid, production-ready local application foundation that starts reliably, loads instantly, gracefully handles offline services, and presents real backend state.
- **Status**: **100% COMPLETED** (Embedded Node.js native SQLite in WAL mode, 7 relational tables, health telemetry, modular UI shell, Vitest test suite).

### Milestone 1A — Database Reliability & Recovery Closeout [COMPLETED & COMMITTED: `872a7c9`]
- **Objective**: Pin Node.js runtime (`>=22.5.0`), add real disk persistence and restart tests in temp directories, multi-process concurrency failure tests, online hot backup (`VACUUM INTO`), safe recovery script with WAL/SHM purge, and committed Playwright E2E test suite.
- **Status**: **100% COMPLETED** (`docs/MILESTONE_1A_RELIABILITY_REPORT.md`).

### Milestone 2 — Complete Content Management [COMPLETED & VERIFIED]
- **Objective**: Complete CRUD operations for social posts, multi-platform tabs (master caption vs platform overrides), media library with magic byte verification, safe binary serving, platform compliance validation rules, multi-stage approval workflow with mandatory rejection feedback, and full month/week/day publishing calendar with reschedule guards.
- **Status**: **100% COMPLETED & VERIFIED** (20-point acceptance test matrix passing; 37 Vitest tests passing; 16 Playwright E2E tests passing; `docs/MILESTONE_2_IMPLEMENTATION_REPORT.md`).

### Milestone 3 — Industrial Publishing Engine & Worker [COMPLETED & VERIFIED]
- **Objective**: Build an atomic, idempotent background job worker that leases, executes, and retries publishing tasks.
- **Key Deliverables**:
  1. `WorkerRunner` background daemon (`npm run worker`) with atomic SQLite `BEGIN IMMEDIATE` row leases.
  2. Monotonic fencing tokens (`lease_token`) preventing double execution from expired or stale leases.
  3. Mathematical exponential backoff with $\pm 20\%$ jitter for transient errors (HTTP 429, 503, timeouts).
  4. Immutable content snapshots (`payload`) and comprehensive attempt history logging with duration and headers.
  5. `MockPublishingProvider` supporting 8 deterministic simulation scenarios with outcome reconciliation.
  6. Dedicated "Publishing Queue" UI, live worker status pill badge, Attempt History and Reconcile modals.
- **Status**: **100% COMPLETED & VERIFIED** (79 Vitest unit/integration tests passing; 26 Playwright E2E browser tests passing; `docs/MILESTONE_3_IMPLEMENTATION_REPORT.md`).

### Milestone 4 — Platform Adapters & OAuth Security [CODE & TESTS COMPLETE; LIVE ACCOUNT VERIFICATION PENDING CREDENTIALS]
- **Objective**: Connect social networks via OAuth 2.0 and execute end-to-end publishing through the verified engine.
- **Key Deliverables**:
  1. Explicit `PUBLISHING_MODE=mock|live` safety enforcement forbidding silent mock fallback in live mode.
  2. Versioned AES-256-GCM token encryption (`src/lib/security/encryption.ts`), single-use OAuth state/PKCE, and `AccountService`.
  3. HMAC-SHA256 signed HTTPS media delivery (`/api/media/serve/[filename]` with `HEAD` & `Range`).
  4. Instagram Login OAuth + `InstagramProvider` (Single Image, Video/Reel, Carousel).
  5. Facebook Page OAuth (`/me/accounts`) + `FacebookProvider` (Text, Photo, Video).
  6. Connected Accounts UI with verify/refresh, reconnect, disconnect, and zero token exposure.
- **Status**: **CODE & AUTOMATED TESTS COMPLETE** (104 Vitest tests passing, Playwright E2E passing; live publishing verification requires Meta Developer App credentials & `PUBLIC_BASE_URL` HTTPS ingress; `docs/MILESTONE_4_IMPLEMENTATION_REPORT.md`).
- **Platform Priority**: **X (Twitter API v2)** or **LinkedIn Community Management API** based on available user credentials.
- **Key Deliverables**:
  1. OAuth callback route (`/api/auth/[platform]/callback`) with state token verification.
  2. AES-256-GCM token storage.
  3. Live platform adapter implementing `ISocialPlatformAdapter`.
  4. Live publishing verification test (or documented BLOCKED status if API credentials are pending approval).
- **Acceptance Criteria**:
  - Account card shows live connected handle, avatar, and token expiration.
  - Single click dispatches post to real social network with verified permalink returned.

### Milestone 6 — Additional Platform Adapters (Meta & YouTube)
- **Objective**: Expand the adapter library to Meta (Instagram & Facebook Pages) and YouTube.
- **Key Deliverables**:
  1. `MetaAdapter` supporting Instagram Business content publishing and Facebook Page feeds.
  2. `YouTubeAdapter` supporting video and Shorts resumable upload.
  3. Unified multi-network broadcast from a single master post.

### Milestone 7 — Analytics & Provider-Neutral AI Content Studio
- **Objective**: Ingest real performance metrics and provide non-intrusive AI copywriting assistance.
- **Key Deliverables**:
  1. Periodic metric poller saving historical reach, engagement, and impressions snapshots.
  2. UI engagement comparison charts.
  3. AI Content Studio integration supporting caption generation, hashtag recommendations, and thread repurposing.

### Milestone 8 — Production Hardening & Release Verification
- **Objective**: Complete end-to-end quality gates before final release.
- **Key Deliverables**:
  1. WCAG 2.2 AA accessibility audit (via `accessibility-engineering` skill).
  2. Core Web Vitals optimization (via `web-performance-optimization` skill).
  3. OWASP security review and secret scan (via `security-and-hardening` skill).
  4. Playwright E2E browser tests covering all core workflows.
