import { describe, it, expect, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { initDatabase, closeDatabase } from "@/lib/db";
import { WorkerRunner } from "@/worker/runner";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { InstagramProvider } from "@/lib/publishing/providers/instagram-provider";
import { FacebookProvider } from "@/lib/publishing/providers/facebook-provider";
import { AccountService } from "@/lib/services/account";
import { DatabaseSync } from "node:sqlite";

const KEY_V1 = crypto.randomBytes(32).toString("hex");

describe("Phase 6 — Worker Integration with Live Instagram & Facebook Providers", () => {
  let db: DatabaseSync;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    db = initDatabase(":memory:");
    ProviderRegistry.clear();
    process.env.PUBLISHING_MODE = "live";
    process.env.APP_ENCRYPTION_KEY = KEY_V1;
    process.env.APP_ENCRYPTION_KEY_VERSION = "1";
    process.env.MEDIA_SIGNING_SECRET = KEY_V1;
    process.env.PUBLIC_BASE_URL = "https://media.example.com";
  });

  afterEach(() => {
    closeDatabase();
    ProviderRegistry.clear();
    process.env = { ...originalEnv };
  });

  function seedPostAndJob(opts: {
    id: string;
    platform: "instagram" | "facebook";
    accountId: string | null;
    mediaMime?: string;
  }) {
    const now = new Date().toISOString();
    const past = new Date(Date.now() - 5000).toISOString();

    db.prepare(`
      INSERT INTO posts (id, title, master_content, status, created_at, updated_at)
      VALUES (?, 'Live Test Post', 'Master content', 'SCHEDULED', ?, ?)
    `).run(`post-${opts.id}`, now, now);

    const mediaIds: string[] = [];
    if (opts.mediaMime) {
      const mId = `media-${opts.id}`;
      mediaIds.push(mId);
      db.prepare(`
        INSERT INTO media_assets (id, file_name, file_path, storage_key, mime_type, file_size_bytes, sha256_hash, created_at)
        VALUES (?, 'test.jpg', '/data/uploads/test.jpg', 'uuid_test.jpg', ?, 12345, ?, ?)
      `).run(mId, opts.mediaMime, `hash-${opts.id}`, now);
    }

    db.prepare(`
      INSERT INTO post_variants (id, post_id, platform, account_id, customized_content, media_ids, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'Live caption', ?, ?, ?)
    `).run(`var-${opts.id}`, `post-${opts.id}`, opts.platform, opts.accountId, JSON.stringify(mediaIds), now, now);

    db.prepare(`
      INSERT INTO publishing_jobs (
        id, post_id, post_variant_id, platform, account_id, status, idempotency_key, run_at, payload, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?)
    `).run(
      `job-${opts.id}`,
      `post-${opts.id}`,
      `var-${opts.id}`,
      opts.platform,
      opts.accountId,
      `idem-${opts.id}`,
      past,
      JSON.stringify({
        platform: opts.platform,
        accountId: opts.accountId,
        caption: "Live caption",
        mediaIds,
        scheduledAt: past,
        version: 1,
      }),
      now,
      now
    );
  }

  it("executes a live Facebook Page job through WorkerRunner and stores external ID + permalink without leaking tokens", async () => {
    const secretToken = "FB_SECRET_PAGE_TOKEN_DO_NOT_LOG";
    const page = AccountService.upsertConnectedAccount({
      platform: "facebook",
      externalAccountId: "page-987",
      accountName: "Test Page",
      accountHandle: "@test.page",
      accountType: "PAGE",
      accessToken: secretToken,
      scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
    });

    ProviderRegistry.registerProvider(
      "facebook",
      new FacebookProvider({
        fetchImpl: async (input) => {
          const u = String(input);
          if (u.endsWith("/page-987/feed")) {
            return new Response(JSON.stringify({ id: "page-987_111" }), { status: 200 });
          }
          if (u.includes("fields=permalink_url")) {
            return new Response(JSON.stringify({ permalink_url: "https://facebook.com/page-987/posts/111" }), { status: 200 });
          }
          return new Response("{}", { status: 404 });
        },
      })
    );

    seedPostAndJob({ id: "fb-ok", platform: "facebook", accountId: page.id });

    const runner = new WorkerRunner({ workerId: "w-live-1", maxConcurrentJobs: 1 }, db);
    await runner.pollAndExecute();
    await runner.waitForActiveJobs();

    const job = db.prepare("SELECT * FROM publishing_jobs WHERE id = 'job-fb-ok'").get() as any;
    expect(job.status).toBe("SUCCEEDED");
    expect(job.external_post_id).toBe("page-987_111");
    expect(job.payload).not.toContain(secretToken);
    expect(job.provider_response).not.toContain(secretToken);

    const variant = db.prepare("SELECT external_post_id, external_url FROM post_variants WHERE id = 'var-fb-ok'").get() as any;
    expect(variant.external_post_id).toBe("page-987_111");
    expect(variant.external_url).toBe("https://facebook.com/page-987/posts/111");
  });

  it("transitions rate-limited Instagram job to RETRY_WAIT and ambiguous publish drop to OUTCOME_UNKNOWN", async () => {
    const ig = AccountService.upsertConnectedAccount({
      platform: "instagram",
      externalAccountId: "ig-777",
      accountName: "Test IG",
      accountHandle: "@test.ig",
      accountType: "BUSINESS",
      accessToken: "ig-tok-secret",
      scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    });

    // 1. Rate limit (429) -> RETRY_WAIT
    ProviderRegistry.registerProvider(
      "instagram",
      new InstagramProvider({
        pollIntervalMs: 0,
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: { code: 4, message: "Application request limit reached" } }), { status: 429 }),
      })
    );

    seedPostAndJob({ id: "ig-rl", platform: "instagram", accountId: ig.id, mediaMime: "image/jpeg" });

    const runner = new WorkerRunner({ workerId: "w-live-2", maxConcurrentJobs: 1 }, db);
    await runner.pollAndExecute();
    await runner.waitForActiveJobs();

    const rlJob = db.prepare("SELECT status, last_error_code, next_retry_at FROM publishing_jobs WHERE id = 'job-ig-rl'").get() as any;
    expect(rlJob.status).toBe("RETRY_WAIT");
    expect(rlJob.last_error_code).toBe("RATE_LIMITED");
    expect(rlJob.next_retry_at).toBeTruthy();

    // 2. Ambiguous media_publish drop -> OUTCOME_UNKNOWN (no retry!)
    ProviderRegistry.registerProvider(
      "instagram",
      new InstagramProvider({
        pollIntervalMs: 0,
        fetchImpl: async (input) => {
          if (String(input).endsWith("/media")) {
            return new Response(JSON.stringify({ id: "cont-ambig" }), { status: 200 });
          }
          throw new Error("ETIMEDOUT");
        },
      })
    );

    seedPostAndJob({ id: "ig-ambig", platform: "instagram", accountId: ig.id, mediaMime: "image/jpeg" });
    await runner.pollAndExecute();
    await runner.waitForActiveJobs();

    const ambigJob = db.prepare("SELECT status, last_error_code, next_retry_at FROM publishing_jobs WHERE id = 'job-ig-ambig'").get() as any;
    expect(ambigJob.status).toBe("OUTCOME_UNKNOWN");
    expect(ambigJob.last_error_code).toBe("OUTCOME_UNKNOWN");
    expect(ambigJob.next_retry_at).toBeNull();
  });
});
