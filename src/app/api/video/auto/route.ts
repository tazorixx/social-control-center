import { NextRequest, NextResponse } from "next/server";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { AutoVideoGenerationManager, AutoVideoMode } from "@/lib/video/auto-engine";
import { DailyProductionScheduler } from "@/lib/video/daily-scheduler";
import { InstagramResearchJobManager } from "@/lib/instagram/job-manager";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    DailyProductionScheduler.ensureStarted();
    const workspace = AutoVideoGenerationManager.listWorkspace();
    const research = InstagramResearchJobManager.listWorkspaceData();
    const igStatus = instagramBrowserManager.getStatus();
    return NextResponse.json({
      ok: true,
      ...workspace,
      scheduler: DailyProductionScheduler.getStatus(),
      instagramStatus: igStatus,
      latestResearchJobs: research.jobs.slice(0, 5),
      schedules: research.schedules,
      availableVoices: [
        { id: "Microsoft Zira", label: "Microsoft Zira (English - Local SAPI5)", languages: ["en", "hi-en"] },
        { id: "Microsoft David", label: "Microsoft David (English - Local SAPI5)", languages: ["en", "hi-en"] },
        { id: "Microsoft Mark", label: "Microsoft Mark (English - Local SAPI5)", languages: ["en", "hi-en"] },
      ],
      languageNotes: {
        en: "Spoken voiceover via local Windows SAPI5 / edge-tts",
        "hi-en": "Spoken Hinglish via local SAPI5 / edge-tts",
        hi: "Text-led Hindi captions (Devanagari) unless edge-tts hi-IN voice is installed",
        mr: "Text-led Marathi captions (Devanagari) unless edge-tts mr-IN voice is installed",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load auto video workspace." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    DailyProductionScheduler.ensureStarted();
    const body = (await req.json()) as any;
    const action = body?.action || "start";

    if (action === "research_and_generate") {
      const topic =
        typeof body?.topic === "string" && body.topic.trim()
          ? body.topic.trim()
          : "Website development for Indian local businesses";
      const out = await AutoVideoGenerationManager.researchAndGenerate({
        businessProfileId: body?.businessProfileId || null,
        topic,
        mode: body?.mode || "ORIGINAL_MOTION",
        durationSeconds: Number(body?.durationSeconds || 30),
        language: body?.language || "hi-en",
        voiceName: body?.voiceName,
        speakingSpeed: Number(body?.speakingSpeed || 1.0),
        variationCount: Number(body?.variationCount || 1),
        authorizedVideoPaths: Array.isArray(body?.authorizedVideoPaths) ? body.authorizedVideoPaths : [],
        waitForRender: Boolean(body?.waitForRender),
        skipRenderForTest: Boolean(body?.skipRenderForTest),
      });
      return NextResponse.json(
        {
          ok: true,
          ...out,
          job: out.jobs[0] || null,
          ...AutoVideoGenerationManager.listWorkspace(),
        },
        { status: 201 }
      );
    }

    if (
      action === "start" ||
      action === "generate_from_reels" ||
      action === "generate_from_trends" ||
      action === "generate_variations" ||
      action === "generate_promo" ||
      action === "generate_educational"
    ) {
      const topic = typeof body?.topic === "string" && body.topic.trim()
        ? body.topic.trim()
        : "Business growth & Instagram Reels";

      let mode: AutoVideoMode = body?.mode || "ORIGINAL_MOTION";
      let sourceTrigger: "MANUAL" | "SELECTED_REELS" | "TODAYS_TRENDS" = "MANUAL";
      let variationCount = Number(body?.variationCount || 1);

      if (action === "generate_from_reels") {
        mode = body?.mode || "HYBRID_REEL";
        sourceTrigger = "SELECTED_REELS";
      } else if (action === "generate_from_trends") {
        mode = body?.mode || "TREND_ADAPTATION";
        sourceTrigger = "TODAYS_TRENDS";
      } else if (action === "generate_variations") {
        mode = "MULTI_VARIATION";
        variationCount = Math.max(3, Math.min(5, variationCount || 3));
      } else if (action === "generate_promo") {
        mode = "BUSINESS_PROMO";
      } else if (action === "generate_educational") {
        mode = "EDUCATIONAL";
      }

      const createdJobs: any[] = [];
      const count = mode === "MULTI_VARIATION" ? variationCount : 1;
      for (let i = 0; i < count; i++) {
        const job = AutoVideoGenerationManager.startJob({
          businessProfileId: body?.businessProfileId || null,
          topic: count > 1 ? `${topic} (Variation ${i + 1})` : topic,
          mode,
          sourceTrigger,
          durationSeconds: Number(body?.durationSeconds || 15),
          language: body?.language || "en",
          voiceName: body?.voiceName || "Microsoft Zira",
          speakingSpeed: Number(body?.speakingSpeed || 1.0),
          visualStyle:
            i === 1
              ? "editorial-split-journey"
              : i === 2
              ? "metric-spotlight-continuous"
              : body?.visualStyle || "kinetic-camera-world",
          variationCount: count,
          selectedReelIds: Array.isArray(body?.selectedReelIds) ? body.selectedReelIds : [],
          authorizedVideoPaths: Array.isArray(body?.authorizedVideoPaths)
            ? body.authorizedVideoPaths
            : [],
          skipRenderForTest: Boolean(body?.skipRenderForTest),
        });
        if (job) createdJobs.push(job);
      }

      return NextResponse.json(
        {
          ok: true,
          job: createdJobs[0] || null,
          createdJobs,
          ...AutoVideoGenerationManager.listWorkspace(),
        },
        { status: 201 }
      );
    }

    if (action === "register_authorized_media") {
      const registered = AutoVideoGenerationManager.registerAuthorizedMedia({
        filePath: String(body?.filePath || ""),
        sourceType: body?.sourceType || "USER_UPLOAD",
        reuseAuthorized: body?.reuseAuthorized !== false,
        licenseNote: body?.licenseNote,
        attribution: body?.attribution,
        assetId: body?.assetId || null,
      });
      return NextResponse.json({
        ok: true,
        registered,
        ...AutoVideoGenerationManager.listWorkspace(),
      });
    }

    const jobId = body?.jobId;
    if (!jobId || typeof jobId !== "string") {
      return NextResponse.json({ ok: false, error: "jobId is required." }, { status: 400 });
    }

    if (action === "pause") {
      const job = AutoVideoGenerationManager.pauseJob(jobId);
      return NextResponse.json({ ok: true, job, ...AutoVideoGenerationManager.listWorkspace() });
    }
    if (action === "resume" || action === "retry") {
      const job = AutoVideoGenerationManager.resumeJob(jobId);
      return NextResponse.json({ ok: true, job, ...AutoVideoGenerationManager.listWorkspace() });
    }
    if (action === "cancel") {
      const job = AutoVideoGenerationManager.cancelJob(jobId);
      return NextResponse.json({ ok: true, job, ...AutoVideoGenerationManager.listWorkspace() });
    }
    if (action === "delete") {
      AutoVideoGenerationManager.deleteJob(jobId);
      return NextResponse.json({ ok: true, ...AutoVideoGenerationManager.listWorkspace() });
    }
    if (action === "create_draft") {
      const post = AutoVideoGenerationManager.createDraftFromAutoJob(jobId);
      return NextResponse.json({ ok: true, post }, { status: 201 });
    }

    return NextResponse.json({ ok: false, error: "Unsupported auto video action." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Auto video request failed." },
      { status: 500 }
    );
  }
}
