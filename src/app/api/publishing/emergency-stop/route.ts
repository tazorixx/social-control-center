import { NextRequest, NextResponse } from "next/server";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { getEmergencyStopState, setEmergencyStopState } from "@/lib/publishing/emergency-stop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;
  return NextResponse.json({ ok: true, ...getEmergencyStopState() });
}

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const body = (await req.json()) as any;
    const active = Boolean(body?.active);
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    const state = setEmergencyStopState(active, reason);
    return NextResponse.json({ ok: true, ...state });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to toggle emergency stop." },
      { status: 500 }
    );
  }
}
