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

  // Migration 4: Publishing Engine Schema, Fencing Tokens, Worker Heartbeats & Partial Success
  if (!isApplied(4)) {
    db.exec("PRAGMA foreign_keys = OFF;");

    // 1. Upgrade posts table check constraint to include PARTIALLY_PUBLISHED
    const postsSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'posts'").get() as any)?.sql ?? "";
    if (!postsSql.includes("'PARTIALLY_PUBLISHED'")) {
      db.exec(`
        CREATE TABLE posts_v4 (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          master_content TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SCHEDULED', 'PUBLISHED', 'PARTIALLY_PUBLISHED', 'FAILED', 'ARCHIVED')),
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
        INSERT INTO posts_v4 SELECT id, title, master_content, status, scheduled_at, published_at, created_by, approved_by, approved_at, rejection_reason, tags, created_at, updated_at FROM posts;
        DROP TABLE posts;
        ALTER TABLE posts_v4 RENAME TO posts;
        CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status);
        CREATE INDEX IF NOT EXISTS idx_posts_scheduled_at ON posts(scheduled_at);
      `);
    }

    // 2. Recreate publishing_jobs with 8 canonical statuses and fencing token columns
    const jobsSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'publishing_jobs'").get() as any)?.sql ?? "";
    if (!jobsSql.includes("'SUCCEEDED'")) {
      db.exec(`
        CREATE TABLE publishing_jobs_v4 (
          id TEXT PRIMARY KEY,
          post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
          post_variant_id TEXT NOT NULL REFERENCES post_variants(id) ON DELETE CASCADE,
          platform TEXT,
          account_id TEXT REFERENCES social_accounts(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'QUEUED' CHECK(status IN ('QUEUED', 'PROCESSING', 'SUCCEEDED', 'RETRY_WAIT', 'NEEDS_ATTENTION', 'PERMANENTLY_FAILED', 'CANCELLED', 'OUTCOME_UNKNOWN')),
          idempotency_key TEXT NOT NULL UNIQUE,
          run_at TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'UTC',
          payload TEXT NOT NULL DEFAULT '{}',
          attempts_count INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 3,
          lease_owner TEXT,
          lease_token INTEGER NOT NULL DEFAULT 0,
          lease_expires_at TEXT,
          heartbeat_at TEXT,
          started_at TEXT,
          finished_at TEXT,
          next_retry_at TEXT,
          last_error_code TEXT,
          last_error_message TEXT,
          provider_response TEXT,
          external_post_id TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        INSERT INTO publishing_jobs_v4 (
          id, post_id, post_variant_id, platform, account_id, status, idempotency_key,
          run_at, timezone, attempts_count, max_attempts, lease_owner, lease_expires_at,
          next_retry_at, last_error_message, provider_response, external_post_id, created_at, updated_at
        )
        SELECT
          id, post_id, post_variant_id, COALESCE(platform, 'x'), account_id,
          CASE status
            WHEN 'SUCCESS' THEN 'SUCCEEDED'
            WHEN 'RETRY' THEN 'RETRY_WAIT'
            WHEN 'FAILED' THEN 'PERMANENTLY_FAILED'
            ELSE status
          END,
          idempotency_key, run_at, COALESCE(timezone, 'UTC'), attempts_count, max_attempts,
          locked_by, lease_expires_at, next_retry_at, error_message, provider_response,
          external_post_id, created_at, updated_at
        FROM publishing_jobs;

        DROP TABLE publishing_jobs;
        ALTER TABLE publishing_jobs_v4 RENAME TO publishing_jobs;
      `);
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_post ON publishing_jobs(post_id);
      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_claimable ON publishing_jobs(status, run_at, lease_expires_at);
      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_key ON publishing_jobs(idempotency_key);
    `);

    // 3. Update publishing_attempts with error_code and error_message
    const attemptCols = db.prepare("PRAGMA table_info(publishing_attempts)").all() as Array<{ name: string }>;
    const attemptColNames = new Set(attemptCols.map((c) => c.name));
    if (!attemptColNames.has("error_code")) {
      db.exec("ALTER TABLE publishing_attempts ADD COLUMN error_code TEXT;");
    }
    if (!attemptColNames.has("error_message")) {
      db.exec("ALTER TABLE publishing_attempts ADD COLUMN error_message TEXT;");
    }

    // 4. Create worker_heartbeats table
    db.exec(`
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
      CREATE INDEX IF NOT EXISTS idx_worker_heartbeats_status ON worker_heartbeats(status, last_heartbeat_at);
    `);

    db.exec("PRAGMA foreign_keys = ON;");
    recordMigration(4, "publishing_engine_v4");
  }

  // Migration 5: OAuth states & extended social_accounts for live platform integration
  if (!isApplied(5)) {
    const accountCols = db.prepare("PRAGMA table_info(social_accounts)").all() as Array<{ name: string }>;
    const accountColNames = new Set(accountCols.map((c) => c.name));

    if (!accountColNames.has("external_account_id")) {
      db.exec("ALTER TABLE social_accounts ADD COLUMN external_account_id TEXT;");
    }
    if (!accountColNames.has("account_type")) {
      db.exec("ALTER TABLE social_accounts ADD COLUMN account_type TEXT;");
    }
    if (!accountColNames.has("metadata")) {
      db.exec("ALTER TABLE social_accounts ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}';");
    }
    if (!accountColNames.has("key_version")) {
      db.exec("ALTER TABLE social_accounts ADD COLUMN key_version INTEGER NOT NULL DEFAULT 1;");
    }
    if (!accountColNames.has("last_verified_at")) {
      db.exec("ALTER TABLE social_accounts ADD COLUMN last_verified_at TEXT;");
    }
    if (!accountColNames.has("last_error")) {
      db.exec("ALTER TABLE social_accounts ADD COLUMN last_error TEXT;");
    }
    if (!accountColNames.has("disconnected_at")) {
      db.exec("ALTER TABLE social_accounts ADD COLUMN disconnected_at TEXT;");
    }

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_social_accounts_platform_ext
        ON social_accounts(platform, external_account_id);

      CREATE TABLE IF NOT EXISTS oauth_states (
        state TEXT PRIMARY KEY,
        platform TEXT NOT NULL,
        code_verifier TEXT,
        redirect_uri TEXT NOT NULL,
        metadata TEXT NOT NULL DEFAULT '{}',
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);
    `);

    recordMigration(5, "oauth_and_accounts_v5");
  }

  // Migration 6: AI Social Growth & Trend Intelligence System
  if (!isApplied(6)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS growth_trends (
        id TEXT PRIMARY KEY,
        trend_name TEXT NOT NULL,
        platform TEXT NOT NULL,
        industry TEXT NOT NULL,
        niche TEXT NOT NULL,
        content_format TEXT NOT NULL,
        evidence_url TEXT NOT NULL,
        source_name TEXT NOT NULL,
        discovered_at TEXT NOT NULL,
        published_or_period TEXT NOT NULL,
        growth_evidence TEXT NOT NULL,
        competition_level TEXT NOT NULL,
        saturation_status TEXT NOT NULL CHECK(saturation_status IN ('EMERGING', 'RISING', 'PEAK', 'DECLINING')),
        brand_relevance TEXT NOT NULL,
        suggested_opportunity TEXT NOT NULL,
        confidence_score REAL NOT NULL,
        verified_observations TEXT NOT NULL DEFAULT '[]',
        ai_interpretation TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS growth_viral_examples (
        id TEXT PRIMARY KEY,
        source_url TEXT NOT NULL,
        platform TEXT NOT NULL,
        content_format TEXT NOT NULL,
        topic TEXT NOT NULL,
        opening_hook TEXT NOT NULL,
        video_structure TEXT NOT NULL,
        storytelling_pattern TEXT NOT NULL,
        duration_seconds INTEGER,
        editing_style TEXT NOT NULL,
        thumbnail_design TEXT NOT NULL,
        caption_structure TEXT NOT NULL,
        cta_strategy TEXT NOT NULL,
        observed_metrics TEXT NOT NULL,
        posted_at TEXT NOT NULL,
        audience_relevance TEXT NOT NULL,
        why_it_worked TEXT NOT NULL,
        reusable_techniques TEXT NOT NULL DEFAULT '[]',
        original_opportunity TEXT NOT NULL,
        confidence_score REAL NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS growth_communities (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        official_url TEXT NOT NULL,
        topic_niche TEXT NOT NULL,
        target_audience TEXT NOT NULL,
        member_count_estimate TEXT NOT NULL,
        activity_indicator TEXT NOT NULL,
        community_rules TEXT NOT NULL,
        promo_restrictions TEXT NOT NULL,
        business_relevance TEXT NOT NULL,
        participation_strategy TEXT NOT NULL,
        opportunities TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS growth_competitors (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        profile_url TEXT NOT NULL,
        handle TEXT NOT NULL,
        posting_frequency TEXT NOT NULL,
        content_formats TEXT NOT NULL DEFAULT '[]',
        popular_topics TEXT NOT NULL DEFAULT '[]',
        public_engagement TEXT NOT NULL,
        repeated_themes TEXT NOT NULL DEFAULT '[]',
        brand_positioning TEXT NOT NULL,
        audience_questions TEXT NOT NULL DEFAULT '[]',
        content_gaps TEXT NOT NULL DEFAULT '[]',
        last_analyzed_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS growth_hooks_library (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        hook_text TEXT NOT NULL,
        headline_options TEXT NOT NULL DEFAULT '[]',
        structure_template TEXT NOT NULL,
        visual_direction TEXT NOT NULL,
        caption_template TEXT NOT NULL,
        cta_template TEXT NOT NULL,
        hashtags TEXT NOT NULL DEFAULT '[]',
        recommended_platform TEXT NOT NULL,
        recommended_format TEXT NOT NULL,
        source_attribution TEXT NOT NULL,
        is_saved INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS growth_weekly_reports (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        period_type TEXT NOT NULL CHECK(period_type IN ('WEEKLY', 'MONTHLY')),
        niche TEXT NOT NULL,
        target_audience TEXT NOT NULL,
        executive_summary TEXT NOT NULL,
        content_pillars TEXT NOT NULL DEFAULT '[]',
        platform_plans TEXT NOT NULL DEFAULT '[]',
        publishing_frequency TEXT NOT NULL DEFAULT '{}',
        campaign_ideas TEXT NOT NULL DEFAULT '[]',
        community_plan TEXT NOT NULL DEFAULT '[]',
        short_video_concepts TEXT NOT NULL DEFAULT '[]',
        prioritized_ideas TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS growth_research_runs (
        id TEXT PRIMARY KEY,
        agent_name TEXT NOT NULL,
        query_key TEXT NOT NULL,
        cache_hash TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('SUCCEEDED', 'CACHED', 'FAILED')),
        sources_used TEXT NOT NULL DEFAULT '[]',
        cost_usd REAL NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        confidence_score REAL NOT NULL DEFAULT 0,
        error_message TEXT,
        result_summary TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_growth_trends_platform ON growth_trends(platform, discovered_at);
      CREATE INDEX IF NOT EXISTS idx_growth_runs_cache ON growth_research_runs(cache_hash, created_at);
    `);

    recordMigration(6, "growth_intelligence_v6");
  }

  // Migration 7: Hermes-Powered Automated Social Video Production Studio
  if (!isApplied(7)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS brand_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        website TEXT,
        industry TEXT NOT NULL,
        target_audience TEXT NOT NULL,
        brand_voice TEXT NOT NULL,
        primary_color TEXT NOT NULL DEFAULT '#0f172a',
        secondary_color TEXT NOT NULL DEFAULT '#38bdf8',
        accent_color TEXT NOT NULL DEFAULT '#f59e0b',
        logo_url TEXT,
        typography TEXT NOT NULL DEFAULT 'Inter, system-ui, sans-serif',
        preferred_direction TEXT NOT NULL DEFAULT 'kinetic-camera-world',
        forbidden_claims TEXT NOT NULL DEFAULT '[]',
        cta_preferences TEXT NOT NULL DEFAULT 'Learn more via the link in bio.',
        social_profiles TEXT NOT NULL DEFAULT '{}',
        approved_media_ids TEXT NOT NULL DEFAULT '[]',
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS video_projects (
        id TEXT PRIMARY KEY,
        brand_profile_id TEXT REFERENCES brand_profiles(id) ON DELETE SET NULL,
        trend_id TEXT,
        title TEXT NOT NULL,
        platform TEXT NOT NULL,
        preset_id TEXT NOT NULL,
        aspect_ratio TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        fps INTEGER NOT NULL DEFAULT 30,
        duration_seconds REAL NOT NULL DEFAULT 12,
        language TEXT NOT NULL DEFAULT 'en',
        style_direction TEXT NOT NULL,
        style_approved INTEGER NOT NULL DEFAULT 0,
        concept_candidates TEXT NOT NULL DEFAULT '[]',
        selected_concept TEXT NOT NULL DEFAULT '{}',
        hooks TEXT NOT NULL DEFAULT '[]',
        selected_hook TEXT NOT NULL,
        script_text TEXT NOT NULL,
        storyboard TEXT NOT NULL DEFAULT '[]',
        html_source TEXT NOT NULL,
        audio_path TEXT,
        subtitle_srt TEXT,
        mp4_path TEXT,
        thumbnail_path TEXT,
        quality_report TEXT NOT NULL DEFAULT '{}',
        research_sources TEXT NOT NULL DEFAULT '[]',
        ai_usage TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT', 'STYLE_PENDING', 'READY_FOR_REVIEW', 'APPROVED', 'REJECTED')),
        content_studio_post_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS video_jobs (
        id TEXT PRIMARY KEY,
        video_project_id TEXT NOT NULL REFERENCES video_projects(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'RESEARCHING', 'SCRIPTING', 'STORYBOARDING', 'ASSET_PREPARATION', 'RENDERING', 'QUALITY_CHECK', 'READY_FOR_REVIEW', 'APPROVED', 'FAILED', 'CANCELLED')),
        progress_pct INTEGER NOT NULL DEFAULT 0,
        attempts_count INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 3,
        idempotency_key TEXT NOT NULL UNIQUE,
        locked_by TEXT,
        error_message TEXT,
        started_at TEXT,
        finished_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_usage_ledger (
        id TEXT PRIMARY KEY,
        workflow TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        requests_count INTEGER NOT NULL DEFAULT 0,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        estimated_cost_usd REAL NOT NULL DEFAULT 0,
        cached INTEGER NOT NULL DEFAULT 0,
        local_ops INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_video_jobs_status ON video_jobs(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_video_projects_status ON video_projects(status, updated_at);
    `);

    recordMigration(7, "video_studio_v7");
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
          .prepare("SELECT count(*) as count FROM publishing_jobs WHERE status IN ('QUEUED', 'RETRY_WAIT')")
          .get() as any
      )?.count ?? 0
    ),
    processingJobsCount: Number(
      (db.prepare("SELECT count(*) as count FROM publishing_jobs WHERE status = 'PROCESSING'").get() as any)?.count ?? 0
    ),
    succeededJobsCount: Number(
      (db.prepare("SELECT count(*) as count FROM publishing_jobs WHERE status = 'SUCCEEDED'").get() as any)?.count ?? 0
    ),
    failedJobsCount: Number(
      (db.prepare("SELECT count(*) as count FROM publishing_jobs WHERE status = 'PERMANENTLY_FAILED'").get() as any)?.count ?? 0
    ),
    needsAttentionJobsCount: Number(
      (db.prepare("SELECT count(*) as count FROM publishing_jobs WHERE status = 'NEEDS_ATTENTION'").get() as any)?.count ?? 0
    ),
    activeWorkersCount: Number(
      (
        db
          .prepare(
            "SELECT count(*) as count FROM worker_heartbeats WHERE status = 'HEALTHY' AND last_heartbeat_at >= datetime('now', '-30 seconds')"
          )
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
