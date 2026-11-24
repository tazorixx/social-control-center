# Background Worker Operations & Runbook

**Document Version**: 1.0.0  
**Status**: APPROVED OPERATIONS MANUAL  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  
**Applicability**: Milestone 3 Background Publishing Worker

---

## 1. Overview & Architecture

The **Social Control Center Background Worker** is an autonomous, persistent execution daemon designed to run alongside the Next.js web application. It connects to the shared local SQLite database in **Write-Ahead Logging (WAL)** mode and processes scheduled publishing jobs with strict consistency guarantees.

```mermaid
flowchart TD
    Scheduler["Post Scheduler / UI<br/>(Next.js App)"] -->|"Creates Jobs & Snapshots"| DB[(SQLite WAL DB<br/>data/social_control.db)]
    
    subgraph Background Worker Process ["npm run worker (Node.js Daemon)"]
        Runner["WorkerRunner Loop"]
        LeaseMgr["LeaseManager<br/>(BEGIN IMMEDIATE)"]
        Pulse["WorkerHealthReporter<br/>(Heartbeat Pulse)"]
        Pool["Concurrency Pool<br/>(maxConcurrentJobs: 5)"]
        Providers["ProviderRegistry<br/>(IPublishingProvider)"]
    end
    
    Runner -->|"Polls due jobs"| LeaseMgr
    LeaseMgr -->|"Atomic Claim & Fencing Token"| DB
    Runner -->|"Dispatches job"| Pool
    Pool -->|"Executes"| Providers
    Pulse -->|"Heartbeats every 10s"| DB
```

---

## 2. Launching & Managing the Worker

### 2.1 Starting the Process

The worker is launched via npm script using `tsx`:

```bash
npm run worker
```

**Output on startup**:
```
======================================================
  HERMES SOCIAL CONTROL CENTER - PUBLISHING WORKER
======================================================
[Worker worker-7744-1732560000000] Initializing daemon...
[Worker worker-7744-1732560000000] Registered heartbeat (PID: 7744, Host: WORKSTATION)
[Worker worker-7744-1732560000000] Database connected: D:\Hermes\social-control-center\data\social_control.db
[Worker worker-7744-1732560000000] Mock provider registered with scenario: SUCCESS
[Worker worker-7744-1732560000000] Worker started. Polling every 2000ms. Press Ctrl+C to exit.
```

### 2.2 Graceful Shutdown

The worker handles POSIX termination signals (`SIGINT`, `SIGTERM`):
- Stops claiming new jobs immediately.
- Sets internal flag `isRunning = false`.
- Drains and awaits in-flight jobs up to `WORKER_SHUTDOWN_TIMEOUT_MS` (default: 15,000ms).
- Updates worker heartbeat record to status `STOPPED`.
- Exits cleanly with status code `0`.

---

## 3. Configuration & Environment Variables

All parameters can be configured via environment variables or `.env.local`:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `WORKER_ID` | `worker-{PID}-{timestamp}` | Unique identifier for the worker process instance. |
| `WORKER_POLL_INTERVAL_MS` | `2000` (2s) | Milliseconds between database poll cycles when idle. |
| `WORKER_LEASE_DURATION_SEC` | `60` (60s) | Inactivity expiration duration for claimed job leases. |
| `WORKER_HEARTBEAT_INTERVAL_MS`| `10000` (10s) | Interval between worker process liveness pulses to `worker_heartbeats`. |
| `WORKER_MAX_CONCURRENCY` | `5` | Maximum simultaneous provider dispatch operations per process. |
| `WORKER_SHUTDOWN_TIMEOUT_MS` | `15000` (15s)| Maximum time allotted to wait for active dispatches during shutdown. |
| `MOCK_PUBLISHING_SCENARIO` | `SUCCESS` | Deterministic simulation mode for `MockPublishingProvider`. |
| `DATABASE_PATH` | `data/social_control.db` | Path to the SQLite database file. |

---

## 4. Atomic Leasing & Fencing Tokens

To guarantee that multiple worker processes or concurrent threads never double-publish a scheduled post, the worker uses a **two-phase atomic lease protocol with monotonic fencing tokens**:

### 4.1 Claim Query (`BEGIN IMMEDIATE`)

```sql
SELECT * FROM publishing_jobs
WHERE (status IN ('QUEUED', 'RETRY_WAIT') AND run_at <= ?)
   OR (status = 'PROCESSING' AND lease_expires_at < ?)
ORDER BY run_at ASC
LIMIT 1;
```

Upon identifying a candidate:
```sql
UPDATE publishing_jobs
SET status = 'PROCESSING',
    lease_owner = ?,
    lease_token = lease_token + 1,
    lease_expires_at = ?,
    heartbeat_at = ?,
    started_at = COALESCE(started_at, ?),
    attempts_count = attempts_count + 1,
    updated_at = ?
WHERE id = ? AND lease_token = ?;
```

### 4.2 Fencing Token Guarantees

Every claim increments `lease_token`. When a worker completes or fails a job:
```sql
UPDATE publishing_jobs
SET status = 'SUCCEEDED', ...
WHERE id = ? AND lease_token = ?;
```
If a worker encounters a long pause (e.g. process freeze, GC pause) exceeding `lease_expires_at`, another worker may reclaim the job (incrementing `lease_token` to 2). When the original worker unfreezes and attempts to write with stale token 1, **0 rows are updated**. The stale write is safely rejected, preventing duplicate external side-effects.

---

## 5. Operations Runbook & Failure Recovery

### 5.1 Orphaned / Expired Lease Recovery
- **Symptom**: A worker crashes or is abruptly killed (`kill -9`) while processing a job.
- **Recovery**: Automatic. When `lease_expires_at` is reached, any running worker automatically claims the expired job on its next poll cycle, increments the fencing token, and retries.

### 5.2 Resolving `OUTCOME_UNKNOWN` Jobs
- **Symptom**: Network disconnection occurred mid-dispatch. Job displays status `OUTCOME_UNKNOWN` with warning badge.
- **Resolution**:
  1. Open the **Publishing Queue** in the web dashboard.
  2. Locate the quarantined job and click **Reconcile**.
  3. Verify whether the post appeared on the social platform.
  4. Select **Confirm Succeeded** (with external ID) if it exists, or **Force Re-enqueue** if it does not.
  5. Alternatively, invoke the API:
     ```bash
     curl -X POST http://localhost:3000/api/jobs/[id]/reconcile \
       -H "Content-Type: application/json" \
       -d '{"action": "CONFIRM_SUCCEEDED", "externalPostId": "123456"}'
     ```

### 5.3 Manual Retry of Stuck Jobs
- If a job entered `NEEDS_ATTENTION` due to bad credentials, update the credentials and click **Retry** in the Publishing Queue UI or invoke:
  ```bash
  curl -X POST http://localhost:3000/api/jobs/[id]/retry
  ```

### 5.4 Emergency Cancellation
- To abort a queued or retry-waiting job before it publishes, click **Cancel** in the Publishing Queue UI or invoke:
  ```bash
  curl -X POST http://localhost:3000/api/jobs/[id]/cancel
  ```
