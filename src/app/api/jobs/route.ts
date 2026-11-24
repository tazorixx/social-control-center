import { NextRequest, NextResponse } from "next/server";
import { JobService } from "@/lib/services/job";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || undefined;
    const platform = searchParams.get("platform") || undefined;
    const limitParam = searchParams.get("limit");
    const limit = limitParam ? parseInt(limitParam, 10) : undefined;

    const jobs = JobService.listJobs({ status, platform, limit });
    const stats = JobService.getJobSummaryStats();

    return NextResponse.json({
      ok: true,
      jobs,
      stats,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to list publishing jobs" },
      { status: 500 }
    );
  }
}
