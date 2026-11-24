# Social Media Control Center — Data Model Specification

**Document Version**: 1.0.0  
**Status**: APPROVED SCHEMA SPECIFICATION  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    SOCIAL_ACCOUNTS ||--o{ POST_VARIANTS : "publishes to"
    POSTS ||--|{ POST_VARIANTS : "has variants for"
    POST_VARIANTS ||--o{ PUBLISHING_JOBS : "executes via"
    PUBLISHING_JOBS ||--|{ PUBLISHING_ATTEMPTS : "records history"
    POST_VARIANTS ||--o{ ANALYTICS_SNAPSHOTS : "collects performance"
    MEDIA_ASSETS ||--o{ POST_MEDIA : "attached to"
    POSTS ||--o{ POST_MEDIA : "references"

    SOCIAL_ACCOUNTS {
        string id PK
        string platform "x, instagram, facebook, youtube, linkedin"
        string account_name
        string account_handle
        string avatar_url
        string encrypted_access_token
        string encrypted_refresh_token
        datetime token_expires_at
        string scopes "JSON array"
        string status "ACTIVE, EXPIRED, DISCONNECTED, ERROR"
        datetime created_at
        datetime updated_at
    }

    POSTS {
        string id PK
        string title
        string master_content
        string status "DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, SCHEDULED, PARTIALLY_PUBLISHED, PUBLISHED, FAILED, ARCHIVED"
        datetime scheduled_at
        datetime published_at
        string created_by
        string approved_by
        datetime approved_at
        string rejection_reason
        string tags "JSON array"
        datetime created_at
        datetime updated_at
    }

    AUDIT_LOGS {
        string id PK
        string action "SUBMIT_APPROVAL, APPROVE, REJECT, RESUBMIT, RESCHEDULE, etc."
        string entity_type "post, media, job"
        string entity_id
        string actor
        string details "JSON object"
        datetime created_at
    }

    POST_VARIANTS {
        string id PK
        string post_id FK
        string platform
        string account_id FK
        string customized_content
        string media_ids "JSON array"
        string external_post_id
        string external_url
        string platform_metadata "JSON object"
        datetime created_at
        datetime updated_at
    }

    MEDIA_ASSETS {
        string id PK
        string file_name
        string file_path
        string storage_key
        string mime_type
        integer file_size_bytes
        integer width
        integer height
        real duration_seconds
        string sha256_hash
        string alt_text
        string tags "JSON array"
        integer usage_count
        datetime created_at
        datetime updated_at
    }

    PUBLISHING_JOBS {
        string id PK
        string post_id FK
        string post_variant_id FK
        string platform
        string account_id FK
        string timezone
        string status "QUEUED, PROCESSING, SUCCEEDED, RETRY_WAIT, NEEDS_ATTENTION, PERMANENTLY_FAILED, CANCELLED, OUTCOME_UNKNOWN"
        string idempotency_key UK
        datetime run_at
        string payload "Immutable JSON content snapshot"
        integer attempts_count
        integer max_attempts
        string lease_owner
        integer lease_token "Monotonic fencing token"
        datetime lease_expires_at
        datetime heartbeat_at
        datetime started_at
        datetime finished_at
        datetime next_retry_at
        string last_error_code
        string last_error_message
        string provider_response
        string external_post_id
        datetime created_at
        datetime updated_at
    }

    PUBLISHING_ATTEMPTS {
        string id PK
        string job_id FK
        integer attempt_number
        string status "SUCCESS, RETRY, FATAL"
        integer http_status
        string response_payload "JSON object"
        string error_code
        string error_message
        datetime executed_at
        integer duration_ms
    }

    WORKER_HEARTBEATS {
        string worker_id PK
        string hostname
        integer pid
        string status "STARTING, HEALTHY, STALE, STOPPED, ERROR"
        integer active_jobs_count
        datetime started_at
        datetime last_heartbeat_at
        string metadata "JSON object"
    }

    ANALYTICS_SNAPSHOTS {
        string id PK
        string post_variant_id FK
        integer impressions
        integer reach
        integer engagements
        integer likes
        integer comments
        integer shares
        integer clicks
        string raw_metrics "JSON object"
        datetime recorded_at
    }
```

---

## 2. Table Schemas & DDL (SQLite)

```sql
-- Social Accounts
CREATE TABLE IF NOT EXISTS social_accounts (
    id TEXT PRIMARY KEY,
    platform TEXT NOT NULL CHECK(platform IN ('x', 'instagram', 'facebook', 'youtube', 'linkedin')),
    account_name TEXT NOT NULL,
    account_handle TEXT NOT NULL,
    avatar_url TEXT,
    encrypted_access_token TEXT NOT NULL,
    encrypted_refresh_token TEXT,
    token_expires_at TEXT,
    scopes TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'EXPIRED', 'DISCONNECTED', 'ERROR')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Master Posts
CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    master_content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'PUBLISHED', 'FAILED')),
    scheduled_at TEXT,
    published_at TEXT,
    created_by TEXT NOT NULL DEFAULT 'Owner',
    approved_by TEXT,
    approved_at TEXT,
    rejection_reason TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Platform Specific Post Variants
CREATE TABLE IF NOT EXISTS post_variants (
    id TEXT PRIMARY KEY,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK(platform IN ('x', 'instagram', 'facebook', 'youtube', 'linkedin')),
    account_id TEXT REFERENCES social_accounts(id) ON DELETE SET NULL,
    customized_content TEXT NOT NULL,
    media_ids TEXT NOT NULL DEFAULT '[]',
    external_post_id TEXT,
    external_url TEXT,
    platform_metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Media Assets
CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_seconds REAL,
    sha256_hash TEXT NOT NULL,
    alt_text TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
);

-- Publishing Background Jobs
CREATE TABLE IF NOT EXISTS publishing_jobs (
    id TEXT PRIMARY KEY,
    post_variant_id TEXT NOT NULL REFERENCES post_variants(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED', 'PROCESSING', 'SUCCESS', 'RETRY', 'FAILED')),
    idempotency_key TEXT NOT NULL UNIQUE,
    run_at TEXT NOT NULL,
    attempts_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    locked_by TEXT,
    locked_at TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Publishing Attempt Audit History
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

-- Analytics Snapshots
CREATE TABLE IF NOT EXISTS analytics_snapshots (
    id TEXT PRIMARY KEY,
    post_variant_id TEXT NOT NULL REFERENCES post_variants(id) ON DELETE CASCADE,
    impressions INTEGER NOT NULL DEFAULT 0,
    reach INTEGER NOT NULL DEFAULT 0,
    engagements INTEGER NOT NULL DEFAULT 0,
    likes INTEGER NOT NULL DEFAULT 0,
    comments INTEGER NOT NULL DEFAULT 0,
    shares INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0,
    raw_metrics TEXT NOT NULL DEFAULT '{}',
    recorded_at TEXT NOT NULL
);

-- Essential Performance Indexes
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
CREATE INDEX IF NOT EXISTS idx_posts_scheduled_at ON posts(scheduled_at);
CREATE INDEX IF NOT EXISTS idx_post_variants_post_id ON post_variants(post_id);
CREATE INDEX IF NOT EXISTS idx_publishing_jobs_run ON publishing_jobs(status, run_at);
CREATE INDEX IF NOT EXISTS idx_publishing_jobs_key ON publishing_jobs(idempotency_key);
```

---

## 3. TypeScript Domain Types

```typescript
export type SocialPlatform = "x" | "instagram" | "facebook" | "youtube" | "linkedin";

export type PostStatus = 
  | "DRAFT" 
  | "PENDING_APPROVAL" 
  | "APPROVED" 
  | "SCHEDULED" 
  | "PUBLISHED" 
  | "FAILED";

export type JobStatus = 
  | "QUEUED" 
  | "PROCESSING" 
  | "SUCCESS" 
  | "RETRY" 
  | "FAILED";

export interface SocialAccount {
  id: string;
  platform: SocialPlatform;
  accountName: string;
  accountHandle: string;
  avatarUrl?: string;
  encryptedAccessToken: string;
  encryptedRefreshToken?: string;
  tokenExpiresAt?: string;
  scopes: string[];
  status: "ACTIVE" | "EXPIRED" | "DISCONNECTED" | "ERROR";
  createdAt: string;
  updatedAt: string;
}

export interface Post {
  id: string;
  title: string;
  masterContent: string;
  status: PostStatus;
  scheduledAt?: string;
  publishedAt?: string;
  createdBy: string;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  tags: string[];
  variants?: PostVariant[];
  createdAt: string;
  updatedAt: string;
}

export interface PostVariant {
  id: string;
  postId: string;
  platform: SocialPlatform;
  accountId?: string;
  customizedContent: string;
  mediaIds: string[];
  externalPostId?: string;
  externalUrl?: string;
  platformMetadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  fileName: string;
  filePath: string;
  mimeType: string;
  fileSizeBytes: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
  sha256Hash: string;
  altText?: string;
  tags: string[];
  createdAt: string;
}

export interface PublishingJob {
  id: string;
  postVariantId: string;
  status: JobStatus;
  idempotencyKey: string;
  runAt: string;
  attemptsCount: number;
  maxAttempts: number;
  lockedBy?: string;
  lockedAt?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}
```
