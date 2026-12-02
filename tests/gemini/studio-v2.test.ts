import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { initDatabase, closeDatabase } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { CreativeResearchService } from "@/lib/gemini/creative-research";
import { AdvertisingStudioV2 } from "@/lib/gemini/studio-v2";

describe("Dynamic AI Advertising Studio V2", () => {
  let tmpDbPath: string;

  beforeEach(() => {
    tmpDbPath = path.join(os.tmpdir(), `studio-v2-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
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

  it("seeds 10 advertising research sources, generates 3 distinct concepts, compiles 30s storyboard, and excludes smoke-test references", () => {
    const sources = CreativeResearchService.seedAdvertisingSources();
    expect(sources.length).toBe(10);

    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "Website development and digital marketing for Indian local businesses",
      website: "https://tazorixx.in",
      industry: "Website Development & Digital Marketing",
      targetAudience: "Indian local business owners",
      brandVoice: "Practical, clear Hinglish & English",
      preferredLanguage: "hi-en",
      productsServices: ["Mobile-First Websites", "Local SEO & Google Maps", "WhatsApp Inquiry Flows"],
      approvedOffers: ["Free 15-minute website & Google Maps audit"],
      forbiddenClaims: ["guaranteed #1 rank"],
      isDefault: true,
    });

    const campaign = AdvertisingStudioV2.generateCampaignConcepts({
      businessProfileId: brand.id,
      topicOverride: "Website development and digital marketing for Indian local businesses",
    });

    expect(campaign.concepts.length).toBe(3);
    const styles = new Set(campaign.concepts.map((c) => c.creativeStyle));
    expect(styles.size).toBe(3);
    expect(styles.has("visual_metaphor")).toBe(true);
    expect(styles.has("miniature_world")).toBe(true);
    expect(styles.has("humanized_presenter")).toBe(true);

    // Educational concept must not force a sales pitch CTA
    const edu = campaign.concepts.find((c) => c.businessObjective === "educational_tips")!;
    expect(edu.cta).toBeNull();

    // Art-directed image spec
    const imgSpec = AdvertisingStudioV2.prepareArtDirectedImageSpec({
      businessProfileId: brand.id,
      concept: campaign.selectedConcept,
    });
    expect(imgSpec.compiledPrompt).not.toContain("3 seconds");
    expect(imgSpec.compiledPrompt).not.toContain("2 seconds");

    // 30s Director production
    const prod = AdvertisingStudioV2.prepare30sDirectorProduction({
      businessProfileId: brand.id,
      concept: campaign.selectedConcept,
      campaignId: campaign.campaignId,
    });
    expect(prod.totalDurationSeconds).toBe(30);
    expect(prod.validation.passed).toBe(true);
    expect(prod.referenceAssets.every((r) => !r.fileName.includes("smoke-import"))).toBe(true);
  });
});
