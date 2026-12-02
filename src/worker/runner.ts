import { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { WorkerConfig, WorkerJob } from "@/worker/types";
import { LeaseManager } from "@/worker/lease-manager";
import { RetryPolicy } from "@/worker/retry-policy";
import { WorkerHealthMonitor } from "@/worker/health";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import {
  PublishingRequest,
  PublishingMediaAttachment,
  ProviderConfigurationError,
} from "@/lib/publishing/provider";
import { getEmergencyStopState } from "@/lib/publishing/emergency-stop";
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";

export class WorkerRunner {
  private config: WorkerConfig;
  private db: DatabaseSync;
  private leaseManager: LeaseManager;
  private retryPolicy: RetryPolicy;
  private healthMonitor: WorkerHealthMonitor;
  private isRunning: boolean = false;
  private isShuttingDown: boolean = false;
  private pollTimer: NodeJS.Timeout | null = null;
  private activeJobs: Map<string, Promise<void>> = new Map();

  constructor(customConfig?: Partial<WorkerConfig>, customDb?: DatabaseSync) {
    this.db = customDb ?? getDb();
    const workerId = customConfig?.workerId ?? `worker-${os.hostname()}-${process.pid}-${randomUUID().slice(0, 6)}`;

    this.config = {
      workerId,
      pollIntervalMs: customConfig?.pollIntervalMs ?? 1000,
      leaseDurationSeconds: customConfig?.leaseDurationSeconds ?? 30,
      heartbeatIntervalMs: customConfig?.heartbeatIntervalMs ?? 5000,
      maxConcurrentJobs: customConfig?.maxConcurrentJobs ?? 3,
      shutdownTimeoutMs: customConfig?.shutdownTimeoutMs ?? 10000,
      dbPath: customConfig?.dbPath,
    };

    this.leaseManager = new LeaseManager(this.db);
    this.retryPolicy = new RetryPolicy();
    this.healthMonitor = new WorkerHealthMonitor(this.config.workerId, this.db);
  }

  get workerId(): string {
    return this.config.workerId;
  }

  async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;
    this.isShuttingDown = false;

    // Register worker and start background heartbeats
    this.healthMonitor.register();
    this.healthMonitor.startHeartbeat(this.config.heartbeatIntervalMs);

    console.log(`[WorkerRunner] Started worker ${this.config.workerId} (PID: ${process.pid})`);

    // Main polling loop
    const loop = async () => {
      if (!this.isRunning || this.isShuttingDown) return;

      try {
        await this.pollAndExecute();
      } catch (err) {
        console.error(`[WorkerRunner] Error in polling loop:`, err);
      }

      if (this.isRunning && !this.isShuttingDown) {
        this.pollTimer = setTimeout(loop, this.config.pollIntervalMs);
      }
    };

    this.pollTimer = setTimeout(loop, 100);
  }

  async pollAndExecute(): Promise<number> {
    if (getEmergencyStopState(this.db).active) {
      return 0;
    }
    let processedCount = 0;

    while (
      this.activeJobs.size < this.config.maxConcurrentJobs &&
      !this.isShuttingDown
    ) {
      const job = this.leaseManager.claimDueJob(
        this.config.workerId,
        this.config.leaseDurationSeconds
      );

      if (!job) {
        break; // No claimable jobs due
      }

      processedCount++;
      const jobPromise = this.processJob(job).finally(() => {
        this.activeJobs.delete(job.id);
        this.healthMonitor.setActiveJobs(this.activeJobs.size);
      });

      this.activeJobs.set(job.id, jobPromise);
      this.healthMonitor.setActiveJobs(this.activeJobs.size);
    }

    return processedCount;
  }

  async waitForActiveJobs(): Promise<void> {
    while (this.activeJobs.size > 0) {
      await Promise.all(Array.from(this.activeJobs.values()));
    }
  }

  async processJob(job: WorkerJob): Promise<void> {
    const jobHeartbeatInterval = Math.max(5000, Math.floor((this.config.leaseDurationSeconds * 1000) / 3));
    let heartbeatTimer: NodeJS.Timeout | null = setInterval(() => {
      this.leaseManager.heartbeatJob(job.id, job.leaseToken, this.config.leaseDurationSeconds);
    }, jobHeartbeatInterval);

    try {
      // 1. Resolve Provider
      const provider = ProviderRegistry.getProvider(job.platform);

      // 2. Resolve Media Attachments from snapshot
      const mediaAttachments: PublishingMediaAttachment[] = [];
      if (job.payload.mediaIds && job.payload.mediaIds.length > 0) {
        for (const mediaId of job.payload.mediaIds) {
          const mediaRow = this.db.prepare("SELECT * FROM media_assets WHERE id = ?").get(mediaId) as any;
          if (mediaRow) {
            mediaAttachments.push({
              id: mediaRow.id,
              storageKey: mediaRow.storage_key || path.basename(mediaRow.file_path),
              fileName: mediaRow.file_name,
              filePath: mediaRow.file_path,
              mimeType: mediaRow.mime_type,
              fileSizeBytes: mediaRow.file_size_bytes,
            });
          }
        }
      }

      // 3. Assemble Publishing Request
      const request: PublishingRequest = {
        jobId: job.id,
        postId: job.postId,
        variantId: job.postVariantId,
        platform: job.platform,
        accountId: job.accountId,
        content: job.payload.caption,
        media: mediaAttachments,
        idempotencyKey: job.idempotencyKey,
        metadata: job.payload.metadata,
      };

      // 4. Execute Publishing outside any DB transaction
      const response = await provider.publish(request);

      // Stop heartbeat timer before completion update
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }

      // 5. Complete or Fail Job
      if (response.success) {
        this.leaseManager.completeJob(job.id, job.leaseToken, response, job.attemptsCount);
      } else {
        const action = this.retryPolicy.classifyFailure(
          response,
          job.attemptsCount,
          job.maxAttempts
        );

        let nextRetryAt: string | null = null;
        if (action === "RETRY_WAIT") {
          const backoffSec = this.retryPolicy.calculateBackoffSeconds(
            job.attemptsCount,
            response.retryAfterSeconds
          );
          nextRetryAt = new Date(Date.now() + backoffSec * 1000).toISOString();
        }

        this.leaseManager.failJob(
          job.id,
          job.leaseToken,
          response,
          action,
          nextRetryAt,
          job.attemptsCount
        );
      }
    } catch (err: any) {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }

      if (err instanceof ProviderConfigurationError) {
        console.warn(`[WorkerRunner] Configuration/safety halt for job ${job.id}: ${err.message}`);
        this.leaseManager.failJob(
          job.id,
          job.leaseToken,
          {
            success: false,
            httpStatus: 400,
            errorCode: err.errorCode,
            errorMessage: err.message,
            rawResponse: { configurationError: true },
            durationMs: 0,
            isRetryable: false,
            requiresAttention: true,
          },
          "NEEDS_ATTENTION",
          null,
          job.attemptsCount
        );
        return;
      }

      console.error(`[WorkerRunner] Unhandled exception processing job ${job.id}:`, err);
      // Fail with unhandled error
      this.leaseManager.failJob(
        job.id,
        job.leaseToken,
        {
          success: false,
          httpStatus: 500,
          errorCode: "UNKNOWN_ERROR",
          errorMessage: err.message || "Internal worker execution error",
          rawResponse: { stack: err.stack },
          durationMs: 0,
          isRetryable: job.attemptsCount < job.maxAttempts,
        },
        job.attemptsCount < job.maxAttempts ? "RETRY_WAIT" : "PERMANENTLY_FAILED",
        new Date(Date.now() + 10000).toISOString(),
        job.attemptsCount
      );
    }
  }

  async stop(): Promise<void> {
    if (!this.isRunning) return;
    this.isShuttingDown = true;
    console.log(`[WorkerRunner] Shutting down worker ${this.config.workerId}...`);

    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }

    // Wait for in-flight active jobs with timeout
    const deadline = Date.now() + this.config.shutdownTimeoutMs;
    while (this.activeJobs.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    this.healthMonitor.stop("STOPPED");
    this.isRunning = false;
    console.log(`[WorkerRunner] Worker ${this.config.workerId} stopped cleanly.`);
  }
}
