import { NextRequest, NextResponse } from "next/server";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { PublishingPolicyService } from "@/lib/services/publishing-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;
  return NextResponse.json({ ok: true, policy: PublishingPolicyService.get() });
}

export async function PATCH(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Request body must be valid JSON." }, { status: 400 });
  }
  try {
    const policy = PublishingPolicyService.update(
      {
        approvalMode: body?.approvalMode,
        autoPublishDaily: typeof body?.autoPublishDaily === "boolean" ? body.autoPublishDaily : undefined,
        timezone: typeof body?.timezone === "string" ? body.timezone : undefined,
        dailySlots: Array.isArray(body?.dailySlots) ? body.dailySlots : undefined,
      },
      "owner (dashboard)"
    );
    return NextResponse.json({ ok: true, policy });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Invalid policy." },
      { status: 400 }
    );
  }
}
