import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { MockPublishingProvider } from "@/lib/publishing/mock-provider";
import {
  IPublishingProvider,
  PublishingRequest,
  PublishingResponse,
  ProviderConfigurationError,
  getPublishingMode,
} from "@/lib/publishing/provider";
import { initDatabase, closeDatabase } from "@/lib/db";
import { WorkerRunner } from "@/worker/runner";
import { DatabaseSync } from "node:sqlite";

class DummyLiveProvider implements IPublishingProvider {
  readonly platform = "instagram" as const;
  readonly isMock = false;

  async publish(request: PublishingRequest): Promise<PublishingResponse> {
    return {
      success: true,
      externalPostId: `ig-live-${request.jobId}`,
      httpStatus: 200,
      rawResponse: { id: `ig-live-${request.jobId}` },
      durationMs: 1,
      isRetryable: false,
    };
  }
}

describe("Phase 1 — PublishingMode & Live-Mode Safety", () => {
  const originalEnv = process.env.PUBLISHING_MODE;

  beforeEach(() => {
    ProviderRegistry.clear();
    delete process.env.PUBLISHING_MODE;
  });

  afterEach(() => {
    ProviderRegistry.clear();
    if (originalEnv === undefined) {
      delete process.env.PUBLISHING_MODE;
    } else {
      process.env.PUBLISHING_MODE = originalEnv;
    }
  });

  it("defaults to mock mode when PUBLISHING_MODE is unset or 'mock'", () => {
    expect(getPublishingMode()).toBe("mock");
    process.env.PUBLISHING_MODE = "mock";
    expect(getPublishingMode()).toBe("mock");
  });

  it("rejects invalid PUBLISHING_MODE values", () => {
    process.env.PUBLISHING_MODE = "production";
    expect(() => getPublishingMode()).toThrow(/Invalid PUBLISHING_MODE/);
  });

  it("forbids registering MockPublishingProvider when PUBLISHING_MODE=live", () => {
    process.env.PUBLISHING_MODE = "live";
    const mock = new MockPublishingProvider({ platform: "instagram" });
    expect(() => ProviderRegistry.registerProvider("instagram", mock)).toThrow(
      ProviderConfigurationError
    );
  });

  it("forbids setDefaultMockProvider when PUBLISHING_MODE=live", () => {
    process.env.PUBLISHING_MODE = "live";
    const mock = new MockPublishingProvider({ platform: "x" });
    expect(() => ProviderRegistry.setDefaultMockProvider(mock)).toThrow(
      ProviderConfigurationError
    );
  });

  it("forbids returning a mock provider registered before mode switched to live", () => {
    process.env.PUBLISHING_MODE = "mock";
    const mock = new MockPublishingProvider({ platform: "facebook" });
    ProviderRegistry.registerProvider("facebook", mock);

    process.env.PUBLISHING_MODE = "live";
    expect(() => ProviderRegistry.getProvider("facebook")).toThrow(
      /Refusing to execute mock provider/
    );
  });

  it("fails safely when no real provider is registered in live mode", () => {
    process.env.PUBLISHING_MODE = "live";
    expect(() => ProviderRegistry.getProvider("instagram")).toThrow(
      /No live publishing provider registered/
    );
  });

  it("allows registered non-mock providers in live mode", () => {
    process.env.PUBLISHING_MODE = "live";
    const live = new DummyLiveProvider();
    ProviderRegistry.registerProvider("instagram", live);
    expect(ProviderRegistry.getProvider("instagram")).toBe(live);
    expect(ProviderRegistry.hasLiveProvider("instagram")).toBe(true);
  });

  it("transitions worker job to NEEDS_ATTENTION when live provider is missing", async () => {
    process.env.PUBLISHING_MODE = "live";
    const db: DatabaseSync = initDatabase(":memory:");

    try {
      const now = new Date().toISOString();
      const past = new Date(Date.now() - 5000).toISOString();

      db.prepare(`
        INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
        VALUES ('post-live-miss', 'Live Missing Provider', 'Hello', 'SCHEDULED', ?, ?)
      `).run(now, now);

      db.prepare(`
        INSERT INTO post_variants (id, post_id, platform, customized_content, created_at, updated_at)
        VALUES ('var-live-miss', 'post-live-miss', 'instagram', 'Hello IG', ?, ?)
      `).run(now, now);

      db.prepare(`
        INSERT INTO publishing_jobs (
          id, post_id, post_variant_id, platform, status, idempotency_key, run_at, payload, created_at, updated_at
        ) VALUES ('job-live-miss', 'post-live-miss', 'var-live-miss', 'instagram', 'QUEUED', 'key-live-miss', ?, ?, ?, ?)
      `).run(
        past,
        JSON.stringify({ platform: "instagram", accountId: null, caption: "Hello IG", mediaIds: [], scheduledAt: past, version: 1 }),
        now,
        now
      );

      const runner = new WorkerRunner(
        { workerId: "live-safety-worker", pollIntervalMs: 50, leaseDurationSeconds: 10, heartbeatIntervalMs: 200, maxConcurrentJobs: 1, shutdownTimeoutMs: 500 },
        db
      );

      await runner.pollAndExecute();
      await runner.waitForActiveJobs();

      const job = db.prepare(`SELECT status, last_error_code, last_error_message FROM publishing_jobs WHERE id = 'job-live-miss'`).get() as {
        status: string;
        last_error_code: string;
        last_error_message: string;
      };
      expect(job.status).toBe("NEEDS_ATTENTION");
      expect(job.last_error_code).toBe("PERMISSION_DENIED");
      expect(job.last_error_message).toContain("No live publishing provider registered");
    } finally {
      closeDatabase();
    }
  });
});
