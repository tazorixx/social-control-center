import { describe, it, expect, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { initDatabase, closeDatabase } from "@/lib/db";
import { AccountService } from "@/lib/services/account";
import { buildFacebookAuthUrl, handleFacebookCallback } from "@/lib/oauth/facebook";
import { FacebookProvider } from "@/lib/publishing/providers/facebook-provider";

const KEY_V1 = crypto.randomBytes(32).toString("hex");

describe("Phase 4 — Facebook Page OAuth & FacebookProvider", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    initDatabase(":memory:");
    process.env.APP_ENCRYPTION_KEY = KEY_V1;
    process.env.APP_ENCRYPTION_KEY_VERSION = "1";
    process.env.MEDIA_SIGNING_SECRET = KEY_V1;
    process.env.PUBLIC_BASE_URL = "https://media.example.com";
    process.env.FACEBOOK_APP_ID = "fb-app-123";
    process.env.FACEBOOK_APP_SECRET = "fb-secret-456";
    process.env.FACEBOOK_REDIRECT_URI = "http://127.0.0.1:3000/api/auth/facebook/callback";
  });

  afterEach(() => {
    closeDatabase();
    process.env = { ...originalEnv };
  });

  it("discovers Facebook Pages via /me/accounts and stores PAGE identity separately from user identity", async () => {
    const { url, state } = buildFacebookAuthUrl();
    expect(url).toContain("facebook.com/v21.0/dialog/oauth");
    expect(url).toContain("pages_show_list%2Cpages_read_engagement%2Cpages_manage_posts");

    const mockFetch: typeof fetch = async (input) => {
      const u = String(input);
      if (u.includes("oauth/access_token") && !u.includes("fb_exchange_token")) {
        return new Response(JSON.stringify({ access_token: "short-user-tok" }), { status: 200 });
      }
      if (u.includes("fb_exchange_token")) {
        return new Response(JSON.stringify({ access_token: "long-user-tok" }), { status: 200 });
      }
      if (u.includes("/me?fields=id")) {
        return new Response(JSON.stringify({ id: "user-999", name: "Human Admin" }), { status: 200 });
      }
      if (u.includes("/me/accounts")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "page-12345",
                name: "Hermes Brand Page",
                category: "Software",
                tasks: ["CREATE_CONTENT", "MANAGE"],
                access_token: "page-access-token-xyz",
                picture: { data: { url: "https://cdn.example.com/page.jpg" } },
              },
              {
                id: "page-readonly",
                name: "Readonly Page",
                tasks: ["ANALYZE"],
                access_token: "readonly-tok",
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const pages = await handleFacebookCallback({ code: "fb-code-1", state, fetchImpl: mockFetch });
    expect(pages.length).toBe(1);
    expect(pages[0].platform).toBe("facebook");
    expect(pages[0].accountType).toBe("PAGE");
    expect(pages[0].externalAccountId).toBe("page-12345");
    expect(pages[0].accountName).toBe("Hermes Brand Page");
    expect(pages[0].metadata.fbUserId).toBe("user-999");

    // Server credentials must hold the Page Access Token, NOT the User token
    expect(AccountService.getServerCredentials(pages[0].id).accessToken).toBe(
      "page-access-token-xyz"
    );
  });

  it("publishes text and photo posts to Facebook Page and records external ID and permalink", async () => {
    const page = AccountService.upsertConnectedAccount({
      platform: "facebook",
      externalAccountId: "page-12345",
      accountName: "Hermes Brand Page",
      accountHandle: "@hermes.brand.page",
      accountType: "PAGE",
      accessToken: "page-tok-live",
      scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
    });

    const endpointsCalled: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      const u = String(input);
      endpointsCalled.push(u);
      if (u.endsWith("/page-12345/feed")) {
        return new Response(JSON.stringify({ id: "page-12345_post-1" }), { status: 200 });
      }
      if (u.endsWith("/page-12345/photos")) {
        return new Response(JSON.stringify({ id: "photo-9", post_id: "page-12345_post-2" }), { status: 200 });
      }
      if (u.includes("fields=permalink_url")) {
        return new Response(
          JSON.stringify({ permalink_url: "https://www.facebook.com/12345/posts/2" }),
          { status: 200 }
        );
      }
      return new Response("{}", { status: 404 });
    };

    const provider = new FacebookProvider({ fetchImpl: mockFetch });

    // 1. Text post
    const textRes = await provider.publish({
      jobId: "job-fb-1",
      postId: "post-fb-1",
      variantId: "var-fb-1",
      platform: "facebook",
      accountId: page.id,
      content: "Hello Facebook Page!",
      media: [],
      idempotencyKey: "idem-fb-1",
    });
    expect(textRes.success).toBe(true);
    expect(textRes.externalPostId).toBe("page-12345_post-1");
    expect(textRes.externalUrl).toBe("https://www.facebook.com/12345/posts/2");

    // 2. Photo post
    const photoRes = await provider.publish({
      jobId: "job-fb-2",
      postId: "post-fb-2",
      variantId: "var-fb-2",
      platform: "facebook",
      accountId: page.id,
      content: "Photo caption",
      media: [
        { id: "m1", storageKey: "fb.png", fileName: "fb.png", filePath: "/fb.png", mimeType: "image/png", fileSizeBytes: 5000 },
      ],
      idempotencyKey: "idem-fb-2",
    });
    expect(photoRes.success).toBe(true);
    expect(photoRes.externalPostId).toBe("page-12345_post-2");
    expect(endpointsCalled.some((e) => e.endsWith("/page-12345/photos"))).toBe(true);
  });
});
