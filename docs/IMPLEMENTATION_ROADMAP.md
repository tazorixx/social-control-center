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

### Milestone 3 — Industrial Publishing Engine & Worker [NEXT IN EXECUTION]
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
