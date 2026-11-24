import { NextRequest, NextResponse } from "next/server";
import { JobService } from "@/lib/services/job";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const action = body.action || "CONFIRM_SUCCEEDED";
    const externalPostId = body.externalPostId || undefined;

    const reconciled = JobService.reconcileJob(id, action, externalPostId);
    return NextResponse.json({
      ok: true,
      job: reconciled,
    });
  } catch (error: any) {
    const status = error.message?.includes("not found") ? 404 : 400;
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to reconcile job" },
      { status }
    );
  }
}
