# Social Media Control Center — Testing Strategy & Quality Gates

**Document Version**: 1.0.0  
**Status**: APPROVED TESTING STANDARD  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  

---

## 1. Quality Philosophy & Completion Rules

In accordance with `verification-before-completion` and `test-driven-development`:

1. **Evidence Before Assertions**: A feature cannot be marked completed without executing verification commands and inspecting output.
2. **Real Data Persistence**: Tests must assert that records persist across transactions and database reconnections.
3. **Independent Assertions**: Tests must not merely mirror internal implementation variables. They must test API HTTP responses, database states, and DOM elements.
4. **Strict Status Classifications**:
   - `DONE`: Implementation complete, all unit and integration tests passing.
   - `PARTIAL`: Some functionality working, but acceptance criteria remain.
   - `BLOCKED`: A real external dependency or platform permission is missing.
   - `FAILED`: Tests demonstrate broken behavior or regression.
   - `NOT STARTED`: No implementation yet.
   - `MOCK ONLY`: Simulation behavior for CI; not a live external integration.

---

## 2. Testing Pyramid & Tooling

```mermaid
flowchart TD
    E2E["End-to-End Tests (Playwright)<br/>Browser UI, Mobile Viewport, Navigation, Visual Regression"]
    INT["Integration Tests (Vitest)<br/>API Route Handlers, SQLite Persistence, Adapter Handshakes"]
    UNIT["Unit Tests (Vitest)<br/>Character Counting, AES-256 Token Encryption, Idempotency Keys, State Transitions"]

    UNIT --> INT --> E2E
```

### 2.1 Tooling Configuration
- **Test Runner**: **Vitest** (`vitest`) for ultra-fast, native TypeScript unit and integration testing in Node.js.
- **E2E Automation**: **Playwright** (`@playwright/test` / Playwright MCP) for headless and interactive browser testing.
- **Type Checker**: TypeScript `tsc --noEmit`.
- **Linter**: Next.js / ESLint.
- **Review Specialist**: Antigravity custom subagent [`.agents/agents/code-reviewer.md`](file:///D:/Hermes/social-control-center/.agents/agents/code-reviewer.md) for independent pre-commit scan.

---

## 3. Active Test Matrix

| ID | Test Case | Target Component | Expected Result | Actual Result | Status | Test Command / Evidence |
| :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-01** | TypeScript Typecheck | Full Codebase | Zero type errors | 0 errors observed | **DONE** | `npm run typecheck` |
| **TC-02** | Next.js Production Build | App Router & Turbopack | Clean build, static/dynamic routes generated | Build succeeded (12 dynamic routes) | **DONE** | `npm run build` |
| **TC-03** | Health & Readiness Route | `GET /api/health` | Returns 200 with DB status & system metrics | 200 OK with live telemetry | **DONE** | `tests/api/health.test.ts` |
| **TC-04** | SQLite Schema Migration | `src/lib/db/index.ts` | Initializes tables & WAL mode cleanly | Migrations 1, 2, 3 applied in WAL mode | **DONE** | `tests/db/database.test.ts` |
| **TC-05** | Post Creation & Persistence | `PostService` & SQLite | Post & variants persist; readable across sessions | Disk persistence & reload verified | **DONE** | `tests/api/posts.test.ts`, `tests/db/disk-persistence.test.ts` |
| **TC-06** | Platform Character Validation | `validatePostForPlatform` | Enforces limits for X (280), LinkedIn (3000), IG, YT | Validation matrix passing | **DONE** | `tests/services/validation.test.ts` |
| **TC-07** | Media Storage & Upload | `MediaService`, `LocalStorageAdapter` | Validates magic bytes, saves to disk, tracks usage | 5 unit + 1 API + E2E passing | **DONE** | `tests/services/media.test.ts`, `tests/api/media.test.ts` |
| **TC-08** | Approval Workflow | `ApprovalService` | Multi-state machine, mandatory feedback, audit trail | 4 unit + 1 API + E2E passing | **DONE** | `tests/services/approval.test.ts`, `tests/api/approval.test.ts` |
| **TC-09** | Publishing Job Queueing | `JobService` | Idempotent jobs queued, rescheduled, cancelled | 2 unit tests passing | **DONE** | `tests/services/job.test.ts` |
| **TC-10** | Database Hot Backup & Restore | `backupDatabase`, `restoreDatabase` | `VACUUM INTO` backup and safe WAL purge restore | Hot backup & recovery verified | **DONE** | `tests/db/backup-restore.test.ts` |
| **TC-11** | Full E2E Browser Flows | Dashboard, Studio, Calendar, Media, Approval | 16 browser tests passing on Chromium & Safari | 16 / 16 passed | **DONE** | `tests/e2e/control-center.spec.ts` |
| **TC-12** | Database Migration 4 | `src/lib/db/index.ts` | Upgrades jobs table, adds fencing tokens & heartbeats | 8 statuses, tokens, heartbeats verified | **DONE** | `tests/db/database.test.ts` |
| **TC-13** | Mock Publishing Provider | `MockPublishingProvider` | 8 deterministic scenarios and outcome reconciliation | 9 tests passing | **DONE** | `tests/publishing/mock-provider.test.ts` |
| **TC-14** | Exponential Backoff & Retry | `RetryPolicy` | Exponential backoff, jitter, fatal classification | 7 tests passing | **DONE** | `tests/worker/retry-policy.test.ts` |
| **TC-15** | Atomic Leasing & Fencing Tokens | `LeaseManager` | `BEGIN IMMEDIATE` claim, monotonic token increment | 6 tests passing | **DONE** | `tests/worker/lease-manager.test.ts` |
| **TC-16** | Multi-Worker Concurrency | `WorkerRunner`, `LeaseManager` | Multi-worker claims, stale token rejection, race tests | 4 tests passing | **DONE** | `tests/worker/concurrency.test.ts` |
| **TC-17** | Data Integrity & State Rollup | Rollup & Persistence | `PARTIALLY_PUBLISHED` rollup, crash recovery | 4 tests passing | **DONE** | `tests/worker/integrity.test.ts` |
| **TC-18** | Publishing Queue E2E Suite | Queue UI, Modals, Worker Badge | Full browser interaction on Chromium & Mobile Safari | 10 / 10 passed (26 total E2E) | **DONE** | `tests/e2e/publishing-queue.spec.ts` |

---

## 4. Pre-Commit Quality Gate Workflow

Before staging or committing any code changes:
```bash
# 1. Typecheck
npm run typecheck

# 2. Automated Unit & Integration Tests (Vitest)
npm test

# 3. Production Build Validation (Turbopack)
npm run build

# 4. End-to-End Browser Tests (Playwright)
npx playwright test
```
Any failure in steps 1–4 immediately blocks publication.

