import { NextRequest, NextResponse } from "next/server";
import { GrowthOrchestrator } from "@/lib/growth/orchestrator";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const context = typeof body?.context === "string" ? body.context.trim() : "";

    if (!title || !context) {
      return NextResponse.json(
        { ok: false, error: "Title and research context are required to create a draft." },
        { status: 400 }
      );
    }

    const post = GrowthOrchestrator.convertResearchToDraft({
      sourceType: body?.sourceType || "trend",
      title,
      context,
      recommendedPlatform: body?.recommendedPlatform,
      cta: typeof body?.cta === "string" ? body.cta : undefined,
      hashtags: Array.isArray(body?.hashtags) ? body.hashtags : undefined,
      sourceUrl: typeof body?.sourceUrl === "string" ? body.sourceUrl : undefined,
    });

    return NextResponse.json({ ok: true, post }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to convert research to Content Studio draft." },
      { status: 500 }
    );
  }
}
