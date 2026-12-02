import { NextRequest, NextResponse } from "next/server";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const body = (await req.json().catch(() => ({}))) as { expectedUsername?: string };
    const username = typeof body.expectedUsername === "string" ? body.expectedUsername.trim() : undefined;
    const status = await instagramBrowserManager.connectWithChromium({ expectedUsername: username });
    return NextResponse.json({ ok: true, ...status });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to launch dedicated Chromium." },
      { status: 500 }
    );
  }
}
