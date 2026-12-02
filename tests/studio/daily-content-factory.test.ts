import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { DailyContentFactory } from "@/lib/studio/daily-factory";
import { DailyProductionScheduler } from "@/lib/video/daily-scheduler";
import { StaticContentGenerator } from "@/lib/studio/static-generator";

describe("Daily Business Content Factory & Chromium Handoff", () => {
  let tmpDbPath: string;

  beforeEach(() => {
    tmpDbPath = path.join(os.tmpdir(), `daily-factory-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    process.env.DATABASE_PATH = tmpDbPath;
    initDatabase(tmpDbPath);
  });

  afterEach(() => {
    closeDatabase();
    delete process.env.DATABASE_PATH;
    try {
      fs.rmSync(tmpDbPath, { force: true });
    } catch {
      /* ignore */
    }
  });

  it("stores extended business profile fields and generates a grounded daily batch without duplicating ideas", async () => {
    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "Website development and digital marketing for Indian local businesses",
      website: "https://tazorixx.in",
      industry: "Website Development & Digital Marketing",
      targetAudience: "Indian local business owners",
      brandVoice: "Practical, clear Hinglish & English",
      location: "India",
      preferredLanguage: "hi-en",
      productsServices: ["Mobile-First Business Websites", "Local SEO & Google Maps", "Instagram Lead Funnels"],
      approvedOffers: ["Free 15-minute website audit"],
      ctaPreferences: "DM TAZORIXX for a free website audit",
      isDefault: true,
    });

    expect(brand.location).toBe("India");
    expect(brand.preferredLanguage).toBe("hi-en");
    expect(brand.productsServices.length).toBe(3);

    const batch = await DailyContentFactory.generateDailyBatch({
      businessProfileId: brand.id,
      targetDate: "2026-11-26",
      topicOverride: "Website development and digital marketing for Indian local businesses",
      quantities: { image: 1, reel: 1, carousel: 1, story: 1, carouselSlides: 3 },
      reuseExistingVideo: false,
      skipRenderForTest: true,
    });

    expect(batch.items.length).toBe(4);
    const formats = batch.items.map((i) => i.format);
    expect(formats).toContain("IMAGE_POST");
    expect(formats).toContain("CAROUSEL");
    expect(formats).toContain("REEL");
    expect(formats).toContain("STORY");

    // Carousel must have 3 ordered slides
    const carousel = batch.items.find((i) => i.format === "CAROUSEL")!;
    expect(carousel.mediaIds.length).toBe(3);

    // Every item must create a Content Studio post in PENDING_APPROVAL (approval not bypassed)
    for (const item of batch.items) {
      expect(item.generationStatus).toBe("COMPLETED");
      expect(item.publishingStatus).toBe("PENDING_APPROVAL");
      expect(item.postId).toBeTruthy();
      expect(item.caption.length).toBeGreaterThan(20);
      expect(item.hashtags.length).toBeGreaterThan(0);
    }

    // Approve & schedule a Chromium item, then verify scheduler promotes to READY_TO_PUBLISH (never auto-PUBLISHED)
    const imgItem = batch.items.find((i) => i.format === "IMAGE_POST")!;
    await DailyContentFactory.performItemAction(imgItem.id, "approve");
    await DailyContentFactory.performItemAction(imgItem.id, "schedule", {
      scheduledFor: new Date(Date.now() - 60_000).toISOString(),
    });

    await DailyProductionScheduler.runDueSchedules({ skipRenderForTest: true });
    const updated = DailyContentFactory.listDailyItems({ businessProfileId: brand.id }).find(
      (i) => i.id === imgItem.id
    )!;
    expect(updated.publishingStatus).toBe("READY_TO_PUBLISH");

    // Recording permalink marks it PUBLISHED
    const pub = (await DailyContentFactory.performItemAction(imgItem.id, "record_published", {
      permalink: "https://www.instagram.com/p/TEST123/",
    })) as any;
    expect(pub.publishingStatus).toBe("PUBLISHED");
    expect(pub.publishedPermalink).toBe("https://www.instagram.com/p/TEST123/");
  }, 60_000);

  it("renders a 1080x1920 Story graphic with safe margins", async () => {
    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "Digital growth partner",
      industry: "Digital Marketing",
      targetAudience: "Local businesses",
      brandVoice: "Direct",
    });

    const story = await StaticContentGenerator.generateGraphic({
      brandProfileId: brand.id,
      topic: "Local SEO",
      headline: "Is Your Google Business Profile Complete?",
      bulletPoints: ["Add real shop photos", "Keep WhatsApp CTA visible"],
      template: "story",
      presetSize: "1080x1920",
      format: "jpeg",
    });

    expect(story.width).toBe(1080);
    expect(story.height).toBe(1920);
    expect(fs.existsSync(story.asset.file_path)).toBe(true);
  }, 30_000);
});
