import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import fs from "node:fs";

let dbInstance: DatabaseSync | null = null;

export function getDbPath(): string {
  const customPath = process.env.DATABASE_PATH;
  if (customPath) return customPath;
  const dataDir = path.resolve(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, "social_control.db");
}

export function initDatabase(dbPath?: string): DatabaseSync {
  if (dbInstance) {
    try { dbInstance.close(); } catch { /* ignore */ }
    dbInstance = null;
  }
  const resolvedPath = dbPath ?? getDbPath();
  const db = new DatabaseSync(resolvedPath);

  // Enable WAL (Write-Ahead Logging) and Foreign Keys
  if (resolvedPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  db.exec("PRAGMA foreign_keys = ON;");

  // Run initial schema migrations
  db.exec(`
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

    CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
    CREATE INDEX IF NOT EXISTS idx_posts_scheduled_at ON posts(scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_post_variants_post_id ON post_variants(post_id);
    CREATE INDEX IF NOT EXISTS idx_publishing_jobs_run ON publishing_jobs(status, run_at);
    CREATE INDEX IF NOT EXISTS idx_publishing_jobs_key ON publishing_jobs(idempotency_key);
  `);

  dbInstance = db;
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = initDatabase();
  }
  return dbInstance;
}

export function getDatabaseMetrics() {
  const db = getDb();
  const getCount = (table: string): number => {
    try {
      const row = db.prepare(`SELECT count(*) as count FROM ${table}`).get() as { count: number | bigint };
      return Number(row?.count ?? 0);
    } catch {
      return 0;
    }
  };

  return {
    accountsCount: getCount("social_accounts"),
    postsCount: getCount("posts"),
    scheduledCount: Number((db.prepare("SELECT count(*) as count FROM posts WHERE status = 'SCHEDULED'").get() as any)?.count ?? 0),
    draftsCount: Number((db.prepare("SELECT count(*) as count FROM posts WHERE status = 'DRAFT'").get() as any)?.count ?? 0),
    publishedCount: Number((db.prepare("SELECT count(*) as count FROM posts WHERE status = 'PUBLISHED'").get() as any)?.count ?? 0),
    mediaCount: getCount("media_assets"),
    jobsCount: getCount("publishing_jobs"),
    pendingJobsCount: Number((db.prepare("SELECT count(*) as count FROM publishing_jobs WHERE status IN ('QUEUED', 'RETRY')").get() as any)?.count ?? 0),
  };
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
