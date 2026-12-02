import { NextRequest, NextResponse } from "next/server";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { InstagramResearchJobManager } from "@/lib/instagram/job-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const data = InstagramResearchJobManager.listWorkspaceData();
    return NextResponse.json({ ok: true, ...data });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Failed to load research jobs." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const body = (await req.json()) as any;
    const action = body?.action || "start";

    if (action === "start") {
      if (!body?.topic || typeof body.topic !== "string" || !body.topic.trim()) {
        return NextResponse.json({ ok: false, error: "Research topic is required." }, { status: 400 });
      }
      const job = InstagramResearchJobManager.createAndRunJob({
        topic: body.topic,
        niche: body.niche,
        audience: body.audience,
        location: body.location,
        language: body.language,
        researchMode: body.researchMode,
        dateRangeDays: body.dateRangeDays,
        targetResultCount: body.targetResultCount,
        competitors: Array.isArray(body.competitors) ? body.competitors : [],
        capabilities: Array.isArray(body.capabilities) ? body.capabilities : undefined,
        maxDurationSec: body.maxDurationSec,
        sourceBudget: body.sourceBudget,
      });
      return NextResponse.json({ ok: true, job, ...InstagramResearchJobManager.listWorkspaceData() }, { status: 201 });
    }

    const jobId = body?.jobId;
    if (!jobId || typeof jobId !== "string") {
      return NextResponse.json({ ok: false, error: "jobId is required." }, { status: 400 });
    }

    if (action === "pause") {
      const job = InstagramResearchJobManager.pauseJob(jobId);
      return NextResponse.json({ ok: true, job, ...InstagramResearchJobManager.listWorkspaceData() });
    }
    if (action === "resume") {
      const job = InstagramResearchJobManager.resumeJob(jobId);
      return NextResponse.json({ ok: true, job, ...InstagramResearchJobManager.listWorkspaceData() });
    }
    if (action === "cancel") {
      const job = InstagramResearchJobManager.cancelJob(jobId);
      return NextResponse.json({ ok: true, job, ...InstagramResearchJobManager.listWorkspaceData() });
    }
    if (action === "retry") {
      const job = InstagramResearchJobManager.retryFailed(jobId);
      return NextResponse.json({ ok: true, job, ...InstagramResearchJobManager.listWorkspaceData() });
    }
    if (action === "delete") {
      InstagramResearchJobManager.deleteJob(jobId);
      return NextResponse.json({ ok: true, ...InstagramResearchJobManager.listWorkspaceData() });
    }
    if (action === "create_draft") {
      const post = InstagramResearchJobManager.createDraftFromOpportunity(body.opportunityId);
      return NextResponse.json({ ok: true, post }, { status: 201 });
    }

    return NextResponse.json({ ok: false, error: "Unsupported job action." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Job operation failed." }, { status: 500 });
  }
}
