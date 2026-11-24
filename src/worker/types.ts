import { SocialPlatform } from "@/lib/services/post";

export type JobStatus =
  | "QUEUED"
  | "PROCESSING"
  | "SUCCEEDED"
  | "RETRY_WAIT"
  | "NEEDS_ATTENTION"
  | "PERMANENTLY_FAILED"
  | "CANCELLED"
  | "OUTCOME_UNKNOWN";

export interface JobPayloadSnapshot {
  platform: SocialPlatform;
  accountId: string | null;
  caption: string;
  mediaIds: string[];
  scheduledAt: string;
  version: number;
  metadata?: Record<string, any>;
}

export interface WorkerJob {
  id: string;
  postId: string;
  postVariantId: string;
  platform: SocialPlatform;
  accountId: string | null;
  status: JobStatus;
  idempotencyKey: string;
  runAt: string;
  timezone: string;
  payload: JobPayloadSnapshot;
  attemptsCount: number;
  maxAttempts: number;
  leaseOwner: string | null;
  leaseToken: number;
  leaseExpiresAt: string | null;
  heartbeatAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  nextRetryAt: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  providerResponse: string | null;
  externalPostId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkerConfig {
  workerId: string;
  pollIntervalMs: number;
  leaseDurationSeconds: number;
  heartbeatIntervalMs: number;
  maxConcurrentJobs: number;
  shutdownTimeoutMs: number;
  dbPath?: string;
}

export type WorkerStatus = "STARTING" | "HEALTHY" | "STALE" | "STOPPED" | "ERROR";

export interface WorkerHeartbeatRecord {
  worker_id: string;
  hostname: string;
  pid: number;
  status: WorkerStatus;
  active_jobs_count: number;
  started_at: string;
  last_heartbeat_at: string;
  metadata: string;
}
