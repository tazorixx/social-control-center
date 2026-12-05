import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import fs from "node:fs";
import { geminiProfileDir } from "@/lib/config/paths";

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

  // Migration 8: Instagram Research Workspace (zero raw credentials stored)
  if (!isApplied(8)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS instagram_profiles (
        id TEXT PRIMARY KEY,
        handle TEXT NOT NULL UNIQUE,
        display_name TEXT,
        profile_url TEXT NOT NULL UNIQUE,
        account_type TEXT,
        bio_summary TEXT,
        follower_count INTEGER,
        verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED',
        last_checked_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_content (
        id TEXT PRIMARY KEY,
        profile_id TEXT REFERENCES instagram_profiles(id) ON DELETE SET NULL,
        shortcode TEXT UNIQUE,
        canonical_url TEXT NOT NULL UNIQUE,
        url_hash TEXT NOT NULL UNIQUE,
        content_type TEXT NOT NULL CHECK(content_type IN ('reel', 'post', 'carousel', 'ad_library')),
        caption TEXT NOT NULL DEFAULT '',
        hashtags_json TEXT NOT NULL DEFAULT '[]',
        audio_title TEXT,
        is_paid_ad INTEGER NOT NULL DEFAULT 0,
        published_at TEXT,
        fetched_at TEXT NOT NULL,
        review_status TEXT NOT NULL DEFAULT 'NEW' CHECK(review_status IN ('NEW', 'SAVED', 'DISMISSED'))
      );

      CREATE TABLE IF NOT EXISTS instagram_metric_snapshots (
        id TEXT PRIMARY KEY,
        content_id TEXT NOT NULL REFERENCES instagram_content(id) ON DELETE CASCADE,
        views_count INTEGER,
        likes_count INTEGER,
        comments_count INTEGER,
        shares_count INTEGER,
        source_method TEXT NOT NULL,
        recorded_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_comments (
        id TEXT PRIMARY KEY,
        content_id TEXT REFERENCES instagram_content(id) ON DELETE SET NULL,
        author_hash TEXT NOT NULL,
        comment_text TEXT NOT NULL,
        language_hint TEXT,
        sentiment TEXT CHECK(sentiment IN ('POSITIVE', 'NEGATIVE', 'NEUTRAL')),
        category TEXT,
        comment_timestamp TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_media_analysis (
        id TEXT PRIMARY KEY,
        content_id TEXT REFERENCES instagram_content(id) ON DELETE SET NULL,
        file_sha256 TEXT NOT NULL UNIQUE,
        duration_sec REAL NOT NULL,
        resolution TEXT NOT NULL,
        scenes_json TEXT NOT NULL DEFAULT '[]',
        transcript_json TEXT NOT NULL DEFAULT '[]',
        opening_hook TEXT,
        cta_detected INTEGER NOT NULL DEFAULT 0,
        bang_motion_brief_json TEXT NOT NULL DEFAULT '{}',
        analyzed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_evidence (
        id TEXT PRIMARY KEY,
        content_id TEXT NOT NULL REFERENCES instagram_content(id) ON DELETE CASCADE,
        reference_url TEXT NOT NULL,
        source_type TEXT NOT NULL,
        source_status TEXT NOT NULL,
        score_breakdown_json TEXT NOT NULL DEFAULT '{}',
        checked_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_research_runs (
        id TEXT PRIMARY KEY,
        query_text TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('QUEUED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED', 'FAILED')),
        sources_json TEXT NOT NULL DEFAULT '[]',
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS instagram_content_fts USING fts5(
        content_id UNINDEXED,
        caption,
        hashtags_json,
        audio_title
      );

      CREATE INDEX IF NOT EXISTS idx_ig_content_published ON instagram_content(published_at);
      CREATE INDEX IF NOT EXISTS idx_ig_evidence_content ON instagram_evidence(content_id);
    `);

    recordMigration(8, "instagram_research_v8");
  }

  // Migration 9: Instagram Automatic Research Jobs, Tasks, Opportunities & Schedules
  if (!isApplied(9)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS instagram_research_jobs (
        id TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        niche TEXT NOT NULL,
        audience TEXT NOT NULL,
        location TEXT NOT NULL DEFAULT 'India',
        language TEXT NOT NULL DEFAULT 'en',
        research_mode TEXT NOT NULL DEFAULT 'QUICK',
        date_range_days INTEGER NOT NULL DEFAULT 30,
        target_result_count INTEGER NOT NULL DEFAULT 10,
        competitors_json TEXT NOT NULL DEFAULT '[]',
        capabilities_json TEXT NOT NULL DEFAULT '[]',
        max_duration_sec INTEGER NOT NULL DEFAULT 60,
        source_budget INTEGER NOT NULL DEFAULT 4,
        status TEXT NOT NULL CHECK(status IN (
          'QUEUED', 'PLANNING', 'DISCOVERING', 'AWAITING_USER_INPUT',
          'VALIDATING', 'ANALYZING', 'SAVING', 'GENERATING_OPPORTUNITIES',
          'COMPLETED', 'PARTIALLY_COMPLETED', 'PAUSED', 'CANCELLED', 'FAILED'
        )),
        progress_pct INTEGER NOT NULL DEFAULT 0,
        ai_provider TEXT NOT NULL DEFAULT 'deterministic-local',
        ai_model TEXT NOT NULL DEFAULT 'local-rule-engine',
        error_message TEXT,
        result_summary TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_research_tasks (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES instagram_research_jobs(id) ON DELETE CASCADE,
        task_type TEXT NOT NULL,
        source_name TEXT NOT NULL,
        query_text TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'SKIPPED')),
        attempts_count INTEGER NOT NULL DEFAULT 0,
        items_found INTEGER NOT NULL DEFAULT 0,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_opportunities (
        id TEXT PRIMARY KEY,
        job_id TEXT REFERENCES instagram_research_jobs(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        source_url TEXT,
        recommended_format TEXT NOT NULL,
        hooks_json TEXT NOT NULL DEFAULT '[]',
        reel_concept TEXT NOT NULL,
        script_text TEXT NOT NULL,
        storyboard_json TEXT NOT NULL DEFAULT '[]',
        captions_json TEXT NOT NULL DEFAULT '[]',
        visual_direction TEXT NOT NULL,
        animation_instructions TEXT NOT NULL,
        voiceover_script TEXT NOT NULL,
        instagram_caption TEXT NOT NULL,
        hashtags_json TEXT NOT NULL DEFAULT '[]',
        cta_text TEXT NOT NULL,
        evidence_rationale TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instagram_research_schedules (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        topic TEXT NOT NULL,
        niche TEXT NOT NULL,
        audience TEXT NOT NULL,
        cadence TEXT NOT NULL CHECK(cadence IN ('DAILY', 'WEEKLY', 'CUSTOM')),
        cron_or_hours TEXT NOT NULL,
        research_mode TEXT NOT NULL DEFAULT 'QUICK',
        enabled INTEGER NOT NULL DEFAULT 0,
        last_run_at TEXT,
        next_run_at TEXT,
        last_job_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_ig_jobs_status ON instagram_research_jobs(status, updated_at);
      CREATE INDEX IF NOT EXISTS idx_ig_tasks_job ON instagram_research_tasks(job_id);
      CREATE INDEX IF NOT EXISTS idx_ig_opps_job ON instagram_opportunities(job_id);
    `);

    recordMigration(9, "instagram_research_jobs_v9");
  }

  // Migration 10: Automatic Viral Reel to Original Video Generation Engine
  if (!isApplied(10)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS auto_video_jobs (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT,
        topic TEXT NOT NULL,
        mode TEXT NOT NULL CHECK(mode IN (
          'ORIGINAL_MOTION', 'HYBRID_REEL', 'BUSINESS_PROMO', 'EDUCATIONAL', 'TREND_ADAPTATION', 'MULTI_VARIATION'
        )),
        source_trigger TEXT NOT NULL DEFAULT 'MANUAL',
        duration_seconds INTEGER NOT NULL DEFAULT 15,
        language TEXT NOT NULL DEFAULT 'en',
        voice_name TEXT NOT NULL DEFAULT 'Microsoft Zira',
        speaking_speed REAL NOT NULL DEFAULT 1.0,
        visual_style TEXT NOT NULL DEFAULT 'kinetic-camera-world',
        variation_count INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL CHECK(status IN (
          'QUEUED', 'FINDING_REFERENCES', 'ANALYZING_VIDEOS', 'SELECTING_HOOKS',
          'GENERATING_SCRIPT', 'CREATING_STORYBOARD', 'PREPARING_ASSETS',
          'GENERATING_VOICEOVER', 'RENDERING_SCENES', 'ASSEMBLING_VIDEO',
          'VALIDATING_OUTPUT', 'COMPLETED', 'PARTIALLY_COMPLETED', 'PAUSED', 'CANCELLED', 'FAILED'
        )),
        progress_pct INTEGER NOT NULL DEFAULT 0,
        current_stage_label TEXT NOT NULL DEFAULT 'Queued',
        selected_references_json TEXT NOT NULL DEFAULT '[]',
        hooks_json TEXT NOT NULL DEFAULT '[]',
        selected_hook TEXT NOT NULL DEFAULT '',
        script_text TEXT NOT NULL DEFAULT '',
        storyboard_json TEXT NOT NULL DEFAULT '[]',
        asset_manifest_json TEXT NOT NULL DEFAULT '[]',
        originality_report_json TEXT NOT NULL DEFAULT '{}',
        quality_report_json TEXT NOT NULL DEFAULT '{}',
        voiceover_meta_json TEXT NOT NULL DEFAULT '{}',
        output_project_id TEXT,
        output_media_asset_id TEXT,
        output_mp4_path TEXT,
        render_duration_ms INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS authorized_media_sources (
        id TEXT PRIMARY KEY,
        asset_id TEXT,
        file_path TEXT NOT NULL,
        sha256_hash TEXT NOT NULL,
        source_type TEXT NOT NULL CHECK(source_type IN (
          'USER_UPLOAD', 'MEDIA_LIBRARY', 'USER_OWNED_IG', 'LICENSED', 'PUBLIC_DOMAIN', 'BRAND_ASSET'
        )),
        reuse_authorized INTEGER NOT NULL DEFAULT 1,
        license_note TEXT NOT NULL DEFAULT '',
        attribution TEXT NOT NULL DEFAULT '',
        duration_sec REAL NOT NULL DEFAULT 0,
        width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS video_analysis_cache (
        sha256_hash TEXT PRIMARY KEY,
        file_path TEXT NOT NULL,
        duration_sec REAL NOT NULL DEFAULT 0,
        width INTEGER NOT NULL DEFAULT 0,
        height INTEGER NOT NULL DEFAULT 0,
        aspect_ratio TEXT NOT NULL DEFAULT '9:16',
        fps REAL NOT NULL DEFAULT 30,
        transcript_json TEXT NOT NULL DEFAULT '[]',
        scenes_json TEXT NOT NULL DEFAULT '[]',
        hook_1s TEXT NOT NULL DEFAULT '',
        hook_3s TEXT NOT NULL DEFAULT '',
        hook_5s TEXT NOT NULL DEFAULT '',
        motion_intensity REAL NOT NULL DEFAULT 0,
        editing_pace REAL NOT NULL DEFAULT 0,
        storytelling_structure TEXT NOT NULL DEFAULT '',
        cta_detected INTEGER NOT NULL DEFAULT 0,
        analyzed_at TEXT NOT NULL
      );

      ALTER TABLE instagram_research_schedules ADD COLUMN auto_generate_video INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE instagram_research_schedules ADD COLUMN video_mode TEXT NOT NULL DEFAULT 'ORIGINAL_MOTION';
      ALTER TABLE instagram_research_schedules ADD COLUMN video_duration INTEGER NOT NULL DEFAULT 15;
      ALTER TABLE instagram_research_schedules ADD COLUMN video_language TEXT NOT NULL DEFAULT 'en';
      ALTER TABLE instagram_research_schedules ADD COLUMN business_profile_id TEXT;

      CREATE INDEX IF NOT EXISTS idx_auto_video_jobs_status ON auto_video_jobs(status, updated_at);
      CREATE INDEX IF NOT EXISTS idx_auth_media_hash ON authorized_media_sources(sha256_hash);
    `);

    recordMigration(10, "auto_video_generation_v10");
  }

  // Migration 11: Real-time execution logs, stall detection & frame progress on auto_video_jobs
  if (!isApplied(11)) {
    db.exec(`
      ALTER TABLE auto_video_jobs ADD COLUMN execution_logs_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE auto_video_jobs ADD COLUMN last_progress_at TEXT;
      ALTER TABLE auto_video_jobs ADD COLUMN active_subprocess TEXT;
      ALTER TABLE auto_video_jobs ADD COLUMN completed_frames INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE auto_video_jobs ADD COLUMN total_frames INTEGER NOT NULL DEFAULT 0;
    `);
    recordMigration(11, "auto_video_observability_v11");
  }

  // Migration 12: Live Research-to-Video Linkage, Creative Concepts & Persistent Daily Scheduler
  if (!isApplied(12)) {
    db.exec(`
      ALTER TABLE auto_video_jobs ADD COLUMN research_job_id TEXT;
      ALTER TABLE auto_video_jobs ADD COLUMN creative_concept TEXT NOT NULL DEFAULT 'PROBLEM_SOLUTION';
      ALTER TABLE auto_video_jobs ADD COLUMN research_rationale TEXT NOT NULL DEFAULT '';
      ALTER TABLE auto_video_jobs ADD COLUMN instagram_ref_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE auto_video_jobs ADD COLUMN external_ref_count INTEGER NOT NULL DEFAULT 0;

      ALTER TABLE instagram_research_schedules ADD COLUMN create_draft INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE instagram_research_schedules ADD COLUMN video_count INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE instagram_research_schedules ADD COLUMN last_execution_status TEXT;
      ALTER TABLE instagram_research_schedules ADD COLUMN last_execution_error TEXT;
    `);
    recordMigration(12, "live_research_video_integration_v12");
  }

  // Migration 13: Publishing Capability, Approval Hashing, Emergency Stop, Metrics & Audit
  if (!isApplied(13)) {
    db.exec(`
      ALTER TABLE posts ADD COLUMN approved_content_hash TEXT;
      ALTER TABLE posts ADD COLUMN approved_snapshot_json TEXT;

      CREATE TABLE IF NOT EXISTS publishing_controls (
        id TEXT PRIMARY KEY,
        emergency_stop INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO publishing_controls (id, emergency_stop, reason, updated_at)
      VALUES ('global', 0, '', datetime('now'));

      CREATE TABLE IF NOT EXISTS publishing_metrics (
        id TEXT PRIMARY KEY,
        post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
        job_id TEXT REFERENCES publishing_jobs(id) ON DELETE SET NULL,
        platform TEXT NOT NULL,
        external_post_id TEXT,
        views INTEGER,
        impressions INTEGER,
        likes INTEGER,
        comments_count INTEGER,
        shares INTEGER,
        saves INTEGER,
        watch_time_sec REAL,
        clicks INTEGER,
        raw_json TEXT NOT NULL DEFAULT '{}',
        collected_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT 'system',
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        detail_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_pub_metrics_post ON publishing_metrics(post_id, collected_at);
      CREATE INDEX IF NOT EXISTS idx_audit_events_created ON audit_events(created_at);
    `);
    recordMigration(13, "publishing_engine_v13");
  }

  // Migration 14: Daily Business Content Factory, Extended Brand Profiles, Idea Bank & Chromium Handoff
  if (!isApplied(14)) {
    db.exec(`
      ALTER TABLE brand_profiles ADD COLUMN location TEXT NOT NULL DEFAULT 'India';
      ALTER TABLE brand_profiles ADD COLUMN preferred_language TEXT NOT NULL DEFAULT 'en';
      ALTER TABLE brand_profiles ADD COLUMN competitors_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE brand_profiles ADD COLUMN products_services_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE brand_profiles ADD COLUMN marketing_objectives_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE brand_profiles ADD COLUMN contact_info_json TEXT NOT NULL DEFAULT '{}';
      ALTER TABLE brand_profiles ADD COLUMN approved_offers_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE brand_profiles ADD COLUMN approved_pricing_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE brand_profiles ADD COLUMN approved_testimonials_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE brand_profiles ADD COLUMN content_pillars_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE brand_profiles ADD COLUMN visual_style TEXT NOT NULL DEFAULT 'clean-modern';

      CREATE TABLE IF NOT EXISTS content_ideas (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        research_job_id TEXT REFERENCES instagram_research_jobs(id) ON DELETE SET NULL,
        topic TEXT NOT NULL,
        category TEXT NOT NULL,
        target_audience TEXT NOT NULL,
        business_objective TEXT NOT NULL,
        recommended_format TEXT NOT NULL CHECK(recommended_format IN ('IMAGE_POST', 'CAROUSEL', 'REEL', 'STORY')),
        headline TEXT NOT NULL,
        content_angle TEXT NOT NULL,
        visual_direction TEXT NOT NULL,
        cta TEXT NOT NULL,
        research_evidence TEXT NOT NULL DEFAULT '',
        suggested_language TEXT NOT NULL DEFAULT 'en',
        freshness TEXT NOT NULL DEFAULT 'EVERGREEN' CHECK(freshness IN ('VERIFIED_TREND', 'PERSONALIZED_REC', 'EVERGREEN')),
        priority INTEGER NOT NULL DEFAULT 50,
        fingerprint TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'NEW' CHECK(status IN ('NEW', 'SELECTED', 'USED', 'REJECTED')),
        used_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_content_ideas_biz ON content_ideas(business_profile_id, status, created_at);
      CREATE INDEX IF NOT EXISTS idx_content_ideas_fp ON content_ideas(business_profile_id, fingerprint);

      CREATE TABLE IF NOT EXISTS daily_content_configs (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL UNIQUE REFERENCES brand_profiles(id) ON DELETE CASCADE,
        schedule_id TEXT REFERENCES instagram_research_schedules(id) ON DELETE SET NULL,
        enabled INTEGER NOT NULL DEFAULT 0,
        paused INTEGER NOT NULL DEFAULT 0,
        daily_image_count INTEGER NOT NULL DEFAULT 2,
        daily_reel_count INTEGER NOT NULL DEFAULT 1,
        daily_carousel_count INTEGER NOT NULL DEFAULT 1,
        daily_story_count INTEGER NOT NULL DEFAULT 1,
        carousel_slide_count INTEGER NOT NULL DEFAULT 3,
        preferred_language TEXT NOT NULL DEFAULT 'en',
        research_mode TEXT NOT NULL DEFAULT 'QUICK',
        generation_time TEXT NOT NULL DEFAULT '09:00',
        preferred_slots_json TEXT NOT NULL DEFAULT '["10:00","13:00","17:30","20:00"]',
        publishing_method TEXT NOT NULL DEFAULT 'CHROMIUM' CHECK(publishing_method IN ('CHROMIUM', 'OFFICIAL_API')),
        strategy_weights_json TEXT NOT NULL DEFAULT '{"educational":30,"promotional":25,"trending":15,"customer_questions":10,"case_studies":10,"engaging_seasonal":10}',
        next_run_at TEXT,
        last_run_at TEXT,
        last_run_status TEXT,
        last_run_error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS daily_content_items (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        config_id TEXT REFERENCES daily_content_configs(id) ON DELETE SET NULL,
        idea_id TEXT REFERENCES content_ideas(id) ON DELETE SET NULL,
        post_id TEXT REFERENCES posts(id) ON DELETE SET NULL,
        target_date TEXT NOT NULL,
        format TEXT NOT NULL CHECK(format IN ('IMAGE_POST', 'CAROUSEL', 'REEL', 'STORY')),
        category TEXT NOT NULL,
        topic TEXT NOT NULL,
        headline TEXT NOT NULL,
        caption TEXT NOT NULL,
        hashtags_json TEXT NOT NULL DEFAULT '[]',
        search_keywords_json TEXT NOT NULL DEFAULT '[]',
        cta TEXT NOT NULL,
        media_ids_json TEXT NOT NULL DEFAULT '[]',
        metadata_json TEXT NOT NULL DEFAULT '{}',
        scheduled_for TEXT,
        generation_status TEXT NOT NULL DEFAULT 'GENERATING' CHECK(generation_status IN ('GENERATING', 'COMPLETED', 'FAILED')),
        generation_error TEXT,
        publishing_method TEXT NOT NULL DEFAULT 'CHROMIUM' CHECK(publishing_method IN ('CHROMIUM', 'OFFICIAL_API')),
        publishing_status TEXT NOT NULL DEFAULT 'DRAFT' CHECK(publishing_status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'READY_TO_PUBLISH', 'PUBLISHED', 'FAILED')),
        published_permalink TEXT,
        published_at TEXT,
        fingerprint TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_daily_items_date ON daily_content_items(business_profile_id, target_date, created_at);
      CREATE INDEX IF NOT EXISTS idx_daily_items_status ON daily_content_items(publishing_status, scheduled_for);
    `);
    recordMigration(14, "daily_business_content_factory_v14");
  }

  // Migration 15: Competitor Intelligence, Creative Pattern Library & Batch Provenance
  if (!isApplied(15)) {
    db.exec(`
      ALTER TABLE daily_content_items ADD COLUMN batch_id TEXT;
      ALTER TABLE daily_content_items ADD COLUMN why_this_content_json TEXT NOT NULL DEFAULT '{}';

      CREATE TABLE IF NOT EXISTS competitor_research_configs (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL UNIQUE REFERENCES brand_profiles(id) ON DELETE CASCADE,
        target_competitor_count INTEGER NOT NULL DEFAULT 10,
        research_period_days INTEGER NOT NULL DEFAULT 30,
        posts_per_account INTEGER NOT NULL DEFAULT 15,
        geography TEXT NOT NULL DEFAULT 'India',
        preferred_language TEXT NOT NULL DEFAULT 'en',
        relevance_threshold INTEGER NOT NULL DEFAULT 60,
        content_formats_json TEXT NOT NULL DEFAULT '["IMAGE_POST","CAROUSEL","REEL"]',
        refresh_frequency_hours INTEGER NOT NULL DEFAULT 24,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS competitor_profiles (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        platform TEXT NOT NULL DEFAULT 'instagram' CHECK(platform IN ('instagram', 'facebook', 'youtube', 'website')),
        handle TEXT NOT NULL DEFAULT '',
        profile_url TEXT NOT NULL,
        website_url TEXT,
        category TEXT NOT NULL DEFAULT 'DIRECT_LOCAL' CHECK(category IN ('DIRECT_LOCAL', 'DIRECT_NATIONAL', 'ADJACENT', 'INDUSTRY_LEADER', 'INSPIRATION')),
        services_json TEXT NOT NULL DEFAULT '[]',
        relevance_score INTEGER NOT NULL DEFAULT 70,
        verification_status TEXT NOT NULL DEFAULT 'DISCOVERED' CHECK(verification_status IN ('DISCOVERED', 'VERIFIED', 'APPROVED', 'EXCLUDED', 'PINNED')),
        last_researched_at TEXT,
        research_status TEXT NOT NULL DEFAULT 'IDLE',
        post_count INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(business_profile_id, profile_url)
      );

      CREATE INDEX IF NOT EXISTS idx_comp_profiles_biz ON competitor_profiles(business_profile_id, verification_status);

      CREATE TABLE IF NOT EXISTS competitor_content_refs (
        id TEXT PRIMARY KEY,
        competitor_id TEXT NOT NULL REFERENCES competitor_profiles(id) ON DELETE CASCADE,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        platform TEXT NOT NULL DEFAULT 'instagram',
        source_url TEXT NOT NULL,
        content_type TEXT NOT NULL DEFAULT 'UNKNOWN',
        caption_excerpt TEXT NOT NULL DEFAULT '',
        hashtags_json TEXT NOT NULL DEFAULT '[]',
        published_at TEXT,
        observed_at TEXT NOT NULL,
        content_fingerprint TEXT NOT NULL,
        analyzer_version TEXT NOT NULL DEFAULT 'v1',
        visual_analysis_json TEXT NOT NULL DEFAULT '{}',
        marketing_analysis_json TEXT NOT NULL DEFAULT '{}',
        evidence_quality TEXT NOT NULL DEFAULT 'CAPTION_AND_METADATA',
        created_at TEXT NOT NULL,
        UNIQUE(business_profile_id, source_url)
      );

      CREATE INDEX IF NOT EXISTS idx_comp_refs_biz ON competitor_content_refs(business_profile_id, competitor_id, observed_at);

      CREATE TABLE IF NOT EXISTS creative_patterns (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        pattern_key TEXT NOT NULL,
        category TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        suitable_business_types_json TEXT NOT NULL DEFAULT '[]',
        layout_principles_json TEXT NOT NULL DEFAULT '[]',
        typography_principles_json TEXT NOT NULL DEFAULT '[]',
        asset_requirements_json TEXT NOT NULL DEFAULT '[]',
        animation_characteristics_json TEXT NOT NULL DEFAULT '[]',
        source_refs_json TEXT NOT NULL DEFAULT '[]',
        observation_date TEXT NOT NULL,
        evidence_quality TEXT NOT NULL DEFAULT 'OBSERVED_PATTERN',
        performance_evidence_json TEXT NOT NULL DEFAULT '{}',
        used_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(business_profile_id, pattern_key)
      );
    `);
    recordMigration(15, "competitor_intelligence_v15");
  }

  // Migration 16: Gemini Chromium Creative Engine & Download Watcher
  if (!isApplied(16)) {
    db.exec(`
      ALTER TABLE daily_content_configs ADD COLUMN creative_engine TEXT NOT NULL DEFAULT 'LOCAL' CHECK(creative_engine IN ('LOCAL', 'GEMINI_BROWSER', 'GEMINI_HYBRID'));

      CREATE TABLE IF NOT EXISTS gemini_generation_jobs (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        daily_content_item_id TEXT REFERENCES daily_content_items(id) ON DELETE SET NULL,
        post_id TEXT REFERENCES posts(id) ON DELETE SET NULL,
        job_type TEXT NOT NULL CHECK(job_type IN ('IMAGE', 'VIDEO', 'HYBRID_REEL')),
        creative_mode TEXT NOT NULL DEFAULT 'PROMOTIONAL',
        status TEXT NOT NULL DEFAULT 'PROMPT_READY' CHECK(status IN (
          'PROMPT_READY', 'WAITING_FOR_BROWSER', 'LOGIN_REQUIRED', 'WAITING_FOR_USER',
          'GENERATING', 'WAITING_FOR_DOWNLOAD', 'IMPORTING', 'COMPOSING',
          'COMPLETED', 'LIMIT_REACHED', 'FAILED', 'CANCELLED', 'PAUSED'
        )),
        prompt_text TEXT NOT NULL,
        video_storyboard_json TEXT NOT NULL DEFAULT '{}',
        aspect_ratio TEXT NOT NULL DEFAULT '4:5',
        duration_seconds INTEGER,
        creative_brief_json TEXT NOT NULL DEFAULT '{}',
        imported_media_ids_json TEXT NOT NULL DEFAULT '[]',
        final_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
        error_message TEXT,
        provenance_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_gemini_jobs_biz ON gemini_generation_jobs(business_profile_id, status, created_at);

      CREATE TABLE IF NOT EXISTS gemini_imported_files (
        id TEXT PRIMARY KEY,
        job_id TEXT REFERENCES gemini_generation_jobs(id) ON DELETE SET NULL,
        media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
        source_file_name TEXT NOT NULL,
        source_path TEXT NOT NULL,
        sha256_hash TEXT NOT NULL UNIQUE,
        file_size_bytes INTEGER NOT NULL,
        imported_at TEXT NOT NULL
      );
    `);
    recordMigration(16, "gemini_chromium_creative_engine_v16");
  }

  // Migration 17: Google AI Plus Capabilities, 30s Storyboard Continuity & Credit Tracking
  if (!isApplied(17)) {
    db.exec(`
      ALTER TABLE daily_content_configs ADD COLUMN plus_profile_json TEXT NOT NULL DEFAULT '{}';

      ALTER TABLE gemini_generation_jobs ADD COLUMN production_mode TEXT NOT NULL DEFAULT 'GEMINI_PLUS_DIRECT';
      ALTER TABLE gemini_generation_jobs ADD COLUMN presenter_gender TEXT;
      ALTER TABLE gemini_generation_jobs ADD COLUMN continuity_spec_json TEXT NOT NULL DEFAULT '{}';
      ALTER TABLE gemini_generation_jobs ADD COLUMN scene_prompts_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE gemini_generation_jobs ADD COLUMN quality_gate_json TEXT NOT NULL DEFAULT '{}';

      CREATE TABLE IF NOT EXISTS gemini_plus_account_state (
        id TEXT PRIMARY KEY,
        subscription_tier TEXT NOT NULL DEFAULT 'UNKNOWN',
        reasoning_models_json TEXT NOT NULL DEFAULT '[]',
        image_models_json TEXT NOT NULL DEFAULT '[]',
        video_models_json TEXT NOT NULL DEFAULT '[]',
        supported_durations_json TEXT NOT NULL DEFAULT '[8]',
        image_to_video_supported INTEGER NOT NULL DEFAULT 0,
        video_extension_supported INTEGER NOT NULL DEFAULT 0,
        video_upscale_supported INTEGER NOT NULL DEFAULT 0,
        gemini_usage_limit_note TEXT,
        flow_daily_credits INTEGER,
        flow_monthly_credits INTEGER,
        last_presenter_gender TEXT NOT NULL DEFAULT 'female',
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO gemini_plus_account_state (id, updated_at)
      VALUES ('default', datetime('now'));
    `);
    recordMigration(17, "google_ai_plus_production_v17");
  }

  // Migration 18: Dynamic AI Advertising Studio V2 (Research, Campaigns, Feedback & Correlation)
  if (!isApplied(18)) {
    db.exec(`
      ALTER TABLE gemini_generation_jobs ADD COLUMN campaign_id TEXT;
      ALTER TABLE gemini_generation_jobs ADD COLUMN correlation_id TEXT;
      ALTER TABLE gemini_generation_jobs ADD COLUMN destination TEXT NOT NULL DEFAULT 'GEMINI';
      ALTER TABLE gemini_generation_jobs ADD COLUMN audio_mode TEXT NOT NULL DEFAULT 'TALKING_PRESENTER';
      ALTER TABLE gemini_generation_jobs ADD COLUMN visual_style TEXT;
      ALTER TABLE gemini_generation_jobs ADD COLUMN story_structure TEXT;
      ALTER TABLE gemini_generation_jobs ADD COLUMN creative_concept_json TEXT NOT NULL DEFAULT '{}';
      ALTER TABLE gemini_generation_jobs ADD COLUMN final_assembled_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL;

      CREATE TABLE IF NOT EXISTS creative_research_sources (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT REFERENCES brand_profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        source_url TEXT NOT NULL,
        stream TEXT NOT NULL CHECK(stream IN ('BUSINESS_INTELLIGENCE', 'CREATIVE_INTELLIGENCE')),
        evidence_type TEXT NOT NULL CHECK(evidence_type IN ('CASE_STUDY', 'PROMPT_GUIDE', 'BEST_PRACTICE', 'OBSERVED_VISUAL', 'CAPTION_TRANSCRIPT', 'INFERRED_INTERPRETATION')),
        principles_json TEXT NOT NULL DEFAULT '[]',
        summary TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        UNIQUE(source_url)
      );

      CREATE TABLE IF NOT EXISTS creative_campaigns (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        campaign_name TEXT NOT NULL,
        concepts_json TEXT NOT NULL DEFAULT '[]',
        selected_concept_id TEXT,
        diversity_fingerprints_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'PLANNED',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS creative_feedback (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        job_id TEXT REFERENCES gemini_generation_jobs(id) ON DELETE SET NULL,
        item_id TEXT REFERENCES daily_content_items(id) ON DELETE SET NULL,
        quality_score INTEGER NOT NULL DEFAULT 3,
        usability_score INTEGER NOT NULL DEFAULT 3,
        originality_score INTEGER NOT NULL DEFAULT 3,
        visual_consistency_score INTEGER NOT NULL DEFAULT 3,
        speech_quality_score INTEGER NOT NULL DEFAULT 3,
        prompt_adherence_score INTEGER NOT NULL DEFAULT 3,
        corrections_needed TEXT NOT NULL DEFAULT '',
        accepted INTEGER NOT NULL DEFAULT 1,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
    `);
    recordMigration(18, "dynamic_ai_advertising_studio_v18");
  }

  // Migration 19: Multi-Account Gemini Browser Profiles & Login Tracking
  if (!isApplied(19)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS gemini_accounts (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        email_or_handle TEXT,
        profile_dir TEXT NOT NULL UNIQUE,
        subscription_tier TEXT NOT NULL DEFAULT 'UNKNOWN',
        state TEXT NOT NULL DEFAULT 'NOT_CONNECTED',
        is_active INTEGER NOT NULL DEFAULT 0,
        last_checked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO gemini_accounts (
        id, label, email_or_handle, profile_dir, subscription_tier, state, is_active, created_at, updated_at
      ) VALUES (
        'default-gemini', 'Primary Google AI Plus', NULL, '${geminiProfileDir().replace(/'/g, "''")}', 'UNKNOWN', 'NOT_CONNECTED', 1, datetime('now'), datetime('now')
      );
    `);
    recordMigration(19, "multi_account_gemini_v19");
  }

  // Migration 20: Granular Gemini/Flow Error Classification
  if (!isApplied(20)) {
    db.exec(`
      ALTER TABLE gemini_generation_jobs ADD COLUMN error_category TEXT NOT NULL DEFAULT 'NONE' CHECK(
        error_category IN ('NONE', 'PROVIDER_CAPACITY', 'QUOTA_EXHAUSTED', 'LOGIN_REQUIRED', 'UNSUPPORTED_MODEL', 'GENERATION_FAILED')
      );
    `);
    recordMigration(20, "gemini_error_classification_v20");
  }

  // Migration 21: Simplified Research -> ChatGPT Planning -> Gemini/Local Production Workflow
  if (!isApplied(21)) {
    const existingCols = new Set(
      (db.prepare("PRAGMA table_info(competitor_content_refs)").all() as Array<{ name: string }>).map((c) => c.name)
    );
    const colsToAdd: Array<[string, string]> = [
      ["reference_bucket", "TEXT NOT NULL DEFAULT 'COMPETITOR' CHECK(reference_bucket IN ('COMPETITOR', 'HIGH_PERFORMING', 'AI_CREATIVE'))"],
      ["creator_handle", "TEXT NOT NULL DEFAULT ''"],
      ["published_at", "TEXT"],
      ["duration_seconds", "INTEGER"],
      ["visible_metrics_json", "TEXT NOT NULL DEFAULT '{}'"],
      ["script_or_transcript", "TEXT NOT NULL DEFAULT ''"],
      ["observed_motion", "TEXT NOT NULL DEFAULT ''"],
      ["audio_characteristics", "TEXT NOT NULL DEFAULT ''"],
      ["visual_style", "TEXT NOT NULL DEFAULT ''"],
      ["marketing_objective", "TEXT NOT NULL DEFAULT ''"],
      ["business_relevance", "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, def] of colsToAdd) {
      if (!existingCols.has(col)) {
        db.exec(`ALTER TABLE competitor_content_refs ADD COLUMN ${col} ${def};`);
      }
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS creative_production_packages (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        schema_version TEXT NOT NULL DEFAULT '1.0',
        status TEXT NOT NULL DEFAULT 'PROMPT_READY' CHECK(
          status IN ('PROMPT_READY', 'IMPORTED', 'IN_PRODUCTION', 'COMPLETED')
        ),
        research_package_json TEXT NOT NULL DEFAULT '{}',
        master_prompt_text TEXT NOT NULL DEFAULT '',
        imported_package_json TEXT,
        campaign_concept TEXT NOT NULL DEFAULT '',
        gemini_job_ids_json TEXT NOT NULL DEFAULT '[]',
        daily_content_item_ids_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_prod_pkg_biz ON creative_production_packages(business_profile_id, created_at);
    `);
    recordMigration(21, "simplified_chatgpt_gemini_workflow_v21");
  }

  // Migration 22: Automatic Daily Production State Machine & Credit Budget Protection
  if (!isApplied(22)) {
    const cfgCols = new Set(
      (db.prepare("PRAGMA table_info(daily_content_configs)").all() as Array<{ name: string }>).map((c) => c.name)
    );
    const cfgAdd: Array<[string, string]> = [
      ["creative_style", "TEXT NOT NULL DEFAULT 'AUTO'"],
      ["daily_credit_budget", "INTEGER NOT NULL DEFAULT 50"],
      ["local_fallback_enabled", "INTEGER NOT NULL DEFAULT 0"],
    ];
    for (const [col, def] of cfgAdd) {
      if (!cfgCols.has(col)) {
        db.exec(`ALTER TABLE daily_content_configs ADD COLUMN ${col} ${def};`);
      }
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS daily_production_runs (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        target_date TEXT NOT NULL,
        package_id TEXT REFERENCES creative_production_packages(id) ON DELETE SET NULL,
        state TEXT NOT NULL DEFAULT 'RESEARCHING' CHECK(
          state IN (
            'RESEARCHING', 'PLANNING', 'PROMPTS_READY', 'GENERATING',
            'ACTION_REQUIRED', 'WAITING_FOR_CREDITS', 'WAITING_FOR_DOWNLOAD',
            'VALIDATING', 'ASSEMBLING', 'READY_FOR_REVIEW', 'FAILED'
          )
        ),
        idea_source TEXT NOT NULL DEFAULT 'AUTO' CHECK(idea_source IN ('AUTO', 'MANUAL')),
        selected_idea TEXT NOT NULL DEFAULT '',
        objective TEXT NOT NULL DEFAULT '',
        credit_budget INTEGER NOT NULL DEFAULT 50,
        credits_reserved INTEGER NOT NULL DEFAULT 0,
        credits_spent INTEGER NOT NULL DEFAULT 0,
        action_required_reason TEXT,
        error_message TEXT,
        timings_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(business_profile_id, target_date)
      );

      CREATE INDEX IF NOT EXISTS idx_daily_prod_runs_state ON daily_production_runs(state, target_date);
    `);
    recordMigration(22, "automatic_daily_production_state_v22");
  }

  // Migration 23: Permanent Topic Manager & Automatic Topic Mode
  if (!isApplied(23)) {
    const cfgCols = new Set(
      (db.prepare("PRAGMA table_info(daily_content_configs)").all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (!cfgCols.has("topic_mode_enabled")) {
      db.exec(`ALTER TABLE daily_content_configs ADD COLUMN topic_mode_enabled INTEGER NOT NULL DEFAULT 0;`);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS topic_queue (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT NOT NULL REFERENCES brand_profiles(id) ON DELETE CASCADE,
        schema_version TEXT NOT NULL DEFAULT 'mission60.v1',
        campaign_key TEXT NOT NULL DEFAULT 'CUSTOM',
        original_day INTEGER,
        topic_id TEXT NOT NULL,
        topic_slug TEXT NOT NULL DEFAULT '',
        phase TEXT NOT NULL DEFAULT '',
        audience TEXT NOT NULL DEFAULT '',
        topic TEXT NOT NULL,
        learning_goal TEXT NOT NULL DEFAULT '',
        objective TEXT NOT NULL DEFAULT '',
        cta TEXT NOT NULL DEFAULT '',
        language TEXT NOT NULL DEFAULT 'hi-en',
        voice_gender TEXT NOT NULL DEFAULT 'AUTO',
        audio_mode TEXT NOT NULL DEFAULT '',
        content_type TEXT NOT NULL DEFAULT 'BOTH' CHECK(content_type IN ('IMAGE', 'REEL', 'BOTH')),
        image_ratio TEXT NOT NULL DEFAULT '4:5',
        scene_duration_sec INTEGER NOT NULL DEFAULT 8,
        raw_reel_duration_sec INTEGER NOT NULL DEFAULT 32,
        target_reel_duration_sec INTEGER NOT NULL DEFAULT 30,
        style TEXT NOT NULL DEFAULT '',
        palette TEXT NOT NULL DEFAULT '',
        visual_concept TEXT NOT NULL DEFAULT '',
        caption TEXT NOT NULL DEFAULT '',
        hashtags TEXT NOT NULL DEFAULT '',
        alt_text TEXT NOT NULL DEFAULT '',
        source_ids TEXT NOT NULL DEFAULT '',
        source_urls TEXT NOT NULL DEFAULT '',
        content_hash TEXT NOT NULL,
        image_prompt TEXT NOT NULL DEFAULT '',
        master_script TEXT NOT NULL DEFAULT '',
        video_prompt TEXT NOT NULL DEFAULT '',
        continuity_profile TEXT NOT NULL DEFAULT '',
        chatgpt_refinement_prompt TEXT NOT NULL DEFAULT '',
        scene_1_prompt TEXT NOT NULL DEFAULT '',
        scene_2_prompt TEXT NOT NULL DEFAULT '',
        scene_3_prompt TEXT NOT NULL DEFAULT '',
        scene_4_prompt TEXT NOT NULL DEFAULT '',
        prompt_revision INTEGER NOT NULL DEFAULT 1,
        active_prompt_revision INTEGER,
        queue_position INTEGER NOT NULL,
        priority INTEGER NOT NULL DEFAULT 0,
        scheduled_date TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(
          status IN (
            'PENDING', 'NEEDS_PLANNING', 'READY', 'SCHEDULED', 'IN_PROGRESS',
            'WAITING_FOR_CREDITS', 'ACTION_REQUIRED', 'PARTIALLY_COMPLETED',
            'COMPLETED', 'PAUSED', 'SKIPPED', 'FAILED'
          )
        ),
        image_status TEXT NOT NULL DEFAULT 'PENDING',
        scene_statuses_json TEXT NOT NULL DEFAULT '["PENDING","PENDING","PENDING","PENDING"]',
        image_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
        scene_media_ids_json TEXT NOT NULL DEFAULT '[null,null,null,null]',
        final_reel_media_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
        daily_content_item_ids_json TEXT NOT NULL DEFAULT '[]',
        gemini_job_ids_json TEXT NOT NULL DEFAULT '[]',
        action_required_reason TEXT,
        is_test_artifact INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(business_profile_id, topic_id)
      );

      CREATE INDEX IF NOT EXISTS idx_topic_queue_biz_pos ON topic_queue(business_profile_id, archived, queue_position);
      CREATE INDEX IF NOT EXISTS idx_topic_queue_sched ON topic_queue(business_profile_id, scheduled_date, status);
    `);
    recordMigration(23, "permanent_topic_manager_v23");
  }

  if (!isApplied(24)) {
    const dcCols = db.prepare("PRAGMA table_info(daily_content_configs)").all() as Array<{ name: string }>;
    const existingDc = new Set(dcCols.map((c) => c.name));
    if (!existingDc.has("auto_image_enabled")) {
      db.exec("ALTER TABLE daily_content_configs ADD COLUMN auto_image_enabled INTEGER NOT NULL DEFAULT 1");
    }
    if (!existingDc.has("auto_reel_enabled")) {
      db.exec("ALTER TABLE daily_content_configs ADD COLUMN auto_reel_enabled INTEGER NOT NULL DEFAULT 1");
    }
    recordMigration(24, "topic_mode_auto_toggles_v24");
  }

  if (!isApplied(25)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS gemini_watermark_jobs (
        id TEXT PRIMARY KEY,
        job_id TEXT REFERENCES gemini_generation_jobs(id) ON DELETE SET NULL,
        media_asset_id TEXT REFERENCES media_assets(id) ON DELETE SET NULL,
        kind TEXT NOT NULL CHECK(kind IN ('image', 'video')),
        source_file_name TEXT NOT NULL,
        source_path TEXT NOT NULL,
        processed_file_path TEXT,
        sha256_hash TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'DOWNLOADED' CHECK(
          status IN (
            'DOWNLOADED',
            'WATERMARK_PROCESSING',
            'WATERMARK_VERIFICATION',
            'MEDIA_LIBRARY_IMPORT',
            'PENDING_APPROVAL',
            'WATERMARK_PROCESSING_FAILED',
            'WATERMARK_VERIFICATION_FAILED',
            'ACTION_REQUIRED'
          )
        ),
        error_message TEXT,
        meta_json TEXT NOT NULL DEFAULT '{}',
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_gwm_jobs_status ON gemini_watermark_jobs(status, updated_at);
    `);

    const impCols = new Set(
      (db.prepare("PRAGMA table_info(gemini_imported_files)").all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (!impCols.has("watermark_status")) {
      db.exec("ALTER TABLE gemini_imported_files ADD COLUMN watermark_status TEXT NOT NULL DEFAULT 'MEDIA_LIBRARY_IMPORT'");
    }
    if (!impCols.has("watermark_meta_json")) {
      db.exec("ALTER TABLE gemini_imported_files ADD COLUMN watermark_meta_json TEXT NOT NULL DEFAULT '{}'");
    }
    recordMigration(25, "automatic_gemini_watermark_removal_v25");
  }

  if (!isApplied(26)) {
    const tqCols = new Set(
      (db.prepare("PRAGMA table_info(topic_queue)").all() as Array<{ name: string }>).map((c) => c.name)
    );
    const colsToAdd: Array<[string, string]> = [
      ["reel_workflow_mode", "TEXT NOT NULL DEFAULT 'OMNI_CONTINUOUS'"],
      ["flow_project_url", "TEXT"],
      ["extension_plan_json", "TEXT NOT NULL DEFAULT '[]'"],
      ["extension_statuses_json", "TEXT NOT NULL DEFAULT '[]'"],
      ["qa_report_json", "TEXT NOT NULL DEFAULT '{}'"],
    ];
    for (const [col, def] of colsToAdd) {
      if (!tqCols.has(col)) {
        db.exec(`ALTER TABLE topic_queue ADD COLUMN ${col} ${def};`);
      }
    }
    recordMigration(26, "omni_continuous_extend_v26");
  }

  if (!isApplied(27)) {
    const maCols = new Set(
      (db.prepare("PRAGMA table_info(media_assets)").all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (!maCols.has("deleted_at")) {
      db.exec("ALTER TABLE media_assets ADD COLUMN deleted_at TEXT;");
    }
    if (!maCols.has("is_brand_asset")) {
      db.exec("ALTER TABLE media_assets ADD COLUMN is_brand_asset INTEGER NOT NULL DEFAULT 0;");
    }
    db.exec("CREATE INDEX IF NOT EXISTS idx_media_deleted_at ON media_assets(deleted_at);");

    db.exec(`
      CREATE TABLE IF NOT EXISTS brand_assets (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT REFERENCES brand_profiles(id) ON DELETE SET NULL,
        media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
        brand_name TEXT NOT NULL,
        asset_name TEXT NOT NULL,
        has_transparency INTEGER NOT NULL DEFAULT 0,
        usage_notes TEXT NOT NULL DEFAULT '',
        is_default INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_brand_assets_biz ON brand_assets(business_profile_id, archived, is_default);

      CREATE TABLE IF NOT EXISTS creation_records (
        id TEXT PRIMARY KEY,
        business_profile_id TEXT REFERENCES brand_profiles(id) ON DELETE SET NULL,
        mode TEXT NOT NULL CHECK(mode IN ('RESEARCH', 'DIRECT_PROMPT', 'VISUAL_DESIGN')),
        platform TEXT NOT NULL,
        format TEXT NOT NULL,
        objective TEXT NOT NULL DEFAULT '',
        branding_enabled INTEGER NOT NULL DEFAULT 0,
        brand_asset_id TEXT REFERENCES brand_assets(id) ON DELETE SET NULL,
        original_prompt TEXT NOT NULL DEFAULT '',
        universal_logo_instruction_version TEXT NOT NULL DEFAULT '',
        combined_prompt TEXT NOT NULL DEFAULT '',
        provider TEXT NOT NULL DEFAULT 'GEMINI',
        reference_attached INTEGER NOT NULL DEFAULT 0,
        overlay_status TEXT NOT NULL DEFAULT 'NOT_APPLIED',
        output_media_ids_json TEXT NOT NULL DEFAULT '[]',
        post_id TEXT REFERENCES posts(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_creation_records_biz ON creation_records(business_profile_id, created_at);
    `);

    recordMigration(27, "unified_creation_brand_assets_v27");
  }

  // Migration 28: publishing policy (owner decisions) + notifications
  if (!isApplied(28)) {
    const pcCols = new Set(
      (db.prepare("PRAGMA table_info(publishing_controls)").all() as Array<{ name: string }>).map((c) => c.name)
    );
    // DIRECT = owner's instructions schedule without an approval step; REQUIRED = every post needs approval.
    if (!pcCols.has("approval_mode")) {
      db.exec("ALTER TABLE publishing_controls ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'DIRECT';");
    }
    if (!pcCols.has("auto_publish_daily")) {
      db.exec("ALTER TABLE publishing_controls ADD COLUMN auto_publish_daily INTEGER NOT NULL DEFAULT 1;");
    }
    if (!pcCols.has("timezone")) {
      db.exec("ALTER TABLE publishing_controls ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata';");
    }
    // Auto-publish only applies to daily content created from this moment on, so an existing
    // review backlog is never scheduled by surprise. Updated whenever auto-publish is switched on.
    if (!pcCols.has("auto_publish_since")) {
      db.exec("ALTER TABLE publishing_controls ADD COLUMN auto_publish_since TEXT;");
      db.prepare("UPDATE publishing_controls SET auto_publish_since = ?").run(new Date().toISOString());
    }
    if (!pcCols.has("daily_slots_json")) {
      db.exec(`ALTER TABLE publishing_controls ADD COLUMN daily_slots_json TEXT NOT NULL DEFAULT '["10:00","18:00"]';`);
    }
    db.exec(`
      INSERT OR IGNORE INTO publishing_controls (id, emergency_stop, reason, updated_at)
      VALUES ('global', 0, '', datetime('now'));

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        severity TEXT NOT NULL DEFAULT 'INFO' CHECK(severity IN ('INFO', 'WARNING', 'ERROR')),
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        entity_type TEXT,
        entity_id TEXT,
        dedupe_key TEXT UNIQUE,
        created_at TEXT NOT NULL,
        read_at TEXT,
        delivered_telegram_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(read_at, created_at);
    `);
    recordMigration(28, "publishing_policy_notifications_v28");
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
