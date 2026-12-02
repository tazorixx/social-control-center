import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { buildBangMotionHtml } from "@/lib/video/bang-motion-builder";
import { generateSrtSubtitles, synthesizeLocalVoiceover } from "@/lib/video/audio-subtitles";
import { renderBangMotionToMp4 } from "@/lib/video/renderer";
import { inspectVideoQuality } from "@/lib/video/qa-inspector";
import {
  analyzeAuthorizedVideoCached,
  computeFileSha256,
  detectVideoEncoder,
  extractClipWithFfmpeg,
  selectClipsFromAnalysis,
  validateSafeLocalVideoPath,
} from "@/lib/video/auto-analyzer";
import { MediaService } from "@/lib/services/media";
import { PostService } from "@/lib/services/post";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";
import { InstagramResearchJobManager } from "@/lib/instagram/job-manager";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import {
  BrandProfileRecord,
  StoryboardScene,
  VideoFingerprint,
  VideoLanguage,
  VideoProjectRecord,
} from "@/lib/video/types";

const execFileAsync = promisify(execFile);

export type AutoVideoMode =
  | "ORIGINAL_MOTION"
  | "HYBRID_REEL"
  | "BUSINESS_PROMO"
  | "EDUCATIONAL"
  | "TREND_ADAPTATION"
  | "MULTI_VARIATION";

export type AutoVideoStatus =
  | "QUEUED"
  | "FINDING_REFERENCES"
  | "ANALYZING_VIDEOS"
  | "SELECTING_HOOKS"
  | "GENERATING_SCRIPT"
  | "CREATING_STORYBOARD"
  | "PREPARING_ASSETS"
  | "GENERATING_VOICEOVER"
  | "RENDERING_SCENES"
  | "ASSEMBLING_VIDEO"
  | "VALIDATING_OUTPUT"
  | "COMPLETED"
  | "PARTIALLY_COMPLETED"
  | "PAUSED"
  | "CANCELLED"
  | "FAILED";

export type CreativeConcept = "PROBLEM_SOLUTION" | "EDUCATIONAL_STORY" | "BUSINESS_PROMO";
export type GenerationStrategy =
  | "VERIFIED_INSTAGRAM_TREND"
  | "CROSS_PLATFORM_TREND"
  | "ORIGINAL_BUSINESS_CONTENT";

export interface StartAutoVideoInput {
  businessProfileId?: string | null;
  topic: string;
  mode?: AutoVideoMode;
  generationStrategy?: GenerationStrategy;
  creativeConcept?: CreativeConcept;
  researchJobId?: string | null;
  researchRationale?: string;
  sourceTrigger?: "MANUAL" | "SELECTED_REELS" | "TODAYS_TRENDS" | "SCHEDULED";
  durationSeconds?: number;
  language?: VideoLanguage;
  voiceName?: string;
  speakingSpeed?: number;
  visualStyle?: VideoFingerprint;
  variationCount?: number;
  selectedReelIds?: string[];
  authorizedVideoPaths?: string[];
  forceFailTts?: boolean;
  skipRenderForTest?: boolean;
}

const activeControllers = new Map<
  string,
  { paused: boolean; cancelled: boolean; abortController: AbortController }
>();

export interface AutoVideoLogEntry {
  ts: string;
  stage: string;
  outcome: "ok" | "warn" | "error";
  durationMs: number;
  detail: string;
}

function appendJobLog(
  jobId: string,
  stage: string,
  outcome: "ok" | "warn" | "error",
  durationMs: number,
  detail: string
) {
  const db = getDb();
  const row = db
    .prepare("SELECT execution_logs_json FROM auto_video_jobs WHERE id = ?")
    .get(jobId) as any;
  if (!row) return;
  const logs = safeJson<AutoVideoLogEntry[]>(row.execution_logs_json, []);
  logs.push({ ts: new Date().toISOString(), stage, outcome, durationMs, detail });
  db.prepare("UPDATE auto_video_jobs SET execution_logs_json = ?, last_progress_at = ? WHERE id = ?").run(
    JSON.stringify(logs.slice(-60)),
    new Date().toISOString(),
    jobId
  );
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function updateAutoJob(
  jobId: string,
  patch: Partial<{
    status: AutoVideoStatus;
    progressPct: number;
    currentStageLabel: string;
    selectedReferencesJson: string;
    hooksJson: string;
    selectedHook: string;
    scriptText: string;
    storyboardJson: string;
    assetManifestJson: string;
    originalityReportJson: string;
    qualityReportJson: string;
    voiceoverMetaJson: string;
    outputProjectId: string | null;
    outputMediaAssetId: string | null;
    outputMp4Path: string | null;
    renderDurationMs: number;
    errorMessage: string | null;
    activeSubprocess: string | null;
    completedFrames: number;
    totalFrames: number;
    lastProgressAt: string | null;
    researchJobId: string | null;
    creativeConcept: CreativeConcept;
    researchRationale: string;
    instagramRefCount: number;
    externalRefCount: number;
  }>
) {
  const db = getDb();
  const row = db.prepare("SELECT * FROM auto_video_jobs WHERE id = ?").get(jobId) as any;
  if (!row) return;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE auto_video_jobs
    SET status = ?, progress_pct = ?, current_stage_label = ?,
        selected_references_json = ?, hooks_json = ?, selected_hook = ?,
        script_text = ?, storyboard_json = ?, asset_manifest_json = ?,
        originality_report_json = ?, quality_report_json = ?, voiceover_meta_json = ?,
        output_project_id = ?, output_media_asset_id = ?, output_mp4_path = ?,
        render_duration_ms = ?, error_message = ?,
        active_subprocess = ?, completed_frames = ?, total_frames = ?, last_progress_at = ?,
        research_job_id = ?, creative_concept = ?, research_rationale = ?,
        instagram_ref_count = ?, external_ref_count = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    patch.status ?? row.status,
    patch.progressPct ?? row.progress_pct,
    patch.currentStageLabel ?? row.current_stage_label,
    patch.selectedReferencesJson ?? row.selected_references_json,
    patch.hooksJson ?? row.hooks_json,
    patch.selectedHook ?? row.selected_hook,
    patch.scriptText ?? row.script_text,
    patch.storyboardJson ?? row.storyboard_json,
    patch.assetManifestJson ?? row.asset_manifest_json,
    patch.originalityReportJson ?? row.originality_report_json,
    patch.qualityReportJson ?? row.quality_report_json,
    patch.voiceoverMetaJson ?? row.voiceover_meta_json,
    patch.outputProjectId !== undefined ? patch.outputProjectId : row.output_project_id,
    patch.outputMediaAssetId !== undefined ? patch.outputMediaAssetId : row.output_media_asset_id,
    patch.outputMp4Path !== undefined ? patch.outputMp4Path : row.output_mp4_path,
    patch.renderDurationMs ?? row.render_duration_ms,
    patch.errorMessage !== undefined ? patch.errorMessage : row.error_message,
    patch.activeSubprocess !== undefined ? patch.activeSubprocess : row.active_subprocess,
    patch.completedFrames ?? row.completed_frames ?? 0,
    patch.totalFrames ?? row.total_frames ?? 0,
    patch.lastProgressAt !== undefined ? patch.lastProgressAt : now,
    patch.researchJobId !== undefined ? patch.researchJobId : row.research_job_id,
    patch.creativeConcept ?? row.creative_concept ?? "PROBLEM_SOLUTION",
    patch.researchRationale !== undefined ? patch.researchRationale : row.research_rationale ?? "",
    patch.instagramRefCount ?? row.instagram_ref_count ?? 0,
    patch.externalRefCount ?? row.external_ref_count ?? 0,
    now,
    jobId
  );
}

function computeNGramOverlap(candidate: string, references: string[]): number {
  const toTrigrams = (s: string) => {
    const words = s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean);
    const set = new Set<string>();
    for (let i = 0; i <= words.length - 3; i++) {
      set.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
    }
    return set;
  };
  const candSet = toTrigrams(candidate);
  if (candSet.size === 0) return 0;
  let maxOverlap = 0;
  for (const ref of references) {
    const refSet = toTrigrams(ref);
    if (refSet.size === 0) continue;
    let hits = 0;
    for (const g of candSet) {
      if (refSet.has(g)) hits++;
    }
    const ratio = hits / candSet.size;
    if (ratio > maxOverlap) maxOverlap = ratio;
  }
  return Number(maxOverlap.toFixed(3));
}

function buildOriginalHooks(
  topic: string,
  brand: BrandProfileRecord,
  mode: AutoVideoMode,
  language: VideoLanguage = "en",
  concept: CreativeConcept = "PROBLEM_SOLUTION"
): string[] {
  const audience = brand.targetAudience || "Indian local business owners";
  if (language === "hi-en") {
    if (concept === "EDUCATIONAL_STORY") {
      return [
        `${brand.name} ke saath dekhiye ${topic} kaise 3 simple steps mein leads laata hai`,
        `Aksar ${audience} ${topic} mein ye 3 galtiyan karte hain — aaiye samjhte hain`,
        `Zero confusion: ${topic} ka practical roadmap jo Indian market mein kaam karta hai`,
        `${topic} shuru karne se pehle ye 30-second breakdown zaroor dekhein`,
        `Real results chahiye? ${topic} ko ${brand.name} ke style mein structure karein`,
      ];
    }
    if (concept === "BUSINESS_PROMO") {
      return [
        `${brand.name} help karta hai ${audience} ko ${topic} ke saath fast grow karne mein`,
        `Apne business ke liye professional ${topic} chahiye? Dekhiye ${brand.name} kaise kaam karta hai`,
        `${topic} ko banayein apna 24/7 lead engine ${brand.name} ke saath`,
        `Local customers tak pahunchna ab aasaan hai — ${brand.name} ka ${topic} system`,
        `Sirf 30 seconds mein dekhein ${brand.name} ${topic} se inquiry kaise badhata hai`,
      ];
    }
    return [
      `${topic} pe paisa kharch karne se pehle ye 3 mistakes avoid karein`,
      `Kya aapka ${topic} bhi customers nahi laa raha? Ye hai asli reason`,
      `${audience} ke liye ${topic} ka sabse practical 3-step formula`,
      `Purane tareeke chhodo, ${topic} ko smart tareeke se use karein`,
      `${brand.name} ki 3-step checklist jo ${topic} se real inquiries laati hai`,
    ];
  }

  const prefix =
    concept === "EDUCATIONAL_STORY" || mode === "EDUCATIONAL"
      ? "Most teams miss this about"
      : concept === "BUSINESS_PROMO" || mode === "BUSINESS_PROMO"
      ? `How ${brand.name} delivers`
      : "Stop guessing with";
  return [
    `${prefix} ${topic} — here is the 3-step system for ${audience}`,
    `3 ${topic} mistakes quietly costing ${audience} leads every week`,
    `Before you spend on ${topic}, check this 30-second framework`,
    `Why top ${brand.industry || "local"} brands structure ${topic} differently`,
    `The ${topic} playbook ${brand.name} uses to turn views into inquiries`,
  ];
}

function buildValidatedStoryboard(params: {
  topic: string;
  hook: string;
  brand: BrandProfileRecord;
  durationSeconds: number;
  mode: AutoVideoMode;
  language?: VideoLanguage;
  concept?: CreativeConcept;
  researchSummary?: string;
  authorizedClips: Array<{ assetId: string; filePath: string; startSec: number; durationSec: number }>;
}): StoryboardScene[] {
  const total = Math.max(8, params.durationSeconds);
  const beatCount = total >= 45 ? 5 : total >= 25 ? 4 : 3;
  const baseDur = Math.floor(total / beatCount);
  const remainder = total - baseDur * beatCount;
  const isHinglish = params.language === "hi-en";
  const concept = params.concept || "PROBLEM_SOLUTION";
  const cta = params.brand.ctaPreferences || `Save & message ${params.brand.name}`;

  const templates = isHinglish
    ? concept === "BUSINESS_PROMO"
      ? [
          {
            title: "Brand Promise Hook",
            onScreenText: params.hook.slice(0, 68),
            narration: `${params.hook}.`,
            animation: "Kinetic zoom + brand badge reveal",
          },
          {
            title: "Business Pain Point",
            onScreenText: `${params.topic} — Real Problem`,
            narration: `Aaj kal ${params.brand.targetAudience || "local businesses"} ko online trust aur fast mobile experience dono chahiye.`,
            animation: "Split contrast card + downward slide",
          },
          {
            title: `${params.brand.name} Solution`,
            onScreenText: `${params.brand.name} Advantage`,
            narration: `${params.brand.name} banata hai fast, mobile-ready aur conversion-focused ${params.topic} jo seedha WhatsApp aur call leads laaye.`,
            animation: "Spotlight showcase + metric highlight",
          },
          {
            title: "Clear CTA",
            onScreenText: cta,
            narration: `${cta}. Aaj hi ${params.brand.name} ko message karein.`,
            animation: "High-contrast CTA badge + logo lockup",
          },
        ]
      : [
          {
            title: "Opening Hook",
            onScreenText: params.hook.slice(0, 68),
            narration: `${params.hook}.`,
            animation: "Kinetic zoom + bold headline reveal",
          },
          {
            title: "Real Mistake",
            onScreenText: `Why ${params.topic} stalls`,
            narration: `Zyadatar ${params.brand.targetAudience || "businesses"} slow pages aur weak CTA ki wajah se daily inquiries miss kar dete hain.`,
            animation: "Split contrast card + downward slide",
          },
          {
            title: "3-Step Action Plan",
            onScreenText: `3 Steps by ${params.brand.name}`,
            narration: `Step 1: 3-second clear offer. Step 2: Mobile speed aur local proof. Step 3: Direct WhatsApp ya booking button.`,
            animation: "Numbered kinetic checklist + metric spotlight",
          },
          {
            title: "Closing CTA",
            onScreenText: cta,
            narration: `Is Reel ko save karein aur ${params.brand.name} ke saath apna ${params.topic} upgrade karein. ${cta}.`,
            animation: "High-contrast CTA badge + logo lockup",
          },
        ]
    : [
        {
          title: "Opening Hook",
          onScreenText: params.hook.slice(0, 68),
          narration: `${params.hook}.`,
          animation: "Kinetic zoom + bold headline reveal",
        },
        {
          title: "Core Problem",
          onScreenText: `Why ${params.topic} stalls`,
          narration: `Most ${params.brand.targetAudience || "businesses"} post without a clear hook or local proof for ${params.topic}.`,
          animation: "Split contrast card + downward slide",
        },
        {
          title: "Actionable Framework",
          onScreenText: `3 Steps for ${params.brand.name}`,
          narration: `Focus on one specific customer pain, show real proof in the first 3 seconds, and end with one clear next step.`,
          animation: "Numbered kinetic checklist + metric spotlight",
        },
        {
          title: "Proof & Local Positioning",
          onScreenText: `Built for ${params.brand.industry || "Growth"}`,
          narration: `${params.brand.name} keeps every campaign practical, measurable, and tailored to your audience.`,
          animation: "Parallax showcase + brand accent bar",
        },
        {
          title: "Closing CTA",
          onScreenText: cta,
          narration: cta,
          animation: "High-contrast CTA badge + logo lockup",
        },
      ];

  const scenes: StoryboardScene[] = [];
  let cursor = 0;
  for (let i = 0; i < beatCount; i++) {
    const dur = baseDur + (i === beatCount - 1 ? remainder : 0);
    const tpl = templates[i === beatCount - 1 ? templates.length - 1 : i];
    const startSec = cursor;
    const endSec = cursor + dur;
    cursor = endSec;
    const clip = params.authorizedClips[i % Math.max(1, params.authorizedClips.length)];
    scenes.push({
      id: `scene-${i + 1}`,
      index: i + 1,
      label: tpl.title,
      startSec,
      endSec,
      onScreenHeadline: tpl.onScreenText,
      narration: tpl.narration,
      visualFocus:
        params.mode === "HYBRID_REEL" && clip
          ? `Hybrid authorized clip (${path.basename(clip.filePath)}) + Bang Motion overlay`
          : `Bang Motion continuous camera (${params.brand.primaryColor} / ${params.brand.accentColor})`,
      cameraMotion: tpl.animation,
    });
  }
  return scenes;
}

export class AutoVideoGenerationManager {
  static registerAuthorizedMedia(input: {
    filePath: string;
    sourceType: "USER_UPLOAD" | "MEDIA_LIBRARY" | "USER_OWNED_IG" | "LICENSED" | "PUBLIC_DOMAIN" | "BRAND_ASSET";
    reuseAuthorized: boolean;
    licenseNote?: string;
    attribution?: string;
    assetId?: string | null;
  }) {
    const safePath = validateSafeLocalVideoPath(input.filePath);
    const sha256Hash = computeFileSha256(safePath);
    const db = getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO authorized_media_sources (
        id, asset_id, file_path, sha256_hash, source_type, reuse_authorized,
        license_note, attribution, duration_sec, width, height, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)
    `).run(
      id,
      input.assetId ?? null,
      safePath,
      sha256Hash,
      input.sourceType,
      input.reuseAuthorized ? 1 : 0,
      input.licenseNote || "User-provided authorized media",
      input.attribution || "",
      now
    );
    return { id, filePath: safePath, sha256Hash, reuseAuthorized: input.reuseAuthorized };
  }

  static startJob(input: StartAutoVideoInput) {
    const db = getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    const mode: AutoVideoMode = input.mode || "ORIGINAL_MOTION";
    const duration = Math.max(8, Math.min(90, Number(input.durationSeconds || 15)));
    const language: VideoLanguage = input.language || "en";
    const visualStyle: VideoFingerprint = input.visualStyle || "kinetic-camera-world";

    let brandId = input.businessProfileId || null;
    if (!brandId) {
      const profiles = BrandProfileService.listProfiles();
      if (profiles.length > 0) {
        brandId = profiles[0].id;
      } else {
        brandId = BrandProfileService.upsertProfile({
          name: "Hermes Social Brand",
          description: "Practical growth & marketing studio for Indian SMBs",
          industry: "Digital Marketing",
          targetAudience: "Indian business owners & local brands",
          brandVoice: "Clear, practical, and direct",
        }).id;
      }
    }

    db.prepare(`
      INSERT INTO auto_video_jobs (
        id, business_profile_id, topic, mode, source_trigger, duration_seconds,
        language, voice_name, speaking_speed, visual_style, variation_count,
        research_job_id, creative_concept, research_rationale,
        status, progress_pct, current_stage_label, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED', 0, 'Queued', ?, ?)
    `).run(
      id,
      brandId,
      input.topic.trim(),
      mode,
      input.sourceTrigger || "MANUAL",
      duration,
      language,
      input.voiceName || "Microsoft Zira",
      Number(input.speakingSpeed || 1.0),
      visualStyle,
      Math.max(1, Math.min(5, Number(input.variationCount || 1))),
      input.researchJobId || null,
      input.creativeConcept || "PROBLEM_SOLUTION",
      input.researchRationale || "",
      now,
      now
    );

    const ctrl = { paused: false, cancelled: false, abortController: new AbortController() };
    activeControllers.set(id, ctrl);
    appendJobLog(id, "JOB_INIT", "ok", 0, `Initialized ${mode} (${duration}s, ${language}) for "${input.topic.trim()}"`);

    if (!input.skipRenderForTest) {
      void this.executeJob(id, input);
    }
    return this.getJob(id);
  }

  static async executeJob(jobId: string, opts?: Partial<StartAutoVideoInput>) {
    const startTime = Date.now();
    const db = getDb();
    const job = db.prepare("SELECT * FROM auto_video_jobs WHERE id = ?").get(jobId) as any;
    if (!job) return;

    const ctrl = activeControllers.get(jobId) || {
      paused: false,
      cancelled: false,
      abortController: new AbortController(),
    };
    activeControllers.set(jobId, ctrl);
    const shouldStop = () => ctrl.cancelled || ctrl.paused || ctrl.abortController.signal.aborted;
    let lastActivityMs = Date.now();
    const touchActivity = () => {
      lastActivityMs = Date.now();
    };
    const stallWatchdog = setInterval(() => {
      if (Date.now() - lastActivityMs > 120_000 && !ctrl.abortController.signal.aborted) {
        appendJobLog(jobId, "STALL_WATCHDOG", "error", 120_000, "No progress for >120s; aborting active subprocesses.");
        ctrl.abortController.abort();
      }
    }, 10_000);

    try {
      const brand =
        (job.business_profile_id
          ? BrandProfileService.listProfiles().find((b) => b.id === job.business_profile_id)
          : null) ||
        BrandProfileService.listProfiles()[0];

      // STAGE 1: Finding references (10%)
      updateAutoJob(jobId, {
        status: "FINDING_REFERENCES",
        progressPct: 10,
        currentStageLabel: "Finding relevant Reel, trend & saved research references",
      });
      if (shouldStop()) return;

      const igRows = db
        .prepare("SELECT id, canonical_url, caption, hashtags_json, content_type, published_at, fetched_at FROM instagram_content ORDER BY fetched_at DESC LIMIT 8")
        .all() as any[];
      const oppRows = job.research_job_id
        ? (db
            .prepare("SELECT id, title, reel_concept, source_url, evidence_rationale, created_at FROM instagram_opportunities WHERE job_id = ? ORDER BY created_at DESC LIMIT 5")
            .all(job.research_job_id) as any[])
        : (db
            .prepare("SELECT id, title, reel_concept, source_url, evidence_rationale, created_at FROM instagram_opportunities ORDER BY created_at DESC LIMIT 5")
            .all() as any[]);
      const taskRows = job.research_job_id
        ? (db
            .prepare("SELECT id, source_name, query_text, status, items_found, updated_at FROM instagram_research_tasks WHERE job_id = ?")
            .all(job.research_job_id) as any[])
        : [];
      const trendRows = db
        .prepare("SELECT id, trend_name, growth_evidence, evidence_url, discovered_at FROM growth_trends ORDER BY discovered_at DESC LIMIT 5")
        .all() as any[];

      const mappedContentRefs = igRows.map((r) => {
        const isActualIg = String(r.canonical_url || "").toLowerCase().includes("instagram.com");
        return {
          kind: isActualIg ? "instagram_content" : "external_indexed_content",
          platformOrigin: isActualIg ? "instagram" : "external_discovery",
          id: r.id,
          title: (r.caption || "Reference").slice(0, 90),
          url: r.canonical_url,
          publishedAt: r.published_at || null,
          observedAt: r.fetched_at,
          sourceType: r.content_type,
        };
      });
      const igRefs = mappedContentRefs.filter((r) => r.platformOrigin === "instagram");
      const nonIgIndexedRefs = mappedContentRefs.filter((r) => r.platformOrigin !== "instagram");
      const extRefs = [
        ...nonIgIndexedRefs,
        ...oppRows.map((o) => ({
          kind: "research_opportunity",
          platformOrigin: "external_synthesis",
          id: o.id,
          title: o.title,
          url: o.source_url || "research-opportunity",
          observedAt: o.created_at,
          rationale: o.evidence_rationale,
          sourceType: "opportunity",
        })),
        ...taskRows
          .filter((t) => t.status === "SUCCEEDED" && t.items_found > 0)
          .map((t) => ({
            kind: "research_task",
            platformOrigin: t.source_name === "public_profile_meta" ? "instagram" : "external_discovery",
            id: t.id,
            title: `${t.source_name}: ${t.query_text} (${t.items_found} items)`,
            url: t.source_name,
            observedAt: t.updated_at,
            sourceType: t.source_name,
          })),
        ...trendRows.map((t) => ({
          kind: "growth_trend",
          platformOrigin: "external_discovery",
          id: t.id,
          title: t.trend_name,
          url: t.evidence_url || "growth-radar",
          observedAt: t.discovered_at,
          sourceType: "trend",
        })),
      ];

      const references = [...igRefs, ...extRefs].slice(0, 12);
      const igRefCount = igRefs.length + taskRows.filter((t) => t.source_name === "public_profile_meta" && t.items_found > 0).length;
      const extRefCount = extRefs.length;
      const autoRationale =
        job.research_rationale ||
        `Selected "${job.topic}" for ${brand.name} (${brand.targetAudience}) backed by ${igRefCount} Instagram reference(s) and ${extRefCount} external discovery signal(s).`;

      updateAutoJob(jobId, {
        selectedReferencesJson: JSON.stringify(references),
        instagramRefCount: igRefCount,
        externalRefCount: extRefCount,
        researchRationale: autoRationale,
      });

      if (opts?.generationStrategy === "VERIFIED_INSTAGRAM_TREND" && igRefCount === 0) {
        throw new Error(
          "Verified Instagram Trend Adaptation requires at least 1 real Instagram reference; none were found. Choose Cross-Platform Trend Adaptation or Original Business Content explicitly."
        );
      }
      if (opts?.generationStrategy === "CROSS_PLATFORM_TREND" && extRefCount === 0 && igRefCount === 0) {
        throw new Error(
          "Cross-Platform Trend Adaptation requires recent relevant external research; none were found."
        );
      }

      // STAGE 2: Analyzing authorized reference videos (22%)
      updateAutoJob(jobId, {
        status: "ANALYZING_VIDEOS",
        progressPct: 22,
        currentStageLabel: "Analyzing authorized reference videos (FFmpeg + Whisper + SceneDetect)",
      });
      if (shouldStop()) return;

      const candidatePaths = new Set<string>(opts?.authorizedVideoPaths || []);
      const authRows = db
        .prepare("SELECT id, file_path, reuse_authorized FROM authorized_media_sources WHERE reuse_authorized = 1 ORDER BY created_at DESC LIMIT 3")
        .all() as any[];
      for (const ar of authRows) {
        if (ar.file_path && fs.existsSync(/*turbopackIgnore: true*/ ar.file_path)) {
          candidatePaths.add(ar.file_path);
        }
      }

      const analyzedVideos: any[] = [];
      const selectedClips: any[] = [];
      for (const vp of Array.from(candidatePaths).slice(0, 2)) {
        try {
          const analysis = await analyzeAuthorizedVideoCached(vp);
          analyzedVideos.push({
            filePath: analysis.filePath,
            sha256Hash: analysis.sha256Hash,
            cacheHit: analysis.cacheHit,
            durationSec: analysis.durationSec,
            hook1s: analysis.hook1s,
            hook3s: analysis.hook3s,
            hook5s: analysis.hook5s,
            scenesCount: analysis.scenes.length,
          });
          selectedClips.push(
            ...selectClipsFromAnalysis({
              analysis,
              assetId: analysis.sha256Hash.slice(0, 12),
              reuseAuthorized: true,
              maxClips: 2,
            })
          );
        } catch {
          /* Do not block job if one reference video is unavailable */
        }
      }

      // STAGE 3: Selecting hooks & originality check (34%)
      updateAutoJob(jobId, {
        status: "SELECTING_HOOKS",
        progressPct: 34,
        currentStageLabel: "Generating & scoring original hooks",
      });
      if (shouldStop()) return;

      let hooks = buildOriginalHooks(
        job.topic,
        brand,
        job.mode as AutoVideoMode,
        job.language as VideoLanguage,
        (job.creative_concept || "PROBLEM_SOLUTION") as CreativeConcept
      );
      try {
        const ai = await synthesizeWithZeroCostAI<string[]>({
          systemPrompt:
            "Generate 5 original short-form video hooks (JSON array of strings). Do not invent pricing or guarantees.",
          userPrompt: `Topic: ${job.topic}\nBusiness: ${brand.name}\nAudience: ${brand.targetAudience}\nMode: ${job.mode}`,
          deterministicFallback: () => hooks,
        });
        if (Array.isArray(ai.data) && ai.data.length >= 3) {
          hooks = ai.data.slice(0, 5).map(String);
        }
      } catch {
        /* deterministic fallback already populated */
      }
      const selectedHook = hooks[0];

      // STAGE 4: Generating script & originality report (44%)
      updateAutoJob(jobId, {
        status: "GENERATING_SCRIPT",
        progressPct: 44,
        currentStageLabel: "Writing original script & verifying originality",
        hooksJson: JSON.stringify(hooks),
        selectedHook,
      });
      if (shouldStop()) return;

      // STAGE 5: Creating machine-readable storyboard (54%)
      updateAutoJob(jobId, {
        status: "CREATING_STORYBOARD",
        progressPct: 54,
        currentStageLabel: "Building validated machine-readable storyboard",
      });
      if (shouldStop()) return;

      const storyboard = buildValidatedStoryboard({
        topic: job.topic,
        hook: selectedHook,
        brand,
        durationSeconds: Number(job.duration_seconds),
        mode: job.mode as AutoVideoMode,
        language: job.language as VideoLanguage,
        concept: (job.creative_concept || "PROBLEM_SOLUTION") as CreativeConcept,
        authorizedClips: selectedClips,
      });

      const fullScript = storyboard.map((s) => s.narration).join(" ");
      const overlapScore = computeNGramOverlap(
        fullScript,
        references.map((r) => r.title)
      );
      const originalityReport = {
        originalityPassed: overlapScore < 0.35,
        maxTrigramOverlap: overlapScore,
        referencesInspected: references.length,
        analyzedVideos,
      };

      const assetManifest = [
        {
          assetType: "brand_profile",
          assetId: brand.id,
          name: brand.name,
          reuseAuthorized: true,
          provenance: "User-owned brand configuration",
        },
        ...selectedClips.map((c) => ({
          assetType: "authorized_video_clip",
          assetId: c.assetId,
          filePath: c.filePath,
          startSec: c.startSec,
          durationSec: c.durationSec,
          reuseAuthorized: c.reuseAuthorized,
          role: c.role,
          reason: c.reason,
        })),
      ];

      updateAutoJob(jobId, {
        scriptText: fullScript,
        storyboardJson: JSON.stringify(storyboard),
        assetManifestJson: JSON.stringify(assetManifest),
        originalityReportJson: JSON.stringify(originalityReport),
      });

      // STAGE 6: Preparing assets (62%)
      updateAutoJob(jobId, {
        status: "PREPARING_ASSETS",
        progressPct: 62,
        currentStageLabel: "Preparing brand assets & authorized video clips",
      });
      if (shouldStop()) return;

      const projectId = `autovid-${jobId.slice(0, 8)}`;
      const workDir = path.resolve(process.cwd(), "data", "video_renders", projectId);
      fs.mkdirSync(workDir, { recursive: true });

      const extractedClipPaths: string[] = [];
      if (job.mode === "HYBRID_REEL" && selectedClips.length > 0) {
        for (let i = 0; i < Math.min(2, selectedClips.length); i++) {
          const clip = selectedClips[i];
          const clipOut = path.join(workDir, `clip_${i}.mp4`);
          try {
            await extractClipWithFfmpeg({
              sourcePath: clip.filePath,
              startSec: clip.startSec,
              durationSec: Math.min(4, clip.durationSec),
              outputPath: clipOut,
              width: 1080,
              height: 1920,
              fps: 30,
            });
            extractedClipPaths.push(clipOut);
          } catch {
            /* fallback to pure Bang Motion if clip extract fails */
          }
        }
      }

      // STAGE 7: Generating voiceover & captions (72%)
      updateAutoJob(jobId, {
        status: "GENERATING_VOICEOVER",
        progressPct: 72,
        currentStageLabel: "Synthesizing voiceover & synchronized SRT captions",
      });
      if (shouldStop()) return;

      const audioOut = path.join(workDir, "voiceover.m4a");
      const voiceoverRes = await synthesizeLocalVoiceover({
        text: fullScript,
        language: job.language as VideoLanguage,
        voiceName: job.voice_name,
        speakingSpeed: Number(job.speaking_speed || 1.0),
        outputAudioPath: audioOut,
        durationSeconds: Number(job.duration_seconds),
        forceFailTts: opts?.forceFailTts,
      });
      const subtitleSrt = generateSrtSubtitles(storyboard);
      updateAutoJob(jobId, {
        voiceoverMetaJson: JSON.stringify(voiceoverRes),
      });

      // STAGE 8: Rendering scenes (82%)
      updateAutoJob(jobId, {
        status: "RENDERING_SCENES",
        progressPct: 82,
        currentStageLabel: "Rendering Bang Motion scenes (1080x1920 @ 30fps)",
      });
      if (shouldStop()) return;

      const htmlSource = buildBangMotionHtml({
        title: job.topic,
        storyboard,
        brand,
        fingerprint: (job.visual_style || "kinetic-camera-world") as VideoFingerprint,
        width: 1080,
        height: 1920,
        durationSeconds: Number(job.duration_seconds),
      });

      const renderDur =
        job.mode === "HYBRID_REEL" && extractedClipPaths.length > 0
          ? Math.max(4, Number(job.duration_seconds) - extractedClipPaths.length * 4)
          : Number(job.duration_seconds);

      touchActivity();
      const renderStartMs = Date.now();
      const renderRes = await renderBangMotionToMp4({
        projectId,
        htmlSource,
        width: 1080,
        height: 1920,
        fps: 30,
        durationSeconds: renderDur,
        audioPath: voiceoverRes.audioPath,
        subtitleSrt,
        signal: ctrl.abortController.signal,
        onSubprocessChange: (sub) => {
          touchActivity();
          updateAutoJob(jobId, { activeSubprocess: sub });
        },
        onProgress: (pct, completedFrames, totalFrames) => {
          touchActivity();
          updateAutoJob(jobId, {
            progressPct: Math.min(89, 75 + Math.round(pct * 0.14)),
            completedFrames: completedFrames ?? 0,
            totalFrames: totalFrames ?? 0,
            currentStageLabel: `Rendering frames (${completedFrames ?? 0}/${totalFrames ?? 0})`,
          });
        },
      });
      appendJobLog(
        jobId,
        "CHROMIUM_FFMPEG_RENDER",
        "ok",
        Date.now() - renderStartMs,
        `Rendered ${renderRes.totalFrames} frames @ ${renderRes.framesPerSecondAchieved} fps (${renderRes.fileSizeBytes} bytes)`
      );

      // STAGE 9: Assembling final video (90%)
      updateAutoJob(jobId, {
        status: "ASSEMBLING_VIDEO",
        progressPct: 90,
        currentStageLabel: "Assembling final H.264 MP4 & mixing audio",
      });
      if (shouldStop()) return;

      let finalMp4Path = renderRes.mp4Path;
      if (job.mode === "HYBRID_REEL" && extractedClipPaths.length > 0) {
        const hybridPath = path.join(workDir, "hybrid_output.mp4");
        const silentMotionIntro = path.join(workDir, "motion_intro.mp4");
        const introDur = Math.max(4, Number(job.duration_seconds) - extractedClipPaths.length * 4);

        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-i",
            renderRes.mp4Path,
            "-t",
            String(introDur),
            "-an",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            silentMotionIntro,
          ],
          { timeout: 30_000 }
        );

        const concatListPath = path.join(workDir, "concat.txt");
        const parts = [silentMotionIntro, ...extractedClipPaths]
          .map((p) => `file '${p.replace(/\\/g, "/")}'`)
          .join("\n");
        fs.writeFileSync(concatListPath, parts, "utf8");

        const concatVideoOnly = path.join(workDir, "concat_video.mp4");
        await execFileAsync(
          "ffmpeg",
          ["-y", "-f", "concat", "-safe", "0", "-i", concatListPath, "-c", "copy", concatVideoOnly],
          { timeout: 30_000 }
        );

        if (voiceoverRes.audioPath && fs.existsSync(voiceoverRes.audioPath)) {
          await execFileAsync(
            "ffmpeg",
            [
              "-y",
              "-i",
              concatVideoOnly,
              "-i",
              voiceoverRes.audioPath,
              "-t",
              String(job.duration_seconds),
              "-c:v",
              "copy",
              "-c:a",
              "aac",
              "-b:a",
              "128k",
              "-shortest",
              hybridPath,
            ],
            { timeout: 30_000 }
          );
        } else {
          fs.copyFileSync(concatVideoOnly, hybridPath);
        }

        if (fs.existsSync(hybridPath) && fs.statSync(hybridPath).size > 1024) {
          fs.copyFileSync(hybridPath, renderRes.mp4Path);
          finalMp4Path = renderRes.mp4Path;
        }
      }

      // STAGE 10: Quality validation (95%)
      updateAutoJob(jobId, {
        status: "VALIDATING_OUTPUT",
        progressPct: 95,
        currentStageLabel: "Validating MP4 streams, resolution, keyframes & brand safety",
      });
      if (shouldStop()) return;

      const encoderInfo = await detectVideoEncoder();
      const now = new Date().toISOString();
      const fakeProjectForQa: VideoProjectRecord = {
        id: projectId,
        brandProfileId: brand.id,
        trendId: null,
        title: job.topic,
        platform: "instagram",
        presetId: "instagram-reels",
        aspectRatio: "9:16",
        width: 1080,
        height: 1920,
        fps: 30,
        durationSeconds: Number(job.duration_seconds),
        language: job.language as VideoLanguage,
        styleDirection: (job.visual_style || "kinetic-camera-world") as VideoFingerprint,
        styleApproved: true,
        conceptCandidates: [],
        selectedConcept: {
          id: "auto-1",
          title: job.topic,
          angle: job.mode,
          fingerprint: (job.visual_style || "kinetic-camera-world") as VideoFingerprint,
          rationale: "Auto-generated",
        },
        hooks,
        selectedHook,
        scriptText: fullScript,
        storyboard,
        htmlSource,
        audioPath: voiceoverRes.audioPath,
        subtitleSrt,
        mp4Path: finalMp4Path,
        thumbnailPath: renderRes.thumbnailPath,
        qualityReport: {
          passed: false,
          antiPptPassed: true,
          forbiddenClaimsClean: true,
          streamVerified: false,
          checks: [],
          keyframePaths: renderRes.keyframePaths,
          checkedAt: now,
        },
        researchSources: references.map((r) => r.url),
        aiUsage: {
          provider: "deterministic-local",
          model: encoderInfo.encoder,
          requests: 0,
          estimatedCostUsd: 0,
          fallbackUsed: true,
        },
        status: "READY_FOR_REVIEW",
        contentStudioPostId: null,
        createdAt: now,
        updatedAt: now,
      };

      const qaReport = await inspectVideoQuality({
        project: fakeProjectForQa,
        brand,
        mp4Path: finalMp4Path,
        keyframePaths: renderRes.keyframePaths,
      });

      if (!qaReport.passed || !qaReport.streamVerified) {
        throw new Error(
          `Video quality validation failed: ${qaReport.checks
            .filter((c) => !c.passed)
            .map((c) => `${c.name}: ${c.detail}`)
            .join("; ")}`
        );
      }

      // Persist into video_projects & Media Library
      db.prepare(`
        INSERT OR REPLACE INTO video_projects (
          id, brand_profile_id, trend_id, title, platform, preset_id, aspect_ratio,
          width, height, fps, duration_seconds, language, style_direction, style_approved,
          concept_candidates, selected_concept, hooks, selected_hook, script_text,
          storyboard, html_source, audio_path, subtitle_srt, mp4_path, thumbnail_path,
          quality_report, research_sources, ai_usage, status, created_at, updated_at
        ) VALUES (?, ?, NULL, ?, 'instagram', 'instagram-reels', '9:16', 1080, 1920, 30, ?, ?, ?, 1,
          '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'READY_FOR_REVIEW', ?, ?)
      `).run(
        projectId,
        brand.id,
        job.topic,
        Number(job.duration_seconds),
        job.language,
        job.visual_style,
        JSON.stringify(fakeProjectForQa.selectedConcept),
        JSON.stringify(hooks),
        selectedHook,
        fullScript,
        JSON.stringify(storyboard),
        htmlSource,
        voiceoverRes.audioPath,
        subtitleSrt,
        finalMp4Path,
        renderRes.thumbnailPath,
        JSON.stringify(qaReport),
        JSON.stringify(fakeProjectForQa.researchSources),
        JSON.stringify(fakeProjectForQa.aiUsage),
        now,
        now
      );

      const mp4Buffer = fs.readFileSync(finalMp4Path);
      const mediaAsset = await MediaService.uploadMedia({
        buffer: mp4Buffer,
        fileName: `${projectId}.mp4`,
        mimeType: "video/mp4",
        altText: `${job.topic} (${job.duration_seconds}s ${job.mode})`,
        tags: ["auto-generated", "instagram-reel", job.mode.toLowerCase()],
        width: 1080,
        height: 1920,
        durationSeconds: Number(job.duration_seconds),
      });

      updateAutoJob(jobId, {
        status: "COMPLETED",
        progressPct: 100,
        currentStageLabel: "Completed & saved to Media Library",
        qualityReportJson: JSON.stringify(qaReport),
        outputProjectId: projectId,
        outputMediaAssetId: mediaAsset.id,
        outputMp4Path: finalMp4Path,
        renderDurationMs: Date.now() - startTime,
        activeSubprocess: null,
      });
      appendJobLog(jobId, "COMPLETED", "ok", Date.now() - startTime, `Saved playable MP4 to Media Library (${mediaAsset.id})`);
    } catch (err: any) {
      appendJobLog(jobId, "FAILED", "error", Date.now() - startTime, err?.message || "Auto video generation failed");
      updateAutoJob(jobId, {
        status: ctrl.cancelled ? "CANCELLED" : ctrl.paused ? "PAUSED" : "FAILED",
        currentStageLabel: ctrl.cancelled ? "Cancelled" : ctrl.paused ? "Paused" : "Failed",
        errorMessage: err?.message || "Auto video generation failed",
        renderDurationMs: Date.now() - startTime,
        activeSubprocess: null,
      });
    } finally {
      clearInterval(stallWatchdog);
      activeControllers.delete(jobId);
    }
  }

  static pauseJob(jobId: string) {
    const ctrl = activeControllers.get(jobId);
    if (ctrl) {
      ctrl.paused = true;
      ctrl.abortController.abort();
    }
    updateAutoJob(jobId, { status: "PAUSED", currentStageLabel: "Paused by user", activeSubprocess: null });
    return this.getJob(jobId);
  }

  static resumeJob(jobId: string) {
    const ctrl = { paused: false, cancelled: false, abortController: new AbortController() };
    activeControllers.set(jobId, ctrl);
    updateAutoJob(jobId, { status: "QUEUED", currentStageLabel: "Resuming" });
    void this.executeJob(jobId);
    return this.getJob(jobId);
  }

  static cancelJob(jobId: string) {
    const ctrl = activeControllers.get(jobId);
    if (ctrl) {
      ctrl.cancelled = true;
      ctrl.abortController.abort();
    }
    updateAutoJob(jobId, { status: "CANCELLED", currentStageLabel: "Cancelled by user", activeSubprocess: null });
    return this.getJob(jobId);
  }

  static retryJob(jobId: string) {
    return this.resumeJob(jobId);
  }

  static deleteJob(jobId: string) {
    const db = getDb();
    db.prepare("DELETE FROM auto_video_jobs WHERE id = ?").run(jobId);
  }

  static createDraftFromAutoJob(jobId: string) {
    const job = this.getJob(jobId);
    if (!job) throw new Error("Auto video job not found.");
    const content = [
      job.selectedHook || job.topic,
      "",
      job.scriptText,
      "",
      job.outputMediaAssetId ? `Media Asset ID: ${job.outputMediaAssetId}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    return PostService.createPost({
      title: `Reel: ${job.topic}`.slice(0, 80),
      masterContent: content,
      platforms: ["instagram"],
      platformVariants: [
        {
          platform: "instagram",
          customizedContent: content,
          mediaIds: job.outputMediaAssetId ? [job.outputMediaAssetId] : [],
        },
      ],
    });
  }

  static getJob(jobId: string) {
    const db = getDb();
    const row = db.prepare("SELECT * FROM auto_video_jobs WHERE id = ?").get(jobId) as any;
    if (!row) return null;
    return {
      id: row.id,
      businessProfileId: row.business_profile_id,
      topic: row.topic,
      mode: row.mode as AutoVideoMode,
      sourceTrigger: row.source_trigger,
      durationSeconds: Number(row.duration_seconds),
      language: row.language as VideoLanguage,
      voiceName: row.voice_name,
      speakingSpeed: Number(row.speaking_speed),
      visualStyle: row.visual_style,
      variationCount: Number(row.variation_count),
      status: row.status as AutoVideoStatus,
      progressPct: Number(row.progress_pct),
      currentStageLabel: row.current_stage_label,
      selectedReferences: safeJson<any[]>(row.selected_references_json, []),
      hooks: safeJson<string[]>(row.hooks_json, []),
      selectedHook: row.selected_hook,
      scriptText: row.script_text,
      storyboard: safeJson<StoryboardScene[]>(row.storyboard_json, []),
      assetManifest: safeJson<any[]>(row.asset_manifest_json, []),
      originalityReport: safeJson<any>(row.originality_report_json, {}),
      qualityReport: safeJson<any>(row.quality_report_json, {}),
      voiceoverMeta: safeJson<any>(row.voiceover_meta_json, {}),
      outputProjectId: row.output_project_id,
      outputMediaAssetId: row.output_media_asset_id,
      outputMp4Path: row.output_mp4_path,
      renderDurationMs: Number(row.render_duration_ms),
      errorMessage: row.error_message,
      executionLogs: safeJson<AutoVideoLogEntry[]>(row.execution_logs_json, []),
      lastProgressAt: row.last_progress_at ?? row.updated_at,
      activeSubprocess: row.active_subprocess ?? null,
      completedFrames: Number(row.completed_frames || 0),
      totalFrames: Number(row.total_frames || 0),
      researchJobId: row.research_job_id ?? null,
      creativeConcept: (row.creative_concept || "PROBLEM_SOLUTION") as CreativeConcept,
      researchRationale: row.research_rationale || "",
      instagramRefCount: Number(row.instagram_ref_count || 0),
      externalRefCount: Number(row.external_ref_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  /**
   * Complete one-click live workflow:
   * 1. Checks Instagram persistent browser session status.
   * 2. Runs live InstagramResearchJobManager discovery & awaits completion.
   * 3. Starts 1 or 3 distinct creative variation video jobs linked to researchJobId.
   */
  static async researchAndGenerate(input: StartAutoVideoInput & { waitForRender?: boolean }) {
    const igStatus = instagramBrowserManager.getStatus();
    const researchJob = InstagramResearchJobManager.createAndRunJob({
      topic: input.topic,
      niche: input.topic,
      audience: "Indian local business owners",
      location: "India",
      language: input.language || "en",
      researchMode: "QUICK",
    });
    if (researchJob) {
      await InstagramResearchJobManager.executeJob(researchJob.id);
    }
    const completedResearch = researchJob ? InstagramResearchJobManager.getJob(researchJob.id) : null;

    const concepts: Array<{ concept: CreativeConcept; style: VideoFingerprint; mode: AutoVideoMode }> = [
      { concept: "PROBLEM_SOLUTION", style: "kinetic-camera-world", mode: input.mode || "ORIGINAL_MOTION" },
      { concept: "EDUCATIONAL_STORY", style: "editorial-split-journey", mode: "EDUCATIONAL" },
      { concept: "BUSINESS_PROMO", style: "metric-spotlight-continuous", mode: "BUSINESS_PROMO" },
    ];
    const count = Math.max(1, Math.min(3, Number(input.variationCount || 1)));
    const createdJobs: any[] = [];

    for (let i = 0; i < count; i++) {
      const cfg = concepts[i % concepts.length];
      const job = this.startJob({
        ...input,
        mode: count > 1 ? cfg.mode : input.mode || cfg.mode,
        creativeConcept: input.creativeConcept || cfg.concept,
        visualStyle: count > 1 ? cfg.style : input.visualStyle || cfg.style,
        researchJobId: completedResearch?.id ?? null,
        researchRationale: completedResearch?.result_summary || "",
        sourceTrigger: "TODAYS_TRENDS",
        skipRenderForTest: Boolean(input.waitForRender || input.skipRenderForTest),
      });
      if (job) {
        if (input.waitForRender && !input.skipRenderForTest) {
          await this.executeJob(job.id, input);
          createdJobs.push(this.getJob(job.id));
        } else {
          createdJobs.push(job);
        }
      }
    }

    return {
      instagramStatus: igStatus.state,
      researchJob: completedResearch,
      jobs: createdJobs,
    };
  }

  static listWorkspace() {
    const db = getDb();
    const rows = db
      .prepare("SELECT * FROM auto_video_jobs ORDER BY created_at DESC LIMIT 25")
      .all() as any[];
    const authMedia = db
      .prepare("SELECT * FROM authorized_media_sources ORDER BY created_at DESC LIMIT 25")
      .all() as any[];
    return {
      jobs: rows.map((r) => this.getJob(r.id)).filter(Boolean),
      authorizedMedia: authMedia.map((m) => ({
        ...m,
        reuseAuthorized: Boolean(m.reuse_authorized),
      })),
    };
  }
}
