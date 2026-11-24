import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { LeaseManager } from "@/worker/lease-manager";
import { DatabaseSync } from "node:sqlite";

describe("LeaseManager — Atomic Leasing & Fencing Tokens", () => {
  let db: DatabaseSync;
  let leaseManager: LeaseManager;

  beforeEach(() => {
    db = initDatabase(":memory:");
    leaseManager = new LeaseManager(db);

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-1', 'Test Post', 'Master Content', 'SCHEDULED', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-1', 'post-1', 'x', 'Custom Content', ?, ?)
    `).run(now, now);
  });

  afterEach(() => {
    closeDatabase();
  });

  it("should claim due jobs and increment fencing token monotonically", () => {
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
      ) VALUES ('job-due', 'post-1', 'var-1', 'x', 'QUEUED', 'key-due-1', ?, ?, ?)
    `).run(pastTime, now, now);

    const claimed = leaseManager.claimDueJob("worker-alpha", 30);
    expect(claimed).not.toBeNull();
    expect(claimed?.id).toBe("job-due");
    expect(claimed?.status).toBe("PROCESSING");
    expect(claimed?.leaseOwner).toBe("worker-alpha");
    expect(claimed?.leaseToken).toBe(1);
    expect(claimed?.attemptsCount).toBe(1);

    // Second claim should find nothing due
    const secondClaim = leaseManager.claimDueJob("worker-beta", 30);
    expect(secondClaim).toBeNull();
  });

  it("should not claim future jobs whose run_at has not arrived", () => {
    const futureTime = new Date(Date.now() + 60000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
      ) VALUES ('job-future', 'post-1', 'var-1', 'x', 'QUEUED', 'key-fut-1', ?, ?, ?)
    `).run(futureTime, now, now);

    const claimed = leaseManager.claimDueJob("worker-alpha", 30);
    expect(claimed).toBeNull();
  });

  it("should reclaim expired leases when another worker stalled or crashed", () => {
    const pastTime = new Date(Date.now() - 60000).toISOString();
    const expiredLease = new Date(Date.now() - 1000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key,
        run_at, lease_owner, lease_token, lease_expires_at, created_at, updated_at
      ) VALUES ('job-expired', 'post-1', 'var-1', 'x', 'PROCESSING', 'key-exp-1', ?, 'worker-dead', 1, ?, ?, ?)
    `).run(pastTime, expiredLease, now, now);

    const reclaimed = leaseManager.claimDueJob("worker-survivor", 30);
    expect(reclaimed).not.toBeNull();
    expect(reclaimed?.id).toBe("job-expired");
    expect(reclaimed?.leaseOwner).toBe("worker-survivor");
    expect(reclaimed?.leaseToken).toBe(2); // Fencing token incremented!
  });

  it("should reject completion if fencing token is stale (old worker waking after lease reclaimed)", () => {
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
      ) VALUES ('job-fencing', 'post-1', 'var-1', 'x', 'QUEUED', 'key-fence-1', ?, ?, ?)
    `).run(pastTime, now, now);

    // Worker A claims with token = 1
    const jobA = leaseManager.claimDueJob("worker-A", 1);
    expect(jobA?.leaseToken).toBe(1);

    // Time passes, lease expires, Worker B reclaims with token = 2
    const expiredLease = new Date(Date.now() - 5000).toISOString();
    db.prepare("UPDATE publishing_jobs SET lease_expires_at = ? WHERE id = 'job-fencing'").run(expiredLease);
    const jobB = leaseManager.claimDueJob("worker-B", 30);
    expect(jobB?.leaseToken).toBe(2);

    // Worker A wakes up and attempts to complete with its stale token = 1
    const aCompleted = leaseManager.completeJob(
      "job-fencing",
      1, // Stale token!
      {
        success: true,
        httpStatus: 200,
        externalPostId: "ext-stale",
        rawResponse: {},
        durationMs: 10,
        isRetryable: false,
      },
      1
    );
    expect(aCompleted).toBe(false); // Fencing token protected DB!

    // Verify DB still shows PROCESSING owned by worker-B with token 2
    const current = db.prepare("SELECT status, lease_owner, lease_token FROM publishing_jobs WHERE id = 'job-fencing'").get() as any;
    expect(current.status).toBe("PROCESSING");
    expect(current.lease_owner).toBe("worker-B");
    expect(current.lease_token).toBe(2);

    // Worker B completes with token = 2
    const bCompleted = leaseManager.completeJob(
      "job-fencing",
      2, // Valid token
      {
        success: true,
        httpStatus: 200,
        externalPostId: "ext-valid-b",
        rawResponse: {},
        durationMs: 10,
        isRetryable: false,
      },
      2
    );
    expect(bCompleted).toBe(true);

    const finalJob = db.prepare("SELECT status, external_post_id FROM publishing_jobs WHERE id = 'job-fencing'").get() as any;
    expect(finalJob.status).toBe("SUCCEEDED");
    expect(finalJob.external_post_id).toBe("ext-valid-b");
  });

  it("should extend lease via heartbeatJob", () => {
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
      ) VALUES ('job-hb', 'post-1', 'var-1', 'x', 'QUEUED', 'key-hb-1', ?, ?, ?)
    `).run(pastTime, now, now);

    const job = leaseManager.claimDueJob("worker-hb", 10)!;
    const initialExpiresAt = job.leaseExpiresAt;

    const beatSuccess = leaseManager.heartbeatJob(job.id, job.leaseToken, 60);
    expect(beatSuccess).toBe(true);

    const updated = db.prepare("SELECT lease_expires_at, heartbeat_at FROM publishing_jobs WHERE id = 'job-hb'").get() as any;
    expect(updated.heartbeat_at).toBeDefined();
    expect(updated.lease_expires_at > initialExpiresAt!).toBe(true);
  });

  it("should update parent post status to PARTIALLY_PUBLISHED when one variant succeeds and one fails", () => {
    const now = new Date().toISOString();

    // Create 2 variants
    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-x', 'post-1', 'x', 'X Content', ?, ?)
    `).run(now, now);
    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-li', 'post-1', 'linkedin', 'LI Content', ?, ?)
    `).run(now, now);

    // Create 2 jobs
    db.prepare(`
      INSERT INTO publishing_jobs (id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at)
      VALUES ('job-x', 'post-1', 'var-x', 'x', 'PROCESSING', 'k-x', ?, ?, ?)
    `).run(now, now, now);
    db.prepare(`
      INSERT INTO publishing_jobs (id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at)
      VALUES ('job-li', 'post-1', 'var-li', 'linkedin', 'PROCESSING', 'k-li', ?, ?, ?)
    `).run(now, now, now);

    // Job X succeeds
    leaseManager.completeJob(
      "job-x",
      0,
      { success: true, httpStatus: 200, externalPostId: "ext-x", rawResponse: {}, durationMs: 10, isRetryable: false },
      1
    );

    // Job LI fails permanently
    leaseManager.failJob(
      "job-li",
      0,
      { success: false, httpStatus: 400, errorCode: "INVALID_CONTENT", errorMessage: "Bad content", rawResponse: {}, durationMs: 10, isRetryable: false },
      "PERMANENTLY_FAILED",
      null,
      1
    );

    const post = db.prepare("SELECT status FROM posts WHERE id = 'post-1'").get() as any;
    expect(post.status).toBe("PARTIALLY_PUBLISHED");
  });
});
