import { NextRequest, NextResponse } from "next/server";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { PublishingCapabilityManager } from "@/lib/publishing/capability-manager";
import { getEmergencyStopState } from "@/lib/publishing/emergency-stop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const report = PublishingCapabilityManager.evaluateAll();
    const emergencyStop = getEmergencyStopState();
    return NextResponse.json({
      ok: true,
      ...report,
      emergencyStop,
    });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to evaluate publishing capabilities." },
      { status: 500 }
    );
  }
}
