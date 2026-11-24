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

### Milestone 1 — Application Foundation & Resilient Dashboard (CURRENT EXECUTION)
- **Objective**: Deliver a rock-solid, production-ready local application foundation that starts reliably, loads instantly, gracefully handles offline services, and presents real backend state.
- **Key Deliverables**:
  1. Embedded SQLite database initialization with WAL mode (`src/lib/db/index.ts`).
  2. Health & readiness API endpoint (`/api/health`).
  3. Decomposed, modular React 19 UI components replacing the monolithic placeholder code in `page.tsx`.
  4. Real system telemetry in Dashboard: database connectivity, local media directory size, scheduled jobs count, account status.
  5. Vitest unit & integration test runner installed and configured.
- **Acceptance Criteria**:
  - `npm run build` succeeds with zero errors.
  - `npm run typecheck` passes with zero errors.
  - `npm test` runs automated test suite and passes.
  - Application binds to `127.0.0.1:3000` and displays responsive dashboard across desktop (1440px) and mobile (375px).
  - Offline Hermes gateway does not crash or freeze the UI.

### Milestone 2 — Persistent Content Management & Media Library
- **Objective**: Implement complete CRUD operations for social posts, multi-platform variants, draft autosaving, and local media uploads.
- **Key Deliverables**:
  1. `PostService` & `MediaService` domain layers.
  2. REST API endpoints: `GET/POST /api/posts`, `GET/PUT/DELETE /api/posts/[id]`, `POST /api/media`.
  3. Interactive `PostComposer` component with live character counters, hashtag helpers, and platform switcher.
  4. Local media upload pipeline storing files in `data/uploads/` with metadata extraction (dimensions, mime, size, SHA-256).
- **Acceptance Criteria**:
  - Data survives full server reboot and process kill.
  - Integration tests verify draft creation, update, duplicate, and deletion.
  - Input validation blocks posts exceeding platform limits (e.g. > 280 chars for X without thread).

### Milestone 3 — Calendar Grid & Multi-Stage Approval Workflow
- **Objective**: Provide temporal visibility into content schedules and governance workflows.
- **Key Deliverables**:
  1. `PublishingCalendar` component featuring Monthly, Weekly, and Agenda views.
  2. Time zone aware scheduler modal with conflict detection (< 30 min buffer warnings).
  3. Approval state machine: `DRAFT` -> `PENDING_APPROVAL` -> `APPROVED` | `REJECTED`.
  4. Rejection feedback notes and immutable audit trail.
- **Acceptance Criteria**:
  - Drag-and-drop or modal date changes immediately persist in the database.
  - Reviewer approval grants scheduled execution status; rejection returns post to draft with attached feedback.

### Milestone 4 — Industrial Publishing Engine & Worker
- **Objective**: Build an atomic, idempotent background job worker that leases, executes, and retries publishing tasks.
- **Key Deliverables**:
  1. `PublishEngine` background runner with atomic SQLite row leases (`locked_by`, `locked_at`).
  2. Idempotency key generation (UUID v5) preventing duplicate external dispatches.
  3. Retry mechanism with exponential backoff and jitter for transient errors (HTTP 429, 503).
  4. Detailed audit trail logging every HTTP attempt, duration, and response payload.
  5. `TestSimulatedAdapter` verifying complete success, retry, and fatal paths in automated CI.
- **Acceptance Criteria**:
  - Simulated network failure triggers exact exponential backoff.
  - Simultaneous worker triggers cannot lease the same job twice (double-publish prevention).
  - 100% test coverage over worker state transitions.

### Milestone 5 — First Live Social Platform Integration
- **Objective**: Connect the first official social network via OAuth 2.0 PKCE and execute end-to-end publishing.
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
