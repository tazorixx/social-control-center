import { NextRequest, NextResponse } from "next/server";
import { JobService } from "@/lib/services/job";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const updated = JobService.retryJob(id);
    return NextResponse.json({
      ok: true,
      job: updated,
    });
  } catch (error: any) {
    const status = error.message?.includes("not found") ? 404 : 400;
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to retry job" },
      { status }
    );
  }
}
