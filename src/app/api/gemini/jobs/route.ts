import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { GeminiCreativeEngine } from "@/lib/gemini/creative-engine";
import { GeminiDownloadWatcher } from "@/lib/gemini/download-watcher";
import { GeminiWatermarkProcessor } from "@/lib/gemini/watermark-processor";
import { PlusCreativeDirector, PlusProductionMode } from "@/lib/gemini/plus-director";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId") || undefined;
    const jobs = GeminiCreativeEngine.listJobs(businessProfileId, 40);
    const importStats = GeminiDownloadWatcher.getImportStats();
    const watermarkJobs = GeminiWatermarkProcessor.listJobs(20);
    return NextResponse.json({ ok: true, jobs, importStats, watermarkJobs });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to list Gemini jobs." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const action = String(body?.action || "create");

    if (action === "scan_downloads") {
      const scan = await GeminiDownloadWatcher.scanAndImport({ jobId: body?.jobId || null });
      return NextResponse.json({ ok: true, scan });
    }

    if (action === "retry_watermark") {
      const watermarkJobId = String(body?.watermarkJobId || "");
      if (!watermarkJobId) {
        return NextResponse.json({ ok: false, error: "watermarkJobId is required." }, { status: 400 });
      }
      const wmJob = GeminiWatermarkProcessor.getJobById(watermarkJobId);
      if (!wmJob) {
        return NextResponse.json({ ok: false, error: "Watermark job not found." }, { status: 404 });
      }
      const scan = await GeminiDownloadWatcher.scanAndImport({
        jobId: wmJob.job_id,
        onlySha256: wmJob.sha256_hash,
      });
      const updated = GeminiWatermarkProcessor.getJobById(watermarkJobId);
      return NextResponse.json({ ok: true, scan, watermarkJob: updated });
    }

    if (action === "assign_download") {
      const jobId = String(body?.jobId || "");
      const mediaAssetId = String(body?.mediaAssetId || "");
      if (!jobId || !mediaAssetId) {
        return NextResponse.json({ ok: false, error: "jobId and mediaAssetId are required." }, { status: 400 });
      }
      GeminiDownloadWatcher.attachAssetToJob(jobId, mediaAssetId);
      return NextResponse.json({ ok: true });
    }

    if (action === "prepare_30s_plus") {
      const businessProfileId = String(body?.businessProfileId || "").trim();
      if (!businessProfileId) {
        return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      }
      const production = PlusCreativeDirector.prepare30sProduction({
        businessProfileId,
        topicOverride: body?.topicOverride,
        requestedMode: body?.productionMode as PlusProductionMode | undefined,
        presenterGender: body?.presenterGender,
      });
      const id = randomUUID();
      const now = new Date().toISOString();
      const compiledAll = production.scenes
        .map((s) => `Scene ${s.sceneNumber} (${s.timeRange}):\n${s.compiledPrompt}`)
        .join("\n\n");

      getDb().prepare(`
        INSERT INTO gemini_generation_jobs (
          id, business_profile_id, job_type, creative_mode, status, prompt_text,
          video_storyboard_json, aspect_ratio, duration_seconds, creative_brief_json,
          imported_media_ids_json, provenance_json, production_mode, presenter_gender,
          continuity_spec_json, scene_prompts_json, quality_gate_json, created_at, updated_at
        ) VALUES (?, ?, 'HYBRID_REEL', 'PROMOTIONAL', 'PROMPT_READY', ?, ?, '9:16', 30, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        businessProfileId,
        compiledAll,
        JSON.stringify({ scenes: production.scenes }),
        JSON.stringify({
          brandName: production.brandName,
          topic: production.topic,
          services: production.services,
          referenceAssets: production.referenceAssets,
        }),
        JSON.stringify({ aiGenerated: true, engine: "google-ai-plus-director", apiKeyUsed: false }),
        production.recommendedMode,
        production.presenter.gender,
        JSON.stringify(production.continuitySpec),
        JSON.stringify(production.scenes),
        JSON.stringify(production.qualityGate),
        now,
        now
      );
      PlusCreativeDirector.recordPresenterUsed(production.presenter.gender);
      return NextResponse.json({ ok: true, jobId: id, production }, { status: 201 });
    }

    const businessProfileId = String(body?.businessProfileId || "").trim();
    if (!businessProfileId) {
      return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
    }

    const job = await GeminiCreativeEngine.createJob({
      businessProfileId,
      dailyContentItemId: body?.dailyContentItemId || null,
      jobType: body?.jobType || "IMAGE",
      creativeMode: body?.creativeMode || "PROMOTIONAL",
      topicOverride: body?.topicOverride,
      aspectRatio: body?.aspectRatio,
      durationSeconds: body?.durationSeconds,
      openBrowser: Boolean(body?.openBrowser),
      createDraft: body?.createDraft !== false,
    });

    return NextResponse.json({ ok: true, job }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Gemini job action failed." },
      { status: 500 }
    );
  }
}
