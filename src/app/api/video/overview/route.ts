import { NextResponse } from "next/server";
import { SocialVideoProducer } from "@/lib/video/producer";
import { VIDEO_EXPORT_PRESETS } from "@/lib/video/presets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const overview = SocialVideoProducer.getOverview();
    return NextResponse.json({
      ok: true,
      presets: VIDEO_EXPORT_PRESETS,
      ...overview,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load Video Studio overview." },
      { status: 500 }
    );
  }
}
