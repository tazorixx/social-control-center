import { NextRequest, NextResponse } from "next/server";
import { instagramBrowserManager, PermittedDestination } from "@/lib/instagram/browser-manager";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";

export const runtime = "nodejs";

const ALLOWED_DESTINATIONS = new Set<PermittedDestination>([
  "home",
  "explore",
  "reels",
  "search",
  "saved",
  "login",
  "profile",
  "competitor",
]);

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const body = (await req.json()) as {
      destination?: PermittedDestination;
      competitorHandle?: string;
      query?: string;
      customUrl?: string;
    };

    const dest = body?.destination;
    if (!dest || !ALLOWED_DESTINATIONS.has(dest)) {
      return NextResponse.json(
        { ok: false, error: "Invalid or unsupported browser destination." },
        { status: 400 }
      );
    }

    const status = await instagramBrowserManager.openDestination(dest, {
      competitorHandle: typeof body.competitorHandle === "string" ? body.competitorHandle : undefined,
      query: typeof body.query === "string" ? body.query : undefined,
      customUrl: typeof body.customUrl === "string" ? body.customUrl : undefined,
    });
    return NextResponse.json({ ok: true, ...status });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to open Instagram destination." },
      { status: 500 }
    );
  }
}
