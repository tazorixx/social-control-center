import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { LeaseManager } from "@/worker/lease-manager";
import { WorkerRunner } from "@/worker/runner";
import { JobService } from "@/lib/services/job";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { MockPublishingProvider } from "@/lib/publishing/mock-provider";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

describe("Worker Data Integrity & State Rollup", () => {
  let db: DatabaseSync;
  let leaseManager: LeaseManager;

  beforeEach(() => {
    db = initDatabase(":memory:");
    leaseManager = new LeaseManager(db);
  });

  afterEach(() => {
    closeDatabase();
    ProviderRegistry.clear();
  });

  it("should roll up parent post status to PARTIALLY_PUBLISHED when some variants succeed and others fail", () => {
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-multi', 'Multi Platform Post', 'Omnichannel Message', 'SCHEDULED', ?, ?)
    `).run(now, now);

    const platforms = ["x", "linkedin", "facebook"];
    platforms.forEach((p, idx) => {
      db.prepare(`
        INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
        VALUES (?, 'post-multi', ?, ?, ?, ?)
      `).run(`var-${p}`, p, `${p} content`, now, now);

      db.prepare(`
        INSERT INTO publishing_jobs (
          id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
        ) VALUES (?, 'post-multi', ?, ?, 'QUEUED', ?, ?, ?, ?)
      `).run(`job-${p}`, `var-${p}`, p, `key-${p}`, now, now, now);
    });

    // 1. Claim and complete 'x' as SUCCEEDED
    const claimX = leaseManager.claimDueJob("worker-1", 30);
    expect(claimX?.id).toBe("job-x");
    leaseManager.completeJob(
      "job-x",
      claimX!.leaseToken,
      { success: true, isRetryable: false, externalPostId: "ext-x-123", httpStatus: 200, durationMs: 40, rawResponse: {} },
      1
    );

    // After 1 succeeded and 2 queued, post status is still SCHEDULED
    let post = db.prepare(`SELECT status FROM posts WHERE id = 'post-multi'`).get() as { status: string };
    expect(post.status).toBe("SCHEDULED");

    // 2. Claim and fail 'linkedin' as PERMANENTLY_FAILED
    const claimLi = leaseManager.claimDueJob("worker-1", 30);
    expect(claimLi?.id).toBe("job-linkedin");
    leaseManager.failJob(
      "job-linkedin",
      claimLi!.leaseToken,
      { success: false, isRetryable: false, errorCode: "AUTH_EXPIRED", errorMessage: "Token invalid", httpStatus: 401, durationMs: 25, rawResponse: {} },
      "PERMANENTLY_FAILED",
      null,
      1
    );

    // With 1 SUCCEEDED, 1 PERMANENTLY_FAILED, and 1 QUEUED -> has failure and success -> PARTIALLY_PUBLISHED
    post = db.prepare(`SELECT status FROM posts WHERE id = 'post-multi'`).get() as { status: string };
    expect(post.status).toBe("PARTIALLY_PUBLISHED");

    // 3. Claim and complete 'facebook' as SUCCEEDED
    const claimFb = leaseManager.claimDueJob("worker-1", 30);
    expect(claimFb?.id).toBe("job-facebook");
    leaseManager.completeJob(
      "job-facebook",
      claimFb!.leaseToken,
      { success: true, isRetryable: false, externalPostId: "ext-fb-456", httpStatus: 200, durationMs: 35, rawResponse: {} },
      1
    );

    // Final state: 2 SUCCEEDED, 1 PERMANENTLY_FAILED -> PARTIALLY_PUBLISHED
    post = db.prepare(`SELECT status FROM posts WHERE id = 'post-multi'`).get() as { status: string };
    expect(post.status).toBe("PARTIALLY_PUBLISHED");
  });

  it("should roll up parent post status to PUBLISHED when all variants succeed", () => {
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-all-ok', 'All Ok Post', 'Content', 'SCHEDULED', ?, ?)
    `).run(now, now);

    ["x", "linkedin"].forEach((p) => {
      db.prepare(`
        INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
        VALUES (?, 'post-all-ok', ?, ?, ?, ?)
      `).run(`var-${p}`, p, `${p} content`, now, now);

      db.prepare(`
        INSERT INTO publishing_jobs (
          id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
        ) VALUES (?, 'post-all-ok', ?, ?, 'QUEUED', ?, ?, ?, ?)
      `).run(`job-${p}`, `var-${p}`, p, `key-${p}`, now, now, now);
    });

    const c1 = leaseManager.claimDueJob("worker-1", 30);
    leaseManager.completeJob("job-x", c1!.leaseToken, { success: true, isRetryable: false, externalPostId: "x-1", httpStatus: 200, durationMs: 20, rawResponse: {} }, 1);

    const c2 = leaseManager.claimDueJob("worker-1", 30);
    leaseManager.completeJob("job-linkedin", c2!.leaseToken, { success: true, isRetryable: false, externalPostId: "li-1", httpStatus: 200, durationMs: 20, rawResponse: {} }, 1);

    const post = db.prepare(`SELECT status FROM posts WHERE id = 'post-all-ok'`).get() as { status: string };
    expect(post.status).toBe("PUBLISHED");
  });

  it("should prevent execution when a scheduled job is cancelled", async () => {
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-cancel', 'To Cancel', 'Content', 'SCHEDULED', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-cancel', 'post-cancel', 'x', 'Content', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
      ) VALUES ('job-cancel', 'post-cancel', 'var-cancel', 'x', 'QUEUED', 'key-canc', ?, ?, ?)
    `).run(now, now, now);

    // Cancel the job
    const cancelled = JobService.cancelJob("job-cancel");
    expect(cancelled).not.toBeNull();
    expect(cancelled?.status).toBe("CANCELLED");

    const job = JobService.getJobById("job-cancel");
    expect(job?.status).toBe("CANCELLED");

    // Worker should find 0 due jobs to claim
    const claimed = leaseManager.claimDueJob("worker-1", 30);
    expect(claimed).toBeNull();
  });

  it("should preserve job states and attempts across process restart / database reconnect", () => {
    const tmpDbPath = path.join(process.cwd(), "data", `test_restart_${Date.now()}.db`);
    try {
      // 1. Initial connection
      let diskDb = initDatabase(tmpDbPath);
      const diskLease = new LeaseManager(diskDb);
      const now = new Date().toISOString();

      diskDb.prepare(`
        INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
        VALUES ('post-restart', 'Restart Post', 'Content', 'SCHEDULED', ?, ?)
      `).run(now, now);

      diskDb.prepare(`
        INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
        VALUES ('var-restart', 'post-restart', 'x', 'Content', ?, ?)
      `).run(now, now);

      diskDb.prepare(`
        INSERT INTO publishing_jobs (
          id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
        ) VALUES ('job-restart', 'post-restart', 'var-restart', 'x', 'QUEUED', 'key-rest', ?, ?, ?)
      `).run(now, now, now);

      const claim = diskLease.claimDueJob("worker-persist", 30);
      expect(claim).not.toBeNull();

      diskLease.completeJob(
        "job-restart",
        claim!.leaseToken,
        { success: true, isRetryable: false, externalPostId: "ext-persisted-999", httpStatus: 200, durationMs: 42, rawResponse: { ack: true } },
        1
      );

      // Simulate crash / restart: close DB
      closeDatabase();

      // 2. Re-open database
      diskDb = initDatabase(tmpDbPath);

      const job = diskDb.prepare(`SELECT status, external_post_id, attempts_count FROM publishing_jobs WHERE id = 'job-restart'`).get() as {
        status: string;
        external_post_id: string;
        attempts_count: number;
      };
      expect(job.status).toBe("SUCCEEDED");
      expect(job.external_post_id).toBe("ext-persisted-999");
      expect(job.attempts_count).toBe(1);

      const attempts = diskDb.prepare(`SELECT attempt_number, status, http_status, duration_ms FROM publishing_attempts WHERE job_id = 'job-restart'`).all() as Array<{
        attempt_number: number;
        status: string;
        http_status: number;
        duration_ms: number;
      }>;
      expect(attempts.length).toBe(1);
      expect(attempts[0].attempt_number).toBe(1);
      expect(attempts[0].status).toBe("SUCCESS");
      expect(attempts[0].http_status).toBe(200);
      expect(attempts[0].duration_ms).toBe(42);
    } finally {
      closeDatabase();
      // Clean up temp file
      if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
      if (fs.existsSync(`${tmpDbPath}-wal`)) fs.unlinkSync(`${tmpDbPath}-wal`);
      if (fs.existsSync(`${tmpDbPath}-shm`)) fs.unlinkSync(`${tmpDbPath}-shm`);
    }
  });
});
