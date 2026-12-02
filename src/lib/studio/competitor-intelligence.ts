import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";

const execFileAsync = promisify(execFile);

const TESSERACT_PATH =
  process.env.TESSERACT_PATH?.trim() ||
  (fs.existsSync("C:\\Program Files\\Tesseract-OCR\\tesseract.exe")
    ? "C:\\Program Files\\Tesseract-OCR\\tesseract.exe"
    : "tesseract");

export interface OcrExtractionResult {
  ocrAvailable: boolean;
  extractedText: string;
  headline: string;
  supportingText: string[];
  ctaText: string;
  textPlacement: "top-third" | "center" | "bottom-third" | "full-canvas" | "none";
  textHierarchy: "large-headline-dominant" | "balanced-headline-body" | "minimal-text";
  lineCount: number;
}

async function runTesseractOcr(imagePath: string, imgHeight: number): Promise<OcrExtractionResult> {
  const empty: OcrExtractionResult = {
    ocrAvailable: false,
    extractedText: "",
    headline: "",
    supportingText: [],
    ctaText: "",
    textPlacement: "none",
    textHierarchy: "minimal-text",
    lineCount: 0,
  };
  if (!imagePath || !fs.existsSync(imagePath)) return empty;

  try {
    const { stdout } = await execFileAsync(
      TESSERACT_PATH,
      [imagePath, "stdout", "--psm", "6", "tsv"],
      { timeout: 8000 }
    );
    const rows = stdout.split(/\r?\n/).slice(1);
    const lineMap = new Map<string, { words: string[]; top: number; height: number; confSum: number; count: number }>();

    for (const row of rows) {
      const cols = row.split("\t");
      if (cols.length < 12) continue;
      const conf = Number(cols[10]);
      const text = (cols[11] || "").trim();
      if (!text || conf < 40) continue;
      const key = `${cols[2]}-${cols[3]}-${cols[4]}`;
      const top = Number(cols[7]) || 0;
      const h = Number(cols[9]) || 0;
      const cur = lineMap.get(key) || { words: [], top, height: h, confSum: 0, count: 0 };
      cur.words.push(text);
      cur.height = Math.max(cur.height, h);
      cur.confSum += conf;
      cur.count += 1;
      lineMap.set(key, cur);
    }

    const lines = Array.from(lineMap.values())
      .map((l) => ({
        text: l.words.join(" ").replace(/\s+/g, " ").trim(),
        top: l.top,
        height: l.height,
      }))
      .filter((l) => l.text.length >= 2);

    if (lines.length === 0) {
      return { ...empty, ocrAvailable: true };
    }

    const sortedByHeight = [...lines].sort((a, b) => b.height - a.height);
    const headline = sortedByHeight[0].text;
    const ctaLine =
      lines.find((l) => /\b(dm|call|whatsapp|book|audit|learn|visit|click|start|free|contact|get)\b/i.test(l.text))
        ?.text || "";
    const supportingText = lines
      .map((l) => l.text)
      .filter((t) => t !== headline && t !== ctaLine)
      .slice(0, 4);

    const avgTop = lines.reduce((s, l) => s + l.top, 0) / lines.length;
    const normY = imgHeight > 0 ? avgTop / imgHeight : 0.5;
    const textPlacement: OcrExtractionResult["textPlacement"] =
      lines.length >= 4
        ? "full-canvas"
        : normY < 0.35
        ? "top-third"
        : normY > 0.65
        ? "bottom-third"
        : "center";

    const maxH = sortedByHeight[0].height;
    const secondH = sortedByHeight[1]?.height || maxH;
    const textHierarchy: OcrExtractionResult["textHierarchy"] =
      lines.length <= 2
        ? "minimal-text"
        : maxH > secondH * 1.35
        ? "large-headline-dominant"
        : "balanced-headline-body";

    return {
      ocrAvailable: true,
      extractedText: lines.map((l) => l.text).join("\n"),
      headline,
      supportingText,
      ctaText: ctaLine,
      textPlacement,
      textHierarchy,
      lineCount: lines.length,
    };
  } catch {
    return empty;
  }
}
import { BrandProfileService } from "@/lib/video/brand-profile";
import { BrandProfileRecord } from "@/lib/video/types";
import {
  instagramBrowserManager,
  isPermittedInstagramUrl,
} from "@/lib/instagram/browser-manager";
import type { StaticDesignStyle, StaticTemplateType } from "@/lib/studio/static-generator";

export type CompetitorCategory =
  | "DIRECT_LOCAL"
  | "DIRECT_NATIONAL"
  | "ADJACENT"
  | "INDUSTRY_LEADER"
  | "INSPIRATION";

export type CompetitorVerificationStatus =
  | "DISCOVERED"
  | "VERIFIED"
  | "APPROVED"
  | "EXCLUDED"
  | "PINNED";

export type CompetitorContentType =
  | "PROMOTIONAL_IMAGE"
  | "EDUCATIONAL_IMAGE"
  | "PRODUCT_SHOWCASE"
  | "SERVICE_SHOWCASE"
  | "WEBSITE_DEMO"
  | "CAROUSEL"
  | "REEL"
  | "STORY"
  | "TESTIMONIAL"
  | "CASE_STUDY"
  | "OFFER"
  | "SEASONAL"
  | "BRAND_AWARENESS"
  | "BEHIND_THE_SCENES"
  | "ENTERTAINMENT"
  | "INDUSTRY_NEWS"
  | "UNKNOWN";

export type EvidenceQuality =
  | "OBSERVED_IMAGE"
  | "OBSERVED_VIDEO"
  | "CAPTION_AND_METADATA"
  | "WEBSITE_INDEXED";

export interface CompetitorResearchConfig {
  id: string;
  businessProfileId: string;
  targetCompetitorCount: number;
  researchPeriodDays: number;
  postsPerAccount: number;
  geography: string;
  preferredLanguage: string;
  relevanceThreshold: number;
  contentFormats: string[];
  refreshFrequencyHours: number;
  updatedAt: string;
}

export interface CompetitorProfileRecord {
  id: string;
  businessProfileId: string;
  name: string;
  platform: "instagram" | "facebook" | "youtube" | "website";
  handle: string;
  profileUrl: string;
  websiteUrl: string | null;
  category: CompetitorCategory;
  services: string[];
  relevanceScore: number;
  verificationStatus: CompetitorVerificationStatus;
  lastResearchedAt: string | null;
  researchStatus: string;
  postCount: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompetitorContentRefRecord {
  id: string;
  competitorId: string;
  competitorName?: string;
  businessProfileId: string;
  platform: string;
  sourceUrl: string;
  contentType: CompetitorContentType;
  captionExcerpt: string;
  hashtags: string[];
  publishedAt: string | null;
  observedAt: string;
  contentFingerprint: string;
  analyzerVersion: string;
  visualAnalysis: Record<string, unknown>;
  marketingAnalysis: Record<string, unknown>;
  evidenceQuality: EvidenceQuality;
  createdAt: string;
}

export interface CreativePatternRecord {
  id: string;
  businessProfileId: string;
  patternKey: string;
  category: string;
  title: string;
  description: string;
  suitableBusinessTypes: string[];
  layoutPrinciples: string[];
  typographyPrinciples: string[];
  assetRequirements: string[];
  animationCharacteristics: string[];
  sourceRefs: string[];
  observationDate: string;
  evidenceQuality: string;
  performanceEvidence: Record<string, unknown>;
  usedCount: number;
  createdAt: string;
}

export interface WhyThisContent {
  researchSourceRefs: Array<{ name: string; url: string; evidenceQuality: string }>;
  selectedOpportunity: string;
  observedPrinciples: string[];
  originalAdaptation: string;
  brandObjective: string;
  evidenceLimitations: string;
}

export interface CreativeDesignSpec {
  canvasSize: "1080x1350" | "1080x1080" | "1080x1920" | "1280x720";
  template: StaticTemplateType;
  designStyle: StaticDesignStyle;
  headline: string;
  subheadline: string;
  bulletPoints: string[];
  ctaText: string;
  badgeText: string;
  visualEmphasis: "headline-first" | "device-mockup" | "comparison-grid" | "checklist-cards";
  patternKeysUsed: string[];
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toConfig(row: any): CompetitorResearchConfig {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    targetCompetitorCount: Number(row.target_competitor_count ?? 10),
    researchPeriodDays: Number(row.research_period_days ?? 30),
    postsPerAccount: Number(row.posts_per_account ?? 15),
    geography: row.geography || "India",
    preferredLanguage: row.preferred_language || "en",
    relevanceThreshold: Number(row.relevance_threshold ?? 60),
    contentFormats: parseJson<string[]>(row.content_formats_json, ["IMAGE_POST", "CAROUSEL", "REEL"]),
    refreshFrequencyHours: Number(row.refresh_frequency_hours ?? 24),
    updatedAt: row.updated_at,
  };
}

function toCompetitor(row: any): CompetitorProfileRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    name: row.name,
    platform: row.platform,
    handle: row.handle || "",
    profileUrl: row.profile_url,
    websiteUrl: row.website_url ?? null,
    category: row.category,
    services: parseJson<string[]>(row.services_json, []),
    relevanceScore: Number(row.relevance_score ?? 70),
    verificationStatus: row.verification_status,
    lastResearchedAt: row.last_researched_at ?? null,
    researchStatus: row.research_status || "IDLE",
    postCount: Number(row.post_count ?? 0),
    notes: row.notes || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toContentRef(row: any): CompetitorContentRefRecord {
  return {
    id: row.id,
    competitorId: row.competitor_id,
    competitorName: row.competitor_name,
    businessProfileId: row.business_profile_id,
    platform: row.platform,
    sourceUrl: row.source_url,
    contentType: row.content_type as CompetitorContentType,
    captionExcerpt: row.caption_excerpt || "",
    hashtags: parseJson<string[]>(row.hashtags_json, []),
    publishedAt: row.published_at ?? null,
    observedAt: row.observed_at,
    contentFingerprint: row.content_fingerprint,
    analyzerVersion: row.analyzer_version || "v1",
    visualAnalysis: parseJson<Record<string, unknown>>(row.visual_analysis_json, {}),
    marketingAnalysis: parseJson<Record<string, unknown>>(row.marketing_analysis_json, {}),
    evidenceQuality: row.evidence_quality as EvidenceQuality,
    createdAt: row.created_at,
  };
}

function toPattern(row: any): CreativePatternRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    patternKey: row.pattern_key,
    category: row.category,
    title: row.title,
    description: row.description,
    suitableBusinessTypes: parseJson<string[]>(row.suitable_business_types_json, []),
    layoutPrinciples: parseJson<string[]>(row.layout_principles_json, []),
    typographyPrinciples: parseJson<string[]>(row.typography_principles_json, []),
    assetRequirements: parseJson<string[]>(row.asset_requirements_json, []),
    animationCharacteristics: parseJson<string[]>(row.animation_characteristics_json, []),
    sourceRefs: parseJson<string[]>(row.source_refs_json, []),
    observationDate: row.observation_date,
    evidenceQuality: row.evidence_quality,
    performanceEvidence: parseJson<Record<string, unknown>>(row.performance_evidence_json, {}),
    usedCount: Number(row.used_count ?? 0),
    createdAt: row.created_at,
  };
}

export function classifyInstagramContentType(url: string, caption: string): CompetitorContentType {
  const lowUrl = url.toLowerCase();
  const lowCap = caption.toLowerCase();
  if (lowUrl.includes("/reel/") || lowUrl.includes("/reels/")) return "REEL";
  if (lowUrl.includes("/stories/")) return "STORY";
  if (lowUrl.includes("/p/")) {
    if (lowCap.includes("swipe") || lowCap.includes("carousel") || lowCap.includes("slide")) {
      return "CAROUSEL";
    }
    if (lowCap.includes("website") || lowCap.includes("landing page") || lowCap.includes("ui")) {
      return "WEBSITE_DEMO";
    }
    if (lowCap.includes("testimonial") || lowCap.includes("client review")) {
      return "TESTIMONIAL";
    }
    if (lowCap.includes("case study") || lowCap.includes("before")) {
      return "CASE_STUDY";
    }
    if (lowCap.includes("offer") || lowCap.includes("audit") || lowCap.includes("contact")) {
      return "PROMOTIONAL_IMAGE";
    }
    if (lowCap.includes("tip") || lowCap.includes("checklist") || lowCap.includes("how to")) {
      return "EDUCATIONAL_IMAGE";
    }
    return "SERVICE_SHOWCASE";
  }
  return "UNKNOWN";
}

function extractHandleFromUrl(rawUrl: string): {
  platform: "instagram" | "facebook" | "youtube" | "website";
  handle: string;
} {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    const segs = u.pathname.split("/").filter(Boolean);
    if (host.includes("instagram.com")) {
      return { platform: "instagram", handle: (segs[0] || "").replace(/^@/, "") };
    }
    if (host.includes("facebook.com")) {
      return { platform: "facebook", handle: segs[0] || "" };
    }
    if (host.includes("youtube.com")) {
      return { platform: "youtube", handle: (segs[0] || "").replace(/^@/, "") };
    }
    return { platform: "website", handle: host.replace(/^www\./, "") };
  } catch {
    return { platform: "website", handle: "" };
  }
}

async function analyzeLocalReferenceImage(imagePath: string): Promise<{
  analyzed: boolean;
  width: number;
  height: number;
  dominantColors: string[];
  meanBrightness: number;
  contrastSpread: number;
  backgroundTone: "dark-canvas" | "light-editorial" | "mid-tone";
  layoutSignal: string;
}> {
  const py = [
    "import json, sys, statistics",
    "from PIL import Image, ImageStat",
    "im = Image.open(sys.argv[1]).convert('RGB')",
    "w, h = im.size",
    "small = im.resize((48, 48))",
    "stat = ImageStat.Stat(small.convert('L'))",
    "mean_b = round(stat.mean[0], 1)",
    "std_b = round(stat.stddev[0], 1)",
    "top_b = ImageStat.Stat(small.crop((0,0,48,24)).convert('L')).mean[0]",
    "bot_b = ImageStat.Stat(small.crop((0,24,48,48)).convert('L')).mean[0]",
    "q = small.quantize(colors=3).convert('RGB')",
    "cols = sorted(q.getcolors(48*48) or [], reverse=True)[:3]",
    "hexes = ['#%02x%02x%02x' % c[1] for c in cols]",
    "tone = 'dark-canvas' if mean_b < 95 else ('light-editorial' if mean_b > 170 else 'mid-tone')",
    "layout = 'top-heavy-hero' if abs(top_b - bot_b) > 22 else 'balanced-grid'",
    "print(json.dumps({'width': w, 'height': h, 'dominantColors': hexes, 'meanBrightness': mean_b, 'contrastSpread': std_b, 'backgroundTone': tone, 'layoutSignal': layout}))",
  ].join("; ");

  try {
    const { stdout } = await execFileAsync("python", ["-c", py, imagePath], { timeout: 6000 });
    const parsed = JSON.parse(stdout.trim());
    return { analyzed: true, ...parsed };
  } catch {
    const size = fs.existsSync(imagePath) ? fs.statSync(imagePath).size : 0;
    return {
      analyzed: size > 0,
      width: 0,
      height: 0,
      dominantColors: [],
      meanBrightness: 0,
      contrastSpread: 0,
      backgroundTone: "mid-tone",
      layoutSignal: "unmeasured",
    };
  }
}

async function probePublicWebsite(url: string): Promise<{
  reachable: boolean;
  title: string;
  description: string;
  instagramUrl: string | null;
  facebookUrl: string | null;
  youtubeUrl: string | null;
}> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; SocialControlCenter/1.0)" },
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      return { reachable: false, title: "", description: "", instagramUrl: null, facebookUrl: null, youtubeUrl: null };
    }
    const html = (await res.text()).slice(0, 80_000);
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const descMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
    const igMatch = html.match(/https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9._]+)\/?/i);
    const fbMatch = html.match(/https?:\/\/(?:www\.)?facebook\.com\/([a-zA-Z0-9._-]+)\/?/i);
    const ytMatch = html.match(/https?:\/\/(?:www\.)?youtube\.com\/(@[a-zA-Z0-9._-]+|channel\/[a-zA-Z0-9_-]+)/i);

    return {
      reachable: true,
      title: (titleMatch?.[1] || "").trim().slice(0, 120),
      description: (descMatch?.[1] || "").trim().slice(0, 240),
      instagramUrl:
        igMatch && !["p", "reel", "explore", "accounts"].includes(igMatch[1].toLowerCase())
          ? `https://www.instagram.com/${igMatch[1]}/`
          : null,
      facebookUrl: fbMatch ? `https://www.facebook.com/${fbMatch[1]}/` : null,
      youtubeUrl: ytMatch ? `https://www.youtube.com/${ytMatch[1]}` : null,
    };
  } catch {
    return { reachable: false, title: "", description: "", instagramUrl: null, facebookUrl: null, youtubeUrl: null };
  }
}

interface SeedCandidate {
  name: string;
  profileUrl: string;
  websiteUrl?: string;
  category: CompetitorCategory;
  services: string[];
  relevanceScore: number;
  verificationStatus: CompetitorVerificationStatus;
  notes: string;
}

const KNOWN_SEED_CANDIDATES: SeedCandidate[] = [
  {
    name: "Dotphi Solutions",
    profileUrl: "https://www.instagram.com/dotphisolutions/",
    websiteUrl: "https://dotphi.com/",
    category: "DIRECT_LOCAL",
    services: ["Website Development", "Digital Marketing", "SEO", "Branding"],
    relevanceScore: 95,
    verificationStatus: "PINNED",
    notes: "User-supplied primary seed competitor.",
  },
  {
    name: "Growthik Media",
    profileUrl: "https://growthikmedia.com/",
    websiteUrl: "https://growthikmedia.com/",
    category: "DIRECT_LOCAL",
    services: ["Digital Marketing", "Web Design", "Local SEO", "Performance Ads"],
    relevanceScore: 86,
    verificationStatus: "DISCOVERED",
    notes: "Indian digital marketing & web agency candidate.",
  },
  {
    name: "ShadowPaw Marketing",
    profileUrl: "https://shadowpawmarketing.com/",
    websiteUrl: "https://shadowpawmarketing.com/",
    category: "DIRECT_NATIONAL",
    services: ["Social Media Marketing", "Content Strategy", "Brand Positioning"],
    relevanceScore: 80,
    verificationStatus: "DISCOVERED",
    notes: "Social & digital marketing agency candidate.",
  },
  {
    name: "DesignLab Pune",
    profileUrl: "https://designlabpune.com/",
    websiteUrl: "https://designlabpune.com/",
    category: "DIRECT_LOCAL",
    services: ["UI/UX Design", "Website Development", "Brand Identity"],
    relevanceScore: 84,
    verificationStatus: "DISCOVERED",
    notes: "Regional web & design studio candidate.",
  },
  {
    name: "UrbanWeb",
    profileUrl: "https://urbanweb.in/",
    websiteUrl: "https://urbanweb.in/",
    category: "DIRECT_NATIONAL",
    services: ["Website Development", "E-commerce", "SEO"],
    relevanceScore: 82,
    verificationStatus: "DISCOVERED",
    notes: "Indian web development agency candidate.",
  },
  {
    name: "Social Beast",
    profileUrl: "https://socialbeast.in/",
    websiteUrl: "https://socialbeast.in/",
    category: "ADJACENT",
    services: ["Social Media Management", "Reels Production", "Creative Campaigns"],
    relevanceScore: 76,
    verificationStatus: "DISCOVERED",
    notes: "Social creative & campaign agency candidate.",
  },
  {
    name: "Clicks and Co Media",
    profileUrl: "https://clicksandcomedia.com/",
    websiteUrl: "https://clicksandcomedia.com/",
    category: "ADJACENT",
    services: ["Performance Marketing", "Social Media", "Lead Generation"],
    relevanceScore: 75,
    verificationStatus: "DISCOVERED",
    notes: "Lead generation & digital media candidate.",
  },
  {
    name: "Digital Sky",
    profileUrl: "https://digitalsky.in/",
    websiteUrl: "https://digitalsky.in/",
    category: "DIRECT_NATIONAL",
    services: ["Digital Marketing", "SEO", "Website Solutions"],
    relevanceScore: 74,
    verificationStatus: "DISCOVERED",
    notes: "Digital marketing candidate.",
  },
  {
    name: "Lets Webify",
    profileUrl: "https://letswebify.com/",
    websiteUrl: "https://letswebify.com/",
    category: "DIRECT_LOCAL",
    services: ["Website Development", "Local Business Websites", "Digital Presence"],
    relevanceScore: 83,
    verificationStatus: "DISCOVERED",
    notes: "Web development agency candidate.",
  },
];

export class CompetitorIntelligenceService {
  static getOrCreateResearchConfig(businessProfileId: string): CompetitorResearchConfig {
    const db = getDb();
    const existing = db
      .prepare("SELECT * FROM competitor_research_configs WHERE business_profile_id = ?")
      .get(businessProfileId) as any;
    if (existing) return toConfig(existing);

    const id = randomUUID();
    const now = new Date().toISOString();
    const brand = BrandProfileService.getProfileById(businessProfileId);
    db.prepare(`
      INSERT INTO competitor_research_configs (
        id, business_profile_id, target_competitor_count, research_period_days,
        posts_per_account, geography, preferred_language, relevance_threshold,
        content_formats_json, refresh_frequency_hours, updated_at
      ) VALUES (?, ?, 10, 30, 15, ?, ?, 60, ?, 24, ?)
    `).run(
      id,
      businessProfileId,
      brand?.location || "India",
      brand?.preferredLanguage || "en",
      JSON.stringify(["IMAGE_POST", "CAROUSEL", "REEL"]),
      now
    );

    return toConfig(
      db.prepare("SELECT * FROM competitor_research_configs WHERE id = ?").get(id)
    );
  }

  static saveResearchConfig(
    input: Partial<CompetitorResearchConfig> & { businessProfileId: string }
  ): CompetitorResearchConfig {
    const current = this.getOrCreateResearchConfig(input.businessProfileId);
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE competitor_research_configs
      SET target_competitor_count = ?, research_period_days = ?, posts_per_account = ?,
          geography = ?, preferred_language = ?, relevance_threshold = ?,
          content_formats_json = ?, refresh_frequency_hours = ?, updated_at = ?
      WHERE id = ?
    `).run(
      Math.max(1, Math.min(25, Number(input.targetCompetitorCount ?? current.targetCompetitorCount))),
      Math.max(1, Math.min(180, Number(input.researchPeriodDays ?? current.researchPeriodDays))),
      Math.max(1, Math.min(30, Number(input.postsPerAccount ?? current.postsPerAccount))),
      input.geography ?? current.geography,
      input.preferredLanguage ?? current.preferredLanguage,
      Math.max(0, Math.min(100, Number(input.relevanceThreshold ?? current.relevanceThreshold))),
      JSON.stringify(input.contentFormats ?? current.contentFormats),
      Math.max(1, Number(input.refreshFrequencyHours ?? current.refreshFrequencyHours)),
      now,
      current.id
    );
    return this.getOrCreateResearchConfig(input.businessProfileId);
  }

  static listCompetitors(businessProfileId: string): CompetitorProfileRecord[] {
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT * FROM competitor_profiles WHERE business_profile_id = ? ORDER BY CASE verification_status WHEN 'PINNED' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'VERIFIED' THEN 2 WHEN 'DISCOVERED' THEN 3 ELSE 4 END, relevance_score DESC"
      )
      .all(businessProfileId) as any[];
    return rows.map(toCompetitor);
  }

  static listContentRefs(businessProfileId: string, limit = 40): CompetitorContentRefRecord[] {
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT r.*, c.name AS competitor_name
        FROM competitor_content_refs r
        LEFT JOIN competitor_profiles c ON c.id = r.competitor_id
        WHERE r.business_profile_id = ?
        ORDER BY r.observed_at DESC
        LIMIT ?
      `)
      .all(businessProfileId, limit) as any[];
    return rows.map(toContentRef);
  }

  static listCreativePatterns(businessProfileId: string): CreativePatternRecord[] {
    const db = getDb();
    const rows = db
      .prepare("SELECT * FROM creative_patterns WHERE business_profile_id = ? ORDER BY used_count ASC, created_at DESC")
      .all(businessProfileId) as any[];
    return rows.map(toPattern);
  }

  static addCompetitorUrl(params: {
    businessProfileId: string;
    url: string;
    name?: string;
    websiteUrl?: string;
    category?: CompetitorCategory;
    services?: string[];
  }): CompetitorProfileRecord {
    const db = getDb();
    const now = new Date().toISOString();
    const cleanUrl = params.url.trim();
    const { platform, handle } = extractHandleFromUrl(cleanUrl);
    const name = params.name?.trim() || handle || cleanUrl;

    const existing = db
      .prepare("SELECT * FROM competitor_profiles WHERE business_profile_id = ? AND profile_url = ?")
      .get(params.businessProfileId, cleanUrl) as any;

    if (existing) {
      return toCompetitor(existing);
    }

    const id = randomUUID();
    db.prepare(`
      INSERT INTO competitor_profiles (
        id, business_profile_id, name, platform, handle, profile_url, website_url,
        category, services_json, relevance_score, verification_status, research_status,
        post_count, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 85, 'APPROVED', 'IDLE', 0, 'Added manually', ?, ?)
    `).run(
      id,
      params.businessProfileId,
      name,
      platform,
      handle,
      cleanUrl,
      params.websiteUrl ?? null,
      params.category || "DIRECT_LOCAL",
      JSON.stringify(params.services || []),
      now,
      now
    );

    return toCompetitor(db.prepare("SELECT * FROM competitor_profiles WHERE id = ?").get(id));
  }

  static updateCompetitorStatus(
    competitorId: string,
    action: "approve" | "exclude" | "pin" | "remove"
  ): CompetitorProfileRecord | { removed: true } {
    const db = getDb();
    if (action === "remove") {
      db.prepare("DELETE FROM competitor_profiles WHERE id = ?").run(competitorId);
      return { removed: true };
    }
    const statusMap: Record<string, CompetitorVerificationStatus> = {
      approve: "APPROVED",
      exclude: "EXCLUDED",
      pin: "PINNED",
    };
    const nextStatus = statusMap[action];
    db.prepare("UPDATE competitor_profiles SET verification_status = ?, updated_at = ? WHERE id = ?").run(
      nextStatus,
      new Date().toISOString(),
      competitorId
    );
    return toCompetitor(db.prepare("SELECT * FROM competitor_profiles WHERE id = ?").get(competitorId));
  }

  static async discoverSimilarBusinesses(
    businessProfileId: string,
    opts?: { verifyWebsites?: boolean }
  ): Promise<CompetitorProfileRecord[]> {
    const brand = BrandProfileService.getProfileById(businessProfileId);
    if (!brand) throw new Error(`Business profile "${businessProfileId}" not found.`);

    const db = getDb();
    const now = new Date().toISOString();
    const config = this.getOrCreateResearchConfig(businessProfileId);
    const industryLow = `${brand.industry} ${brand.description} ${brand.productsServices.join(" ")}`.toLowerCase();
    const isWebMarketing =
      industryLow.includes("web") ||
      industryLow.includes("marketing") ||
      industryLow.includes("seo") ||
      industryLow.includes("digital");

    const candidates: SeedCandidate[] = isWebMarketing ? [...KNOWN_SEED_CANDIDATES] : [];

    // Also include any competitors already listed on the brand profile
    for (const comp of brand.competitors) {
      const isUrl = comp.startsWith("http");
      const url = isUrl
        ? comp
        : `https://www.instagram.com/${comp.replace(/^@/, "").trim()}/`;
      candidates.push({
        name: comp,
        profileUrl: url,
        category: "DIRECT_LOCAL",
        services: brand.productsServices.slice(0, 3),
        relevanceScore: 85,
        verificationStatus: "APPROVED",
        notes: "From business profile competitors list.",
      });
    }

    const limit = config.targetCompetitorCount;
    for (const cand of candidates.slice(0, limit)) {
      let profileUrl = cand.profileUrl;
      let status = cand.verificationStatus;
      let notes = cand.notes;

      if (opts?.verifyWebsites && cand.websiteUrl) {
        const probe = await probePublicWebsite(cand.websiteUrl);
        if (probe.reachable) {
          if (probe.instagramUrl && !profileUrl.includes("instagram.com")) {
            profileUrl = probe.instagramUrl;
          }
          if (status === "DISCOVERED") status = "VERIFIED";
          notes = `${cand.notes} Verified website (${probe.title || cand.websiteUrl}).`;
        }
      }

      const { platform, handle } = extractHandleFromUrl(profileUrl);
      const existing = db
        .prepare("SELECT id FROM competitor_profiles WHERE business_profile_id = ? AND (profile_url = ? OR LOWER(name) = LOWER(?))")
        .get(businessProfileId, profileUrl, cand.name) as any;

      if (!existing) {
        db.prepare(`
          INSERT INTO competitor_profiles (
            id, business_profile_id, name, platform, handle, profile_url, website_url,
            category, services_json, relevance_score, verification_status, research_status,
            post_count, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IDLE', 0, ?, ?, ?)
        `).run(
          randomUUID(),
          businessProfileId,
          cand.name,
          platform,
          handle,
          profileUrl,
          cand.websiteUrl ?? null,
          cand.category,
          JSON.stringify(cand.services),
          cand.relevanceScore,
          status,
          notes,
          now,
          now
        );
      }
    }

    return this.listCompetitors(businessProfileId);
  }

  static async refreshCompetitorResearch(
    businessProfileId: string,
    opts?: { competitorIds?: string[]; useBrowser?: boolean }
  ): Promise<{
    researchedCount: number;
    newRefsCount: number;
    visuallyAnalyzedImages: number;
    patternsCount: number;
    browserState: string;
  }> {
    const brand = BrandProfileService.getProfileById(businessProfileId);
    if (!brand) throw new Error(`Business profile "${businessProfileId}" not found.`);

    const db = getDb();
    const config = this.getOrCreateResearchConfig(businessProfileId);
    let competitors = this.listCompetitors(businessProfileId).filter(
      (c) => c.verificationStatus !== "EXCLUDED"
    );
    if (competitors.length === 0) {
      competitors = await this.discoverSimilarBusinesses(businessProfileId, { verifyWebsites: true });
    }
    if (opts?.competitorIds?.length) {
      const allow = new Set(opts.competitorIds);
      competitors = competitors.filter((c) => allow.has(c.id));
    }

    const browserStatus = instagramBrowserManager.getStatus();
    const canUseBrowser = opts?.useBrowser !== false;
    let newRefsCount = 0;
    let researchedCount = 0;
    let visuallyAnalyzedImages = 0;
    const now = new Date().toISOString();

    for (const comp of competitors.slice(0, Math.min(5, config.targetCompetitorCount))) {
      researchedCount++;
      db.prepare("UPDATE competitor_profiles SET research_status = 'RESEARCHING', updated_at = ? WHERE id = ?").run(
        now,
        comp.id
      );

      let collectedForComp = 0;

      // 1. Official public website metadata extraction (legitimate indexed public info)
      if (comp.websiteUrl) {
        const probe = await probePublicWebsite(comp.websiteUrl);
        if (probe.reachable) {
          if (probe.instagramUrl && comp.platform !== "instagram") {
            const { handle } = extractHandleFromUrl(probe.instagramUrl);
            db.prepare(
              "UPDATE competitor_profiles SET platform = 'instagram', handle = ?, profile_url = ?, verification_status = CASE WHEN verification_status = 'DISCOVERED' THEN 'VERIFIED' ELSE verification_status END WHERE id = ?"
            ).run(handle, probe.instagramUrl, comp.id);
          }
          const fp = createHash("sha256").update(`${comp.websiteUrl}|${probe.title}|${probe.description}`).digest("hex").slice(0, 20);
          const inserted = this.upsertContentRef({
            competitorId: comp.id,
            businessProfileId,
            platform: "website",
            sourceUrl: comp.websiteUrl,
            contentType: "WEBSITE_DEMO",
            captionExcerpt: [probe.title, probe.description].filter(Boolean).join(" — "),
            hashtags: [],
            publishedAt: null,
            contentFingerprint: fp,
            evidenceQuality: "WEBSITE_INDEXED",
            visualAnalysis: {
              source: "official_website_meta",
              note: "Metadata extracted from public website HTML; no screenshot image pixel analysis performed.",
            },
            marketingAnalysis: {
              valueProposition: probe.title || comp.name,
              services: comp.services,
            },
          });
          if (inserted) newRefsCount++;
          collectedForComp++;
        }
      }

      // 2. If permitted Instagram URL and browser research is enabled, collect real profile posts & thumbnails
      if (canUseBrowser && isPermittedInstagramUrl(comp.profileUrl)) {
        try {
          const domRes = await instagramBrowserManager.fetchCompetitorProfilePosts({
            profileUrl: comp.profileUrl,
            maxItems: Math.min(4, config.postsPerAccount),
            headless: true,
          });
          for (const post of domRes.posts) {
            const cType = classifyInstagramContentType(post.url, post.caption || "");
            const visual = post.imagePath
              ? await analyzeLocalReferenceImage(post.imagePath)
              : null;
            const ocr =
              post.imagePath && visual?.analyzed
                ? await runTesseractOcr(post.imagePath, visual.height)
                : null;
            if (visual?.analyzed) visuallyAnalyzedImages++;

            const fp = createHash("sha256")
              .update(`${post.url}|${post.caption}|${post.imagePath ? "img-ocr-v2" : "meta"}`)
              .digest("hex")
              .slice(0, 20);

            const combinedText = [ocr?.extractedText, post.caption].filter(Boolean).join("\n");
            const inserted = this.upsertContentRef({
              competitorId: comp.id,
              businessProfileId,
              platform: "instagram",
              sourceUrl: post.url,
              contentType: cType,
              captionExcerpt: (post.caption || ocr?.headline || "").slice(0, 280),
              hashtags: combinedText.match(/#[a-zA-Z0-9_]+/g) || [],
              publishedAt: post.publishedAt,
              contentFingerprint: fp,
              evidenceQuality: visual?.analyzed ? "OBSERVED_IMAGE" : "CAPTION_AND_METADATA",
              visualAnalysis: {
                source: ocr?.ocrAvailable ? "chromium_dom_pil_and_tesseract_ocr" : "chromium_dom_and_pil_pixel_analysis",
                analysisMethod: ocr?.ocrAvailable ? "tesseract-ocr+pil-pixels" : "pil-pixels",
                visionModelStatus: "unavailable (no local VLM installed; RTX 3050 4GB / 15.6GB RAM)",
                observedContentType: cType,
                previewUrl: post.imagePath
                  ? `/api/daily-content/competitor-image/${encodeURIComponent(path.basename(post.imagePath))}`
                  : null,
                localImagePath: post.imagePath,
                ...(visual || {}),
                ocr: ocr || undefined,
              },
              marketingAnalysis: {
                hookSample: ocr?.headline || (post.caption || "").split("\n")[0]?.slice(0, 120) || "",
                supportingPoints: ocr?.supportingText || [],
                extractedCta: ocr?.ctaText || "",
                contentCategory: cType,
                ctaSignal: /dm|link in bio|whatsapp|call|visit|comment/i.test(combinedText)
                  ? "Direct response CTA observed"
                  : "Brand/informational post",
              },
            });
            if (inserted) newRefsCount++;
            collectedForComp++;
          }
        } catch {
          /* continue gracefully if Instagram DOM is unavailable */
        }
      }

      const totalCount = Number(
        (
          db
            .prepare("SELECT count(*) as cnt FROM competitor_content_refs WHERE competitor_id = ?")
            .get(comp.id) as any
        )?.cnt ?? 0
      );

      db.prepare(
        "UPDATE competitor_profiles SET research_status = ?, last_researched_at = ?, post_count = ?, updated_at = ? WHERE id = ?"
      ).run(
        collectedForComp > 0 ? "COMPLETED" : "NO_PUBLIC_POSTS",
        new Date().toISOString(),
        totalCount,
        new Date().toISOString(),
        comp.id
      );
    }

    // Seed/refresh Creative Pattern Library grounded in observed references
    const patterns = this.ensureCreativePatterns(businessProfileId, brand);

    return {
      researchedCount,
      newRefsCount,
      visuallyAnalyzedImages,
      patternsCount: patterns.length,
      browserState: instagramBrowserManager.getStatus().state,
    };
  }

  static async reanalyzeCachedReferences(businessProfileId: string): Promise<{
    analyzedCount: number;
    ocrWithTextCount: number;
    patternsCount: number;
    extractedInsights: Array<{
      competitor: string;
      url: string;
      headline: string;
      textPlacement: string;
      backgroundTone: string;
    }>;
  }> {
    const db = getDb();
    const brand = BrandProfileService.getProfileById(businessProfileId);
    if (!brand) throw new Error(`Business profile "${businessProfileId}" not found.`);

    const refs = this.listContentRefs(businessProfileId, 50);
    let analyzedCount = 0;
    let ocrWithTextCount = 0;
    const extractedInsights: Array<{
      competitor: string;
      url: string;
      headline: string;
      textPlacement: string;
      backgroundTone: string;
    }> = [];

    for (const ref of refs) {
      const localPath = String((ref.visualAnalysis as any)?.localImagePath || "");
      if (!localPath || !fs.existsSync(localPath)) continue;

      const visual = await analyzeLocalReferenceImage(localPath);
      const ocr = await runTesseractOcr(localPath, visual.height);
      analyzedCount++;
      if (ocr.extractedText.trim()) ocrWithTextCount++;

      const nextVisual = {
        ...ref.visualAnalysis,
        ...visual,
        ocr,
        analysisMethod: ocr.ocrAvailable ? "tesseract-ocr+pil-pixels" : "pil-pixels",
        visionModelStatus: "unavailable (no local VLM installed; RTX 3050 4GB / 15.6GB RAM)",
      };
      const nextMarketing = {
        ...ref.marketingAnalysis,
        hookSample: ocr.headline || (ref.marketingAnalysis as any)?.hookSample || "",
        supportingPoints: ocr.supportingText,
        extractedCta: ocr.ctaText,
        textPlacement: ocr.textPlacement,
        textHierarchy: ocr.textHierarchy,
      };

      db.prepare(`
        UPDATE competitor_content_refs
        SET visual_analysis_json = ?, marketing_analysis_json = ?, analyzer_version = 'v2-ocr'
        WHERE id = ?
      `).run(JSON.stringify(nextVisual), JSON.stringify(nextMarketing), ref.id);

      if (ocr.headline) {
        extractedInsights.push({
          competitor: ref.competitorName || ref.platform,
          url: ref.sourceUrl,
          headline: ocr.headline,
          textPlacement: ocr.textPlacement,
          backgroundTone: visual.backgroundTone,
        });
      }
    }

    const patterns = this.ensureCreativePatterns(businessProfileId, brand);
    return {
      analyzedCount,
      ocrWithTextCount,
      patternsCount: patterns.length,
      extractedInsights,
    };
  }

  private static upsertContentRef(params: {
    competitorId: string;
    businessProfileId: string;
    platform: string;
    sourceUrl: string;
    contentType: CompetitorContentType;
    captionExcerpt: string;
    hashtags: string[];
    publishedAt: string | null;
    contentFingerprint: string;
    evidenceQuality: EvidenceQuality;
    visualAnalysis: Record<string, unknown>;
    marketingAnalysis: Record<string, unknown>;
  }): boolean {
    const db = getDb();
    const existing = db
      .prepare("SELECT id, content_fingerprint FROM competitor_content_refs WHERE business_profile_id = ? AND source_url = ?")
      .get(params.businessProfileId, params.sourceUrl) as any;

    if (existing && existing.content_fingerprint === params.contentFingerprint) {
      return false; // Incremental cache hit: unchanged post not re-analyzed
    }

    const now = new Date().toISOString();
    if (existing) {
      db.prepare(`
        UPDATE competitor_content_refs
        SET content_type = ?, caption_excerpt = ?, hashtags_json = ?, published_at = ?,
            observed_at = ?, content_fingerprint = ?, visual_analysis_json = ?,
            marketing_analysis_json = ?, evidence_quality = ?
        WHERE id = ?
      `).run(
        params.contentType,
        params.captionExcerpt,
        JSON.stringify(params.hashtags),
        params.publishedAt,
        now,
        params.contentFingerprint,
        JSON.stringify(params.visualAnalysis),
        JSON.stringify(params.marketingAnalysis),
        params.evidenceQuality,
        existing.id
      );
      return true;
    }

    db.prepare(`
      INSERT INTO competitor_content_refs (
        id, competitor_id, business_profile_id, platform, source_url, content_type,
        caption_excerpt, hashtags_json, published_at, observed_at, content_fingerprint,
        analyzer_version, visual_analysis_json, marketing_analysis_json, evidence_quality, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'v1', ?, ?, ?, ?)
    `).run(
      randomUUID(),
      params.competitorId,
      params.businessProfileId,
      params.platform,
      params.sourceUrl,
      params.contentType,
      params.captionExcerpt,
      JSON.stringify(params.hashtags),
      params.publishedAt,
      now,
      params.contentFingerprint,
      JSON.stringify(params.visualAnalysis),
      JSON.stringify(params.marketingAnalysis),
      params.evidenceQuality,
      now
    );
    return true;
  }

  static ensureCreativePatterns(businessProfileId: string, brand: BrandProfileRecord): CreativePatternRecord[] {
    const db = getDb();
    const refs = this.listContentRefs(businessProfileId, 10);
    const comps = this.listCompetitors(businessProfileId).slice(0, 4);
    const sourceUrls = Array.from(
      new Set([
        ...refs.map((r) => r.sourceUrl),
        ...comps.map((c) => c.profileUrl),
      ])
    ).slice(0, 5);
    const now = new Date().toISOString();

    const basePatterns = [
      {
        patternKey: "bold_promotional_offer_card",
        category: "bold_promotional",
        title: "Bold Promotional Service Card",
        description: "High-contrast headline with 3 concrete service pillars and direct WhatsApp/audit CTA.",
        layout: ["Top brand pill + category badge", "Bold 2-line hook", "3 scannable service cards", "High-contrast CTA footer"],
        typography: ["900 weight display headline", "26px readable mobile body cards"],
        assets: ["Brand colors", "Logo or brand mark", "Approved service list"],
        animation: [],
      },
      {
        patternKey: "educational_numbered_checklist",
        category: "educational_infographic",
        title: "Numbered Educational Checklist",
        description: "Step-by-step numbered breakdown answering a real local business pain point.",
        layout: ["Problem/question headline", "Numbered 01-03 action cards", "Save-this-post CTA"],
        typography: ["Clear contrast hierarchy", "Accent numbered badges"],
        assets: ["Original typography", "Brand palette"],
        animation: [],
      },
      {
        patternKey: "website_device_mockup",
        category: "website_showcase",
        title: "Browser Mockup Website Showcase",
        description: "Clean browser window frame demonstrating above-the-fold clarity and mobile conversion flow.",
        layout: ["Light editorial canvas", "Browser chrome with brand URL", "3 conversion highlights inside viewport"],
        typography: ["Clean sans-serif UI hierarchy", "Dark slate on light surface"],
        assets: ["Brand website URL", "Service proof points"],
        animation: [],
      },
      {
        patternKey: "multi_slide_education_carousel",
        category: "multi_slide_education",
        title: "3-Slide Hook -> System -> CTA Carousel",
        description: "Consistent multi-slide structure with slide counter badge and swipe continuity.",
        layout: ["Slide 1: Strong hook", "Slide 2: Actionable 3-step system", "Slide 3: Direct audit CTA"],
        typography: ["Consistent headline scale across slides", "01/03 progress pill"],
        assets: ["Consistent brand background", "Ordered slide copy"],
        animation: [],
      },
      {
        patternKey: "kinetic_30s_problem_solution_reel",
        category: "kinetic_typography",
        title: "30-Second Problem-Solution Reel Brief",
        description: "3-second visual hook, 3 rapid pain-to-fix scenes, synced captions, and direct inquiry CTA.",
        layout: ["9:16 vertical safe zones", "Large center kinetic captions", "End-card CTA"],
        typography: ["Bold high-contrast caption overlay"],
        assets: ["Bang Motion original animation", "Local TTS voiceover"],
        animation: ["Fast 1.5s-2.5s scene transitions", "Kinetic camera zoom"],
      },
    ];

    // Dynamically derive additional patterns from observed OCR + PIL references
    const ocrRefs = refs.filter((r) => (r.visualAnalysis as any)?.ocr?.headline);
    const hasLightEditorial = refs.some((r) => (r.visualAnalysis as any)?.backgroundTone === "light-editorial");
    const hasDarkCanvas = refs.some((r) => (r.visualAnalysis as any)?.backgroundTone === "dark-canvas");

    if (hasLightEditorial) {
      basePatterns.push({
        patternKey: "ocr_editorial_contrast_split",
        category: "minimal_design",
        title: "Light Editorial Contrast Split",
        description: "Derived from observed light-editorial competitor posts: crisp off-white surface, dark slate headline, and structured split hierarchy.",
        layout: ["Left anchor thesis block", "Right 3-point solution stack", "Outlined brand CTA"],
        typography: ["High-contrast dark-on-light display headline", "Clean numbered body points"],
        assets: ["Original typography", "Subtle dot-grid backdrop"],
        animation: [],
      });
    }
    if (hasDarkCanvas) {
      basePatterns.push({
        patternKey: "ocr_dark_bento_service_grid",
        category: "bold_promotional",
        title: "Dark Bento Service Grid",
        description: "Derived from observed dark-canvas competitor posts: deep slate/charcoal canvas with glowing accent cards and bento feature hierarchy.",
        layout: ["Top brand & badge row", "Dominant hero headline", "2-column bento feature grid", "Solid accent CTA pill"],
        typography: ["Bold 900-weight display headline", "Accent numeric tags"],
        assets: ["Brand palette", "Geometric ring accents"],
        animation: [],
      });
    }
    if (ocrRefs.length > 0) {
      basePatterns.push({
        patternKey: "ocr_conversion_thesis_infographic",
        category: "educational_infographic",
        title: "Conversion Thesis & Conceptual Flow",
        description: `Derived from ${ocrRefs.length} OCR-analyzed competitor images (e.g., "${(ocrRefs[0].visualAnalysis as any)?.ocr?.headline?.slice(0, 48)}"). Leads with a sharp thesis statement followed by 3 proof steps.`,
        layout: ["Thesis statement headline", "3-step horizontal/vertical flow", "Conceptual geometric metaphor", "Direct audit CTA"],
        typography: ["Large-headline-dominant hierarchy", "Concise scannable steps"],
        assets: ["Vector flow diagram", "Brand palette"],
        animation: [],
      });
    }
    basePatterns.push({
      patternKey: "service_comparison_before_after",
      category: "service_comparison",
      title: "Before-vs-After Conversion Comparison",
      description: "Side-by-side comparison contrasting unoptimized local presence against a conversion-ready website + local SEO setup.",
      layout: ["Two-column comparison split", "Clear red vs green contrast markers", "Direct consultation CTA"],
      typography: ["Uppercase column headers", "Short parallel comparison bullets"],
      assets: ["Comparison grid component", "Brand colors"],
      animation: [],
    });

    for (const p of basePatterns) {
      db.prepare(`
        INSERT OR IGNORE INTO creative_patterns (
          id, business_profile_id, pattern_key, category, title, description,
          suitable_business_types_json, layout_principles_json, typography_principles_json,
          asset_requirements_json, animation_characteristics_json, source_refs_json,
          observation_date, evidence_quality, performance_evidence_json, used_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 0, ?)
      `).run(
        randomUUID(),
        businessProfileId,
        p.patternKey,
        p.category,
        p.title,
        p.description,
        JSON.stringify([brand.industry, "Local Services"]),
        JSON.stringify(p.layout),
        JSON.stringify(p.typography),
        JSON.stringify(p.assets),
        JSON.stringify(p.animation),
        JSON.stringify(sourceUrls),
        now,
        refs.some((r) => r.evidenceQuality === "OBSERVED_IMAGE") ? "OBSERVED_IMAGE" : "WEBSITE_AND_METADATA_DERIVED",
        now
      );
    }

    return this.listCreativePatterns(businessProfileId);
  }

  static buildWhyThisContent(params: {
    brand: BrandProfileRecord;
    businessProfileId: string;
    category: string;
    format: string;
    opportunity: string;
    patternsUsed: string[];
  }): WhyThisContent {
    const refs = this.listContentRefs(params.businessProfileId, 5);
    const comps = this.listCompetitors(params.businessProfileId).filter(
      (c) => c.verificationStatus !== "EXCLUDED"
    );

    const researchSourceRefs =
      refs.length > 0
        ? refs.slice(0, 3).map((r) => ({
            name: r.competitorName || r.platform,
            url: r.sourceUrl,
            evidenceQuality: r.evidenceQuality,
          }))
        : comps.slice(0, 3).map((c) => ({
            name: c.name,
            url: c.profileUrl,
            evidenceQuality: "COMPETITOR_PROFILE_SEED",
          }));

    const hasPixelImageAnalysis = refs.some(
      (r) => r.evidenceQuality === "OBSERVED_IMAGE" || r.evidenceQuality === "OBSERVED_VIDEO"
    );

    return {
      researchSourceRefs,
      selectedOpportunity: params.opportunity,
      observedPrinciples:
        params.patternsUsed.length > 0
          ? params.patternsUsed
          : ["Clear 3-second hook", "Scannable 3-point layout", "Direct brand CTA"],
      originalAdaptation: `Original ${params.format.toLowerCase().replace("_", " ")} composed for ${params.brand.name} using brand colors, approved services, and ${params.brand.preferredLanguage} messaging.`,
      brandObjective:
        params.brand.marketingObjectives[0] ||
        `Generate qualified ${params.brand.industry} inquiries for ${params.brand.name}.`,
      evidenceLimitations: hasPixelImageAnalysis
        ? "Derived from observed public reference structure and metadata; no private competitor analytics claimed."
        : "Derived from public competitor profile/website metadata and industry pattern library; live Instagram post image pixels were not analyzed in this run.",
    };
  }
}
