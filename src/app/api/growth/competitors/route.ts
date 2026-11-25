import { NextRequest, NextResponse } from "next/server";
import { GrowthOrchestrator } from "@/lib/growth/orchestrator";
import { CompetitorIntelAgent } from "@/lib/growth/agents/competitor-intel";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const platform = typeof body?.platform === "string" ? body.platform.trim() : "instagram";
    const profileUrl = typeof body?.profileUrl === "string" ? body.profileUrl.trim() : "";
    const handle = typeof body?.handle === "string" ? body.handle.trim() : "";
    const niche = typeof body?.niche === "string" ? body.niche.trim() : "Social Media";

    if (!name || !profileUrl || !handle) {
      return NextResponse.json(
        { ok: false, error: "Competitor name, handle, and public profileUrl are required." },
        { status: 400 }
      );
    }

    const res = await GrowthOrchestrator.runSingleAgent("competitor-intelligence", {
      niche,
      targetAudience: "Target brand audience",
      competitor: {
        name,
        platform: platform as any,
        profileUrl,
        handle,
        niche,
      },
    });

    return NextResponse.json({ ok: true, ...res }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to analyze competitor." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) {
      return NextResponse.json({ ok: false, error: "Competitor id is required." }, { status: 400 });
    }
    const deleted = CompetitorIntelAgent.deleteCompetitor(id);
    if (!deleted) {
      return NextResponse.json({ ok: false, error: "Competitor not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to delete competitor." },
      { status: 500 }
    );
  }
}
