# Publishing Engine & Background Worker Audit

**Milestone**: Stage 3 — Milestone 3  
**Workspace**: `D:\Hermes\social-control-center`  
**Git Branch**: `stage-3-publishing-engine`  
**Base Commit**: `d1265ae` (`stage-3-product-build`)  
**Audit Date**: 2026-11-25  

---

## 1. Executive Summary

Milestone 1 and Milestone 2 established the core relational foundation in SQLite WAL mode: persistent posts, platform variants, media asset library with binary serving and deletion protection, multi-level approval workflows, and interactive calendar scheduling.

Milestone 3's mandate is to build an **autonomous, persistent, recoverable, and testable background publishing worker** that runs as an independent Node.js process (`npm run worker`), claims jobs atomically under SQLite concurrency, enforces lease fences, executes idempotent publishing through a deterministic `MockPublishingProvider`, handles transient vs permanent errors with exponential backoff and jitter, manages partial platform successes, and surfaces live queue telemetry to the Next.js UI.

This audit inspects the current implementation across database schemas, service layers, API boundaries, and test harnesses to identify what is reusable, what must be refactored, and what must be added.

---

## 2. Existing Schema Inspection

### 2.1 Table: `publishing_jobs`
Defined in Migration 1 and extended in Migration 2 (`src/lib/db/index.ts`):
```sql
CREATE TABLE IF NOT EXISTS publishing_jobs (
  id TEXT PRIMARY KEY,
  post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
  post_variant_id TEXT NOT NULL REFERENCES post_variants(id) ON DELETE CASCADE,
  platform TEXT,
  account_id TEXT REFERENCES social_accounts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED', 'PROCESSING', 'SUCCESS', 'RETRY', 'FAILED', 'CANCELLED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  run_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  attempts_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  locked_by TEXT,
  locked_at TEXT,
  lease_expires_at TEXT,
  next_retry_at TEXT,
  error_message TEXT,
  provider_response TEXT,
  external_post_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

#### Identified Limitations & Required Gaps:
1. **Status Lifecycle Mismatch**:
   - Current CHECK constraint: `CHECK(status IN ('QUEUED', 'PROCESSING', 'SUCCESS', 'RETRY', 'FAILED', 'CANCELLED'))`.
   - Milestone 3 requires the explicit enterprise lifecycle:
     - `QUEUED`
     - `PROCESSING`
     - `SUCCEEDED` (aligning with `SUCCESS`)
     - `RETRY_WAIT` (aligning with `RETRY`)
     - `NEEDS_ATTENTION` (authentication/permission failure or configuration block)
     - `PERMANENTLY_FAILED` (validation failures or exceeded retries)
     - `CANCELLED`
     - `OUTCOME_UNKNOWN` (network drop during in-flight provider response where status is ambiguous)
   - *Action*: Migration 4 will update the `publishing_jobs` CHECK constraint using SQLite's table recreation pattern to add these canonical statuses.
2. **Missing Fencing Token & Lease Columns**:
   - Concurrency requires fencing tokens (`lease_token` integer, incremented monotonically on each claim) so that an old worker process waking from a GC pause or network hang cannot overwrite a job reclaimed by another worker.
   - Missing explicit fields: `lease_token INTEGER DEFAULT 0`, `heartbeat_at TEXT`, `started_at TEXT`, `finished_at TEXT`, `last_error_code TEXT`.
3. **Missing Immutable Content Snapshot (`payload`)**:
   - When a job is queued, an edit to the post draft must not silently alter the in-flight publishing payload without an explicit reschedule.
   - *Action*: Add `payload TEXT NOT NULL DEFAULT '{}'` storing a complete JSON snapshot: `{ platform, caption, mediaUrls, mediaIds, metadata, version }`.

### 2.2 Table: `publishing_attempts`
Defined in Migration 1:
```sql
CREATE TABLE IF NOT EXISTS publishing_attempts (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES publishing_jobs(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('SUCCESS', 'RETRY', 'FATAL')),
  http_status INTEGER,
  response_payload TEXT,
  executed_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL
);
```
- *Action*: Add `error_code TEXT` and `error_message TEXT` columns for granular error diagnosis.

### 2.3 Missing Table: `worker_heartbeats`
The UI dashboard must distinguish:
- `STOPPED`: No worker active.
- `STARTING`: Worker booting.
- `HEALTHY`: Heartbeat active within last 30s.
- `STALE`: Heartbeat expired (> 30s ago).
- `ERROR`: Worker reported an unhandled exception before crash.
- *Action*: Create `worker_heartbeats` table in Migration 4:
  ```sql
  CREATE TABLE IF NOT EXISTS worker_heartbeats (
    worker_id TEXT PRIMARY KEY,
    hostname TEXT NOT NULL,
    pid INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('STARTING', 'HEALTHY', 'STALE', 'STOPPED', 'ERROR')),
    active_jobs_count INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    last_heartbeat_at TEXT NOT NULL,
    metadata TEXT NOT NULL DEFAULT '{}'
  );
  ```

---

## 3. Existing Service Layer Inspection

### 3.1 `src/lib/services/job.ts`
- **What is implemented**:
  - `createJobsForPost`: Creates queued jobs for post variants with deterministic idempotency keys (`job-${postId}-${platform}-${scheduledAt}`).
  - `rescheduleJobsForPost`: Cancels existing queued jobs and creates new ones with updated timestamps.
  - `cancelJobsForPost`: Cancels queued jobs.
  - `listJobs`: Queries jobs with basic status and platform filters.
- **What is missing**:
  - No atomic job leasing mechanism (`claimDueJob(workerId, leaseDurationSeconds)`).
  - No fencing token check (`updateJobStatusWithToken(jobId, token, ...)`).
  - No payload snapshot generation when creating jobs.
  - No manual retry action (`retryJob(jobId)` for `NEEDS_ATTENTION` or `PERMANENTLY_FAILED`).
  - No reconciliation action (`reconcileJob(jobId, outcome)` for `OUTCOME_UNKNOWN`).

### 3.2 `src/lib/services/post.ts`
- **What is implemented**:
  - Full CRUD with variant support, character limit overrides, duplication, and archiving.
  - Automatic job queueing when a post is created directly as `SCHEDULED`.
- **What is missing**:
  - Multi-variant partial success rollup: If post has 2 variants (X and LinkedIn), and X succeeds while LinkedIn fails, post status must reflect partial success (e.g., `PARTIALLY_PUBLISHED` or keep as `SCHEDULED`/`FAILED` with variant detail) rather than flipping the whole post to `PUBLISHED`.
  - Payload snapshot generation during variant creation.

### 3.3 `src/lib/services/approval.ts`
- **What is implemented**:
  - State machine: `DRAFT` ➔ `PENDING_APPROVAL` ➔ `APPROVED` / `REJECTED` ➔ `RESUBMIT`.
  - When approved, if `scheduled_at` is set, status moves to `SCHEDULED`.
- **Integration point**:
  - Ensure that approving a scheduled post generates content snapshots in the job payload.

---

## 4. Concurrency & Locking Architecture Inspection

### 4.1 Database Layer (`src/lib/db/index.ts`)
- Configured with `node:sqlite` in WAL mode (`journal_mode = WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`).
- Has `withTransaction` using `BEGIN IMMEDIATE`.
- **Critical Requirement (Phase 4)**:
  - *Never hold an open database write transaction while waiting for an external provider or network response.*
  - The claim must be an atomic transaction:
    1. `BEGIN IMMEDIATE`
    2. Select 1 due job where `status IN ('QUEUED', 'RETRY_WAIT') AND run_at <= datetime('now')` OR (`status = 'PROCESSING' AND lease_expires_at < datetime('now')`).
    3. Update job: `status = 'PROCESSING'`, `locked_by = workerId`, `lease_token = lease_token + 1`, `lease_expires_at = datetime('now', '+30 seconds')`, `started_at = datetime('now')`.
    4. `COMMIT`.
  - Step 3 releases the SQLite lock immediately. The worker then executes the network request outside any transaction!
  - Once the network request finishes, the worker starts a new atomic transaction to update the status, verifying that `lease_token` matches.

---

## 5. Architectural Gap Analysis Matrix

| Requirement | Existing State | Required Action for Milestone 3 |
| :--- | :--- | :--- |
| **Separate Worker Process** | None (`npm run worker` not implemented) | Implement `src/worker/index.ts`, `runner.ts`, `lease-manager.ts` |
| **Job Lifecycle States** | 6 basic statuses | Migration 4: Expand to 8 canonical statuses with state machine validator |
| **Fencing Tokens** | None | Add `lease_token INTEGER DEFAULT 0` and enforce token match on completion |
| **Worker Heartbeats** | None | Add `worker_heartbeats` table and background heartbeat ticker (every 5-10s) |
| **Lease Recovery** | None | Worker scans for expired leases (`lease_expires_at < now`) and reclaims them |
| **Content Snapshot** | No snapshot stored in job | Store JSON `{ platform, content, media, version }` in `publishing_jobs.payload` |
| **Mock Provider** | None | Implement `MockPublishingProvider` supporting 8 deterministic simulation scenarios |
| **Retry Policy** | None | Implement exponential backoff with jitter and error classification |
| **Partial Success** | Only binary post status | Update post status based on variant publishing outcomes |
| **Job Queue UI** | Basic post list & calendar | Add dedicated "Publishing Queue / Worker Activity" tab with live actions |
| **Worker Health UI** | None | Add Worker Health indicator badge (HEALTHY / STALE / STOPPED) |

---

## 6. Audit Conclusion
The existing SQLite database and service architecture are solid and performant. All Milestone 3 capabilities can be cleanly implemented by:
1. Adding Migration 4 in `src/lib/db/index.ts` to extend `publishing_jobs`, `publishing_attempts`, and create `worker_heartbeats`.
2. Creating a clean modular worker under `src/worker/` and provider engine under `src/lib/publishing/`.
3. Updating `JobService` and `PostService` to support snapshots and atomic leasing.
4. Adding API endpoints for worker health and queue management.
5. Updating the Next.js UI with a live Queue Management view.
