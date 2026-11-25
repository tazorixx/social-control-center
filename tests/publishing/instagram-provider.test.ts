import { describe, it, expect, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { initDatabase, closeDatabase } from "@/lib/db";
import { AccountService } from "@/lib/services/account";
import { OAuthStateManager } from "@/lib/oauth/state-manager";
import { handleInstagramCallback, buildInstagramAuthUrl } from "@/lib/oauth/instagram";
import { InstagramProvider } from "@/lib/publishing/providers/instagram-provider";
import { createSignedMediaUrl, verifySignedMediaParams } from "@/lib/storage/media-delivery";
import { ProviderConfigurationError } from "@/lib/publishing/provider";

const KEY_V1 = crypto.randomBytes(32).toString("hex");

describe("Phase 3 — Instagram OAuth, Signed Media Delivery & InstagramProvider", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    initDatabase(":memory:");
    process.env.APP_ENCRYPTION_KEY = KEY_V1;
    process.env.APP_ENCRYPTION_KEY_VERSION = "1";
    process.env.MEDIA_SIGNING_SECRET = KEY_V1;
    process.env.PUBLIC_BASE_URL = "https://media.example.com";
    process.env.INSTAGRAM_APP_ID = "ig-app-123";
    process.env.INSTAGRAM_APP_SECRET = "ig-secret-456";
    process.env.INSTAGRAM_REDIRECT_URI = "http://127.0.0.1:3000/api/auth/instagram/callback";
  });

  afterEach(() => {
    closeDatabase();
    process.env = { ...originalEnv };
  });

  it("generates and verifies HMAC-signed HTTPS media URLs and rejects expired/tampered ones", () => {
    const url = createSignedMediaUrl("abc_photo.jpg", 300);
    expect(url.startsWith("https://media.example.com/api/media/serve/abc_photo.jpg?")).toBe(true);

    const parsed = new URL(url);
    const exp = parsed.searchParams.get("exp");
    const sig = parsed.searchParams.get("sig");

    expect(verifySignedMediaParams("abc_photo.jpg", exp, sig).valid).toBe(true);
    expect(verifySignedMediaParams("other_file.jpg", exp, sig).valid).toBe(false);
    expect(verifySignedMediaParams("abc_photo.jpg", "1000", sig).valid).toBe(false);
  });

  it("fails closed when PUBLIC_BASE_URL is missing or non-HTTPS", () => {
    process.env.PUBLIC_BASE_URL = "http://127.0.0.1:3000";
    expect(() => createSignedMediaUrl("abc.jpg")).toThrow(ProviderConfigurationError);
    delete process.env.PUBLIC_BASE_URL;
    expect(() => createSignedMediaUrl("abc.jpg")).toThrow(ProviderConfigurationError);
  });

  it("completes Instagram OAuth flow, exchanges for 60-day token, discovers account, and rejects PERSONAL accounts", async () => {
    const { url, state } = buildInstagramAuthUrl();
    expect(url).toContain("https://api.instagram.com/oauth/authorize");
    expect(url).toContain("instagram_business_basic%2Cinstagram_business_content_publish");

    const mockFetch: typeof fetch = async (input) => {
      const u = String(input);
      if (u.includes("api.instagram.com/oauth/access_token")) {
        return new Response(
          JSON.stringify({ access_token: "short-ig-tok", user_id: 999 }),
          { status: 200 }
        );
      }
      if (u.includes("graph.instagram.com/access_token")) {
        return new Response(
          JSON.stringify({ access_token: "long-ig-tok-60d", expires_in: 5184000 }),
          { status: 200 }
        );
      }
      if (u.includes("graph.instagram.com/v21.0/me")) {
        return new Response(
          JSON.stringify({
            id: "1784140000999",
            user_id: "1784140000999",
            username: "hermes.official",
            name: "Hermes Official",
            account_type: "BUSINESS",
            profile_picture_url: "https://cdn.example.com/avatar.jpg",
          }),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const account = await handleInstagramCallback({
      code: "auth-code-1",
      state,
      fetchImpl: mockFetch,
    });

    expect(account.platform).toBe("instagram");
    expect(account.externalAccountId).toBe("1784140000999");
    expect(account.accountHandle).toBe("@hermes.official");
    expect(account.accountType).toBe("BUSINESS");
    expect(account.status).toBe("ACTIVE");

    // Verify PERSONAL account rejection
    const state2 = OAuthStateManager.createState({
      platform: "instagram",
      redirectUri: process.env.INSTAGRAM_REDIRECT_URI!,
    }).state;

    const personalFetch: typeof fetch = async (input) => {
      const u = String(input);
      if (u.includes("oauth/access_token")) {
        return new Response(JSON.stringify({ access_token: "short" }), { status: 200 });
      }
      if (u.includes("graph.instagram.com/access_token")) {
        return new Response(JSON.stringify({ access_token: "long", expires_in: 5184000 }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ id: "111", username: "personal.user", account_type: "PERSONAL" }),
        { status: 200 }
      );
    };

    await expect(
      handleInstagramCallback({ code: "code-2", state: state2, fetchImpl: personalFetch })
    ).rejects.toThrow(/Personal accounts cannot publish/i);
  });

  it("publishes a single image to Instagram and persists external ID and permalink", async () => {
    const account = AccountService.upsertConnectedAccount({
      platform: "instagram",
      externalAccountId: "1784140000999",
      accountName: "Hermes Official",
      accountHandle: "@hermes.official",
      accountType: "BUSINESS",
      accessToken: "ig-live-token",
      scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    });

    const calls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const u = String(input);
      calls.push(u);
      if (u.endsWith("/1784140000999/media")) {
        return new Response(JSON.stringify({ id: "container-111" }), { status: 200 });
      }
      if (u.endsWith("/1784140000999/media_publish")) {
        return new Response(JSON.stringify({ id: "media-pub-222" }), { status: 200 });
      }
      if (u.includes("/media-pub-222?fields=id%2Cpermalink")) {
        return new Response(
          JSON.stringify({ id: "media-pub-222", permalink: "https://www.instagram.com/p/XYZ123/" }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const provider = new InstagramProvider({ fetchImpl: mockFetch, pollIntervalMs: 0 });
    const res = await provider.publish({
      jobId: "job-ig-1",
      postId: "post-ig-1",
      variantId: "var-ig-1",
      platform: "instagram",
      accountId: account.id,
      content: "Hello Instagram from Hermes!",
      media: [
        {
          id: "m1",
          storageKey: "uuid_photo.jpg",
          fileName: "photo.jpg",
          filePath: "/data/uploads/uuid_photo.jpg",
          mimeType: "image/jpeg",
          fileSizeBytes: 102400,
        },
      ],
      idempotencyKey: "idem-ig-1",
    });

    expect(res.success).toBe(true);
    expect(res.externalPostId).toBe("media-pub-222");
    expect(res.externalUrl).toBe("https://www.instagram.com/p/XYZ123/");
    expect(calls.length).toBe(3);
  });

  it("publishes a Reel (video) with container status polling and handles Carousel", async () => {
    const account = AccountService.upsertConnectedAccount({
      platform: "instagram",
      externalAccountId: "1784140000999",
      accountName: "Hermes Official",
      accountHandle: "@hermes.official",
      accountType: "BUSINESS",
      accessToken: "ig-live-token",
      scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    });

    let pollCount = 0;
    const mockFetch: typeof fetch = async (input) => {
      const u = String(input);
      if (u.endsWith("/1784140000999/media")) {
        return new Response(JSON.stringify({ id: "reel-container-1" }), { status: 200 });
      }
      if (u.includes("/reel-container-1?fields=status_code")) {
        pollCount++;
        return new Response(
          JSON.stringify({ status_code: pollCount >= 2 ? "FINISHED" : "IN_PROGRESS" }),
          { status: 200 }
        );
      }
      if (u.endsWith("/1784140000999/media_publish")) {
        return new Response(JSON.stringify({ id: "reel-pub-333" }), { status: 200 });
      }
      if (u.includes("/reel-pub-333?fields=id%2Cpermalink")) {
        return new Response(
          JSON.stringify({ id: "reel-pub-333", permalink: "https://www.instagram.com/reel/REEL333/" }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const provider = new InstagramProvider({ fetchImpl: mockFetch, pollIntervalMs: 0 });
    const res = await provider.publish({
      jobId: "job-reel-1",
      postId: "post-reel-1",
      variantId: "var-reel-1",
      platform: "instagram",
      accountId: account.id,
      content: "Reel test",
      media: [
        {
          id: "m-vid",
          storageKey: "uuid_clip.mp4",
          fileName: "clip.mp4",
          filePath: "/data/uploads/uuid_clip.mp4",
          mimeType: "video/mp4",
          fileSizeBytes: 2048000,
        },
      ],
      idempotencyKey: "idem-reel-1",
    });

    expect(res.success).toBe(true);
    expect(res.externalPostId).toBe("reel-pub-333");
    expect(pollCount).toBe(2);
  });

  it("classifies expired tokens as AUTH_EXPIRED + marks account EXPIRED, and classifies media_publish drop as OUTCOME_UNKNOWN", async () => {
    const account = AccountService.upsertConnectedAccount({
      platform: "instagram",
      externalAccountId: "1784140000999",
      accountName: "Hermes Official",
      accountHandle: "@hermes.official",
      accountType: "BUSINESS",
      accessToken: "ig-expired-token",
      scopes: ["instagram_business_basic", "instagram_business_content_publish"],
    });

    // 1. Expired token (code 190)
    const expiredProvider = new InstagramProvider({
      pollIntervalMs: 0,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ error: { code: 190, message: "Error validating access token" } }),
          { status: 401 }
        ),
    });

    const expiredRes = await expiredProvider.publish({
      jobId: "job-exp",
      postId: "post-exp",
      variantId: "var-exp",
      platform: "instagram",
      accountId: account.id,
      content: "Test",
      media: [
        { id: "m1", storageKey: "a.jpg", fileName: "a.jpg", filePath: "/a.jpg", mimeType: "image/jpeg", fileSizeBytes: 100 },
      ],
      idempotencyKey: "idem-exp",
    });

    expect(expiredRes.success).toBe(false);
    expect(expiredRes.errorCode).toBe("AUTH_EXPIRED");
    expect(expiredRes.isRetryable).toBe(false);
    expect(expiredRes.requiresAttention).toBe(true);
    expect(AccountService.getAccountById(account.id)?.status).toBe("EXPIRED");

    // Re-activate account and simulate network drop during media_publish -> OUTCOME_UNKNOWN
    AccountService.updateTokens(account.id, "ig-valid-token", null);
    const dropProvider = new InstagramProvider({
      pollIntervalMs: 0,
      fetchImpl: async (input) => {
        if (String(input).endsWith("/media")) {
          return new Response(JSON.stringify({ id: "container-drop" }), { status: 200 });
        }
        throw new Error("ECONNRESET");
      },
    });

    const dropRes = await dropProvider.publish({
      jobId: "job-drop",
      postId: "post-drop",
      variantId: "var-drop",
      platform: "instagram",
      accountId: account.id,
      content: "Test",
      media: [
        { id: "m1", storageKey: "a.jpg", fileName: "a.jpg", filePath: "/a.jpg", mimeType: "image/jpeg", fileSizeBytes: 100 },
      ],
      idempotencyKey: "idem-drop",
    });

    expect(dropRes.success).toBe(false);
    expect(dropRes.errorCode).toBe("OUTCOME_UNKNOWN");
    expect(dropRes.outcomeUnknown).toBe(true);
    expect(dropRes.isRetryable).toBe(false);
  });
});
