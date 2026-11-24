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
});
