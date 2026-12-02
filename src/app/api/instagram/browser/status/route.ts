import { NextRequest, NextResponse } from "next/server";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  return NextResponse.json({
    ok: true,
    ...instagramBrowserManager.getStatus(),
  });
}
