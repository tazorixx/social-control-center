import { NextResponse } from "next/server";
import { WorkerHealthMonitor } from "@/worker/health";
import { getPublishingMode } from "@/lib/publishing/provider";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { ensureEmbeddedServicesStarted } from "@/lib/worker/embedded";

export async function GET() {
  try {
    let clusterStatus = WorkerHealthMonitor.getClusterStatus(undefined, 30);
    if (clusterStatus.activeWorkersCount === 0) {
      await ensureEmbeddedServicesStarted();
      clusterStatus = WorkerHealthMonitor.getClusterStatus(undefined, 30);
    }
    const publishingMode = getPublishingMode();
    return NextResponse.json({
      ok: true,
      publishingMode,
      registeredProviders: ProviderRegistry.getRegisteredPlatforms(),
      ...clusterStatus,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to query worker status" },
      { status: 500 }
    );
  }
}
