import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "../../src/lib/db";
import { DatabaseSync } from "node:sqlite";

describe("Embedded SQLite Database", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    // In-memory isolated database for tests
    db = initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("should initialize all required tables without error", () => {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
      .all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    expect(tableNames).toContain("social_accounts");
    expect(tableNames).toContain("posts");
    expect(tableNames).toContain("post_variants");
    expect(tableNames).toContain("media_assets");
    expect(tableNames).toContain("publishing_jobs");
    expect(tableNames).toContain("publishing_attempts");
    expect(tableNames).toContain("analytics_snapshots");
  });

  it("should enforce platform check constraints on social_accounts", () => {
    const now = new Date().toISOString();
    expect(() => {
      db.prepare(`
        INSERT INTO social_accounts (id, platform, account_name, account_handle, encrypted_access_token, created_at, updated_at)
        VALUES ('acc-1', 'myspace', 'MySpace User', '@myspace', 'enc_token', ?, ?)
      `).run(now, now);
    }).toThrow();
  });

  it("should insert and retrieve posts and variants with relational integrity", () => {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-1', 'Product Launch', 'Excited to announce our new AI feature!', 'DRAFT', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-1', 'post-1', 'x', 'Excited to announce our new AI feature! #AI #Launch', ?, ?)
    `).run(now, now);

    const post = db.prepare("SELECT * FROM posts WHERE id = 'post-1'").get() as any;
    expect(post).toBeDefined();
    expect(post.title).toBe("Product Launch");
    expect(post.status).toBe("DRAFT");

    const variant = db.prepare("SELECT * FROM post_variants WHERE post_id = 'post-1'").get() as any;
    expect(variant).toBeDefined();
    expect(variant.platform).toBe("x");
    expect(variant.customized_content).toContain("#AI");
  });

  it("should enforce unique idempotency_key on publishing_jobs", () => {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, title, master_content, created_at, updated_at)
      VALUES ('post-2', 'Test Post', 'Content', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-2', 'post-2', 'linkedin', 'Content', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO publishing_jobs (id, post_variant_id, status, idempotency_key, run_at, created_at, updated_at)
      VALUES ('job-1', 'var-2', 'QUEUED', 'unique-key-123', ?, ?, ?)
    `).run(now, now, now);

    // Duplicate idempotency_key must throw
    expect(() => {
      db.prepare(`
        INSERT INTO publishing_jobs (id, post_variant_id, status, idempotency_key, run_at, created_at, updated_at)
        VALUES ('job-2', 'var-2', 'QUEUED', 'unique-key-123', ?, ?, ?)
      `).run(now, now, now);
    }).toThrow();
  });

  it("should support Migration 4 publishing_jobs lifecycle statuses and fencing tokens", () => {
    const now = new Date().toISOString();
    const statuses = [
      "QUEUED",
      "PROCESSING",
      "SUCCEEDED",
      "RETRY_WAIT",
      "NEEDS_ATTENTION",
      "PERMANENTLY_FAILED",
      "CANCELLED",
      "OUTCOME_UNKNOWN",
    ];

    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-m4', 'M4 Test', 'Content', 'PARTIALLY_PUBLISHED', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-m4', 'post-m4', 'x', 'Content', ?, ?)
    `).run(now, now);

    for (let i = 0; i < statuses.length; i++) {
      const status = statuses[i];
      const jobId = `job-m4-${i}`;
      db.prepare(`
        INSERT INTO publishing_jobs (
          id, post_id, post_variant_id, platform, status, idempotency_key,
          run_at, payload, lease_owner, lease_token, created_at, updated_at
        ) VALUES (?, 'post-m4', 'var-m4', 'x', ?, ?, ?, '{"test":true}', 'worker-1', 1, ?, ?)
      `).run(jobId, status, `key-m4-${i}`, now, now, now);

      const row = db.prepare("SELECT status, lease_token, payload FROM publishing_jobs WHERE id = ?").get(jobId) as any;
      expect(row.status).toBe(status);
      expect(row.lease_token).toBe(1);
      expect(row.payload).toBe('{"test":true}');
    }

    // Invalid status must throw
    expect(() => {
      db.prepare(`
        INSERT INTO publishing_jobs (id, post_variant_id, status, idempotency_key, run_at, created_at, updated_at)
        VALUES ('job-invalid', 'var-m4', 'INVALID_STATUS', 'key-inv', ?, ?, ?)
      `).run(now, now, now);
    }).toThrow();
  });

  it("should record and query worker_heartbeats", () => {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO worker_heartbeats (worker_id, hostname, pid, status, active_jobs_count, started_at, last_heartbeat_at)
      VALUES ('worker-test-1', 'localhost', 1234, 'HEALTHY', 2, ?, ?)
    `).run(now, now);

    const hb = db.prepare("SELECT * FROM worker_heartbeats WHERE worker_id = 'worker-test-1'").get() as any;
    expect(hb).toBeDefined();
    expect(hb.status).toBe("HEALTHY");
    expect(hb.pid).toBe(1234);
    expect(hb.active_jobs_count).toBe(2);
  });
});

