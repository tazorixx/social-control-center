# Publishing Engine Architecture & Technical Design

**Document Version**: 1.0.0  
**Status**: APPROVED DESIGN SPEC  
**Workspace**: `D:\Hermes\social-control-center`  
**Git Branch**: `stage-3-publishing-engine`  
**Author**: Antigravity Engineering  

---

## 1. System Overview & Objectives

The **Publishing Engine** is an autonomous, reliable, and recoverable background processing system that executes scheduled social media releases. It decouples schedule formulation and user approvals from actual external delivery.

```
+-------------------------------------------------------------+
|                      Next.js Web App                        |
|  (Content Studio, Approval Workflow, Calendar, Queue UI)    |
+-------------------------------------------------------------+
                              |
                     Reads & Writes State
                              |
                              v
+-------------------------------------------------------------+
|                   SQLite Database (WAL Mode)                |
|  - posts                                                    |
|  - post_variants                                            |
|  - publishing_jobs (Atomic Leases, Fencing Tokens, Payload) |
|  - publishing_attempts (Audit History)                      |
|  - worker_heartbeats (Liveness & Telemetry)                 |
+-------------------------------------------------------------+
                              ^
                     Claims Due Jobs & Writes Results
                              |
+-------------------------------------------------------------+
|             Background Worker Process (Node.js)             |
|  npm run worker (CLI: src/worker/index.ts)                  |
|                                                             |
|  +--------------------+     +----------------------------+  |
|  |   Worker Runner    |<--->|     Lease Manager          |  |
|  | (Heartbeat, Loop)  |     | (Atomic Claim, Fencing)    |  |
|  +--------------------+     +----------------------------+  |
|            |                                                |
|            v                                                |
|  +--------------------+     +----------------------------+  |
|  |    Queue Service   |<--->|     Retry Policy           |  |
|  |  (Job Lifecycle)   |     | (Exp. Backoff with Jitter) |  |
|  +--------------------+     +----------------------------+  |
|            |                                                |
|            v                                                |
|  +-------------------------------------------------------+  |
|  |                Provider Registry                      |  |
|  |  - MockPublishingProvider (Deterministic Simulations) |  |
|  |  - [Future] XProvider, LinkedInProvider, etc.        |  |
|  +-------------------------------------------------------+  |
+-------------------------------------------------------------+
```

---

## 2. Process Architecture & CLI

### 2.1 Independent Process Decoupling
- The worker executes as a standalone Node.js process using `tsx src/worker/index.ts`.
- It is launched independently of the Next.js web application via:
  ```bash
  npm run worker
  ```
- The worker process shares the exact same database path (`data/social_control.db` or `process.env.DATABASE_PATH`).
- In automated Vitest and Playwright tests, workers instantiate isolated temporary file or in-memory databases (`:memory:` or temporary directory paths), ensuring zero pollution of production or development data.

### 2.2 Worker Lifecycle & Signals
- **Startup**:
  1. Generates unique worker identity: `worker-${hostname}-${pid}-${randomUUID().slice(0, 8)}`.
  2. Registers process in `worker_heartbeats` table (`status = 'STARTING'`).
  3. Validates database connectivity and applies pending migrations.
  4. Starts heartbeat interval timer (ticks every 5 seconds, updating `last_heartbeat_at` and `status = 'HEALTHY'`).
  5. Enters main polling loop (`pollIntervalMs = 2000`).
- **Shutdown (Graceful Handshake)**:
  - Traps `SIGINT` (Ctrl+C) and `SIGTERM`.
  - Sets internal shutdown flag `isShuttingDown = true`.
  - If a job is actively processing, awaits in-flight execution (up to `shutdownTimeoutMs = 15000`).
  - Updates `worker_heartbeats` record to `status = 'STOPPED'`.
  - Clears heartbeat timer, closes database connection, and exits with code 0.

---

## 3. Job State Machine & Transitions

Jobs progress through an explicit, formal state machine designed to handle network unpredictability and enforce idempotency.

```
                 +-------------------+
                 |      QUEUED       |
                 +-------------------+
                   |               \
        (Atomic    |                \ (User Cancels)
         Claim)    |                 v
                   v             +-----------+
            +------------+       | CANCELLED |
            | PROCESSING |       +-----------+
            +------------+
             /   |     \  \
            /    |      \  \
  (Success)/     |       \  \ (Ambiguous
          /      |        \  \ Network Drop)
         v       |         \  v
   +-----------+ |          \ +-----------------+
   | SUCCEEDED | |           \| OUTCOME_UNKNOWN |
   +-----------+ |            +-----------------+
                 |                    |
                 | (Transient         | (Manual
                 |  Error)            |  Reconcile)
                 v                    v
          +------------+       +------------+
          | RETRY_WAIT |       | PROCESSING |
          +------------+       +------------+
                 |
     (Backoff    |
      Expires)   v
          +------------+
          | PROCESSING |
          +------------+
                 |
                 +-----> (Auth / Perm Error) ------> +-----------------+
                 |                                   | NEEDS_ATTENTION |
                 |                                   +-----------------+
                 |                                            | (User Updates Account
                 |                                            v  and Retries)
                 |                                      +------------+
                 |                                      | PROCESSING |
                 |                                      +------------+
                 |
                 +-----> (Fatal / Max Retries) ----> +--------------------+
                                                     | PERMANENTLY_FAILED |
                                                     +--------------------+
```

### 3.1 Valid State Transitions Matrix

| From Status | To Status | Trigger / Condition | Required Fields |
| :--- | :--- | :--- | :--- |
| `QUEUED` | `PROCESSING` | Worker lease claim (`run_at <= now`) | `lease_owner`, `lease_token + 1`, `lease_expires_at` |
| `QUEUED` | `CANCELLED` | User cancels scheduled post | `updated_at` |
| `PROCESSING` | `SUCCEEDED` | Provider returns successful post ID | `external_post_id`, `provider_response`, `finished_at` |
| `PROCESSING` | `RETRY_WAIT` | Transient error & `attempts_count < max_attempts` | `next_retry_at`, `last_error_code`, `last_error_message` |
| `RETRY_WAIT` | `PROCESSING` | Backoff expired (`next_retry_at <= now`) | Updated lease and token |
| `RETRY_WAIT` | `CANCELLED` | User cancels scheduled post while awaiting retry | `updated_at` |
| `PROCESSING` | `NEEDS_ATTENTION` | Provider returns auth/permission/quota failure | `last_error_code`, `last_error_message` |
| `NEEDS_ATTENTION` | `QUEUED` | User re-authenticates account and triggers manual retry | Reset lease, `run_at = now` |
| `PROCESSING` | `PERMANENTLY_FAILED`| Content validation failure OR retries exhausted | `finished_at`, `last_error_code`, `last_error_message` |
| `PROCESSING` | `OUTCOME_UNKNOWN` | Network connection severed during HTTP read | `last_error_code = 'TIMEOUT_UNKNOWN_STATE'` |
| `OUTCOME_UNKNOWN` | `SUCCEEDED` | Operator/Reconciler verifies post exists on platform | `external_post_id`, `provider_response` |
| `OUTCOME_UNKNOWN` | `QUEUED` | Operator verifies post was NOT published; re-enqueues | Reset lease, `run_at = now` |

Any transition not explicitly listed above is rejected as invalid with an `InvalidJobStateTransitionError`.

---

## 4. Atomic Leasing & Fencing Tokens

### 4.1 SQLite Concurrency & The Write Lock Constraint
SQLite allows multiple concurrent readers but only **one writer at a time**.
Holding a write transaction open while waiting for an external HTTP request would block the entire web application.

**The Golden Concurrency Rule**:
> **Never hold an open database write transaction while awaiting an external provider response.**

### 4.2 Two-Phase Claim and Complete Flow
1. **Phase 1: Atomic Claim Transaction (`BEGIN IMMEDIATE`)**:
   ```sql
   BEGIN IMMEDIATE;
   
   -- Find the first due job or expired lease
   SELECT * FROM publishing_jobs
   WHERE (
     (status IN ('QUEUED') AND run_at <= datetime('now'))
     OR
     (status = 'RETRY_WAIT' AND next_retry_at <= datetime('now'))
     OR
     (status = 'PROCESSING' AND lease_expires_at < datetime('now'))
   )
   ORDER BY run_at ASC
   LIMIT 1;
   
   -- Immediately update state and release the write lock
   UPDATE publishing_jobs
   SET status = 'PROCESSING',
       lease_owner = ?,
       lease_token = lease_token + 1,
       lease_expires_at = datetime('now', '+30 seconds'),
       started_at = datetime('now'),
       attempts_count = attempts_count + 1,
       updated_at = datetime('now')
   WHERE id = ? AND (lease_token = ? OR status IN ('QUEUED', 'RETRY_WAIT'));
   
   COMMIT;
   ```
2. **Phase 2: Network / Provider Execution (OUTSIDE Transaction)**:
   - Worker has in-memory copy of `jobId` and `leaseToken`.
   - Worker starts a background lease heartbeat ticker that updates `lease_expires_at = datetime('now', '+30 seconds')` every 10 seconds as long as processing continues.
   - Provider publishes content.
3. **Phase 3: Atomic Completion Transaction (`BEGIN IMMEDIATE`)**:
   ```sql
   BEGIN IMMEDIATE;
   
   -- Verify fencing token: if lease_token changed, another worker reclaimed this expired job!
   SELECT lease_token FROM publishing_jobs WHERE id = ?;
   -- If currentToken !== claimedToken, ABORT! Stale worker cannot commit results!
   
   UPDATE publishing_jobs
   SET status = ?,
       external_post_id = ?,
       provider_response = ?,
       finished_at = datetime('now'),
       updated_at = datetime('now')
   WHERE id = ? AND lease_token = ?;
   
   INSERT INTO publishing_attempts (id, job_id, attempt_number, status, http_status, response_payload, executed_at, duration_ms)
   VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?);
   
   COMMIT;
   ```

---

## 5. Publishing Provider Interface & Mock Implementation

### 5.1 Provider Interface (`src/lib/publishing/provider.ts`)
```typescript
export interface PublishingRequest {
  jobId: string;
  postId: string;
  variantId: string;
  platform: SocialPlatform;
  accountId: string | null;
  content: string;
  media: Array<{ id: string; filePath: string; mimeType: string }>;
  idempotencyKey: string;
}

export interface PublishingResponse {
  success: boolean;
  externalPostId?: string;
  externalUrl?: string;
  httpStatus: number;
  rawResponse: Record<string, any>;
  durationMs: number;
  errorCode?: string;
  errorMessage?: string;
  isRetryable: boolean;
  requiresAttention?: boolean;
  outcomeUnknown?: boolean;
}

export interface IPublishingProvider {
  readonly platform: SocialPlatform;
  publish(request: PublishingRequest): Promise<PublishingResponse>;
  reconcile?(idempotencyKey: string): Promise<PublishingResponse>;
}
```

### 5.2 Deterministic Mock Publishing Provider (`MockPublishingProvider`)
The mock provider allows thorough unit, integration, and E2E testing of all failure modes without touching external APIs:
- `SUCCESS`: Returns `mock-ext-${randomUUID()}` and 200 OK.
- `TRANSIENT_NETWORK_ERROR`: Simulates 503 Service Unavailable / socket timeout; retryable.
- `RATE_LIMITED`: Simulates 429 Too Many Requests with `Retry-After: 60`.
- `AUTH_FAILURE`: Simulates 401 Unauthorized / Token Expired; marks job `NEEDS_ATTENTION`.
- `INVALID_CONTENT`: Simulates 400 Bad Request; non-retryable; marks job `PERMANENTLY_FAILED`.
- `TIMEOUT`: Simulates delayed HTTP hang.
- `AMBIGUOUS_OUTCOME`: Severed connection after provider started execution; marks job `OUTCOME_UNKNOWN`.
- `CONTROLLED_DELAY`: Injects configurable millisecond latency for concurrency and lease expiration testing.

---

## 6. Retry Policy with Exponential Backoff and Jitter

### 6.1 Mathematical Formulation
For attempt $n \in [1, \text{max\_attempts}]$:
$$T_{\text{backoff}} = \min(T_{\text{max}}, T_{\text{base}} \times 2^{n - 1})$$
$$\text{jitter} = \text{Uniform}(-\text{jitter\_ratio} \times T_{\text{backoff}}, +\text{jitter\_ratio} \times T_{\text{backoff}})$$
$$T_{\text{wait}} = \max(T_{\text{min}}, T_{\text{backoff}} + \text{jitter})$$

- Default Parameters:
  - $T_{\text{base}} = 10 \text{ seconds}$
  - $T_{\text{max}} = 900 \text{ seconds (15 minutes)}$
  - $\text{max\_attempts} = 5$
  - $\text{jitter\_ratio} = 0.20 (\pm 20\%)$

### 6.2 Error Classification Matrix
- **Retryable Errors** (`RETRY_WAIT`):
  - HTTP 408 (Request Timeout), HTTP 429 (Rate Limit), HTTP 500/502/503/504 (Server Errors), `ECONNRESET`, `ETIMEDOUT`.
- **Permanent Errors** (`PERMANENTLY_FAILED`):
  - HTTP 400 (Bad Request / Schema Violation), HTTP 413 (Payload Too Large), HTTP 422 (Unprocessable Content), unsupported media types.
- **Account Attention Required** (`NEEDS_ATTENTION`):
  - HTTP 401 (Unauthorized), HTTP 403 (Forbidden / Insufficient Scopes), expired OAuth tokens.

---

## 7. Multi-Variant Partial Success Rollup

When a post targets multiple platforms (e.g. X and LinkedIn):
1. Each platform variant has its own independent `publishing_jobs` record.
2. The parent post's status is evaluated transactionally upon each job's completion:
   - If **all** jobs for the post succeed ➔ Post status becomes `PUBLISHED`.
   - If **some** jobs succeed and some are in `RETRY_WAIT` or `QUEUED` ➔ Post remains `SCHEDULED` (or `PARTIALLY_PUBLISHED`).
   - If **some** jobs succeed and the rest are `PERMANENTLY_FAILED` or `NEEDS_ATTENTION` ➔ Post status reflects `PARTIALLY_PUBLISHED` with variant error details.
   - If **all** jobs fail permanently ➔ Post status becomes `FAILED`.

---

## 8. Publishing Queue & Worker Observability UI

Building on the existing SaaS dashboard in `src/app/page.tsx`:
1. **Worker Status Header Badge**:
   - Polled from `/api/worker/status`.
   - Displays real-time pill: `● Worker Active (PID: 12345)` (Green), `▲ Worker Stale` (Yellow), or `○ Worker Offline` (Gray).
2. **Dedicated "Publishing Queue" View**:
   - Filterable table of all jobs (`status`, `platform`, `scheduled_at`, `attempts`, `last_error`).
   - Live metrics summary: Queued, In Flight, Retrying, Attention Needed, Succeeded, Failed.
   - Interactive action controls:
     - **Cancel Job**: For eligible `QUEUED` or `RETRY_WAIT` jobs.
     - **Retry Now**: For `NEEDS_ATTENTION` or `PERMANENTLY_FAILED` jobs.
     - **Reconcile**: For `OUTCOME_UNKNOWN` jobs.
     - **Inspect Attempt History**: Opens attempt audit log modal showing HTTP status, latency, and response payload.
