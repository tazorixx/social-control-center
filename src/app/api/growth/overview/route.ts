import { NextRequest, NextResponse } from "next/server";
import { GrowthOrchestrator } from "@/lib/growth/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const platform = url.searchParams.get("platform") || undefined;
    const niche = url.searchParams.get("niche") || undefined;
    const saturationStatus = url.searchParams.get("saturationStatus") || undefined;

    const overview = GrowthOrchestrator.getOverview({
      platform,
      niche,
      saturationStatus,
    });

    return NextResponse.json({ ok: true, ...overview });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load Growth Intelligence overview." },
      { status: 500 }
    );
  }
}
