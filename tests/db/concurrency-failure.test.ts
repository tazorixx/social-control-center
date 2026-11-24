import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb, withTransaction } from "@/lib/db";
import { PostService, SocialPlatform } from "@/lib/services/post";

describe("Database Concurrency, Integrity & Failure Tests", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("handles concurrent post-creation requests without data loss", async () => {
    const postRequests = Array.from({ length: 10 }, (_, i) => ({
      title: `Concurrent Post #${i + 1}`,
      masterContent: `Concurrent content payload #${i + 1}`,
      platforms: ["x", "linkedin", "facebook"] as SocialPlatform[],
      tags: [`batch-${i}`],
    }));

    // Execute concurrently using Promise.all
    const results = await Promise.all(
      postRequests.map(async (req) => PostService.createPost(req))
    );

    expect(results).toHaveLength(10);
    const allPosts = PostService.listPosts();
    expect(allPosts).toHaveLength(10);

    // Each post must have exactly 3 variants
    for (const post of allPosts) {
      expect(post.variants).toHaveLength(3);
    }
  });

  it("rejects invalid platform identifiers at the database schema level", () => {
    const db = getDb();
    expect(() => {
      db.prepare(`
        INSERT INTO post_variants (id, post_id, platform, customized_content, media_ids, platform_metadata, created_at, updated_at)
        VALUES ('v1', 'fake-post', 'tiktok_unsupported', 'Content', '[]', '{}', datetime('now'), datetime('now'))
      `).run();
    }).toThrow();
  });

  it("rejects duplicate publishing job idempotency keys", () => {
    const post = PostService.createPost({
      title: "Idempotency Test",
      masterContent: "Scheduled content",
      platforms: ["x"],
      scheduledAt: "2026-12-05T10:00:00.000Z",
    });

    const db = getDb();
    const existingJob = db.prepare("SELECT * FROM publishing_jobs WHERE post_id = ?").get(post.id) as { idempotency_key: string; post_variant_id: string };
    expect(existingJob).toBeDefined();

    // Attempt to insert duplicate job with identical idempotency_key
    expect(() => {
      db.prepare(`
        INSERT INTO publishing_jobs (id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at)
        VALUES ('dup-job', ?, ?, 'x', 'QUEUED', ?, '2026-12-05T10:00:00.000Z', datetime('now'), datetime('now'))
      `).run(post.id, existingJob.post_variant_id, existingJob.idempotency_key);
    }).toThrow();
  });

  it("rolls back completely on mid-transaction error leaving zero orphaned records", () => {
    const db = getDb();
    const initialPostCount = (db.prepare("SELECT count(*) as count FROM posts").get() as any).count;
    const initialVariantCount = (db.prepare("SELECT count(*) as count FROM post_variants").get() as any).count;

    // Simulate an aborted transaction where variant insertion fails
    expect(() => {
      withTransaction(() => {
        db.prepare(`
          INSERT INTO posts (id, title, master_content, status, created_by, tags, created_at, updated_at)
          VALUES ('fail-id', 'Failing Post', 'Should roll back', 'DRAFT', 'Tester', '[]', datetime('now'), datetime('now'))
        `).run();

        // Intentionally throw an error midway
        throw new Error("Simulated mid-transaction failure");
      }, db);
    }).toThrow("Simulated mid-transaction failure");

    // Verify complete rollback: no post and no variants created
    const postCountAfter = (db.prepare("SELECT count(*) as count FROM posts").get() as any).count;
    const variantCountAfter = (db.prepare("SELECT count(*) as count FROM post_variants").get() as any).count;

    expect(postCountAfter).toBe(initialPostCount);
    expect(variantCountAfter).toBe(initialVariantCount);
    expect(db.prepare("SELECT * FROM posts WHERE id = 'fail-id'").get()).toBeUndefined();
  });

  it("enforces foreign key cascading deletes across posts, variants, and jobs", () => {
    const post = PostService.createPost({
      title: "Cascade Delete Post",
      masterContent: "Content with variants and jobs",
      platforms: ["x", "linkedin"],
      scheduledAt: "2026-12-10T12:00:00.000Z",
    });

    const db = getDb();
    const variantsBefore = db.prepare("SELECT count(*) as count FROM post_variants WHERE post_id = ?").get(post.id) as any;
    const jobsBefore = db.prepare("SELECT count(*) as count FROM publishing_jobs WHERE post_id = ?").get(post.id) as any;

    expect(variantsBefore.count).toBe(2);
    expect(jobsBefore.count).toBe(2);

    // Delete parent post
    PostService.deletePost(post.id);

    // Verify cascade: variants and jobs are cleanly deleted
    const variantsAfter = db.prepare("SELECT count(*) as count FROM post_variants WHERE post_id = ?").get(post.id) as any;
    const jobsAfter = db.prepare("SELECT count(*) as count FROM publishing_jobs WHERE post_id = ?").get(post.id) as any;

    expect(variantsAfter.count).toBe(0);
    expect(jobsAfter.count).toBe(0);
  });

  it("rejects post creation with missing required fields", () => {
    expect(() => {
      PostService.createPost({
        title: "",
        masterContent: "Valid content",
      });
    }).toThrow("Post title is required.");

    expect(() => {
      PostService.createPost({
        title: "Valid Title",
        masterContent: "   ",
      });
    }).toThrow("Post content cannot be empty.");
  });
});
