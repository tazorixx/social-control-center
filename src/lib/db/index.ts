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
    try {
      dbInstance.close();
    } catch {
      /* ignore */
    }
    dbInstance = null;
  }
  const resolvedPath = dbPath ?? getDbPath();
  const db = new DatabaseSync(resolvedPath);

  // Set resilience PRAGMAs
  if (resolvedPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = NORMAL;");
  }
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");

  // Initialize schema migration tracking
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  applyMigrations(db);

  dbInstance = db;
  return db;
}

function applyMigrations(db: DatabaseSync) {
  const isApplied = (version: number): boolean => {
    const row = db.prepare("SELECT version FROM schema_migrations WHERE version = ?").get(version);
    return row !== undefined;
  };

  const recordMigration = (version: number, name: string) => {
    db.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)").run(
      version,
      name,
      new Date().toISOString()
    );
  };

  // Migration 1: Base Tables
  if (!isApplied(1)) {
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
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SCHEDULED', 'PUBLISHED', 'FAILED', 'ARCHIVED')),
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
        status TEXT NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED', 'PROCESSING', 'SUCCESS', 'RETRY', 'FAILED', 'CANCELLED')),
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
    recordMigration(1, "base_tables");
  }

  // Migration 2: Complete Content Management Extensions (Audit logs, Job leasing, Media storage tracking)
  if (!isApplied(2)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        actor TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
    `);

    // Add columns to publishing_jobs if they do not exist
    const jobCols = db.prepare("PRAGMA table_info(publishing_jobs)").all() as Array<{ name: string }>;
    const jobColNames = new Set(jobCols.map((c) => c.name));

    if (!jobColNames.has("post_id")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN post_id TEXT REFERENCES posts(id) ON DELETE CASCADE;");
    }
    if (!jobColNames.has("platform")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN platform TEXT;");
    }
    if (!jobColNames.has("account_id")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN account_id TEXT REFERENCES social_accounts(id) ON DELETE SET NULL;");
    }
    if (!jobColNames.has("timezone")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC';");
    }
    if (!jobColNames.has("lease_expires_at")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN lease_expires_at TEXT;");
    }
    if (!jobColNames.has("next_retry_at")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN next_retry_at TEXT;");
    }
    if (!jobColNames.has("provider_response")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN provider_response TEXT;");
    }
    if (!jobColNames.has("external_post_id")) {
      db.exec("ALTER TABLE publishing_jobs ADD COLUMN external_post_id TEXT;");
    }

    // Add columns to media_assets if they do not exist
    const mediaCols = db.prepare("PRAGMA table_info(media_assets)").all() as Array<{ name: string }>;
    const mediaColNames = new Set(mediaCols.map((c) => c.name));

    if (!mediaColNames.has("storage_key")) {
      db.exec("ALTER TABLE media_assets ADD COLUMN storage_key TEXT;");
    }
    if (!mediaColNames.has("thumbnail_path")) {
      db.exec("ALTER TABLE media_assets ADD COLUMN thumbnail_path TEXT;");
    }
    if (!mediaColNames.has("usage_count")) {
      db.exec("ALTER TABLE media_assets ADD COLUMN usage_count INTEGER NOT NULL DEFAULT 0;");
    }
    if (!mediaColNames.has("updated_at")) {
      db.exec("ALTER TABLE media_assets ADD COLUMN updated_at TEXT;");
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_post ON publishing_jobs(post_id);
      CREATE INDEX IF NOT EXISTS idx_media_assets_hash ON media_assets(sha256_hash);
    `);

    recordMigration(2, "content_management_extensions");
  }

  // Migration 3: Update posts check constraint to include REJECTED and ARCHIVED
  if (!isApplied(3)) {
    const tableSqlRow = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'posts'").get() as { sql: string } | undefined;
    if (tableSqlRow && !tableSqlRow.sql.includes("'REJECTED'")) {
      db.exec(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE posts_new (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          master_content TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SCHEDULED', 'PUBLISHED', 'FAILED', 'ARCHIVED')),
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
        INSERT INTO posts_new SELECT id, title, master_content, status, scheduled_at, published_at, created_by, approved_by, approved_at, rejection_reason, tags, created_at, updated_at FROM posts;
        DROP TABLE posts;
        ALTER TABLE posts_new RENAME TO posts;
        CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
        CREATE INDEX IF NOT EXISTS idx_posts_scheduled_at ON posts(scheduled_at);
        PRAGMA foreign_keys = ON;
      `);
    }
    recordMigration(3, "update_posts_status_check");
  }
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = initDatabase();
  }
  return dbInstance;
}

let transactionDepth = 0;

export function withTransaction<T>(fn: () => T, customDb?: DatabaseSync): T {
  const db = customDb ?? getDb();
  if (transactionDepth > 0) {
    return fn();
  }

  transactionDepth++;
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = fn();
    db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      /* ignore rollback error if aborted */
    }
    throw err;
  } finally {
    transactionDepth--;
  }
}

export function runIntegrityCheck(customDb?: DatabaseSync): { ok: boolean; results: string[] } {
  const db = customDb ?? getDb();
  const rows = db.prepare("PRAGMA integrity_check;").all() as Array<{ integrity_check: string }>;
  const results = rows.map((r) => r.integrity_check);
  const ok = results.length === 1 && results[0] === "ok";
  return { ok, results };
}

export function backupDatabase(
  destinationPath: string,
  customDb?: DatabaseSync
): { ok: boolean; path: string; bytes: number } {
  const db = customDb ?? getDb();
  const resolvedDest = path.resolve(destinationPath);
  const targetDir = path.dirname(resolvedDest);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  // SQLite VACUUM INTO errors if destination file exists
  if (fs.existsSync(resolvedDest)) {
    fs.unlinkSync(resolvedDest);
  }

  const safeDest = resolvedDest.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${safeDest}';`);

  const stat = fs.statSync(resolvedDest);
  return {
    ok: true,
    path: resolvedDest,
    bytes: stat.size,
  };
}

export function restoreDatabase(
  backupPath: string,
  targetPath?: string
): { ok: boolean; restoredPath: string } {
  const resolvedBackup = path.resolve(backupPath);
  const resolvedTarget = targetPath ? path.resolve(targetPath) : getDbPath();

  if (!fs.existsSync(resolvedBackup)) {
    throw new Error(`Backup file not found at: ${resolvedBackup}`);
  }

  // Verify integrity of the backup file first before touching target database
  const tempDb = new DatabaseSync(resolvedBackup);
  const rows = tempDb.prepare("PRAGMA integrity_check;").all() as Array<{ integrity_check: string }>;
  tempDb.close();

  const isOk = rows.some((r) => r.integrity_check === "ok");
  if (!isOk) {
    throw new Error(`Backup file failed integrity check: ${JSON.stringify(rows)}`);
  }

  // Close active connection before file replacement
  closeDatabase();

  // Cleanly copy backup over destination
  fs.copyFileSync(resolvedBackup, resolvedTarget);

  // Remove existing WAL and SHM files so stale transaction frames are not applied
  const walPath = `${resolvedTarget}-wal`;
  const shmPath = `${resolvedTarget}-shm`;
  if (fs.existsSync(walPath)) {
    try {
      fs.unlinkSync(walPath);
    } catch {
      /* ignore */
    }
  }
  if (fs.existsSync(shmPath)) {
    try {
      fs.unlinkSync(shmPath);
    } catch {
      /* ignore */
    }
  }

  // Reconnect and verify
  initDatabase(resolvedTarget);
  return { ok: true, restoredPath: resolvedTarget };
}

export function getDatabaseMetrics(customDb?: DatabaseSync) {
  const db = customDb ?? getDb();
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
    scheduledCount: Number(
      (db.prepare("SELECT count(*) as count FROM posts WHERE status = 'SCHEDULED'").get() as any)?.count ?? 0
    ),
    draftsCount: Number(
      (db.prepare("SELECT count(*) as count FROM posts WHERE status = 'DRAFT'").get() as any)?.count ?? 0
    ),
    publishedCount: Number(
      (db.prepare("SELECT count(*) as count FROM posts WHERE status = 'PUBLISHED'").get() as any)?.count ?? 0
    ),
    mediaCount: getCount("media_assets"),
    jobsCount: getCount("publishing_jobs"),
    pendingJobsCount: Number(
      (
        db
          .prepare("SELECT count(*) as count FROM publishing_jobs WHERE status IN ('QUEUED', 'RETRY')")
          .get() as any
      )?.count ?? 0
    ),
    auditLogsCount: getCount("audit_logs"),
  };
}

export function closeDatabase(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      /* ignore */
    }
    dbInstance = null;
  }
}
