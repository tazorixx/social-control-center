import { initDatabase, getDbPath } from "@/lib/db";
import { WorkerRunner } from "@/worker/runner";
import { WorkerHealthMonitor } from "@/worker/health";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { MockPublishingProvider } from "@/lib/publishing/mock-provider";
import { InstagramProvider } from "@/lib/publishing/providers/instagram-provider";
import { FacebookProvider } from "@/lib/publishing/providers/facebook-provider";
import { getPublishingMode } from "@/lib/publishing/provider";
import { DailyProductionScheduler } from "@/lib/video/daily-scheduler";

const g = globalThis as unknown as {
  __embeddedWorkerPromise?: Promise<void>;
  __embeddedWorkerRunner?: WorkerRunner;
};

export async function ensureEmbeddedServicesStarted(): Promise<void> {
  if (
    process.env.NODE_ENV === "test" ||
    process.env.VITEST === "true" ||
    process.env.DISABLE_EMBEDDED_WORKER === "1"
  ) {
    return;
  }
  if (g.__embeddedWorkerPromise) return g.__embeddedWorkerPromise;

  g.__embeddedWorkerPromise = (async () => {
    try {
      initDatabase(getDbPath());
      DailyProductionScheduler.ensureStarted(15_000);

      // Avoid duplicate workers if an external `npm run worker` is already healthy
      const cluster = WorkerHealthMonitor.getClusterStatus(undefined, 30);
      if (cluster.activeWorkersCount > 0) {
        return;
      }

      const publishingMode = getPublishingMode();
      if (publishingMode === "mock") {
        for (const platform of ["x", "linkedin", "instagram", "facebook", "youtube"] as const) {
          ProviderRegistry.registerProvider(
            platform,
            new MockPublishingProvider({ platform, delayMs: 15 })
          );
        }
      } else {
        ProviderRegistry.registerProvider("instagram", new InstagramProvider());
        ProviderRegistry.registerProvider("facebook", new FacebookProvider());
      }

      const runner = new WorkerRunner({
        pollIntervalMs: 2500,
        leaseDurationSeconds: 30,
        heartbeatIntervalMs: 5000,
        maxConcurrentJobs: 2,
        shutdownTimeoutMs: 5000,
      });
      g.__embeddedWorkerRunner = runner;
      void runner.start().catch((err) => {
        console.error("[EmbeddedWorker] Runner exited:", err);
      });
    } catch (err) {
      console.error("[EmbeddedWorker] Startup error:", err);
    }
  })();

  return g.__embeddedWorkerPromise;
}
