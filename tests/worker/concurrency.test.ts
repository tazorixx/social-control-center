import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { LeaseManager } from "@/worker/lease-manager";
import { WorkerRunner } from "@/worker/runner";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { MockPublishingProvider } from "@/lib/publishing/mock-provider";
import { DatabaseSync } from "node:sqlite";

describe("Worker Concurrency & Race Condition Guarantees", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = initDatabase(":memory:");

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-c', 'Concurrency Post', 'Content', 'SCHEDULED', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-c', 'post-c', 'x', 'Variant Content', ?, ?)
    `).run(now, now);
  });

  afterEach(() => {
    closeDatabase();
    ProviderRegistry.clear();
  });

  it("should ensure multiple workers never claim the same job concurrently", async () => {
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();

    // Insert 10 due jobs
    for (let i = 1; i <= 10; i++) {
      db.prepare(`
        INSERT INTO publishing_jobs (
          id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
        ) VALUES (?, 'post-c', 'var-c', 'x', 'QUEUED', ?, ?, ?, ?)
      `).run(`job-c-${i}`, `idem-c-${i}`, pastTime, now, now);
    }

    const workerAlpha = new LeaseManager(db);
    const workerBeta = new LeaseManager(db);
    const workerGamma = new LeaseManager(db);

    const claimedJobs: string[] = [];

    // Interleave claims across 3 workers
    for (let round = 0; round < 10; round++) {
      const j1 = workerAlpha.claimDueJob("worker-alpha", 30);
      if (j1) claimedJobs.push(j1.id);
      const j2 = workerBeta.claimDueJob("worker-beta", 30);
      if (j2) claimedJobs.push(j2.id);
      const j3 = workerGamma.claimDueJob("worker-gamma", 30);
      if (j3) claimedJobs.push(j3.id);
    }

    // Exactly 10 claims should have succeeded
    expect(claimedJobs.length).toBe(10);
    // All 10 claimed jobs must be unique
    const uniqueClaimed = new Set(claimedJobs);
    expect(uniqueClaimed.size).toBe(10);

    // Verify all 10 in DB are now PROCESSING with lease_owner set
    const rows = db.prepare(`SELECT id, status, lease_owner, lease_token FROM publishing_jobs`).all() as Array<{
      id: string;
      status: string;
      lease_owner: string;
      lease_token: number;
    }>;

    for (const row of rows) {
      expect(row.status).toBe("PROCESSING");
      expect(["worker-alpha", "worker-beta", "worker-gamma"]).toContain(row.lease_owner);
      expect(row.lease_token).toBe(1);
    }
  });

  it("should prevent double-claiming under rapid parallel claims on a single job", () => {
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
      ) VALUES ('single-job', 'post-c', 'var-c', 'x', 'QUEUED', 'single-key', ?, ?, ?)
    `).run(pastTime, now, now);

    const managers = Array.from({ length: 15 }, (_, i) => new LeaseManager(db));
    const results = managers.map((lm, idx) => lm.claimDueJob(`worker-${idx}`, 30));

    const successfulClaims = results.filter((r) => r !== null);
    expect(successfulClaims.length).toBe(1);
    expect(successfulClaims[0]?.id).toBe("single-job");
  });

  it("should reject stale fencing token when expired lease is reclaimed by another worker", () => {
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at
      ) VALUES ('fenced-job', 'post-c', 'var-c', 'x', 'QUEUED', 'fenced-key', ?, ?, ?)
    `).run(pastTime, now, now);

    const workerA = new LeaseManager(db);
    const workerB = new LeaseManager(db);

    // 1. Worker A claims the job (token = 1)
    const claimA = workerA.claimDueJob("worker-A", 10);
    expect(claimA).not.toBeNull();
    expect(claimA?.leaseToken).toBe(1);

    // 2. Simulate lease expiration: set lease_expires_at to 10 seconds in the past
    const expiredTimestamp = new Date(Date.now() - 10000).toISOString();
    db.prepare(`UPDATE publishing_jobs SET lease_expires_at = ? WHERE id = 'fenced-job'`).run(expiredTimestamp);

    // 3. Worker B reclaims the expired job (token becomes 2)
    const claimB = workerB.claimDueJob("worker-B", 30);
    expect(claimB).not.toBeNull();
    expect(claimB?.leaseOwner).toBe("worker-B");
    expect(claimB?.leaseToken).toBe(2);

    // 4. Worker A attempts to complete the job with stale token 1 -> MUST be rejected (returns false)
    const successA = workerA.completeJob(
      "fenced-job",
      1,
      {
        success: true,
        isRetryable: false,
        externalPostId: "remote-post-A",
        httpStatus: 200,
        durationMs: 50,
        rawResponse: { id: "remote-post-A" },
      },
      1
    );
    expect(successA).toBe(false);

    // 5. Worker B completes the job with valid token 2 -> succeeds (returns true)
    const successB = workerB.completeJob(
      "fenced-job",
      2,
      {
        success: true,
        isRetryable: false,
        externalPostId: "remote-post-B",
        httpStatus: 200,
        durationMs: 50,
        rawResponse: { id: "remote-post-B" },
      },
      2
    );
    expect(successB).toBe(true);

    // Verify DB state
    const job = db.prepare(`SELECT status, external_post_id, lease_token FROM publishing_jobs WHERE id = 'fenced-job'`).get() as {
      status: string;
      external_post_id: string;
      lease_token: number;
    };
    expect(job.status).toBe("SUCCEEDED");
    expect(job.external_post_id).toBe("remote-post-B");
    expect(job.lease_token).toBe(2);
  });

  it("should prevent duplicate provider invocations through concurrent runners", async () => {
    let invocationCount = 0;
    const trackingProvider = new MockPublishingProvider({ platform: "x", delayMs: 5 });
    // Spy on publish
    const originalPublish = trackingProvider.publish.bind(trackingProvider);
    trackingProvider.publish = async (req) => {
      invocationCount++;
      return originalPublish(req);
    };

    ProviderRegistry.registerProvider("x", trackingProvider);

    const runner1 = new WorkerRunner(
      { workerId: "runner-1", pollIntervalMs: 10, leaseDurationSeconds: 10, heartbeatIntervalMs: 100, maxConcurrentJobs: 2, shutdownTimeoutMs: 500 },
      db
    );
    const runner2 = new WorkerRunner(
      { workerId: "runner-2", pollIntervalMs: 10, leaseDurationSeconds: 10, heartbeatIntervalMs: 100, maxConcurrentJobs: 2, shutdownTimeoutMs: 500 },
      db
    );

    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();
    const snapshotPayload = JSON.stringify({
      platform: "x",
      accountId: null,
      caption: "Unique Concurrent Test",
      mediaIds: [],
      scheduledAt: pastTime,
      version: 1,
    });

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, payload, created_at, updated_at
      ) VALUES ('job-unique', 'post-c', 'var-c', 'x', 'QUEUED', 'key-uniq', ?, ?, ?, ?)
    `).run(pastTime, snapshotPayload, now, now);

    // Both runners poll concurrently
    await Promise.all([
      runner1.pollAndExecute(),
      runner2.pollAndExecute(),
    ]);

    await Promise.all([
      runner1.waitForActiveJobs(),
      runner2.waitForActiveJobs(),
    ]);

    // Provider should have been invoked exactly once
    expect(invocationCount).toBe(1);

    const job = db.prepare(`SELECT status, attempts_count FROM publishing_jobs WHERE id = 'job-unique'`).get() as {
      status: string;
      attempts_count: number;
    };
    expect(job.status).toBe("SUCCEEDED");
    expect(job.attempts_count).toBe(1);
  });
});
