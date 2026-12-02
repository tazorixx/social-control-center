import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { BrandProfileRecord, VideoLanguage } from "@/lib/video/types";
import {
  StaticContentGenerator,
  StaticTemplateType,
  selectDesignStyleForTemplate,
} from "@/lib/studio/static-generator";
import { generatePlatformMetadata } from "@/lib/studio/metadata-generator";
import { PostService } from "@/lib/services/post";
import { ApprovalService } from "@/lib/services/approval";
import { AutoVideoGenerationManager } from "@/lib/video/auto-engine";
import { InstagramResearchJobManager } from "@/lib/instagram/job-manager";
import {
  CompetitorIntelligenceService,
  WhyThisContent,
} from "@/lib/studio/competitor-intelligence";

export type DailyContentFormat = "IMAGE_POST" | "CAROUSEL" | "REEL" | "STORY";
export type PublishingMethod = "CHROMIUM" | "OFFICIAL_API";
export type DailyPublishingStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "SCHEDULED"
  | "READY_TO_PUBLISH"
  | "PUBLISHED"
  | "FAILED";

export interface StrategyWeights {
  educational: number;
  promotional: number;
  trending: number;
  customer_questions: number;
  case_studies: number;
  engaging_seasonal: number;
}

export const DEFAULT_STRATEGY_WEIGHTS: StrategyWeights = {
  educational: 30,
  promotional: 25,
  trending: 15,
  customer_questions: 10,
  case_studies: 10,
  engaging_seasonal: 10,
};

export interface DailyContentConfigRecord {
  id: string;
  businessProfileId: string;
  scheduleId: string | null;
  enabled: boolean;
  paused: boolean;
  dailyImageCount: number;
  dailyReelCount: number;
  dailyCarouselCount: number;
  dailyStoryCount: number;
  carouselSlideCount: number;
  preferredLanguage: VideoLanguage;
  researchMode: string;
  generationTime: string;
  preferredSlots: string[];
  publishingMethod: PublishingMethod;
  creativeEngine: "LOCAL" | "GEMINI_BROWSER" | "GEMINI_HYBRID";
  strategyWeights: StrategyWeights;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastRunError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContentIdeaRecord {
  id: string;
  businessProfileId: string;
  researchJobId: string | null;
  topic: string;
  category: string;
  targetAudience: string;
  businessObjective: string;
  recommendedFormat: DailyContentFormat;
  headline: string;
  contentAngle: string;
  visualDirection: string;
  cta: string;
  researchEvidence: string;
  suggestedLanguage: VideoLanguage;
  freshness: "VERIFIED_TREND" | "PERSONALIZED_REC" | "EVERGREEN";
  priority: number;
  fingerprint: string;
  status: "NEW" | "SELECTED" | "USED" | "REJECTED";
  usedAt: string | null;
  createdAt: string;
}

export interface DailyContentItemRecord {
  id: string;
  businessProfileId: string;
  businessName?: string;
  configId: string | null;
  batchId: string | null;
  ideaId: string | null;
  postId: string | null;
  targetDate: string;
  format: DailyContentFormat;
  category: string;
  topic: string;
  headline: string;
  caption: string;
  hashtags: string[];
  searchKeywords: string[];
  cta: string;
  mediaIds: string[];
  mediaUrls?: string[];
  mediaPaths?: string[];
  metadata: Record<string, unknown>;
  whyThisContent?: WhyThisContent | null;
  scheduledFor: string | null;
  generationStatus: "GENERATING" | "COMPLETED" | "FAILED";
  generationError: string | null;
  publishingMethod: PublishingMethod;
  publishingStatus: DailyPublishingStatus;
  publishedPermalink: string | null;
  publishedAt: string | null;
  fingerprint: string;
  createdAt: string;
  updatedAt: string;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function computeContentFingerprint(parts: {
  topic: string;
  headline: string;
  category: string;
  format: string;
}): string {
  const normalized = [
    parts.format.toLowerCase().trim(),
    parts.category.toLowerCase().trim(),
    parts.topic.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim(),
    parts.headline.toLowerCase().replace(/[^a-z0-9\s]/g, "").trim(),
  ].join("|");
  return createHash("sha256").update(normalized).digest("hex").slice(0, 24);
}

function toConfigRecord(row: any): DailyContentConfigRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    scheduleId: row.schedule_id ?? null,
    enabled: Boolean(row.enabled),
    paused: Boolean(row.paused),
    dailyImageCount: Number(row.daily_image_count ?? 2),
    dailyReelCount: Number(row.daily_reel_count ?? 1),
    dailyCarouselCount: Number(row.daily_carousel_count ?? 1),
    dailyStoryCount: Number(row.daily_story_count ?? 1),
    carouselSlideCount: Number(row.carousel_slide_count ?? 3),
    preferredLanguage: (row.preferred_language || "en") as VideoLanguage,
    researchMode: row.research_mode || "QUICK",
    generationTime: row.generation_time || "09:00",
    preferredSlots: parseJson<string[]>(row.preferred_slots_json, ["10:00", "13:00", "17:30", "20:00"]),
    publishingMethod: (row.publishing_method || "CHROMIUM") as PublishingMethod,
    creativeEngine: (row.creative_engine || "LOCAL") as DailyContentConfigRecord["creativeEngine"],
    strategyWeights: parseJson<StrategyWeights>(row.strategy_weights_json, DEFAULT_STRATEGY_WEIGHTS),
    nextRunAt: row.next_run_at ?? null,
    lastRunAt: row.last_run_at ?? null,
    lastRunStatus: row.last_run_status ?? null,
    lastRunError: row.last_run_error ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toIdeaRecord(row: any): ContentIdeaRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    researchJobId: row.research_job_id ?? null,
    topic: row.topic,
    category: row.category,
    targetAudience: row.target_audience,
    businessObjective: row.business_objective,
    recommendedFormat: row.recommended_format as DailyContentFormat,
    headline: row.headline,
    contentAngle: row.content_angle,
    visualDirection: row.visual_direction,
    cta: row.cta,
    researchEvidence: row.research_evidence || "",
    suggestedLanguage: (row.suggested_language || "en") as VideoLanguage,
    freshness: row.freshness,
    priority: Number(row.priority ?? 50),
    fingerprint: row.fingerprint,
    status: row.status,
    usedAt: row.used_at ?? null,
    createdAt: row.created_at,
  };
}

function toDailyItemRecord(row: any): DailyContentItemRecord {
  const db = getDb();
  const mediaIds = parseJson<string[]>(row.media_ids_json, []);
  const mediaUrls: string[] = [];
  const mediaPaths: string[] = [];
  for (const mid of mediaIds) {
    const m = db.prepare("SELECT storage_key, file_name, file_path FROM media_assets WHERE id = ?").get(mid) as any;
    if (m) {
      const key = m.storage_key || (m.file_path ? path.basename(m.file_path) : m.file_name);
      mediaUrls.push(`/api/media/serve/${encodeURIComponent(key)}`);
      mediaPaths.push(m.file_path);
    }
  }
  const brand = db.prepare("SELECT name FROM brand_profiles WHERE id = ?").get(row.business_profile_id) as any;

  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    businessName: brand?.name || undefined,
    configId: row.config_id ?? null,
    batchId: row.batch_id ?? null,
    ideaId: row.idea_id ?? null,
    postId: row.post_id ?? null,
    targetDate: row.target_date,
    format: row.format as DailyContentFormat,
    category: row.category,
    topic: row.topic,
    headline: row.headline,
    caption: row.caption,
    hashtags: parseJson<string[]>(row.hashtags_json, []),
    searchKeywords: parseJson<string[]>(row.search_keywords_json, []),
    cta: row.cta,
    mediaIds,
    mediaUrls,
    mediaPaths,
    metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}),
    whyThisContent: parseJson<WhyThisContent | null>(row.why_this_content_json, null),
    scheduledFor: row.scheduled_for ?? null,
    generationStatus: row.generation_status,
    generationError: row.generation_error ?? null,
    publishingMethod: (row.publishing_method || "CHROMIUM") as PublishingMethod,
    publishingStatus: row.publishing_status as DailyPublishingStatus,
    publishedPermalink: row.published_permalink ?? null,
    publishedAt: row.published_at ?? null,
    fingerprint: row.fingerprint,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function computeNextRunIso(generationTime: string): string {
  const [hh, mm] = (generationTime || "09:00").split(":").map((n) => Number(n) || 0);
  const now = new Date();
  const next = new Date(now);
  next.setHours(hh, mm, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next.toISOString();
}

function buildSlotIso(targetDate: string, slotHHMM: string): string {
  const [hh, mm] = (slotHHMM || "10:00").split(":").map((n) => Number(n) || 0);
  const base = new Date(`${targetDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) {
    return new Date(Date.now() + 3600_000).toISOString();
  }
  base.setHours(hh, mm, 0, 0);
  return base.toISOString();
}

function templateForCategory(category: string): StaticTemplateType {
  switch (category) {
    case "promotional":
      return "promotional";
    case "website_showcase":
      return "website_showcase";
    case "product_showcase":
      return "product_showcase";
    case "customer_questions":
    case "faq":
      return "faq";
    case "myths_facts":
      return "myth_vs_fact";
    case "case_studies":
      return "before_after";
    case "testimonial":
      return "testimonial";
    case "engaging_seasonal":
      return "seasonal";
    case "announcement":
      return "announcement";
    default:
      return "educational";
  }
}

export class DailyContentFactory {
  static getOrCreateConfig(businessProfileId: string): DailyContentConfigRecord {
    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM daily_content_configs WHERE business_profile_id = ?")
      .get(businessProfileId) as any;
    if (existing) return toConfigRecord(existing);

    const id = randomUUID();
    const now = new Date().toISOString();
    const brand = BrandProfileService.getProfileById(businessProfileId);
    db.prepare(`
      INSERT INTO daily_content_configs (
        id, business_profile_id, enabled, paused, daily_image_count, daily_reel_count,
        daily_carousel_count, daily_story_count, carousel_slide_count, preferred_language,
        research_mode, generation_time, preferred_slots_json, publishing_method,
        strategy_weights_json, next_run_at, created_at, updated_at
      ) VALUES (?, ?, 0, 0, 2, 1, 1, 1, 3, ?, 'QUICK', '09:00', ?, 'CHROMIUM', ?, ?, ?, ?)
    `).run(
      id,
      businessProfileId,
      brand?.preferredLanguage || "en",
      JSON.stringify(["10:00", "13:00", "17:30", "20:00"]),
      JSON.stringify(DEFAULT_STRATEGY_WEIGHTS),
      computeNextRunIso("09:00"),
      now,
      now
    );

    return toConfigRecord(
      db.prepare("SELECT * FROM daily_content_configs WHERE id = ?").get(id)
    );
  }

  static saveConfig(input: Partial<DailyContentConfigRecord> & { businessProfileId: string }): DailyContentConfigRecord {
    const current = this.getOrCreateConfig(input.businessProfileId);
    const db = getDb();
    const now = new Date().toISOString();
    const genTime = input.generationTime ?? current.generationTime;
    const enabled = input.enabled !== undefined ? (input.enabled ? 1 : 0) : current.enabled ? 1 : 0;
    const paused = input.paused !== undefined ? (input.paused ? 1 : 0) : current.paused ? 1 : 0;

    db.prepare(`
      UPDATE daily_content_configs
      SET enabled = ?, paused = ?, daily_image_count = ?, daily_reel_count = ?,
          daily_carousel_count = ?, daily_story_count = ?, carousel_slide_count = ?,
          preferred_language = ?, research_mode = ?, generation_time = ?,
          preferred_slots_json = ?, publishing_method = ?, creative_engine = ?, strategy_weights_json = ?,
          next_run_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      enabled,
      paused,
      Math.max(0, Number(input.dailyImageCount ?? current.dailyImageCount)),
      Math.max(0, Number(input.dailyReelCount ?? current.dailyReelCount)),
      Math.max(0, Number(input.dailyCarouselCount ?? current.dailyCarouselCount)),
      Math.max(0, Number(input.dailyStoryCount ?? current.dailyStoryCount)),
      Math.max(3, Math.min(8, Number(input.carouselSlideCount ?? current.carouselSlideCount))),
      input.preferredLanguage ?? current.preferredLanguage,
      input.researchMode ?? current.researchMode,
      genTime,
      JSON.stringify(input.preferredSlots ?? current.preferredSlots),
      input.publishingMethod ?? current.publishingMethod,
      input.creativeEngine ?? current.creativeEngine,
      JSON.stringify(input.strategyWeights ?? current.strategyWeights),
      enabled && !paused ? computeNextRunIso(genTime) : current.nextRunAt,
      now,
      current.id
    );

    return toConfigRecord(
      db.prepare("SELECT * FROM daily_content_configs WHERE id = ?").get(current.id)
    );
  }

  static listIdeas(businessProfileId: string, limit = 40): ContentIdeaRecord[] {
    const db = getDb();
    const rows = db
      .prepare("SELECT * FROM content_ideas WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT ?")
      .all(businessProfileId, limit) as any[];
    return rows.map(toIdeaRecord);
  }

  static listDailyItems(filters?: {
    businessProfileId?: string;
    targetDate?: string;
    limit?: number;
  }): DailyContentItemRecord[] {
    const db = getDb();
    const clauses: string[] = [];
    const params: any[] = [];
    if (filters?.businessProfileId) {
      clauses.push("business_profile_id = ?");
      params.push(filters.businessProfileId);
    }
    if (filters?.targetDate) {
      clauses.push("target_date = ?");
      params.push(filters.targetDate);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = db
      .prepare(`SELECT * FROM daily_content_items ${where} ORDER BY created_at DESC LIMIT ?`)
      .all(...params, filters?.limit ?? 60) as any[];
    return rows.map(toDailyItemRecord);
  }

  static async generateIdeasForBusiness(params: {
    brand: BrandProfileRecord;
    topicOverride?: string;
    language?: VideoLanguage;
    runLiveResearch?: boolean;
  }): Promise<{ ideas: ContentIdeaRecord[]; researchJobId: string | null }> {
    const db = getDb();
    const brand = params.brand;
    const lang = params.language || brand.preferredLanguage || "en";
    const baseTopic =
      params.topicOverride?.trim() ||
      brand.contentPillars[0] ||
      `${brand.industry} solutions for ${brand.targetAudience}`;

    let researchJobId: string | null = null;
    const evidenceItems: string[] = [];

    // Reuse recent completed research or run lightweight research if requested
    if (params.runLiveResearch) {
      try {
        const res = await InstagramResearchJobManager.createAndRunJob({
          topic: baseTopic,
          niche: brand.industry,
          audience: brand.targetAudience,
          location: brand.location || "India",
          language: lang,
          researchMode: "QUICK",
          competitors: brand.competitors,
          maxDurationSec: 20,
          sourceBudget: 5,
        });
        researchJobId = res.jobId;
      } catch {
        researchJobId = null;
      }
    }

    try {
      const recentSignals = db
        .prepare("SELECT title, rationale FROM growth_opportunities ORDER BY created_at DESC LIMIT 4")
        .all() as any[];
      for (const s of recentSignals) {
        if (s?.title) evidenceItems.push(`${s.title}: ${s.rationale || ""}`.trim());
      }
    } catch {
      /* growth_opportunities may not be initialized in isolated test DBs */
    }

    const existingFingerprints = new Set<string>(
      (
        db
          .prepare("SELECT fingerprint FROM content_ideas WHERE business_profile_id = ?")
          .all(brand.id) as any[]
      ).map((r) => r.fingerprint)
    );
    const existingItemFingerprints = new Set<string>(
      (
        db
          .prepare("SELECT fingerprint FROM daily_content_items WHERE business_profile_id = ?")
          .all(brand.id) as any[]
      ).map((r) => r.fingerprint)
    );

    const servicesList =
      brand.productsServices.length > 0
        ? brand.productsServices
        : ["Mobile-First Business Websites", "Local SEO & Google Maps", "Lead-Generating Social Campaigns"];
    const offersNote =
      brand.approvedOffers.length > 0 ? brand.approvedOffers[0] : brand.ctaPreferences || `Contact ${brand.name}`;
    const testimonialNote =
      brand.approvedTestimonials.length > 0 ? brand.approvedTestimonials[0] : "";

    const isHinglish = lang === "hi-en";
    const candidates: Array<{
      category: string;
      format: DailyContentFormat;
      headline: string;
      angle: string;
      visual: string;
      cta: string;
      freshness: "VERIFIED_TREND" | "PERSONALIZED_REC" | "EVERGREEN";
      priority: number;
    }> = [
      {
        category: "promotional",
        format: "IMAGE_POST",
        headline: isHinglish
          ? `${brand.name}: Local Business Ko Online Leads Mein Badlein`
          : `Turn Local Searches Into Inquiries with ${brand.name}`,
        angle: `Highlight ${servicesList[0]} for ${brand.targetAudience} in ${brand.location}`,
        visual: "Premium promotional layout with 3 core service pillars and clear WhatsApp/website CTA",
        cta: offersNote,
        freshness: evidenceItems.length > 0 ? "PERSONALIZED_REC" : "EVERGREEN",
        priority: 92,
      },
      {
        category: "educational",
        format: "IMAGE_POST",
        headline: isHinglish
          ? `Har Local Business Website Mein Ye 3 Cheezein Zaroori Hain`
          : `3 Website Essentials Every Indian Local Business Needs`,
        angle: "Actionable mobile-first speed, WhatsApp CTA, and Google Maps trust signals",
        visual: "Numbered educational guide with clean contrast and readable mobile typography",
        cta: `Save this checklist • ${brand.ctaPreferences}`,
        freshness: "EVERGREEN",
        priority: 90,
      },
      {
        category: "educational",
        format: "CAROUSEL",
        headline: isHinglish
          ? `Website + Digital Marketing Se Local Customers Kaise Laayein`
          : `How Local Businesses Turn Website Visitors Into Calls`,
        angle: "Step-by-step 3-slide breakdown: Hook -> Core System -> Clear CTA",
        visual: "Consistent multi-slide modern card carousel with clear slide numbers",
        cta: brand.ctaPreferences,
        freshness: evidenceItems.length > 0 ? "VERIFIED_TREND" : "EVERGREEN",
        priority: 88,
      },
      {
        category: "trending",
        format: "REEL",
        headline: isHinglish
          ? `Local Business Online Kyun Miss Karta Hai? 30-Sec Fix`
          : `Why Local Businesses Lose Mobile Leads (30-Sec Fix)`,
        angle: "Fast 30-second vertical Reel explaining mobile landing clarity + direct inquiry flow",
        visual: "Kinetic Bang Motion vertical 9:16 Reel with captions and voiceover",
        cta: brand.ctaPreferences,
        freshness: evidenceItems.length > 0 ? "VERIFIED_TREND" : "PERSONALIZED_REC",
        priority: 95,
      },
      {
        category: "customer_questions",
        format: "STORY",
        headline: isHinglish
          ? `Aapke Business Website Ko Kitne Seconds Mein Samjha Ja Sakta Hai?`
          : `Quick Check: Is Your Website Ready for Mobile Customers?`,
        angle: "Vertical Story quick tip respecting top/bottom safe margins",
        visual: "1080x1920 bold typography Story with clean safe-zone padding",
        cta: `DM ${brand.name} for a quick audit`,
        freshness: "EVERGREEN",
        priority: 82,
      },
      {
        category: "website_showcase",
        format: "IMAGE_POST",
        headline: isHinglish
          ? `Aapki Website 24x7 Salesperson Ban Sakti Hai`
          : `What a Conversion-Ready Local Business Website Looks Like`,
        angle: "Browser mockup showcasing clean above-the-fold clarity and fast contact path",
        visual: "Website mockup light editorial card",
        cta: brand.ctaPreferences,
        freshness: "EVERGREEN",
        priority: 80,
      },
      {
        category: "myths_facts",
        format: "IMAGE_POST",
        headline: isHinglish
          ? `Myth vs Fact: Sirf Social Media Kaafi Hai Ya Website Bhi Zaroori Hai?`
          : `Myth vs Fact: Social Page Alone vs Website + Social`,
        angle: "Side-by-side comparison showing why owned websites capture high-intent searchers",
        visual: "Two-column comparison layout",
        cta: brand.ctaPreferences,
        freshness: "EVERGREEN",
        priority: 78,
      },
      ...(testimonialNote
        ? [
            {
              category: "testimonial",
              format: "IMAGE_POST" as DailyContentFormat,
              headline: `Client Feedback — ${brand.name}`,
              angle: testimonialNote,
              visual: "Minimal editorial quote card",
              cta: brand.ctaPreferences,
              freshness: "EVERGREEN" as const,
              priority: 76,
            },
          ]
        : []),
    ];

    const created: ContentIdeaRecord[] = [];
    const now = new Date().toISOString();

    for (const c of candidates) {
      const fp = computeContentFingerprint({
        topic: baseTopic,
        headline: c.headline,
        category: c.category,
        format: c.format,
      });
      if (existingFingerprints.has(fp) || existingItemFingerprints.has(fp)) {
        continue;
      }
      const id = randomUUID();
      db.prepare(`
        INSERT INTO content_ideas (
          id, business_profile_id, research_job_id, topic, category, target_audience,
          business_objective, recommended_format, headline, content_angle, visual_direction,
          cta, research_evidence, suggested_language, freshness, priority, fingerprint,
          status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?)
      `).run(
        id,
        brand.id,
        researchJobId,
        baseTopic,
        c.category,
        brand.targetAudience,
        brand.marketingObjectives[0] || "Generate qualified local business inquiries",
        c.format,
        c.headline,
        c.angle,
        c.visual,
        c.cta,
        evidenceItems[0] || `Grounded in ${brand.name} profile (${brand.industry}, ${brand.location})`,
        lang,
        c.freshness,
        c.priority,
        fp,
        now
      );
      existingFingerprints.add(fp);
      created.push(
        toIdeaRecord(db.prepare("SELECT * FROM content_ideas WHERE id = ?").get(id))
      );
    }

    return { ideas: created.length > 0 ? created : this.listIdeas(brand.id, 12), researchJobId };
  }

  static findReusableReelAsset(brandName: string): {
    mediaId: string;
    filePath: string;
    fileName: string;
  } | null {
    const db = getDb();
    const row = db
      .prepare(
        "SELECT id, file_name, file_path FROM media_assets WHERE mime_type LIKE 'video/%' ORDER BY created_at DESC LIMIT 25"
      )
      .all() as any[];
    for (const r of row) {
      if (r.file_path && fs.existsSync(r.file_path)) {
        return { mediaId: r.id, filePath: r.file_path, fileName: r.file_name };
      }
    }
    return null;
  }

  static async generateDailyBatch(params: {
    businessProfileId: string;
    targetDate?: string;
    topicOverride?: string;
    languageOverride?: VideoLanguage;
    quantities?: Partial<{
      image: number;
      reel: number;
      carousel: number;
      story: number;
      carouselSlides: number;
    }>;
    reuseExistingVideo?: boolean;
    skipRenderForTest?: boolean;
    runLiveResearch?: boolean;
  }): Promise<{
    config: DailyContentConfigRecord;
    items: DailyContentItemRecord[];
    researchJobId: string | null;
  }> {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const config = this.getOrCreateConfig(brand.id);
    const targetDate = params.targetDate || new Date().toISOString().slice(0, 10);
    const lang = params.languageOverride || config.preferredLanguage || brand.preferredLanguage || "en";

    const qtyImage = params.quantities?.image ?? config.dailyImageCount;
    const qtyReel = params.quantities?.reel ?? config.dailyReelCount;
    const qtyCarousel = params.quantities?.carousel ?? config.dailyCarouselCount;
    const qtyStory = params.quantities?.story ?? config.dailyStoryCount;
    const carouselSlides = params.quantities?.carouselSlides ?? config.carouselSlideCount;

    const { ideas, researchJobId } = await this.generateIdeasForBusiness({
      brand,
      topicOverride: params.topicOverride,
      language: lang,
      runLiveResearch: params.runLiveResearch ?? false,
    });

    if (!params.skipRenderForTest) {
      try {
        const compCfg = CompetitorIntelligenceService.getOrCreateResearchConfig(brand.id);
        let comps = CompetitorIntelligenceService.listCompetitors(brand.id);
        if (comps.length === 0) {
          comps = await CompetitorIntelligenceService.discoverSimilarBusinesses(brand.id, { verifyWebsites: true });
        }
        const latestResearched = comps
          .map((c) => (c.lastResearchedAt ? new Date(c.lastResearchedAt).getTime() : 0))
          .reduce((a, b) => Math.max(a, b), 0);
        const refreshAgeMs = Date.now() - latestResearched;
        if (refreshAgeMs >= compCfg.refreshFrequencyHours * 3600_000) {
          await Promise.race([
            CompetitorIntelligenceService.refreshCompetitorResearch(brand.id, { useBrowser: true }),
            new Promise((resolve) => setTimeout(resolve, 25_000)),
          ]);
        }
      } catch {
        /* incremental competitor refresh is best-effort and never blocks daily generation */
      }
    }

    const patterns = CompetitorIntelligenceService.ensureCreativePatterns(brand.id, brand);
    const batchId = randomUUID();

    const db = getDb();
    const recentHashtags = (
      db
        .prepare("SELECT hashtags_json FROM daily_content_items WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 10")
        .all(brand.id) as any[]
    ).flatMap((r) => parseJson<string[]>(r.hashtags_json, []));

    const requestedFormats: DailyContentFormat[] = [
      ...Array.from({ length: qtyImage }, () => "IMAGE_POST" as const),
      ...Array.from({ length: qtyCarousel }, () => "CAROUSEL" as const),
      ...Array.from({ length: qtyReel }, () => "REEL" as const),
      ...Array.from({ length: qtyStory }, () => "STORY" as const),
    ];

    const pool = [...ideas];
    const usedIdeaIds = new Set<string>();
    const createdItems: DailyContentItemRecord[] = [];
    const slots = config.preferredSlots.length > 0 ? config.preferredSlots : ["10:00", "13:00", "17:30", "20:00"];

    for (let idx = 0; idx < requestedFormats.length; idx++) {
      const format = requestedFormats[idx];
      const slotTime = slots[idx % slots.length];
      const scheduledFor = buildSlotIso(targetDate, slotTime);

      const matchedIdea =
        pool.find((i) => !usedIdeaIds.has(i.id) && i.recommendedFormat === format) ||
        pool.find((i) => !usedIdeaIds.has(i.id)) ||
        null;

      if (matchedIdea) usedIdeaIds.add(matchedIdea.id);

      const category = matchedIdea?.category || (idx === 0 ? "promotional" : "educational");
      const topic = params.topicOverride?.trim() || matchedIdea?.topic || brand.industry;
      const headline =
        matchedIdea?.headline ||
        `${brand.name}: ${topic} (${format.replace("_", " ")})`;
      const cta = matchedIdea?.cta || brand.ctaPreferences || `Connect with ${brand.name}`;
      const fp = computeContentFingerprint({ topic, headline, category, format });

      const itemId = randomUUID();
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO daily_content_items (
          id, business_profile_id, config_id, batch_id, idea_id, target_date, format, category,
          topic, headline, caption, hashtags_json, search_keywords_json, cta,
          media_ids_json, metadata_json, scheduled_for, generation_status,
          publishing_method, publishing_status, fingerprint, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '[]', '[]', ?, '[]', '{}', ?, 'GENERATING', ?, 'DRAFT', ?, ?, ?)
      `).run(
        itemId,
        brand.id,
        config.id,
        batchId,
        matchedIdea?.id ?? null,
        targetDate,
        format,
        category,
        topic,
        headline,
        cta,
        scheduledFor,
        config.publishingMethod,
        fp,
        now,
        now
      );

      try {
        let mediaIds: string[] = [];
        let keyPoints: string[] = [];

        if (format === "IMAGE_POST") {
          keyPoints =
            category === "promotional"
              ? brand.productsServices.slice(0, 3).length > 0
                ? brand.productsServices.slice(0, 3)
                : ["Mobile-First Business Website", "Local SEO & Google Maps Setup", "Direct WhatsApp Inquiry Flow"]
              : category === "myths_facts" || category === "case_studies"
              ? [
                  "Slow template site with no local CTA",
                  "Invisible on Google Maps searches",
                  "Fast mobile-first site under 2s",
                  "1-tap WhatsApp & Google Maps inquiries",
                ]
              : [
                  "Clear 3-second headline on mobile screens",
                  "Fast loading pages with local trust proof",
                  "One-tap WhatsApp & Call CTA above the fold",
                ];

          const layoutChoices = [
            { layout: "bento-grid" as const, bg: "asymmetric-dark" as const, deco: "geometric-rings" as const, cta: "solid-pill" as const, typo: "bold-display" as const },
            { layout: "split-left-right" as const, bg: "editorial-light" as const, deco: "grid-dots" as const, cta: "outlined-banner" as const, typo: "editorial-clean" as const },
            { layout: "infographic-flow" as const, bg: "diagonal-accent" as const, deco: "geometric-metaphor" as const, cta: "solid-pill" as const, typo: "bold-display" as const },
            { layout: "comparison-split" as const, bg: "editorial-light" as const, deco: "accent-bars" as const, cta: "outlined-banner" as const, typo: "compact-tech" as const },
          ];
          const pick =
            category === "myths_facts" || category === "case_studies"
              ? layoutChoices[3]
              : layoutChoices[(idx + patterns.length) % layoutChoices.length];

          const res = await StaticContentGenerator.generateDynamicComposition({
            brandProfileId: brand.id,
            topic,
            headline,
            subheadline: matchedIdea?.contentAngle || brand.description,
            points: keyPoints,
            ctaText: cta,
            badgeText: category.replace(/_/g, " "),
            backgroundTreatment: pick.bg,
            layoutStructure: pick.layout,
            typographyScale: pick.typo,
            decorativeShapes: pick.deco,
            brandPlacement: "top-pill",
            ctaStyle: pick.cta,
            presetSize: "1080x1350",
            format: "jpeg",
          });
          mediaIds = [res.asset.id];
        } else if (format === "CAROUSEL") {
          const midCount = Math.max(1, carouselSlides - 2);
          const slideDefs = Array.from({ length: midCount }, (_, sIdx) => ({
            headline:
              lang === "hi-en"
                ? `Step ${sIdx + 1}: Local Customers Ko Convert Karein`
                : `Step ${sIdx + 1}: Build Local Trust & Capture Leads`,
            subheadline:
              sIdx === 0
                ? "Optimize mobile speed and clear service messaging"
                : "Connect Instagram Reels, Google Maps, and WhatsApp inquiries",
            bulletPoints: [
              "Fast 2-second mobile load",
              "Clear service pricing/scope transparency",
              "Direct inquiry button on every section",
            ],
          }));
          keyPoints = slideDefs.map((s) => s.headline);

          const car = await StaticContentGenerator.generateCarousel({
            brandProfileId: brand.id,
            topic,
            coverHeadline: headline,
            coverSubheadline: matchedIdea?.contentAngle || "Swipe for the practical breakdown ->",
            slides: slideDefs,
            ctaHeadline: `Ready to upgrade ${brand.name ? "with " + brand.name : "your online presence"}?`,
            ctaText: cta,
            presetSize: "1080x1350",
            format: "jpeg",
          });
          mediaIds = car.slideAssets.map((a) => a.id);
        } else if (format === "STORY") {
          keyPoints = [
            "Audit your mobile website speed today",
            "Keep your WhatsApp & Call CTA one tap away",
          ];
          const story = await StaticContentGenerator.generateGraphic({
            brandProfileId: brand.id,
            topic,
            headline,
            subheadline: matchedIdea?.contentAngle || "Quick daily tip for local business owners",
            bulletPoints: keyPoints,
            ctaText: cta,
            template: "story",
            designStyle: "bold_typography",
            presetSize: "1080x1920",
            format: "jpeg",
          });
          mediaIds = [story.asset.id];
        } else if (format === "REEL") {
          const reusable =
            params.reuseExistingVideo !== false ? this.findReusableReelAsset(brand.name) : null;
          if (reusable) {
            mediaIds = [reusable.mediaId];
            keyPoints = [
              "3-second hook for local business owners",
              "Mobile-first website + local marketing system",
              "Direct WhatsApp inquiry CTA",
            ];
          } else {
            const vid = await AutoVideoGenerationManager.researchAndGenerate({
              businessProfileId: brand.id,
              topic,
              mode: "ORIGINAL_MOTION",
              durationSeconds: 30,
              language: lang,
              variationCount: 1,
              waitForRender: !params.skipRenderForTest,
              skipRenderForTest: params.skipRenderForTest,
            });
            const firstJob = vid.jobs?.[0];
            if (firstJob?.outputMediaId) {
              mediaIds = [firstJob.outputMediaId];
            }
            keyPoints = ["30-second original motion Reel", "Synced voiceover and captions", cta];
          }
        }

        const meta = await generatePlatformMetadata({
          brandProfileId: brand.id,
          topic,
          headline,
          category,
          language: lang,
          keyPoints,
          evidenceSummary: matchedIdea?.researchEvidence || "",
          ctaOverride: cta,
          recentHashtags,
        });

        const whyThisContent = CompetitorIntelligenceService.buildWhyThisContent({
          brand,
          businessProfileId: brand.id,
          category,
          format,
          opportunity: matchedIdea?.contentAngle || `${category} opportunity for ${brand.industry}`,
          patternsUsed: patterns.slice(0, 2).map((p) => p.title),
        });

        const fullCaption = `${meta.instagram.caption}\n\n${meta.instagram.hashtags.join(" ")}`;

        // Create Content Studio draft & submit for approval
        const post = PostService.createPost({
          title: `[${brand.name}] ${headline}`.slice(0, 120),
          masterContent: fullCaption,
          platforms: ["instagram", "facebook", "youtube"],
          scheduledAt: scheduledFor,
          tags: [brand.name, category, format.toLowerCase(), targetDate],
          createdBy: "DailyContentFactory",
          platformVariants: [
            {
              platform: "instagram",
              customizedContent: fullCaption,
              mediaIds,
              platformMetadata: {
                format,
                category,
                publishingMethod: config.publishingMethod,
                searchKeywords: meta.instagram.searchKeywords,
                coverText: meta.instagram.coverText,
                altText: meta.instagram.altText,
                dailyContentItemId: itemId,
              },
            },
            {
              platform: "facebook",
              customizedContent: `${meta.facebook.postText}\n\n${meta.facebook.hashtags.join(" ")}`,
              mediaIds,
              platformMetadata: {
                headline: meta.facebook.headline,
                description: meta.facebook.description,
                link: meta.facebook.link,
              },
            },
            {
              platform: "youtube",
              customizedContent: meta.youtube.description,
              mediaIds,
              platformMetadata: {
                title: meta.youtube.title,
                tags: meta.youtube.tags,
                categoryId: meta.youtube.categoryId,
                madeForKids: meta.youtube.madeForKids,
                containsSyntheticMedia: meta.youtube.containsSyntheticMedia,
              },
            },
          ],
        });

        ApprovalService.submitForApproval(post.id, "DailyContentFactory");

        if (matchedIdea) {
          db.prepare("UPDATE content_ideas SET status = 'USED', used_at = ? WHERE id = ?").run(
            new Date().toISOString(),
            matchedIdea.id
          );
        }

        db.prepare(`
          UPDATE daily_content_items
          SET post_id = ?, caption = ?, hashtags_json = ?, search_keywords_json = ?,
              media_ids_json = ?, metadata_json = ?, why_this_content_json = ?,
              generation_status = 'COMPLETED', publishing_status = 'PENDING_APPROVAL', updated_at = ?
          WHERE id = ?
        `).run(
          post.id,
          meta.instagram.caption,
          JSON.stringify(meta.instagram.hashtags),
          JSON.stringify(meta.instagram.searchKeywords),
          JSON.stringify(mediaIds),
          JSON.stringify(meta),
          JSON.stringify(whyThisContent),
          new Date().toISOString(),
          itemId
        );
      } catch (err: any) {
        db.prepare(`
          UPDATE daily_content_items
          SET generation_status = 'FAILED', generation_error = ?, publishing_status = 'FAILED', updated_at = ?
          WHERE id = ?
        `).run(err?.message || "Generation failed", new Date().toISOString(), itemId);
      }

      createdItems.push(
        toDailyItemRecord(db.prepare("SELECT * FROM daily_content_items WHERE id = ?").get(itemId))
      );
    }

    db.prepare(
      "UPDATE daily_content_configs SET last_run_at = ?, last_run_status = 'SUCCEEDED', last_run_error = NULL, updated_at = ? WHERE id = ?"
    ).run(new Date().toISOString(), new Date().toISOString(), config.id);

    return {
      config: this.getOrCreateConfig(brand.id),
      items: createdItems,
      researchJobId,
    };
  }

  static promoteDueChromiumItems(nowIso: string = new Date().toISOString()): number {
    const db = getDb();
    const res = db
      .prepare(`
        UPDATE daily_content_items
        SET publishing_status = 'READY_TO_PUBLISH', updated_at = ?
        WHERE publishing_method = 'CHROMIUM'
          AND publishing_status IN ('APPROVED', 'SCHEDULED')
          AND scheduled_for IS NOT NULL
          AND scheduled_for <= ?
      `)
      .run(nowIso, nowIso);
    return Number(res.changes || 0);
  }

  static async performItemAction(
    itemId: string,
    action:
      | "approve"
      | "schedule"
      | "edit"
      | "regenerate"
      | "create_variation"
      | "mark_ready"
      | "record_published"
      | "delete",
    payload?: Record<string, any>
  ): Promise<DailyContentItemRecord | { deleted: true }> {
    const db = getDb();
    const row = db.prepare("SELECT * FROM daily_content_items WHERE id = ?").get(itemId) as any;
    if (!row) throw new Error(`Daily content item "${itemId}" not found.`);
    const now = new Date().toISOString();

    if (action === "delete") {
      db.prepare("DELETE FROM daily_content_items WHERE id = ?").run(itemId);
      return { deleted: true };
    }

    if (action === "approve") {
      if (row.post_id) {
        const post = PostService.getPostById(row.post_id);
        if (post && (post.status === "DRAFT" || post.status === "REJECTED")) {
          ApprovalService.submitForApproval(post.id);
        }
        const refreshed = PostService.getPostById(row.post_id);
        if (refreshed && refreshed.status === "PENDING_APPROVAL") {
          ApprovalService.approvePost(post!.id);
        }
      }
      const nextStatus: DailyPublishingStatus =
        row.publishing_method === "CHROMIUM" && row.scheduled_for && row.scheduled_for <= now
          ? "READY_TO_PUBLISH"
          : row.scheduled_for
          ? "SCHEDULED"
          : "APPROVED";
      db.prepare("UPDATE daily_content_items SET publishing_status = ?, updated_at = ? WHERE id = ?").run(
        nextStatus,
        now,
        itemId
      );
    } else if (action === "schedule") {
      const scheduledFor = String(payload?.scheduledFor || row.scheduled_for || now);
      if (row.post_id) {
        PostService.updatePost(row.post_id, { scheduledAt: scheduledFor });
      }
      db.prepare("UPDATE daily_content_items SET scheduled_for = ?, updated_at = ? WHERE id = ?").run(
        scheduledFor,
        now,
        itemId
      );
    } else if (action === "edit") {
      const headline = payload?.headline !== undefined ? String(payload.headline) : row.headline;
      const caption = payload?.caption !== undefined ? String(payload.caption) : row.caption;
      const cta = payload?.cta !== undefined ? String(payload.cta) : row.cta;
      const hashtags = Array.isArray(payload?.hashtags)
        ? payload.hashtags.map(String)
        : parseJson<string[]>(row.hashtags_json, []);

      if (row.post_id) {
        PostService.updatePost(row.post_id, {
          title: headline,
          masterContent: `${caption}\n\n${hashtags.join(" ")}`,
        });
      }
      db.prepare(`
        UPDATE daily_content_items
        SET headline = ?, caption = ?, cta = ?, hashtags_json = ?, updated_at = ?
        WHERE id = ?
      `).run(headline, caption, cta, JSON.stringify(hashtags), now, itemId);
    } else if (action === "mark_ready") {
      db.prepare("UPDATE daily_content_items SET publishing_status = 'READY_TO_PUBLISH', updated_at = ? WHERE id = ?").run(
        now,
        itemId
      );
    } else if (action === "record_published") {
      const permalink = String(payload?.permalink || "").trim();
      if (row.post_id) {
        db.prepare("UPDATE posts SET status = 'PUBLISHED', published_at = ?, updated_at = ? WHERE id = ?").run(
          now,
          now,
          row.post_id
        );
        if (permalink) {
          db.prepare("UPDATE post_variants SET external_url = ?, updated_at = ? WHERE post_id = ? AND platform = 'instagram'").run(
            permalink,
            now,
            row.post_id
          );
        }
      }
      db.prepare(`
        UPDATE daily_content_items
        SET publishing_status = 'PUBLISHED', published_permalink = ?, published_at = ?, updated_at = ?
        WHERE id = ?
      `).run(permalink || null, now, now, itemId);
    } else if (action === "regenerate" || action === "create_variation") {
      const brand = BrandProfileService.getProfileById(row.business_profile_id);
      if (!brand) throw new Error("Brand profile not found");
      const newHeadline =
        action === "create_variation" ? `${row.headline} (Variation)` : row.headline;
      const tpl = templateForCategory(row.category);
      const res = await StaticContentGenerator.generateGraphic({
        brandProfileId: brand.id,
        topic: row.topic,
        headline: newHeadline,
        subheadline: brand.description,
        bulletPoints: brand.productsServices.slice(0, 3),
        ctaText: row.cta,
        template: row.format === "STORY" ? "story" : tpl,
        presetSize: row.format === "STORY" ? "1080x1920" : "1080x1350",
        format: "jpeg",
      });
      if (action === "create_variation") {
        const newId = randomUUID();
        db.prepare(`
          INSERT INTO daily_content_items (
            id, business_profile_id, config_id, target_date, format, category, topic,
            headline, caption, hashtags_json, search_keywords_json, cta, media_ids_json,
            metadata_json, scheduled_for, generation_status, publishing_method,
            publishing_status, fingerprint, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, 'DRAFT', ?, ?, ?)
        `).run(
          newId,
          row.business_profile_id,
          row.config_id,
          row.target_date,
          row.format,
          row.category,
          row.topic,
          newHeadline,
          row.caption,
          row.hashtags_json,
          row.search_keywords_json,
          row.cta,
          JSON.stringify([res.asset.id]),
          row.metadata_json,
          row.scheduled_for,
          row.publishing_method,
          computeContentFingerprint({
            topic: row.topic,
            headline: newHeadline,
            category: row.category,
            format: row.format,
          }),
          now,
          now
        );
        return toDailyItemRecord(db.prepare("SELECT * FROM daily_content_items WHERE id = ?").get(newId));
      } else {
        db.prepare("UPDATE daily_content_items SET media_ids_json = ?, updated_at = ? WHERE id = ?").run(
          JSON.stringify([res.asset.id]),
          now,
          itemId
        );
      }
    }

    return toDailyItemRecord(db.prepare("SELECT * FROM daily_content_items WHERE id = ?").get(itemId));
  }
}
