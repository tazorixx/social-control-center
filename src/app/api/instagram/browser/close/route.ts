import { NextRequest, NextResponse } from "next/server";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const status = await instagramBrowserManager.closeBrowser();
    return NextResponse.json({ ok: true, ...status });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to close Chromium browser." },
      { status: 500 }
    );
  }
}
