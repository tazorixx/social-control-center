import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { CompetitorIntelligenceService } from "@/lib/studio/competitor-intelligence";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";
import { GeminiDownloadWatcher } from "@/lib/gemini/download-watcher";
import { PostService } from "@/lib/services/post";
import { ApprovalService } from "@/lib/services/approval";
import { generatePlatformMetadata } from "@/lib/studio/metadata-generator";

export type GeminiJobType = "IMAGE" | "VIDEO" | "HYBRID_REEL";
export type GeminiCreativeMode =
  | "PROMOTIONAL"
  | "EDUCATIONAL"
  | "PRODUCT_AD"
  | "WEBSITE_SHOWCASE"
  | "CONCEPTUAL"
  | "PHOTOREALISTIC"
  | "ILLUSTRATION"
  | "CAROUSEL"
  | "STORY"
  | "REEL_COVER"
  | "YOUTUBE_THUMBNAIL";

export type GeminiJobStatus =
  | "PROMPT_READY"
  | "WAITING_FOR_BROWSER"
  | "LOGIN_REQUIRED"
  | "WAITING_FOR_USER"
  | "GENERATING"
  | "WAITING_FOR_DOWNLOAD"
  | "IMPORTING"
  | "COMPOSING"
  | "COMPLETED"
  | "LIMIT_REACHED"
  | "FAILED"
  | "CANCELLED"
  | "PAUSED";

export type GeminiErrorCategory =
  | "NONE"
  | "PROVIDER_CAPACITY"
  | "QUOTA_EXHAUSTED"
  | "LOGIN_REQUIRED"
  | "UNSUPPORTED_MODEL"
  | "GENERATION_FAILED";

export function classifyGeminiError(message: string | null | undefined): {
  category: GeminiErrorCategory;
  status: GeminiJobStatus;
  retryable: boolean;
} {
  const msg = (message || "").trim();
  if (!msg) return { category: "NONE", status: "FAILED", retryable: true };
  if (/sign in|log in|login required|session expired|unauthenticated/i.test(msg)) {
    return { category: "LOGIN_REQUIRED", status: "LOGIN_REQUIRED", retryable: true };
  }
  if (/daily limit|monthly limit|out of credits|0 credits|quota exceeded|reached your limit|credit limit/i.test(msg)) {
    return { category: "QUOTA_EXHAUSTED", status: "LIMIT_REACHED", retryable: false };
  }
  if (/high traffic|high demand|temporarily unavailable|try again later|too many requests|capacity|overloaded|server busy/i.test(msg)) {
    return { category: "PROVIDER_CAPACITY", status: "FAILED", retryable: true };
  }
  if (/unsupported model|model not available|not available in your region|deprecated/i.test(msg)) {
    return { category: "UNSUPPORTED_MODEL", status: "FAILED", retryable: false };
  }
  return { category: "GENERATION_FAILED", status: "FAILED", retryable: true };
}

export interface GeminiJobRecord {
  id: string;
  businessProfileId: string;
  dailyContentItemId: string | null;
  postId: string | null;
  jobType: GeminiJobType;
  creativeMode: GeminiCreativeMode;
  status: GeminiJobStatus;
  promptText: string;
  videoStoryboard: Record<string, unknown>;
  aspectRatio: string;
  durationSeconds: number | null;
  creativeBrief: Record<string, unknown>;
  importedMediaIds: string[];
  finalMediaId: string | null;
  errorMessage: string | null;
  errorCategory: GeminiErrorCategory;
  provenance: Record<string, unknown>;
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

function toJobRecord(row: any): GeminiJobRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    dailyContentItemId: row.daily_content_item_id ?? null,
    postId: row.post_id ?? null,
    jobType: row.job_type,
    creativeMode: row.creative_mode,
    status: row.status,
    promptText: row.prompt_text,
    videoStoryboard: parseJson<Record<string, unknown>>(row.video_storyboard_json, {}),
    aspectRatio: row.aspect_ratio,
    durationSeconds: row.duration_seconds ?? null,
    creativeBrief: parseJson<Record<string, unknown>>(row.creative_brief_json, {}),
    importedMediaIds: parseJson<string[]>(row.imported_media_ids_json, []),
    finalMediaId: row.final_media_id ?? null,
    errorMessage: row.error_message ?? null,
    errorCategory: (row.error_category as GeminiErrorCategory) || "NONE",
    provenance: parseJson<Record<string, unknown>>(row.provenance_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class GeminiCreativeEngine {
  static listJobs(businessProfileId?: string, limit = 40): GeminiJobRecord[] {
    const db = getDb();
    const rows = businessProfileId
      ? (db
          .prepare("SELECT * FROM gemini_generation_jobs WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT ?")
          .all(businessProfileId, limit) as any[])
      : (db
          .prepare("SELECT * FROM gemini_generation_jobs ORDER BY created_at DESC LIMIT ?")
          .all(limit) as any[]);
    return rows.map(toJobRecord);
  }

  static prepareImageBriefAndPrompt(params: {
    businessProfileId: string;
    creativeMode?: GeminiCreativeMode;
    topicOverride?: string;
    aspectRatio?: string;
  }): {
    promptText: string;
    aspectRatio: string;
    brief: Record<string, unknown>;
  } {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const patterns = CompetitorIntelligenceService.listCreativePatterns(brand.id);
    const refs = CompetitorIntelligenceService.listContentRefs(brand.id, 6);
    const mode = params.creativeMode || "PROMOTIONAL";
    const aspectRatio = params.aspectRatio || (mode === "STORY" ? "9:16" : mode === "YOUTUBE_THUMBNAIL" ? "16:9" : "4:5");
    const topic = params.topicOverride?.trim() || brand.contentPillars[0] || brand.industry;
    const services = brand.productsServices.slice(0, 3).join(", ") || brand.industry;
    const offer = brand.approvedOffers[0] || brand.ctaPreferences;

    const brief = {
      businessName: brand.name,
      services,
      audience: brand.targetAudience,
      objective: brand.marketingObjectives[0] || "Generate qualified local business inquiries",
      creativeMode: mode,
      topic,
      colorPalette: [brand.primaryColor, brand.secondaryColor, brand.accentColor],
      visualDirection: brand.visualStyle || "clean-modern editorial",
      lighting: mode === "PHOTOREALISTIC" ? "Warm natural studio lighting with crisp depth" : "High-contrast studio lighting",
      typography: "Minimal bold sans-serif headline area with clean negative space",
      aspectRatio,
      cta: offer,
      researchPatternsUsed: patterns.slice(0, 2).map((p) => p.title),
      referenceSourcesCount: refs.length,
    };

    const promptText = [
      `Create an original ${mode.toLowerCase().replace(/_/g, " ")} marketing visual (${aspectRatio} aspect ratio) for ${brand.name}, a ${brand.industry} company in ${brand.location} serving ${brand.targetAudience}.`,
      `Core concept: ${topic}. Highlight services: ${services}.`,
      `Visual style: ${brief.visualDirection}, palette anchored in deep slate (${brand.primaryColor}), sky blue (${brand.secondaryColor}), and warm amber (${brand.accentColor}) accents.`,
      `Composition: clean editorial visual hierarchy with generous negative space at top/bottom for brand overlay, realistic modern workspace or device showcase metaphor, crisp ${brief.lighting}, NO cluttered text, NO generic stock watermarks, NO competitor logos.`,
      `Keep any embedded text minimal and legible; final brand logo and CTA ("${offer}") will be verified post-import.`,
    ].join(" ");

    return { promptText, aspectRatio, brief };
  }

  static prepareVideoBriefAndPrompt(params: {
    businessProfileId: string;
    topicOverride?: string;
    durationSeconds?: number;
    aspectRatio?: string;
  }): {
    promptText: string;
    aspectRatio: string;
    durationSeconds: number;
    storyboard: Record<string, unknown>;
    brief: Record<string, unknown>;
  } {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const durationSeconds = params.durationSeconds || 8;
    const aspectRatio = params.aspectRatio || "9:16";
    const topic = params.topicOverride?.trim() || brand.contentPillars[0] || brand.industry;
    const services = brand.productsServices.slice(0, 3).join(", ") || brand.industry;

    const storyboard = {
      concept: `${brand.name} — ${topic}`,
      openingHook: "Local business owner checking incoming inquiries on mobile with crisp modern UI motion.",
      scenes: [
        { sec: "0-2", visual: "Dynamic close-up of mobile screen loading fast local business website", camera: "Smooth push-in" },
        { sec: "2-5", visual: "Clean split transition showing Google Maps pin and WhatsApp inquiry notification", camera: "Subtle pan right" },
        { sec: "5-8", visual: "Confident business workspace hero shot with warm lighting and space for CTA", camera: "Gentle pull-back" },
      ],
      visualStyle: "Modern commercial motion, high contrast, realistic lighting",
      audioRequirements: "Clean ambient background bed; voiceover and captions added in local assembly.",
      aspectRatio,
    };

    const promptText = [
      `Generate a ${durationSeconds}-second vertical (${aspectRatio}) commercial B-roll video clip for ${brand.name} (${brand.industry} for ${brand.targetAudience}).`,
      `Scene flow: (1) Smooth push-in on a modern smartphone displaying a fast, clean local business website; (2) Subtle transition to a bright Indian retail/office workspace with warm natural lighting; (3) Clean ending frame with soft negative space for brand CTA.`,
      `Style: crisp 24fps commercial cinematography, shallow depth of field, colors harmonized with ${brand.primaryColor} and ${brand.accentColor}. No garbled on-screen text or watermarks.`,
    ].join(" ");

    return {
      promptText,
      aspectRatio,
      durationSeconds,
      storyboard,
      brief: { businessName: brand.name, topic, services, aspectRatio, durationSeconds },
    };
  }

  static async createJob(params: {
    businessProfileId: string;
    dailyContentItemId?: string | null;
    jobType: GeminiJobType;
    creativeMode?: GeminiCreativeMode;
    topicOverride?: string;
    aspectRatio?: string;
    durationSeconds?: number;
    openBrowser?: boolean;
    createDraft?: boolean;
  }): Promise<GeminiJobRecord> {
    const db = getDb();
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const prep =
      params.jobType === "IMAGE"
        ? {
            ...this.prepareImageBriefAndPrompt({
              businessProfileId: brand.id,
              creativeMode: params.creativeMode,
              topicOverride: params.topicOverride,
              aspectRatio: params.aspectRatio,
            }),
            durationSeconds: null,
            storyboard: {},
          }
        : this.prepareVideoBriefAndPrompt({
            businessProfileId: brand.id,
            topicOverride: params.topicOverride,
            durationSeconds: params.durationSeconds,
            aspectRatio: params.aspectRatio,
          });

    let postId: string | null = null;
    if (params.createDraft !== false) {
      const meta = await generatePlatformMetadata({
        brandProfileId: brand.id,
        topic: String(prep.brief.topic || brand.industry),
        headline: `${brand.name}: ${String(prep.brief.topic || brand.industry)}`.slice(0, 80),
        category: params.creativeMode === "EDUCATIONAL" ? "educational" : "promotional",
        language: brand.preferredLanguage,
        keyPoints: brand.productsServices.slice(0, 3),
      });
      const fullCaption = `${meta.instagram.caption}\n\n${meta.instagram.hashtags.join(" ")}`;
      const post = PostService.createPost({
        title: `[${brand.name} · Gemini] ${String(prep.brief.topic || brand.industry)}`.slice(0, 120),
        masterContent: fullCaption,
        platforms: ["instagram", "facebook"],
        tags: [brand.name, "gemini-browser", params.jobType.toLowerCase()],
        createdBy: "GeminiCreativeEngine",
        platformVariants: [
          {
            platform: "instagram",
            customizedContent: fullCaption,
            mediaIds: [],
            platformMetadata: { aiGenerated: true, source: "gemini-browser" },
          },
        ],
      });
      ApprovalService.submitForApproval(post.id, "GeminiCreativeEngine");
      postId = post.id;
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    let status: GeminiJobStatus = "PROMPT_READY";

    if (params.openBrowser) {
      const opened = await geminiBrowserManager.openPromptInGemini(prep.promptText);
      status =
        opened.status.state === "LOGIN_REQUIRED" || opened.status.state === "SESSION_EXPIRED"
          ? "LOGIN_REQUIRED"
          : "WAITING_FOR_USER";
    }

    db.prepare(`
      INSERT INTO gemini_generation_jobs (
        id, business_profile_id, daily_content_item_id, post_id, job_type, creative_mode,
        status, prompt_text, video_storyboard_json, aspect_ratio, duration_seconds,
        creative_brief_json, imported_media_ids_json, provenance_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)
    `).run(
      id,
      brand.id,
      params.dailyContentItemId ?? null,
      postId,
      params.jobType,
      params.creativeMode || "PROMOTIONAL",
      status,
      prep.promptText,
      JSON.stringify(prep.storyboard),
      prep.aspectRatio,
      prep.durationSeconds,
      JSON.stringify(prep.brief),
      JSON.stringify({
        aiGenerated: true,
        engine: "gemini-chromium-browser",
        apiKeyUsed: false,
      }),
      now,
      now
    );

    return toJobRecord(db.prepare("SELECT * FROM gemini_generation_jobs WHERE id = ?").get(id));
  }

  static async performJobAction(
    jobId: string,
    action:
      | "pause"
      | "resume"
      | "cancel"
      | "retry"
      | "edit_prompt"
      | "open_gemini"
      | "import_file"
      | "regenerate",
    payload?: Record<string, any>
  ): Promise<GeminiJobRecord> {
    const db = getDb();
    const row = db.prepare("SELECT * FROM gemini_generation_jobs WHERE id = ?").get(jobId) as any;
    if (!row) throw new Error(`Gemini job "${jobId}" not found.`);
    const now = new Date().toISOString();

    if (action === "pause") {
      db.prepare("UPDATE gemini_generation_jobs SET status = 'PAUSED', updated_at = ? WHERE id = ?").run(now, jobId);
    } else if (action === "resume") {
      db.prepare("UPDATE gemini_generation_jobs SET status = 'WAITING_FOR_USER', updated_at = ? WHERE id = ?").run(now, jobId);
    } else if (action === "cancel") {
      db.prepare("UPDATE gemini_generation_jobs SET status = 'CANCELLED', updated_at = ? WHERE id = ?").run(now, jobId);
    } else if (action === "retry" || action === "regenerate") {
      db.prepare("UPDATE gemini_generation_jobs SET status = 'PROMPT_READY', error_message = NULL, error_category = 'NONE', updated_at = ? WHERE id = ?").run(now, jobId);
    } else if (action === "edit_prompt") {
      const promptText = String(payload?.promptText || "").trim();
      if (!promptText) throw new Error("promptText is required.");
      db.prepare("UPDATE gemini_generation_jobs SET prompt_text = ?, updated_at = ? WHERE id = ?").run(promptText, now, jobId);
    } else if (action === "open_gemini") {
      const opened = await geminiBrowserManager.openPromptInGemini(row.prompt_text);
      const nextStatus: GeminiJobStatus =
        opened.status.state === "LOGIN_REQUIRED" || opened.status.state === "SESSION_EXPIRED"
          ? "LOGIN_REQUIRED"
          : "WAITING_FOR_DOWNLOAD";
      db.prepare("UPDATE gemini_generation_jobs SET status = ?, updated_at = ? WHERE id = ?").run(nextStatus, now, jobId);
    } else if (action === "import_file") {
      await GeminiDownloadWatcher.scanAndImport({ jobId });
    }

    return toJobRecord(db.prepare("SELECT * FROM gemini_generation_jobs WHERE id = ?").get(jobId));
  }

  static recordError(jobId: string, errorMessage: string): GeminiJobRecord {
    const db = getDb();
    const { category, status } = classifyGeminiError(errorMessage);
    const now = new Date().toISOString();
    db.prepare(
      "UPDATE gemini_generation_jobs SET status = ?, error_message = ?, error_category = ?, updated_at = ? WHERE id = ?"
    ).run(status, errorMessage, category, now, jobId);
    return toJobRecord(db.prepare("SELECT * FROM gemini_generation_jobs WHERE id = ?").get(jobId));
  }
}
