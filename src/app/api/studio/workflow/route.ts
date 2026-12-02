import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { ResearchCollectorService } from "@/lib/studio/research-collector";
import {
  createResearchPromptPackage,
  importChatGPTProductionPackage,
  validateProductionPackage,
} from "@/lib/studio/production-package";
import { chatGPTBrowserManager } from "@/lib/chatgpt/browser-manager";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";
import { GeminiDownloadWatcher, extractContinuityFrames } from "@/lib/gemini/download-watcher";
import { GeminiVideoAssembler } from "@/lib/gemini/video-assembler";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId") || "";
    const db = getDb();

    const profiles = db
      .prepare("SELECT id, name, industry FROM brand_profiles ORDER BY created_at DESC")
      .all() as Array<{ id: string; name: string; industry: string }>;
    const activeBizId = businessProfileId || profiles[0]?.id || "";

    const research = activeBizId
      ? ResearchCollectorService.getThreeBucketResearch(activeBizId, 5)
      : { competitorRefs: [], highPerformingRefs: [], aiCreativeRefs: [], totalCount: 0 };

    const latestPkg = activeBizId
      ? (db
          .prepare(
            "SELECT * FROM creative_production_packages WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 1"
          )
          .get(activeBizId) as any)
      : null;

    const jobs = activeBizId
      ? (db
          .prepare(
            "SELECT id, daily_content_item_id, post_id, job_type, destination, status, aspect_ratio, prompt_text, creative_brief_json, imported_media_ids_json, final_media_id, error_message, error_category FROM gemini_generation_jobs WHERE business_profile_id = ? ORDER BY created_at ASC LIMIT 24"
          )
          .all(activeBizId) as any[])
      : [];

    const mediaById = new Map<string, { id: string; fileName: string; filePath: string; url: string; durationSeconds: number | null }>();
    const allMediaIds = new Set<string>();
    for (const j of jobs) {
      const ids: string[] = JSON.parse(j.imported_media_ids_json || "[]");
      ids.forEach((id) => allMediaIds.add(id));
      if (j.final_media_id) allMediaIds.add(j.final_media_id);
    }
    if (allMediaIds.size > 0) {
      const mediaRows = db
        .prepare("SELECT id, file_name, file_path, storage_key, duration_seconds FROM media_assets")
        .all() as any[];
      for (const m of mediaRows) {
        mediaById.set(m.id, {
          id: m.id,
          fileName: m.file_name,
          filePath: m.file_path,
          url: `/api/media/serve/${m.storage_key}`,
          durationSeconds: m.duration_seconds ?? null,
        });
      }
    }

    const continuityAssets = (
      db
        .prepare(
          "SELECT id, file_name, storage_key, tags FROM media_assets WHERE tags LIKE '%continuity-ref%' ORDER BY created_at DESC LIMIT 6"
        )
        .all() as any[]
    ).map((m) => ({
      id: m.id,
      fileName: m.file_name,
      url: `/api/media/serve/${m.storage_key}`,
      tags: JSON.parse(m.tags || "[]"),
    }));

    const { AutomaticProductionService, getIstDateAndTime } = await import("@/lib/studio/auto-production");
    const dailyRun = activeBizId
      ? AutomaticProductionService.getRunForDate(activeBizId, getIstDateAndTime().dateStr)
      : null;

    return NextResponse.json({
      ok: true,
      businessProfileId: activeBizId,
      dailyRun,
      research,
      latestPackage: latestPkg
        ? {
            id: latestPkg.id,
            status: latestPkg.status,
            campaignConcept: latestPkg.campaign_concept,
            masterPromptText: latestPkg.master_prompt_text,
            importedPackage: latestPkg.imported_package_json
              ? JSON.parse(latestPkg.imported_package_json)
              : null,
            geminiJobIds: JSON.parse(latestPkg.gemini_job_ids_json || "[]"),
            dailyContentItemIds: JSON.parse(latestPkg.daily_content_item_ids_json || "[]"),
            updatedAt: latestPkg.updated_at,
          }
        : null,
      jobs: jobs.map((j) => {
        const importedIds: string[] = JSON.parse(j.imported_media_ids_json || "[]");
        const finalAsset = j.final_media_id ? mediaById.get(j.final_media_id) || null : null;
        return {
          id: j.id,
          dailyContentItemId: j.daily_content_item_id,
          postId: j.post_id,
          jobType: j.job_type,
          destination: j.destination,
          status: j.status,
          aspectRatio: j.aspect_ratio,
          promptText: j.prompt_text,
          creativeBrief: JSON.parse(j.creative_brief_json || "{}"),
          importedMediaIds: importedIds,
          finalMediaId: j.final_media_id,
          finalMedia: finalAsset,
          errorMessage: j.error_message,
          errorCategory: j.error_category,
        };
      }),
      continuityAssets,
      chatgptStatus: chatGPTBrowserManager.getStatus(),
      geminiStatus: geminiBrowserManager.getStatus(),
      importStats: GeminiDownloadWatcher.getImportStats(),
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load Creative Studio workflow state." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const action = String(body?.action || "");
    const businessProfileId = String(body?.businessProfileId || "");

    if (action === "refresh_research") {
      if (!businessProfileId) {
        return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      }
      const research = ResearchCollectorService.refreshThreeBucketResearch(businessProfileId);
      return NextResponse.json({ ok: true, research });
    }

    if (action === "run_auto_daily") {
      if (!businessProfileId) {
        return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      }
      const { AutomaticProductionService } = await import("@/lib/studio/auto-production");
      const res = await AutomaticProductionService.startOrResumeDailyRun({
        businessProfileId,
        manualIdea: body?.manualIdea ? String(body.manualIdea) : undefined,
        costPerScene: body?.costPerScene !== undefined ? Number(body.costPerScene) : undefined,
        availableAccountCredits:
          body?.availableAccountCredits !== undefined ? Number(body.availableAccountCredits) : undefined,
        importedPackageJson: body?.rawPackageJson,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "prepare_package") {
      if (!businessProfileId) {
        return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      }
      const result = createResearchPromptPackage(businessProfileId, {
        contentType: body?.contentType,
        imageAspectRatio: body?.imageAspectRatio,
        imageCount: body?.imageCount,
        smallIdea: body?.smallIdea,
        language: body?.language,
        voiceGender: body?.voiceGender,
        creativeStyle: body?.creativeStyle,
        marketingObjective: body?.marketingObjective,
        targetDurationSec: body?.targetDurationSec === 30 ? 30 : 32,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    if (action === "open_chatgpt") {
      const status = await chatGPTBrowserManager.connectChatGPT({ headless: false });
      return NextResponse.json({ ok: true, chatgptStatus: status });
    }

    if (action === "validate_package") {
      const validation = validateProductionPackage(body?.rawPackageJson, {
        contentType: body?.contentType,
        fourPartMode: Boolean(body?.fourPartMode ?? false),
        businessProfileId: businessProfileId || undefined,
        requireExact30Hold: Boolean(body?.requireExact30Hold),
      });
      return NextResponse.json({ ok: validation.valid, errors: validation.errors, data: validation.data });
    }

    if (action === "approve_image") {
      const jobId = String(body?.jobId || "");
      if (!jobId) return NextResponse.json({ ok: false, error: "jobId is required." }, { status: 400 });
      const db = getDb();
      const job = db.prepare("SELECT * FROM gemini_generation_jobs WHERE id = ?").get(jobId) as any;
      if (!job || !job.final_media_id) {
        return NextResponse.json({ ok: false, error: "Imported image media is required before approval." }, { status: 400 });
      }
      const now = new Date().toISOString();
      const brief = JSON.parse(job.creative_brief_json || "{}");
      brief.accepted = true;
      db.prepare("UPDATE gemini_generation_jobs SET creative_brief_json = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(brief),
        now,
        jobId
      );
      if (job.daily_content_item_id) {
        const captionPatch = typeof body?.caption === "string" ? body.caption : undefined;
        const titlePatch = typeof body?.title === "string" ? body.title : undefined;
        if (captionPatch !== undefined) {
          db.prepare(
            "UPDATE daily_content_items SET media_ids_json = ?, caption = ?, generation_status = 'COMPLETED', publishing_status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?"
          ).run(JSON.stringify([job.final_media_id]), captionPatch, now, job.daily_content_item_id);
        } else {
          db.prepare(
            "UPDATE daily_content_items SET media_ids_json = ?, generation_status = 'COMPLETED', publishing_status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?"
          ).run(JSON.stringify([job.final_media_id]), now, job.daily_content_item_id);
        }
        if (job.post_id && (captionPatch !== undefined || titlePatch !== undefined)) {
          const post = db.prepare("SELECT title, master_content FROM posts WHERE id = ?").get(job.post_id) as any;
          db.prepare("UPDATE posts SET title = ?, master_content = ?, status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?").run(
            titlePatch ?? post?.title ?? "Image Post",
            captionPatch ?? post?.master_content ?? "",
            now,
            job.post_id
          );
        }
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "import_package") {
      if (!businessProfileId) {
        return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      }
      const imported = importChatGPTProductionPackage({
        businessProfileId,
        packageId: body?.packageId ? String(body.packageId) : undefined,
        rawInput: body?.rawPackageJson,
      });
      if (!imported.ok) {
        return NextResponse.json({ ok: false, errors: imported.errors, error: imported.errors.join("; ") }, { status: 400 });
      }
      return NextResponse.json(imported);
    }

    if (action === "open_gemini") {
      const promptText = String(body?.promptText || "").trim();
      const opened = await geminiBrowserManager.openPromptInGemini(promptText);
      return NextResponse.json({ ok: true, geminiStatus: opened.status });
    }

    if (action === "open_flow") {
      const status = await geminiBrowserManager.openFlow({ headless: false });
      return NextResponse.json({ ok: true, geminiStatus: status });
    }

    if (action === "import_downloads") {
      const res = await GeminiDownloadWatcher.scanAndImport({
        jobId: body?.jobId ? String(body.jobId) : undefined,
      });
      return NextResponse.json({ ok: true, ...res });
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

    if (action === "approve_scene") {
      const jobId = String(body?.jobId || "");
      const accepted = Boolean(body?.accepted ?? true);
      if (!jobId) return NextResponse.json({ ok: false, error: "jobId is required." }, { status: 400 });
      const db = getDb();
      const row = db.prepare("SELECT creative_brief_json FROM gemini_generation_jobs WHERE id = ?").get(jobId) as any;
      if (!row) return NextResponse.json({ ok: false, error: "Scene job not found." }, { status: 404 });
      const brief = JSON.parse(row.creative_brief_json || "{}");
      brief.accepted = accepted;
      db.prepare("UPDATE gemini_generation_jobs SET creative_brief_json = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(brief),
        new Date().toISOString(),
        jobId
      );
      return NextResponse.json({ ok: true, accepted });
    }

    if (action === "extract_continuity") {
      const mediaAssetId = String(body?.mediaAssetId || "");
      if (!mediaAssetId) {
        return NextResponse.json({ ok: false, error: "mediaAssetId is required." }, { status: 400 });
      }
      const media = getDb()
        .prepare("SELECT file_path FROM media_assets WHERE id = ?")
        .get(mediaAssetId) as { file_path: string } | undefined;
      if (!media) {
        return NextResponse.json({ ok: false, error: "Media asset not found." }, { status: 404 });
      }
      const frames = await extractContinuityFrames(media.file_path, String(body?.labelPrefix || "part1"));
      return NextResponse.json({ ok: true, ...frames });
    }

    if (action === "assemble_four_part") {
      const packageId = String(body?.packageId || "");
      const sceneJobIds = Array.isArray(body?.sceneJobIds) ? body.sceneJobIds.map(String) : [];
      if (!packageId || sceneJobIds.length === 0) {
        return NextResponse.json({ ok: false, error: "packageId and sceneJobIds are required." }, { status: 400 });
      }
      const db = getDb();
      const sceneClipPaths: string[] = [];
      let allAccepted = true;
      for (const jId of sceneJobIds) {
        const row = db
          .prepare(
            `SELECT g.creative_brief_json, m.file_path FROM gemini_generation_jobs g
             JOIN media_assets m ON m.id = g.final_media_id
             WHERE g.id = ?`
          )
          .get(jId) as { creative_brief_json?: string; file_path: string } | undefined;
        if (row?.file_path) {
          sceneClipPaths.push(row.file_path);
          const brief = JSON.parse(row.creative_brief_json || "{}");
          if (brief.accepted !== true) allAccepted = false;
        }
      }
      if (sceneClipPaths.length < 4) {
        return NextResponse.json(
          { ok: false, error: `All 4 scene videos must be imported before final assembly (found ${sceneClipPaths.length}/4).` },
          { status: 400 }
        );
      }
      if (!allAccepted) {
        return NextResponse.json(
          { ok: false, error: "All 4 scenes must be reviewed and accepted before final assembly." },
          { status: 400 }
        );
      }
      const assembled = await GeminiVideoAssembler.assembleFourPartReel({
        packageId,
        sceneClipPaths,
        title: body?.title ? String(body.title) : undefined,
        exactThirtySeconds: Boolean(body?.exactThirtySeconds),
        burnSubtitles: Boolean(body?.burnSubtitles),
        storyboard: Array.isArray(body?.storyboard) ? body.storyboard : undefined,
        language: body?.language,
        highlightKeyword: body?.highlightKeyword ? String(body.highlightKeyword) : undefined,
      });
      return NextResponse.json({ ok: true, ...assembled });
    }

    if (action === "assemble_reel") {
      const jobId = String(body?.jobId || "");
      const clipPaths = Array.isArray(body?.clipPaths) ? body.clipPaths.map(String) : [];
      if (!jobId || clipPaths.length === 0) {
        return NextResponse.json(
          { ok: false, error: "jobId and non-empty clipPaths are required." },
          { status: 400 }
        );
      }
      const assembled = await GeminiVideoAssembler.assemble30sReel({
        jobId,
        clipPaths,
        title: body?.title ? String(body.title) : undefined,
        storyboard: Array.isArray(body?.storyboard) ? body.storyboard : undefined,
        language: body?.language,
        highlightKeyword: body?.highlightKeyword ? String(body.highlightKeyword) : undefined,
      });
      return NextResponse.json({ ok: true, ...assembled });
    }

    return NextResponse.json({ ok: false, error: `Unknown workflow action "${action}".` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Creative Studio workflow action failed." },
      { status: 500 }
    );
  }
}
