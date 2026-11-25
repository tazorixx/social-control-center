import { initDatabase, getDbPath } from "@/lib/db";
import { WorkerRunner } from "@/worker/runner";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { MockPublishingProvider } from "@/lib/publishing/mock-provider";
import { InstagramProvider } from "@/lib/publishing/providers/instagram-provider";
import { FacebookProvider } from "@/lib/publishing/providers/facebook-provider";
import { getPublishingMode } from "@/lib/publishing/provider";

async function main() {
  const dbPath = getDbPath();
  const publishingMode = getPublishingMode();

  console.log(`====================================================`);
  console.log(`  Social Media Control Center — Background Worker   `);
  console.log(`  Process ID: ${process.pid}`);
  console.log(`  Database:   ${dbPath}`);
  console.log(`  Mode:       ${publishingMode.toUpperCase()}`);
  console.log(`====================================================`);

  // Initialize DB and ensure migrations are applied
  initDatabase(dbPath);

  if (publishingMode === "mock") {
    const mockPlatforms = ["x", "linkedin", "instagram", "facebook", "youtube"] as const;
    for (const platform of mockPlatforms) {
      ProviderRegistry.registerProvider(
        platform,
        new MockPublishingProvider({ platform, delayMs: 15 })
      );
    }
    console.log("[Worker] Registered MockPublishingProvider for all platforms (PUBLISHING_MODE=mock).");
  } else {
    ProviderRegistry.registerProvider("instagram", new InstagramProvider());
    ProviderRegistry.registerProvider("facebook", new FacebookProvider());
    console.log("[Worker] Live mode active. Registered InstagramProvider and FacebookProvider. MockPublishingProvider is strictly disabled.");
  }

  const runner = new WorkerRunner({
    pollIntervalMs: 1500,
    leaseDurationSeconds: 30,
    heartbeatIntervalMs: 5000,
    maxConcurrentJobs: 3,
    shutdownTimeoutMs: 10000,
  });

  // Signal traps for graceful shutdown
  const handleShutdown = async (signal: string) => {
    console.log(`\n[Worker] Received ${signal}. Starting graceful shutdown...`);
    await runner.stop();
    process.exit(0);
  };

  process.on("SIGINT", () => handleShutdown("SIGINT"));
  process.on("SIGTERM", () => handleShutdown("SIGTERM"));

  await runner.start();
}

main().catch((err) => {
  console.error("[Worker] Fatal error during startup:", err);
  process.exit(1);
});
