# Social Media Control Center — System Architecture

**Document Version**: 1.0.0  
**Status**: APPROVED ARCHITECTURAL SPECIFICATION  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  

---

## 1. Architectural Principles & Overview

The Social Media Control Center follows a **clean, layered modular architecture** embedded within the Next.js App Router framework. It is strictly engineered to avoid unnecessary microservice complexity, external network dependencies for basic operations, and fragile cloud assumptions.

```mermaid
flowchart TD
    subgraph Client ["Frontend Layer (React 19 / Turbopack)"]
        Dashboard["Workspace Dashboard"]
        Studio["Content Studio & Previews"]
        Calendar["Publishing Calendar"]
        MediaLib["Media Library & Assets"]
        Accounts["Social Accounts Manager"]
        AIAssist["AI Content Assistant"]
    end

    subgraph API ["Next.js App Router API Routes"]
        RoutePosts["/api/posts (CRUD & Schedule)"]
        RouteMedia["/api/media (Upload & Query)"]
        RouteAccounts["/api/accounts (OAuth & Status)"]
        RouteJobs["/api/jobs (Worker & Logs)"]
        RouteHermes["/api/hermes/* (Optional Gateway)"]
    end

    subgraph Domain ["Domain Services Layer"]
        PostService["Post & Draft Service"]
        MediaService["Media & Asset Service"]
        AccountService["Account & Token Service"]
        PublishEngine["Publishing & Job Engine"]
        AIService["Provider-Neutral AI Service"]
    end

    subgraph Adapters ["Platform Adapter Layer"]
        BaseAdapter["ISocialPlatformAdapter"]
        AdapterX["XAdapter (Twitter API v2)"]
        AdapterLinkedIn["LinkedInAdapter (Share API v2)"]
        AdapterYouTube["YouTubeAdapter (Data API v3)"]
        AdapterMeta["MetaAdapter (Graph API v21)"]
        AdapterTest["TestSimulatedAdapter (Deterministic CI)"]
    end

    subgraph Persistence ["Persistence & Storage Layer"]
        DB[(Embedded SQLite DB - WAL Mode)]
        MediaStore[(Local Media Storage - /uploads)]
    end

    Client -->|JSON / Fetch| API
    API --> Domain
    Domain --> Persistence
    PublishEngine --> Adapters
    Adapters -->|HTTPS / OAuth| External["External Platform APIs"]
```

---

## 2. Layer Definitions

### 2.1 Presentation Layer (`src/components/`, `src/app/`)
- Built with React 19 Client Components (`"use client"`) using the custom styling tokens established in `src/app/globals.css`.
- Decoupled into focused UI components:
  - `PostComposer`: Interactive content editor with live platform character counters and tag assistants.
  - `PlatformFeedPreview`: Mock rendering of the target post matching official mobile feed layouts.
  - `CalendarGrid`: Responsive calendar displaying posts across monthly, weekly, and daily grids.
  - `MediaGrid`: Asset gallery with file-drop upload zones, metadata inspect panels, and tag filters.
  - `JobAuditTimeline`: Real-time inspection of publishing attempts, HTTP codes, and retry schedules.

### 2.2 API Controller Layer (`src/app/api/`)
- Next.js Route Handlers implementing standard RESTful conventions:
  - `GET, POST /api/posts`: List with filters (`status`, `platform`, `dateRange`) and create post/draft.
  - `GET, PUT, DELETE /api/posts/[id]`: Retrieve, update content/schedule, archive/delete.
  - `POST /api/posts/[id]/submit`: Submit draft to approval queue.
  - `POST /api/posts/[id]/approve`: Approve and schedule post.
  - `GET, POST /api/media`: Query media assets and multipart file upload.
  - `GET, POST /api/accounts`: List social accounts and register/connect account.
  - `GET, POST /api/jobs/worker`: Trigger background worker cycle, fetch publishing queue telemetry.

### 2.3 Domain Services Layer (`src/lib/services/`)
- Encapsulates pure business rules, validation, and database operations.
- Completely decoupled from Next.js request/response objects to enable direct execution in CLI scripts or test runners.
- **Key Services**:
  - `PostService`: Validates content limits per platform, enforces status transitions (`DRAFT` -> `PENDING_APPROVAL` -> `SCHEDULED` -> `PUBLISHED`), creates platform variants.
  - `MediaService`: Processes uploads, generates file hashes, verifies MIME types and dimensions.
  - `AccountService`: Manages credential records, encrypts/decrypts access tokens using AES-256-GCM, tracks token expiration.
  - `PublishEngine`: Selects due jobs from the database, claims an atomic execution lease, passes payload to the appropriate platform adapter, records full request/response attempt logs, and handles retry backoff.

### 2.4 Platform Adapter Layer (`src/lib/adapters/`)
- Standardized interface `ISocialPlatformAdapter`:
  ```typescript
  export interface ISocialPlatformAdapter {
    readonly platform: SocialPlatform;
    validateContent(post: PostVariant): ValidationResult;
    publish(post: PostVariant, account: SocialAccount, options: PublishOptions): Promise<PublishResult>;
    getAccountProfile(account: SocialAccount): Promise<AccountProfile>;
    fetchAnalytics?(post: PostVariant, account: SocialAccount): Promise<AnalyticsData>;
  }
  ```
- Concrete platform implementations:
  - `XAdapter`: X (Twitter) API v2 with OAuth 2.0 PKCE.
  - `LinkedInAdapter`: LinkedIn Community Management / Share API.
  - `MetaAdapter`: Facebook Pages and Instagram Content Publishing API via Meta Graph API v21.
  - `YouTubeAdapter`: YouTube Data API v3 (Videos and Shorts).
  - `TestSimulatedAdapter`: High-fidelity in-memory/file-based adapter for automated testing, simulating network latency, rate limits (HTTP 429), and recoverable/fatal errors.

### 2.5 Persistence Layer (`src/lib/db/`)
- **Engine**: SQLite in WAL (Write-Ahead Logging) mode (`PRAGMA journal_mode = WAL`, `PRAGMA busy_timeout = 5000`, `PRAGMA synchronous = NORMAL`).
- **Database File**: `data/social_control.db` (gitignored).
- **Driver**: Node.js 24 Native `node:sqlite` (`DatabaseSync`), requiring zero external binary dependencies.
- **Properties**:
  - Zero external database server requirements (runs seamlessly on Windows without Docker or native C++ compilation).
  - ACID transaction support ensuring atomic state updates during publishing job execution.
  - Automated migration engine executing initial schema creation and version bumps (Migrations 1, 2, 3 applied).
  - Online hot backups via `VACUUM INTO` and safe database restore with WAL/SHM purge.

---

## 3. Background Job & Publishing Engine Mechanics

```mermaid
sequenceDiagram
    autonumber
    participant W as WorkerRunner (Daemon)
    participant L as LeaseManager
    participant DB as SQLite WAL DB
    participant PR as ProviderRegistry
    participant P as IPublishingProvider

    W->>L: claimDueJob(workerId, leaseDuration=60s)
    L->>DB: BEGIN IMMEDIATE: SELECT due job (QUEUED/RETRY_WAIT or expired PROCESSING)
    L->>DB: UPDATE publishing_jobs SET status=PROCESSING, lease_token=lease_token+1, lease_owner=workerId
    DB-->>L: Return claimed job with monotonic fencing token
    L-->>W: Return JobContext
    par In-flight Lease Heartbeat
        loop Every 10s
            W->>L: heartbeatJob(jobId, leaseToken, extendSec=30)
            L->>DB: UPDATE publishing_jobs SET lease_expires_at=now+30s WHERE id=jobId AND lease_token=token
        end
    and Dispatch Execution
        W->>PR: getProvider(platform)
        PR-->>W: provider (e.g. MockPublishingProvider / LiveAdapter)
        W->>P: publish(requestWithSnapshotPayload)
        P-->>W: PublishingResponse
    end
    alt Success (HTTP 200/201)
        W->>L: completeJob(jobId, leaseToken, response, attemptNumber)
        L->>DB: Atomic verify lease_token == token -> UPDATE status=SUCCEEDED, external_post_id
        L->>DB: INSERT publishing_attempts(status=SUCCESS, http_status=200, duration_ms)
        L->>DB: syncParentPostStatus(postId) -> Roll up to PUBLISHED or PARTIALLY_PUBLISHED
    else Retryable Error (HTTP 429, 503, Timeout)
        W->>L: failJob(jobId, leaseToken, response, RETRY_WAIT, nextRetryAt, attemptNumber)
        L->>DB: Calculate exponential backoff + jitter -> UPDATE status=RETRY_WAIT, next_retry_at
        L->>DB: INSERT publishing_attempts(status=RETRY, error_code, error_message)
    else Fatal Error (HTTP 401, 403, 422)
        W->>L: failJob(jobId, leaseToken, response, NEEDS_ATTENTION, null, attemptNumber)
        L->>DB: UPDATE status=NEEDS_ATTENTION, last_error_code
        L->>DB: INSERT publishing_attempts(status=FATAL, error_code, error_message)
    else Ambiguous Outcome (Connection Reset)
        W->>L: failJob(jobId, leaseToken, response, OUTCOME_UNKNOWN, null, attemptNumber)
        L->>DB: UPDATE status=OUTCOME_UNKNOWN (Automated retries halted; quarantined)
        L->>DB: INSERT publishing_attempts(status=FATAL, error_code='OUTCOME_UNKNOWN')
    end
```

---

## 4. Security Architecture

1. **Token Cryptography**:
   - Access tokens and refresh tokens are encrypted prior to insertion into SQLite using `AES-256-GCM`.
   - The master encryption secret (`APP_ENCRYPTION_KEY`) is stored in `.env.local` and never leaves server memory.
2. **Strict Sanitization**:
   - In logs and error payloads, all `Authorization: Bearer ***` headers and token keys are regex-redacted.
3. **Local Network Binding**:
   - The Next.js dev and production servers are configured to bind strictly to `127.0.0.1` (`localhost`), ensuring private access on the Windows host.
