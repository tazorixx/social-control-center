import { NextResponse } from "next/server";
import { WorkerHealthMonitor } from "@/worker/health";

export async function GET() {
  try {
    const clusterStatus = WorkerHealthMonitor.getClusterStatus(undefined, 30);
    return NextResponse.json({
      ok: true,
      ...clusterStatus,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to query worker status" },
      { status: 500 }
    );
  }
}
