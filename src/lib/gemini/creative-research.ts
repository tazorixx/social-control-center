import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { MediaService } from "@/lib/services/media";

export interface CreativeResearchSourceRecord {
  id: string;
  title: string;
  sourceUrl: string;
  stream: "BUSINESS_INTELLIGENCE" | "CREATIVE_INTELLIGENCE";
  evidenceType:
    | "CASE_STUDY"
    | "PROMPT_GUIDE"
    | "BEST_PRACTICE"
    | "OBSERVED_VISUAL"
    | "CAPTION_TRANSCRIPT"
    | "INFERRED_INTERPRETATION";
  principles: string[];
  summary: string;
}

export const SEEDED_ADVERTISING_SOURCES: Array<Omit<CreativeResearchSourceRecord, "id">> = [
  {
    title: "Google Small Brief",
    sourceUrl: "https://blog.google/products/ads-commerce/the-small-brief/",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "CASE_STUDY",
    principles: [
      "Start with a single clear product/service truth instead of cramming 5 features",
      "Use everyday cultural moments and unexpected visual metaphors for SMB ads",
    ],
    summary: "Published case-study principles for concise, high-impact small-business briefs.",
  },
  {
    title: "Telekom AI Campaign (Veo)",
    sourceUrl: "https://business.google.com/en-all/think/search-and-video/telekom-veo-campaign/",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "CASE_STUDY",
    principles: [
      "Build emotional storytelling around human connection rather than technical specs",
      "Pair cinematic lighting with consistent subject framing across cuts",
    ],
    summary: "Published Telekom Veo campaign case study on human-centered AI storytelling.",
  },
  {
    title: "GWM AI Commercial",
    sourceUrl: "https://cloud.google.com/customers/gwm",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "CASE_STUDY",
    principles: [
      "Combine AI-generated concept environments with authentic brand product assets",
      "Maintain strict brand visual continuity from storyboard to final cut",
    ],
    summary: "Published GWM commercial workflow combining AI scenes with brand assets.",
  },
  {
    title: "Google Creative Lighthouse Campaigns",
    sourceUrl: "https://cloud.google.com/blog/products/ai-machine-learning/how-5-agencies-created-an-impossible-ad-with-gemini-25-pro",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "CASE_STUDY",
    principles: [
      "Use 'impossible advertising'—scale shifts, surreal metaphors, or miniature worlds—to stop scroll",
      "Use Gemini reasoning to refine the creative concept before generating media",
    ],
    summary: "Published agency case studies on impossible-ad concepts using Gemini reasoning.",
  },
  {
    title: "Google Gemini Omni Prompting Guide",
    sourceUrl: "https://deepmind.google/models/gemini-omni/prompt-guide/",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "PROMPT_GUIDE",
    principles: [
      "Specify subject, action, camera movement, lighting, and audio atmosphere explicitly",
      "Avoid simultaneous chaotic motion; anchor one primary motion per shot",
    ],
    summary: "Official Gemini Omni prompting guidance for coherent audiovisual clips.",
  },
  {
    title: "Google Nano Banana Prompting Guide",
    sourceUrl: "https://deepmind.google/models/gemini-image/prompt-guide/",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "PROMPT_GUIDE",
    principles: [
      "Describe material textures, lighting direction, lens perspective, and negative space",
      "Keep embedded text minimal; apply exact brand typography/logos cleanly",
    ],
    summary: "Official Nano Banana image prompting guide for commercial photography & illustration.",
  },
  {
    title: "Google Veo Prompting Guide",
    sourceUrl: "https://deepmind.google/models/veo/prompt-guide/",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "PROMPT_GUIDE",
    principles: [
      "Structure prompts with Subject + Action + Scene + Camera + Style + Audio",
      "Specify ending composition to enable clean transitions between sequential clips",
    ],
    summary: "Official Veo prompting guide for cinematic composition and camera control.",
  },
  {
    title: "Advanced Video Prompting (Veo 3.1)",
    sourceUrl: "https://cloud.google.com/blog/products/ai-machine-learning/ultimate-prompting-guide-for-veo-3-1",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "PROMPT_GUIDE",
    principles: [
      "Separate spoken dialogue cues from ambient SFX cues for cleaner audio synthesis",
      "Use reference images for character and environment continuity across scenes",
    ],
    summary: "Official Veo 3.1 prompting guide covering audio separation and continuity.",
  },
  {
    title: "Google Video Best Practices",
    sourceUrl: "https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/video/best-practice",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "BEST_PRACTICE",
    principles: [
      "Keep prompts physically coherent; avoid contradictory lighting or impossible cuts within one clip",
      "Match clip duration to action complexity",
    ],
    summary: "Official video generation best practices for physical coherence.",
  },
  {
    title: "Meta Reels Creative Guidance",
    sourceUrl: "https://business-auth.facebook.com/business/ads/facebook-instagram-reels-ads",
    stream: "CREATIVE_INTELLIGENCE",
    evidenceType: "BEST_PRACTICE",
    principles: [
      "Design for 9:16 vertical full-screen with safe margins (avoid bottom/right UI overlap)",
      "Deliver a clear visual or audio hook in the opening seconds and build for sound-on + captions",
    ],
    summary: "Official Meta Reels creative guidance for vertical framing and pacing.",
  },
];

const EXCLUDED_ASSET_PATTERNS = [
  "smoke-import",
  "test-image",
  "tmp_",
  "placeholder",
  "diag_",
];

export interface SelectedReferenceAsset {
  id: string;
  fileName: string;
  url: string;
  role: "brand_logo" | "website_showcase" | "product_or_portfolio" | "campaign_visual";
  mimeType: string;
}

export class CreativeResearchService {
  static seedAdvertisingSources(): CreativeResearchSourceRecord[] {
    const db = getDb();
    const now = new Date().toISOString();
    for (const s of SEEDED_ADVERTISING_SOURCES) {
      db.prepare(`
        INSERT OR IGNORE INTO creative_research_sources (
          id, business_profile_id, title, source_url, stream, evidence_type,
          principles_json, summary, created_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        s.title,
        s.sourceUrl,
        s.stream,
        s.evidenceType,
        JSON.stringify(s.principles),
        s.summary,
        now
      );
    }
    return this.listSources();
  }

  static listSources(): CreativeResearchSourceRecord[] {
    const db = getDb();
    const rows = db
      .prepare("SELECT * FROM creative_research_sources ORDER BY created_at ASC")
      .all() as any[];
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      sourceUrl: r.source_url,
      stream: r.stream,
      evidenceType: r.evidence_type,
      principles: JSON.parse(r.principles_json || "[]"),
      summary: r.summary || "",
    }));
  }

  static selectRelevantReferences(params: {
    businessProfileId: string;
    conceptStyle: string;
    maxAssets?: number;
  }): SelectedReferenceAsset[] {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) return [];

    const allMedia = MediaService.listMedia({ type: "image" });
    const brandSlug = brand.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    const selected: SelectedReferenceAsset[] = [];

    for (const m of allMedia) {
      if (selected.length >= (params.maxAssets ?? 3)) break;
      const lowName = m.file_name.toLowerCase();
      if (EXCLUDED_ASSET_PATTERNS.some((pat) => lowName.includes(pat))) continue;
      if (!m.file_path || !fs.existsSync(m.file_path)) continue;
      if (!lowName.includes(brandSlug) && !brand.approvedMediaIds.includes(m.id)) continue;

      let role: SelectedReferenceAsset["role"] = "campaign_visual";
      if (lowName.includes("website")) role = "website_showcase";
      else if (lowName.includes("logo")) role = "brand_logo";
      else if (lowName.includes("product")) role = "product_or_portfolio";

      // Only attach website_showcase if style needs UI/website context, or keep top 2 diverse brand assets
      if (role === "website_showcase" && params.conceptStyle === "miniature_world") continue;

      selected.push({
        id: m.id,
        fileName: m.file_name,
        url: m.url,
        role,
        mimeType: m.mime_type,
      });
    }

    return selected;
  }
}
