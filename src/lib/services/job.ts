import { getDb, withTransaction } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { PostVariantRecord, SocialPlatform } from "@/lib/services/post";
import { JobStatus, JobPayloadSnapshot } from "@/worker/types";
import { LeaseManager } from "@/worker/lease-manager";

export interface PublishingJobRecord {
  id: string;
  post_id: string;
  post_variant_id: string;
  platform: SocialPlatform;
  account_id: string | null;
  status: JobStatus;
  idempotency_key: string;
  run_at: string;
  timezone: string;
  payload: string;
  attempts_count: number;
  max_attempts: number;
  lease_owner: string | null;
  lease_token: number;
  lease_expires_at: string | null;
  heartbeat_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  next_retry_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  provider_response: string | null;
  external_post_id: string | null;
  created_at: string;
  updated_at: string;
}

export class JobService {
  static createJobsForPost(postId: string, scheduledAt: string, timezone: string = "UTC"): PublishingJobRecord[] {
    const db = getDb();
    const variants = db.prepare("SELECT * FROM post_variants WHERE post_id = ?").all(postId) as unknown as PostVariantRecord[];
    if (variants.length === 0) return [];

    const now = new Date().toISOString();
    return withTransaction(() => {
      const createdJobs: PublishingJobRecord[] = [];
      for (const variant of variants) {
        const jobId = randomUUID();
        const idempotencyKey = `job-${postId}-${variant.platform}-${scheduledAt}`;

        // A job for this post/platform/time already exists. Active or finished: leave it alone.
        // Cancelled (e.g. rescheduled away and back to the same time): requeue it below with a fresh snapshot.
        const existing = db
          .prepare("SELECT id, status FROM publishing_jobs WHERE idempotency_key = ?")
          .get(idempotencyKey) as { id: string; status: string } | undefined;
        if (existing && existing.status !== "CANCELLED") continue;

        let mediaIds: string[] = [];
        try {
          mediaIds = JSON.parse(variant.media_ids || "[]");
        } catch {
          mediaIds = [];
        }

        let variantMetadata: Record<string, unknown> = {};
        try {
          variantMetadata = JSON.parse(variant.platform_metadata || "{}");
        } catch {
          variantMetadata = {};
        }

        const snapshot: JobPayloadSnapshot = {
          platform: variant.platform,
          accountId: variant.account_id,
          caption: variant.customized_content,
          mediaIds,
          scheduledAt,
          version: 1,
          metadata: variantMetadata,
        };
        const payloadJson = JSON.stringify(snapshot);

        if (existing) {
          db.prepare(`
            UPDATE publishing_jobs
            SET status = 'QUEUED', account_id = ?, run_at = ?, timezone = ?, payload = ?,
                attempts_count = 0, lease_owner = NULL, lease_expires_at = NULL, heartbeat_at = NULL,
                started_at = NULL, finished_at = NULL, next_retry_at = NULL,
                last_error_code = NULL, last_error_message = NULL, updated_at = ?
            WHERE id = ? AND status = 'CANCELLED'
          `).run(variant.account_id, scheduledAt, timezone, payloadJson, now, existing.id);
          const requeued = db.prepare("SELECT * FROM publishing_jobs WHERE id = ?").get(existing.id) as unknown as PublishingJobRecord;
          createdJobs.push(requeued);
          continue;
        }

        db.prepare(`
          INSERT INTO publishing_jobs (
            id, post_id, post_variant_id, platform, account_id, status, idempotency_key,
            run_at, timezone, payload, attempts_count, max_attempts, lease_token, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?, 0, 3, 0, ?, ?)
        `).run(jobId, postId, variant.id, variant.platform, variant.account_id, idempotencyKey, scheduledAt, timezone, payloadJson, now, now);

        createdJobs.push({
          id: jobId,
          post_id: postId,
          post_variant_id: variant.id,
          platform: variant.platform,
          account_id: variant.account_id,
          status: "QUEUED",
          idempotency_key: idempotencyKey,
          run_at: scheduledAt,
          timezone,
          payload: payloadJson,
          attempts_count: 0,
          max_attempts: 3,
          lease_owner: null,
          lease_token: 0,
          lease_expires_at: null,
          heartbeat_at: null,
          started_at: null,
          finished_at: null,
          next_retry_at: null,
          last_error_code: null,
          last_error_message: null,
          provider_response: null,
          external_post_id: null,
          created_at: now,
          updated_at: now,
        });
      }
      return createdJobs;
    }, db);
  }

  static rescheduleJobsForPost(postId: string, newScheduledAt: string): void {
    const db = getDb();
    withTransaction(() => {
      // Cancel previous queued or retry-wait jobs
      db.prepare("UPDATE publishing_jobs SET status = 'CANCELLED' WHERE post_id = ? AND status IN ('QUEUED', 'RETRY_WAIT')").run(postId);
      // Create new queued jobs with updated schedule and snapshots
      this.createJobsForPost(postId, newScheduledAt);
    }, db);
  }

  static cancelJobsForPost(postId: string): void {
    const db = getDb();
    db.prepare("UPDATE publishing_jobs SET status = 'CANCELLED' WHERE post_id = ? AND status IN ('QUEUED', 'RETRY_WAIT')").run(postId);
  }

  static getJobById(id: string): PublishingJobRecord | null {
    const db = getDb();
    const row = db.prepare("SELECT * FROM publishing_jobs WHERE id = ?").get(id) as unknown as PublishingJobRecord | undefined;
    return row ?? null;
  }

  static listJobs(filters?: { status?: string; platform?: string; limit?: number }): PublishingJobRecord[] {
    const db = getDb();
    let query = "SELECT * FROM publishing_jobs";
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters?.status && filters.status !== "ALL") {
      conditions.push("status = ?");
      params.push(filters.status);
    }
    if (filters?.platform && filters.platform !== "ALL") {
      conditions.push("platform = ?");
      params.push(filters.platform);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(" AND ")}`;
    }
    query += " ORDER BY run_at DESC";

    if (filters?.limit) {
      query += ` LIMIT ${filters.limit}`;
    }

    return db.prepare(query).all(...params) as unknown as PublishingJobRecord[];
  }

  static retryJob(jobId: string): PublishingJobRecord {
    const db = getDb();
    const existing = this.getJobById(jobId);
    if (!existing) {
      throw new Error(`Job with id "${jobId}" not found.`);
    }

    if (
      existing.status !== "NEEDS_ATTENTION" &&
      existing.status !== "PERMANENTLY_FAILED" &&
      existing.status !== "RETRY_WAIT"
    ) {
      throw new Error(`Job "${jobId}" is in status "${existing.status}" and cannot be manually retried.`);
    }

    return withTransaction(() => {
      const now = new Date().toISOString();
      db.prepare(`
        UPDATE publishing_jobs
        SET status = 'QUEUED',
            run_at = ?,
            lease_owner = NULL,
            lease_expires_at = NULL,
            next_retry_at = NULL,
            attempts_count = 0,
            last_error_code = NULL,
            last_error_message = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(now, now, jobId);

      return this.getJobById(jobId)!;
    }, db);
  }

  static cancelJob(jobId: string): PublishingJobRecord {
    const db = getDb();
    const existing = this.getJobById(jobId);
    if (!existing) {
      throw new Error(`Job with id "${jobId}" not found.`);
    }

    if (existing.status !== "QUEUED" && existing.status !== "RETRY_WAIT") {
      throw new Error(`Job "${jobId}" is in status "${existing.status}" and cannot be cancelled.`);
    }

    return withTransaction(() => {
      const now = new Date().toISOString();
      db.prepare(`
        UPDATE publishing_jobs
        SET status = 'CANCELLED',
            lease_owner = NULL,
            lease_expires_at = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(now, jobId);

      return this.getJobById(jobId)!;
    }, db);
  }

  static reconcileJob(
    jobId: string,
    action: "CONFIRM_SUCCEEDED" | "FORCE_RETRY",
    externalPostId?: string
  ): PublishingJobRecord {
    const db = getDb();
    const existing = this.getJobById(jobId);
    if (!existing) {
      throw new Error(`Job with id "${jobId}" not found.`);
    }

    if (existing.status !== "OUTCOME_UNKNOWN") {
      throw new Error(`Job "${jobId}" is not in OUTCOME_UNKNOWN status (current status: "${existing.status}").`);
    }

    return withTransaction(() => {
      const now = new Date().toISOString();
      if (action === "CONFIRM_SUCCEEDED") {
        const extId = externalPostId || `manual-reconciled-${randomUUID().slice(0, 8)}`;
        db.prepare(`
          UPDATE publishing_jobs
          SET status = 'SUCCEEDED',
              external_post_id = ?,
              provider_response = '{"reconciled":true,"manual":true}',
              finished_at = ?,
              lease_expires_at = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(extId, now, now, jobId);

        // Update variant
        db.prepare(`
          UPDATE post_variants
          SET external_post_id = ?, updated_at = ?
          WHERE id = ?
        `).run(extId, now, existing.post_variant_id);

        const leaseMgr = new LeaseManager(db);
        leaseMgr.syncParentPostStatus(existing.post_id);
      } else {
        db.prepare(`
          UPDATE publishing_jobs
          SET status = 'QUEUED',
              run_at = ?,
              lease_owner = NULL,
              lease_expires_at = NULL,
              next_retry_at = NULL,
              last_error_code = NULL,
              updated_at = ?
          WHERE id = ?
        `).run(now, now, jobId);
      }

      return this.getJobById(jobId)!;
    }, db);
  }

  static getJobAttempts(jobId: string): any[] {
    const db = getDb();
    return db.prepare(`
      SELECT * FROM publishing_attempts WHERE job_id = ? ORDER BY attempt_number ASC
    `).all(jobId);
  }

  static getJobSummaryStats() {
    const db = getDb();
    const rows = db.prepare(`
      SELECT status, count(*) as count FROM publishing_jobs GROUP BY status
    `).all() as Array<{ status: JobStatus; count: number | bigint }>;

    const counts: Record<string, number> = {
      QUEUED: 0,
      PROCESSING: 0,
      SUCCEEDED: 0,
      RETRY_WAIT: 0,
      NEEDS_ATTENTION: 0,
      PERMANENTLY_FAILED: 0,
      CANCELLED: 0,
      OUTCOME_UNKNOWN: 0,
      total: 0,
    };

    for (const r of rows) {
      counts[r.status] = Number(r.count);
      counts.total += Number(r.count);
    }

    return counts;
  }
}
