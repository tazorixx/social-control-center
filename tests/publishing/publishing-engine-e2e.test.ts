import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { PublishingCapabilityManager } from "@/lib/publishing/capability-manager";
import { MediaDeliveryProvider } from "@/lib/storage/media-delivery";
import { YouTubeProvider } from "@/lib/publishing/providers/youtube-provider";
import { AccountService } from "@/lib/services/account";
import { ApprovalService } from "@/lib/services/approval";
import { PostService } from "@/lib/services/post";
import { setEmergencyStopState, getEmergencyStopState } from "@/lib/publishing/emergency-stop";
import { WorkerRunner } from "@/worker/runner";
import { StaticContentGenerator } from "@/lib/studio/static-generator";
import { generatePlatformMetadata } from "@/lib/studio/metadata-generator";
import { BrandProfileService } from "@/lib/video/brand-profile";

describe("Publishing Engine, Capability Manager, YouTube Adapter & Test A Graphic", () => {
  beforeEach(() => {
    initDatabase(":memory:");
    process.env.APP_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  afterEach(() => {
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.MEDIA_SIGNING_SECRET;
    closeDatabase();
  });

  it("1. Capability Manager distinguishes @rameshgaytonde7 research browser from API publishing OAuth", () => {
    const report = PublishingCapabilityManager.evaluateAll();
    expect(report.xDisabled).toBe(true);
    const igCap = report.capabilities.find((c) => c.accountIdentity === "@rameshgaytonde7");
    expect(igCap).toBeTruthy();
    expect(igCap?.publishingEligibility).toBe("BROWSER_CONNECTED_ONLY");
    expect(igCap?.tokenStatus).toBe("MISSING");
  });

  it("2. MediaDeliveryProvider fails closed without HTTPS PUBLIC_BASE_URL and signs when configured", () => {
    delete process.env.PUBLIC_BASE_URL;
    const blocked = MediaDeliveryProvider.resolveForPlatform("instagram", "sample.jpg");
    expect(blocked.supported).toBe(false);
    expect(blocked.method).toBe("blocked");

    const ytDirect = MediaDeliveryProvider.resolveForPlatform("youtube", "sample.mp4");
    expect(ytDirect.supported).toBe(true);
    expect(ytDirect.method).toBe("direct_binary_upload");

    process.env.PUBLIC_BASE_URL = "https://cdn.tazorixx.example.com";
    process.env.MEDIA_SIGNING_SECRET = "test-signing-secret-123456";
    const ok = MediaDeliveryProvider.resolveForPlatform("instagram", "sample.jpg");
    expect(ok.supported).toBe(true);
    expect(ok.method).toBe("signed_https_url");
    expect(ok.publicUrl).toContain("https://cdn.tazorixx.example.com/api/media/serve/sample.jpg");
  });

  it("3. YouTubeProvider (fixture-based) executes resumable upload & native publishAt scheduling", async () => {
    const acc = AccountService.upsertConnectedAccount({
      platform: "youtube",
      accountName: "TAZORIXX Channel",
      accountHandle: "@tazorixx",
      externalAccountId: "UC_TEST_123",
      accessToken: "ya29.fixture-token",
      scopes: ["https://www.googleapis.com/auth/youtube.upload"],
    });

    const calls: Array<{ url: string; method: string; body?: any }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method || "GET";
      calls.push({ url, method, body: init?.body });
      if (url.includes("uploadType=resumable")) {
        return new Response(null, {
          status: 200,
          headers: { location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc" },
        });
      }
      return new Response(JSON.stringify({ id: "YT_VID_999" }), { status: 200 });
    };

    const yt = new YouTubeProvider({ fetchImpl: mockFetch });
    const res = await yt.publish({
      jobId: "j1",
      postId: "p1",
      variantId: "v1",
      platform: "youtube",
      accountId: acc.id,
      content: "Website tips for local businesses",
      media: [
        {
          id: "m1",
          fileName: "reel.mp4",
          filePath: "D:\\nonexistent_fixture.mp4",
          mimeType: "video/mp4",
          fileSizeBytes: 1024,
        },
      ],
      idempotencyKey: "yt-idem-1",
      metadata: {
        title: "3 Website Essentials | TAZORIXX",
        isShort: true,
        publishAt: "2026-12-01T10:00:00Z",
      },
    });

    expect(res.success).toBe(true);
    expect(res.externalPostId).toBe("YT_VID_999");
    expect(res.externalUrl).toBe("https://www.youtube.com/shorts/YT_VID_999");
    const initPayload = JSON.parse(String(calls[0].body));
    expect(initPayload.status.privacyStatus).toBe("private");
    expect(initPayload.status.publishAt).toBe("2026-12-01T10:00:00Z");
  });

  it("4. Approval records SHA-256 content hash and Emergency Stop halts WorkerRunner", async () => {
    const post = PostService.createPost({
      title: "Test Post",
      masterContent: "Hello world",
      platforms: ["instagram"],
    });
    ApprovalService.submitForApproval(post.id);
    const approved = ApprovalService.approvePost(post.id);
    expect(approved.status).toBe("APPROVED");

    const db = getDb();
    const row = db.prepare("SELECT approved_content_hash FROM posts WHERE id = ?").get(post.id) as any;
    expect(row.approved_content_hash).toHaveLength(64);

    setEmergencyStopState(true, "Safety halt test");
    expect(getEmergencyStopState().active).toBe(true);

    const worker = new WorkerRunner({ workerId: "w-stop-test" }, db);
    const claimed = await worker.pollAndExecute();
    expect(claimed).toBe(0);
    setEmergencyStopState(false);
  });

  it("5. Test A: Generates real 1080x1350 TAZORIXX graphic, metadata & approved Content Studio draft", async () => {
    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "Websites & lead generation for Indian local businesses",
      industry: "Website Development",
      targetAudience: "Indian local business owners",
      brandVoice: "Practical Hinglish",
      website: "https://tazorixx.in",
      ctaPreferences: "DM TAZORIXX for a free website audit",
    });

    const bullets = [
      "Clear 3-second headline showing who you help",
      "Fast mobile loading under 2 seconds on 4G",
      "Direct WhatsApp & call button on every screen",
    ];

    const graphic = await StaticContentGenerator.generateGraphic({
      brandProfileId: brand.id,
      topic: "Three essentials of a good business website",
      headline: "Three Essentials of a Good Business Website",
      subheadline: "Built for Indian local businesses that want daily WhatsApp leads",
      bulletPoints: bullets,
      template: "educational",
      presetSize: "1080x1350",
      format: "jpeg",
    });

    expect(graphic.width).toBe(1080);
    expect(graphic.height).toBe(1350);
    expect(fs.existsSync(graphic.asset.file_path)).toBe(true);
    expect(graphic.asset.file_size_bytes).toBeGreaterThan(5000);

    const meta = await generatePlatformMetadata({
      brandProfileId: brand.id,
      topic: "Three essentials of a good business website",
      language: "hi-en",
      keyPoints: bullets,
    });

    const post = PostService.createPost({
      title: "Three essentials of a good business website — TAZORIXX",
      masterContent: `${meta.instagram.caption}\n\n${meta.instagram.hashtags.join(" ")}`,
      platforms: ["instagram"],
      platformVariants: [
        {
          platform: "instagram",
          customizedContent: `${meta.instagram.caption}\n\n${meta.instagram.hashtags.join(" ")}`,
          mediaIds: [graphic.asset.id],
          platformMetadata: meta.instagram,
        },
      ],
    });
    ApprovalService.submitForApproval(post.id);
    const approved = ApprovalService.approvePost(post.id);
    expect(approved.status).toBe("APPROVED");

    console.log(
      "TEST_A_TAZORIXX_IMAGE",
      JSON.stringify({
        assetId: graphic.asset.id,
        filePath: graphic.asset.file_path,
        bytes: graphic.asset.file_size_bytes,
        dimensions: `${graphic.width}x${graphic.height}`,
        postId: approved.id,
        caption: meta.instagram.caption,
        hashtags: meta.instagram.hashtags,
      })
    );
  }, 30_000);
});
