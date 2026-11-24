import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { WorkerRunner } from "@/worker/runner";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { MockPublishingProvider } from "@/lib/publishing/mock-provider";
import { DatabaseSync } from "node:sqlite";

describe("WorkerRunner — Autonomous Execution Loop", () => {
  let db: DatabaseSync;
  let runner: WorkerRunner;
  let mockProvider: MockPublishingProvider;

  beforeEach(() => {
    db = initDatabase(":memory:");
    mockProvider = new MockPublishingProvider({ platform: "x", delayMs: 1 });
    ProviderRegistry.registerProvider("x", mockProvider);

    runner = new WorkerRunner(
      {
        workerId: "test-runner-1",
        pollIntervalMs: 50,
        leaseDurationSeconds: 10,
        heartbeatIntervalMs: 200,
        maxConcurrentJobs: 2,
        shutdownTimeoutMs: 1000,
      },
      db
    );

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES ('post-run', 'Runner Post', 'Master Content', 'SCHEDULED', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
      VALUES ('var-run', 'post-run', 'x', 'Custom Content', ?, ?)
    `).run(now, now);
  });

  afterEach(async () => {
    await runner.stop();
    closeDatabase();
    ProviderRegistry.clear();
  });

  it("should process due job to SUCCEEDED and persist external_post_id", async () => {
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();
    const snapshotPayload = JSON.stringify({
      platform: "x",
      accountId: null,
      caption: "Custom Content",
      mediaIds: [],
      scheduledAt: pastTime,
      version: 1,
    });

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, payload, created_at, updated_at
      ) VALUES ('job-success', 'post-run', 'var-run', 'x', 'QUEUED', 'key-succ-1', ?, ?, ?, ?)
    `).run(pastTime, snapshotPayload, now, now);

    const processed = await runner.pollAndExecute();
    expect(processed).toBe(1);

    // Wait for in-flight async job to complete
    await runner.waitForActiveJobs();

    const job = db.prepare("SELECT status, external_post_id, provider_response FROM publishing_jobs WHERE id = 'job-success'").get() as any;
    expect(job.status).toBe("SUCCEEDED");
    expect(job.external_post_id).toMatch(/^mock-ext-/);

    const post = db.prepare("SELECT status FROM posts WHERE id = 'post-run'").get() as any;
    expect(post.status).toBe("PUBLISHED");

    // Attempt history recorded
    const attempts = db.prepare("SELECT * FROM publishing_attempts WHERE job_id = 'job-success'").all() as any[];
    expect(attempts.length).toBe(1);
    expect(attempts[0].status).toBe("SUCCESS");
  });

  it("should transition transient network failure to RETRY_WAIT with next_retry_at", async () => {
    mockProvider.setMode("TRANSIENT_NETWORK_ERROR");
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();
    const snapshotPayload = JSON.stringify({
      platform: "x",
      accountId: null,
      caption: "Transient Fail",
      mediaIds: [],
      scheduledAt: pastTime,
      version: 1,
    });

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, payload, created_at, updated_at
      ) VALUES ('job-transient', 'post-run', 'var-run', 'x', 'QUEUED', 'key-trans-1', ?, ?, ?, ?)
    `).run(pastTime, snapshotPayload, now, now);

    await runner.pollAndExecute();
    await runner.waitForActiveJobs();

    const job = db.prepare("SELECT status, last_error_code, next_retry_at, attempts_count FROM publishing_jobs WHERE id = 'job-transient'").get() as any;
    expect(job.status).toBe("RETRY_WAIT");
    expect(job.last_error_code).toBe("TRANSIENT_NETWORK_ERROR");
    expect(job.next_retry_at).toBeDefined();
    expect(job.attempts_count).toBe(1);
  });

  it("should transition auth failure to NEEDS_ATTENTION", async () => {
    mockProvider.setMode("AUTH_FAILURE");
    const pastTime = new Date(Date.now() - 5000).toISOString();
    const now = new Date().toISOString();
    const snapshotPayload = JSON.stringify({
      platform: "x",
      accountId: null,
      caption: "Auth Fail",
      mediaIds: [],
      scheduledAt: pastTime,
      version: 1,
    });

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, status, idempotency_key, run_at, payload, created_at, updated_at
      ) VALUES ('job-auth', 'post-run', 'var-run', 'x', 'QUEUED', 'key-auth-1', ?, ?, ?, ?)
    `).run(pastTime, snapshotPayload, now, now);

    await runner.pollAndExecute();
    await runner.waitForActiveJobs();

    const job = db.prepare("SELECT status, last_error_code FROM publishing_jobs WHERE id = 'job-auth'").get() as any;
    expect(job.status).toBe("NEEDS_ATTENTION");
    expect(job.last_error_code).toBe("AUTH_EXPIRED");
  });
});
