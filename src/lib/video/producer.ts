import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { getPresetById } from "@/lib/video/presets";
import { buildBangMotionHtml } from "@/lib/video/bang-motion-builder";
import { generateSrtSubtitles, generateVoiceoverOrFallback } from "@/lib/video/audio-subtitles";
import { renderBangMotionToMp4 } from "@/lib/video/renderer";
import { inspectVideoQuality } from "@/lib/video/qa-inspector";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";
import { PostService } from "@/lib/services/post";
import { MediaService } from "@/lib/services/media";
import {
  BrandProfileRecord,
  StoryboardScene,
  VideoConceptCandidate,
  VideoFingerprint,
  VideoJobRecord,
  VideoJobStatus,
  VideoLanguage,
  VideoProjectRecord,
  VideoQualityReport,
} from "@/lib/video/types";

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toVideoProject(row: any): VideoProjectRecord {
  return {
    id: row.id,
    brandProfileId: row.brand_profile_id ?? null,
    trendId: row.trend_id ?? null,
    title: row.title,
    platform: row.platform,
    presetId: row.preset_id,
    aspectRatio: row.aspect_ratio,
    width: Number(row.width),
    height: Number(row.height),
    fps: Number(row.fps),
    durationSeconds: Number(row.duration_seconds),
    language: (row.language || "en") as VideoLanguage,
    styleDirection: (row.style_direction || "kinetic-camera-world") as VideoFingerprint,
    styleApproved: Boolean(row.style_approved),
    conceptCandidates: parseJson<VideoConceptCandidate[]>(row.concept_candidates, []),
    selectedConcept: parseJson<VideoConceptCandidate>(row.selected_concept, {
      id: "c1",
      title: row.title,
      angle: "Original brand breakdown",
      fingerprint: "kinetic-camera-world",
      rationale: "Default concept",
    }),
    hooks: parseJson<string[]>(row.hooks, []),
    selectedHook: row.selected_hook,
    scriptText: row.script_text,
    storyboard: parseJson<StoryboardScene[]>(row.storyboard, []),
    htmlSource: row.html_source,
    audioPath: row.audio_path ?? null,
    subtitleSrt: row.subtitle_srt ?? null,
    mp4Path: row.mp4_path ?? null,
    thumbnailPath: row.thumbnail_path ?? null,
    qualityReport: parseJson<VideoQualityReport>(row.quality_report, {
      passed: false,
      antiPptPassed: true,
      forbiddenClaimsClean: true,
      streamVerified: false,
      checks: [],
      keyframePaths: [],
      checkedAt: row.updated_at,
    }),
    researchSources: parseJson<string[]>(row.research_sources, []),
    aiUsage: parseJson<VideoProjectRecord["aiUsage"]>(row.ai_usage, {
      provider: "deterministic-local",
      model: "local-bang-motion-v1",
      requests: 0,
      estimatedCostUsd: 0,
      fallbackUsed: true,
    }),
    status: row.status,
    contentStudioPostId: row.content_studio_post_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toVideoJob(row: any): VideoJobRecord {
  return {
    id: row.id,
    videoProjectId: row.video_project_id,
    status: row.status,
    progressPct: Number(row.progress_pct),
    attemptsCount: Number(row.attempts_count),
    maxAttempts: Number(row.max_attempts),
    idempotencyKey: row.idempotency_key,
    lockedBy: row.locked_by ?? null,
    errorMessage: row.error_message ?? null,
    startedAt: row.started_at ?? null,
    finishedAt: row.finished_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function recordAiUsage(entry: {
  workflow: string;
  provider: string;
  model: string;
  requestsCount: number;
  cached?: boolean;
  localOps?: number;
}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO ai_usage_ledger (
      id, workflow, provider, model, requests_count, input_tokens, output_tokens,
      estimated_cost_usd, cached, local_ops, created_at
    ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?)
  `).run(
    randomUUID(),
    entry.workflow,
    entry.provider,
    entry.model,
    entry.requestsCount,
    entry.cached ? 1 : 0,
    entry.localOps ?? 1,
    new Date().toISOString()
  );
}

export class SocialVideoProducer {
  static getOverview() {
    const db = getDb();
    const brandProfiles = BrandProfileService.listProfiles();
    const projects = (
      db.prepare("SELECT * FROM video_projects ORDER BY updated_at DESC LIMIT 40").all() as any[]
    ).map(toVideoProject);
    const jobs = (
      db.prepare("SELECT * FROM video_jobs ORDER BY created_at DESC LIMIT 40").all() as any[]
    ).map(toVideoJob);
    const aiLedger = db
      .prepare("SELECT * FROM ai_usage_ledger ORDER BY created_at DESC LIMIT 40")
      .all() as any[];

    const totalCostUsd = aiLedger.reduce((sum, r) => sum + Number(r.estimated_cost_usd ?? 0), 0);
    const totalRequests = aiLedger.reduce((sum, r) => sum + Number(r.requests_count ?? 0), 0);

    return {
      brandProfiles,
      projects,
      jobs,
      aiLedger,
      usageSummary: {
        totalCostUsd,
        totalRequests,
        localOperations: aiLedger.reduce((sum, r) => sum + Number(r.local_ops ?? 0), 0),
      },
    };
  }

  static getProjectById(id: string): VideoProjectRecord | null {
    const db = getDb();
    const row = db.prepare("SELECT * FROM video_projects WHERE id = ?").get(id) as any;
    return row ? toVideoProject(row) : null;
  }

  /**
   * Orchestrates Stages 1-5 (Content Brief, Creative Direction, Storyboard, Bang Motion HTML)
   * using at most 1 AI creative request (or ₹0 deterministic fallback when Hermes is offline).
   */
  static async createProjectFromBrief(input: {
    brandProfileId?: string | null;
    trendId?: string | null;
    topic?: string;
    objective?: string;
    presetId?: string;
    language?: VideoLanguage;
    durationSeconds?: number;
    fingerprint?: VideoFingerprint;
    mediaIds?: string[];
  }): Promise<VideoProjectRecord> {
    const db = getDb();
    const now = new Date().toISOString();

    let brand: BrandProfileRecord | null = input.brandProfileId
      ? BrandProfileService.getProfileById(input.brandProfileId)
      : BrandProfileService.getDefaultProfile();

    if (!brand) {
      throw new Error("Please create or select a Brand Profile before producing a video.");
    }

    // Optional Growth Intelligence trend lookup
    let trendRow: any = null;
    if (input.trendId) {
      trendRow = db.prepare("SELECT * FROM growth_trends WHERE id = ?").get(input.trendId);
    }

    const topic = (input.topic?.trim() || trendRow?.trend_name || `${brand.name} Core Workflow`).slice(0, 120);
    const preset = getPresetById(input.presetId || "instagram-reels");
    const language: VideoLanguage = input.language || "en";
    const rawDur = Number(input.durationSeconds);
    const safeDur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 12;
    const durationSeconds = Math.min(
      preset.maxDurationSeconds,
      Math.max(4, safeDur)
    );
    const researchSources: string[] = trendRow
      ? [`${trendRow.source_name}: ${trendRow.evidence_url}`]
      : [];

    // Single orchestrated creative synthesis call (1 primary AI request max, ₹0 fallback)
    const synth = await synthesizeWithZeroCostAI<{
      concepts: VideoConceptCandidate[];
      hooks: string[];
      scenes: Array<{
        label: string;
        headline: string;
        narration: string;
        cameraMotion: string;
      }>;
    }>({
      systemPrompt:
        "You are SOCIAL VIDEO PRODUCER (Creative Director + Scriptwriter + Storyboard Designer). Produce natural, non-AI-slop scripts and 3 distinct Bang Motion visual concepts.",
      userPrompt: `Brand: ${brand.name} (${brand.industry}). Voice: ${brand.brandVoice}. Audience: ${brand.targetAudience}. Topic: ${topic}. Objective: ${input.objective || "Educate and engage"}. Forbidden claims: ${brand.forbiddenClaims.join(", ") || "None"}. CTA: ${brand.ctaPreferences}. Duration: ${durationSeconds}s. Return JSON { concepts, hooks, scenes }.`,
      deterministicFallback: () => {
        const concepts: VideoConceptCandidate[] = [
          {
            id: "c1",
            title: `${topic} — Continuous Camera Breakdown`,
            angle: "Show the real problem and solution inside a single moving visual world.",
            fingerprint: input.fingerprint || brand!.preferredDirection || "kinetic-camera-world",
            rationale: `Matches ${brand!.name}'s ${brand!.brandVoice} voice with kinetic word reveals.`,
          },
          {
            id: "c2",
            title: `Why ${brand!.targetAudience} Rethink ${topic}`,
            angle: "Editorial left-aligned typography with progressive visual reveal.",
            fingerprint: "editorial-split-journey",
            rationale: "High readability for mobile feeds and LinkedIn/Instagram viewers.",
          },
          {
            id: "c3",
            title: `${topic} Spotlight`,
            angle: "Zoom-in spotlight on one concrete takeaway and clear CTA.",
            fingerprint: "metric-spotlight-continuous",
            rationale: "Strong retention for short-form Reels and YouTube Shorts.",
          },
        ];

        const hooks = [
          `Stop scrolling if your team still handles ${topic} the slow way.`,
          `Here is the 3-step shift behind ${topic} for ${brand!.targetAudience}.`,
          `Most brands overlook this detail when building ${topic}.`,
          `How ${brand!.name} approaches ${topic} without guesswork.`,
          `Save this quick breakdown before your next ${topic} launch.`,
        ];

        const scenes = [
          {
            label: "01 · HOOK",
            headline: hooks[0].split(" ").slice(0, 6).join(" "),
            narration: hooks[0],
            cameraMotion: "Push-in zoom 1.0 -> 1.08 with kinetic word slam",
          },
          {
            label: "02 · INSIGHT",
            headline: `Built for ${brand!.targetAudience}`,
            narration: `${brand!.description.slice(0, 110)}. Focus on ${topic} with verified, repeatable workflows.`,
            cameraMotion: "Smooth lateral parallax drift across grid world",
          },
          {
            label: "03 · ACTION",
            headline: brand!.name,
            narration: brand!.ctaPreferences,
            cameraMotion: "Settle center frame with rotating SVG ring & accent bar",
          },
        ];

        return { concepts, hooks, scenes };
      },
    });

    const selectedConcept = synth.data.concepts[0];
    const selectedFingerprint: VideoFingerprint =
      input.fingerprint || selectedConcept?.fingerprint || "kinetic-camera-world";
    const selectedHook = synth.data.hooks[0] || topic;

    const sceneCount = Math.max(1, synth.data.scenes.length);
    const segDur = Number((durationSeconds / sceneCount).toFixed(2));
    const storyboard: StoryboardScene[] = synth.data.scenes.map((s, idx) => ({
      id: `scene-${idx + 1}`,
      index: idx + 1,
      label: s.label,
      startSec: Number((idx * segDur).toFixed(2)),
      endSec: idx === sceneCount - 1 ? durationSeconds : Number(((idx + 1) * segDur).toFixed(2)),
      narration: s.narration,
      onScreenHeadline: s.headline,
      visualFocus: s.headline,
      cameraMotion: s.cameraMotion,
    }));

    const scriptText = storyboard.map((s) => s.narration).join(" ");
    const subtitleSrt = generateSrtSubtitles(storyboard);
    const htmlSource = buildBangMotionHtml({
      title: topic,
      brand,
      storyboard,
      width: preset.width,
      height: preset.height,
      durationSeconds,
      fingerprint: selectedFingerprint,
    });

    const projectId = randomUUID();
    const aiUsage = {
      provider: synth.engine,
      model: synth.engine === "hermes-local" ? (process.env.HERMES_DEFAULT_MODEL || "hermes-agent") : "deterministic-local-producer",
      requests: synth.engine === "hermes-local" ? 1 : 0,
      estimatedCostUsd: 0,
      fallbackUsed: synth.engine !== "hermes-local",
    };

    recordAiUsage({
      workflow: "social-video-producer",
      provider: aiUsage.provider,
      model: aiUsage.model,
      requestsCount: aiUsage.requests,
      localOps: 3, // HTML build, storyboard timing, SRT generation
    });

    db.prepare(`
      INSERT INTO video_projects (
        id, brand_profile_id, trend_id, title, platform, preset_id, aspect_ratio,
        width, height, fps, duration_seconds, language, style_direction, style_approved,
        concept_candidates, selected_concept, hooks, selected_hook, script_text,
        storyboard, html_source, subtitle_srt, quality_report, research_sources,
        ai_usage, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, 'STYLE_PENDING', ?, ?)
    `).run(
      projectId,
      brand.id,
      input.trendId ?? null,
      topic,
      preset.platform,
      preset.id,
      preset.aspectRatio,
      preset.width,
      preset.height,
      preset.fps,
      durationSeconds,
      language,
      selectedFingerprint,
      JSON.stringify(synth.data.concepts),
      JSON.stringify(selectedConcept),
      JSON.stringify(synth.data.hooks),
      selectedHook,
      scriptText,
      JSON.stringify(storyboard),
      htmlSource,
      subtitleSrt,
      JSON.stringify(researchSources),
      JSON.stringify(aiUsage),
      now,
      now
    );

    return this.getProjectById(projectId)!;
  }

  /**
   * Updates script, selected hook, or style direction and rebuilds Bang Motion HTML locally (0 AI calls).
   */
  static updateProjectScenes(
    projectId: string,
    updates: {
      selectedHook?: string;
      storyboard?: StoryboardScene[];
      styleDirection?: VideoFingerprint;
      styleApproved?: boolean;
    }
  ): VideoProjectRecord {
    const db = getDb();
    const existing = this.getProjectById(projectId);
    if (!existing) throw new Error(`Video project "${projectId}" not found.`);

    const brand =
      (existing.brandProfileId ? BrandProfileService.getProfileById(existing.brandProfileId) : null) ||
      BrandProfileService.getDefaultProfile();
    if (!brand) throw new Error("Brand profile missing.");

    const nextStoryboard = updates.storyboard ?? existing.storyboard;
    const nextFingerprint = updates.styleDirection ?? existing.styleDirection;
    const nextHook = updates.selectedHook ?? existing.selectedHook;
    const nextScript = nextStoryboard.map((s) => s.narration).join(" ");
    const nextSrt = generateSrtSubtitles(nextStoryboard);
    const nextHtml = buildBangMotionHtml({
      title: existing.title,
      brand,
      storyboard: nextStoryboard,
      width: existing.width,
      height: existing.height,
      durationSeconds: existing.durationSeconds,
      fingerprint: nextFingerprint,
    });

    const nextStyleApproved =
      updates.styleApproved !== undefined ? updates.styleApproved : existing.styleApproved;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE video_projects
      SET selected_hook = ?, script_text = ?, storyboard = ?, style_direction = ?,
          style_approved = ?, html_source = ?, subtitle_srt = ?,
          status = CASE WHEN ? = 1 AND status = 'STYLE_PENDING' THEN 'DRAFT' ELSE status END,
          updated_at = ?
      WHERE id = ?
    `).run(
      nextHook,
      nextScript,
      JSON.stringify(nextStoryboard),
      nextFingerprint,
      nextStyleApproved ? 1 : 0,
      nextHtml,
      nextSrt,
      nextStyleApproved ? 1 : 0,
      now,
      projectId
    );

    return this.getProjectById(projectId)!;
  }

  /**
   * Enqueues and executes local MP4 rendering + audio synthesis + QA inspection.
   * Prevents duplicate active jobs via idempotency_key.
   */
  static async renderProjectLocally(
    projectId: string,
    options?: { idempotencyKey?: string; skipVoiceover?: boolean }
  ): Promise<{ project: VideoProjectRecord; job: VideoJobRecord }> {
    const db = getDb();
    const project = this.getProjectById(projectId);
    if (!project) throw new Error(`Video project "${projectId}" not found.`);

    const idempotencyKey =
      options?.idempotencyKey || `vjob-${projectId}-${project.updatedAt}`;

    const existingJob = db
      .prepare("SELECT * FROM video_jobs WHERE idempotency_key = ?")
      .get(idempotencyKey) as any;
    if (existingJob && existingJob.status === "RENDERING") {
      return { project, job: toVideoJob(existingJob) };
    }

    const jobId = existingJob?.id || randomUUID();
    const now = new Date().toISOString();

    if (!existingJob) {
      db.prepare(`
        INSERT INTO video_jobs (
          id, video_project_id, status, progress_pct, attempts_count, max_attempts,
          idempotency_key, started_at, created_at, updated_at
        ) VALUES (?, ?, 'ASSET_PREPARATION', 10, 1, 3, ?, ?, ?, ?)
      `).run(jobId, projectId, idempotencyKey, now, now, now);
    } else {
      db.prepare(`
        UPDATE video_jobs
        SET status = 'ASSET_PREPARATION', progress_pct = 10, attempts_count = attempts_count + 1,
            error_message = NULL, started_at = ?, updated_at = ?
        WHERE id = ?
      `).run(now, now, jobId);
    }

    const updateJobStatus = (status: VideoJobStatus, pct: number, errMsg?: string) => {
      const ts = new Date().toISOString();
      db.prepare(`
        UPDATE video_jobs
        SET status = ?, progress_pct = ?, error_message = ?,
            finished_at = CASE WHEN ? IN ('READY_FOR_REVIEW', 'FAILED', 'CANCELLED') THEN ? ELSE finished_at END,
            updated_at = ?
        WHERE id = ?
      `).run(status, pct, errMsg ?? null, status, ts, ts, jobId);
    };

    try {
      // Stage 6: Audio preparation
      const renderDir = path.resolve(process.cwd(), "data", "video_renders", projectId);
      const audioOutput = path.join(renderDir, "voiceover.m4a");
      let audioPath: string | null = null;
      if (!options?.skipVoiceover) {
        const audioRes = await generateVoiceoverOrFallback({
          text: project.scriptText,
          language: project.language,
          outputAudioPath: audioOutput,
          durationSeconds: project.durationSeconds,
        });
        audioPath = audioRes.audioPath;
      }

      // Stage 7: Local Browser Frame Capture + FFmpeg MP4 Export
      updateJobStatus("RENDERING", 25);
      const renderRes = await renderBangMotionToMp4({
        projectId,
        htmlSource: project.htmlSource,
        width: project.width,
        height: project.height,
        fps: project.fps,
        durationSeconds: project.durationSeconds,
        audioPath,
        subtitleSrt: project.subtitleSrt,
        onProgress: (pct) => updateJobStatus("RENDERING", Math.min(85, 25 + Math.round(pct * 0.6))),
      });

      // Stage 8: Automated Quality Assurance
      updateJobStatus("QUALITY_CHECK", 90);
      const brand = project.brandProfileId
        ? BrandProfileService.getProfileById(project.brandProfileId)
        : null;
      const qaReport = await inspectVideoQuality({
        project,
        brand,
        mp4Path: renderRes.mp4Path,
        keyframePaths: renderRes.keyframePaths,
      });

      const finishTs = new Date().toISOString();
      db.prepare(`
        UPDATE video_projects
        SET audio_path = ?, mp4_path = ?, thumbnail_path = ?, quality_report = ?,
            status = 'READY_FOR_REVIEW', updated_at = ?
        WHERE id = ?
      `).run(
        audioPath,
        renderRes.mp4Path,
        renderRes.thumbnailPath,
        JSON.stringify(qaReport),
        finishTs,
        projectId
      );

      updateJobStatus("READY_FOR_REVIEW", 100);
      recordAiUsage({
        workflow: "local-mp4-renderer",
        provider: "playwright-ffmpeg-local",
        model: "chromium-h264",
        requestsCount: 0,
        localOps: renderRes.totalFrames,
      });

      const updatedProject = this.getProjectById(projectId)!;
      const updatedJob = toVideoJob(
        db.prepare("SELECT * FROM video_jobs WHERE id = ?").get(jobId)
      );
      return { project: updatedProject, job: updatedJob };
    } catch (err: any) {
      updateJobStatus("FAILED", 0, err?.message || "Local render failed");
      throw err;
    }
  }

  static cancelJob(jobId: string): VideoJobRecord | null {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE video_jobs
      SET status = 'CANCELLED', finished_at = ?, updated_at = ?
      WHERE id = ? AND status NOT IN ('READY_FOR_REVIEW', 'APPROVED', 'FAILED')
    `).run(now, now, jobId);
    const row = db.prepare("SELECT * FROM video_jobs WHERE id = ?").get(jobId) as any;
    return row ? toVideoJob(row) : null;
  }

  /**
   * Stage 9 & 10: Saves the completed video project as an editable DRAFT in Content Studio.
   * Automatically imports the rendered MP4 into Media Library if present.
   * NEVER auto-publishes!
   */
  static async sendToContentStudio(projectId: string): Promise<{
    project: VideoProjectRecord;
    post: any;
  }> {
    const db = getDb();
    const project = this.getProjectById(projectId);
    if (!project) throw new Error(`Video project "${projectId}" not found.`);

    const attachedMediaIds: string[] = [];
    if (project.mp4Path && fs.existsSync(project.mp4Path)) {
      const mp4Buffer = await fs.promises.readFile(project.mp4Path);
      const uploaded = await MediaService.uploadMedia({
        buffer: mp4Buffer,
        fileName: `${project.title.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40)}.mp4`,
        mimeType: "video/mp4",
        altText: project.title,
        tags: ["video-studio", project.platform],
      });
      attachedMediaIds.push(uploaded.id);
    }

    const caption = [
      project.selectedHook,
      "",
      project.scriptText,
      "",
      project.researchSources.length > 0 ? `Sources: ${project.researchSources.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const post = PostService.createPost({
      title: `[Video Draft] ${project.title.slice(0, 80)}`,
      masterContent: caption,
      platforms: [project.platform],
      tags: ["video-studio", project.presetId],
      platformVariants: [
        {
          platform: project.platform,
          customizedContent: caption,
          mediaIds: attachedMediaIds,
          platformMetadata: {
            videoProjectId: project.id,
            presetId: project.presetId,
            aspectRatio: project.aspectRatio,
            qualityPassed: project.qualityReport.passed,
          },
        },
      ],
    });

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE video_projects
      SET content_studio_post_id = ?, status = 'APPROVED', updated_at = ?
      WHERE id = ?
    `).run(post.id, now, projectId);

    return {
      project: this.getProjectById(projectId)!,
      post,
    };
  }
}
