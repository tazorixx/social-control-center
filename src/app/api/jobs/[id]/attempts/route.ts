import { NextRequest, NextResponse } from "next/server";
import { JobService } from "@/lib/services/job";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const attempts = JobService.getJobAttempts(id);
    return NextResponse.json({
      ok: true,
      attempts,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to retrieve job attempts" },
      { status: 500 }
    );
  }
}
