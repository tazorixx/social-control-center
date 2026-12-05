import { DatabaseSync } from "node:sqlite";
import { getDb, withTransaction } from "@/lib/db";
import { WorkerJob, JobStatus, JobPayloadSnapshot } from "@/worker/types";
import { PublishingResponse } from "@/lib/publishing/provider";
import { randomUUID } from "node:crypto";
import { ActionOnFailure } from "@/worker/retry-policy";
import { NotificationService } from "@/lib/services/notification";

export class LeaseManager {
  private db: DatabaseSync;

  constructor(customDb?: DatabaseSync) {
    this.db = customDb ?? getDb();
  }

  claimDueJob(workerId: string, leaseDurationSeconds: number = 30): WorkerJob | null {
    return withTransaction(() => {
      const now = new Date().toISOString();

      // Find highest-priority claimable job:
      // 1. Expired leases (stalled worker crashed or hung)
      // 2. Scheduled due jobs (run_at <= now)
      // 3. Retry wait jobs whose backoff has elapsed (next_retry_at <= now)
      // Safety: never publish a job whose post is not cleared to publish
      // (draft, waiting for approval, rejected or archived posts are skipped).
      const selectSql = `
        SELECT * FROM publishing_jobs
        WHERE (
          (status = 'QUEUED' AND run_at <= ?)
          OR
          (status = 'RETRY_WAIT' AND (next_retry_at IS NULL OR next_retry_at <= ?))
          OR
          (status = 'PROCESSING' AND lease_expires_at < ?)
        )
        AND NOT EXISTS (
          SELECT 1 FROM posts p
          WHERE p.id = publishing_jobs.post_id
            AND p.status IN ('DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'ARCHIVED')
        )
        ORDER BY
          CASE WHEN status = 'PROCESSING' THEN 0 ELSE 1 END,
          run_at ASC
        LIMIT 1
      `;

      const candidate = this.db.prepare(selectSql).get(now, now, now) as any;
      if (!candidate) {
        return null;
      }

      const nextToken = (candidate.lease_token || 0) + 1;
      const leaseExpiresAt = new Date(Date.now() + leaseDurationSeconds * 1000).toISOString();

      // Atomic update with lease fencing
      const updateResult = this.db.prepare(`
        UPDATE publishing_jobs
        SET status = 'PROCESSING',
            lease_owner = ?,
            lease_token = ?,
            lease_expires_at = ?,
            heartbeat_at = ?,
            started_at = ?,
            attempts_count = attempts_count + 1,
            updated_at = ?
        WHERE id = ? AND lease_token = ?
      `).run(
        workerId,
        nextToken,
        leaseExpiresAt,
        now,
        candidate.started_at || now,
        now,
        candidate.id,
        candidate.lease_token || 0
      );

      if (Number(updateResult.changes) === 0) {
        // Race condition: another concurrent worker claimed it just milliseconds prior
        return null;
      }

      // Parse payload
      let parsedPayload: JobPayloadSnapshot;
      try {
        parsedPayload = JSON.parse(candidate.payload || "{}");
      } catch {
        parsedPayload = {
          platform: candidate.platform,
          accountId: candidate.account_id,
          caption: "",
          mediaIds: [],
          scheduledAt: candidate.run_at,
          version: 1,
        };
      }

      return {
        id: candidate.id,
        postId: candidate.post_id,
        postVariantId: candidate.post_variant_id,
        platform: candidate.platform,
        accountId: candidate.account_id,
        status: "PROCESSING",
        idempotencyKey: candidate.idempotency_key,
        runAt: candidate.run_at,
        timezone: candidate.timezone || "UTC",
        payload: parsedPayload,
        attemptsCount: candidate.attempts_count + 1,
        maxAttempts: candidate.max_attempts || 3,
        leaseOwner: workerId,
        leaseToken: nextToken,
        leaseExpiresAt,
        heartbeatAt: now,
        startedAt: candidate.started_at || now,
        finishedAt: null,
        nextRetryAt: null,
        lastErrorCode: candidate.last_error_code,
        lastErrorMessage: candidate.last_error_message,
        providerResponse: candidate.provider_response,
        externalPostId: candidate.external_post_id,
        createdAt: candidate.created_at,
        updatedAt: now,
      };
    }, this.db);
  }

  heartbeatJob(jobId: string, leaseToken: number, extendSeconds: number = 30): boolean {
    const now = new Date().toISOString();
    const leaseExpiresAt = new Date(Date.now() + extendSeconds * 1000).toISOString();

    const result = this.db.prepare(`
      UPDATE publishing_jobs
      SET lease_expires_at = ?, heartbeat_at = ?, updated_at = ?
      WHERE id = ? AND lease_token = ? AND status = 'PROCESSING'
    `).run(leaseExpiresAt, now, now, jobId, leaseToken);

    return Number(result.changes) > 0;
  }

  completeJob(
    jobId: string,
    leaseToken: number,
    response: PublishingResponse,
    attemptNumber: number
  ): boolean {
    return withTransaction(() => {
      const now = new Date().toISOString();
      const rawResponseStr = JSON.stringify(response.rawResponse || {});

      // Verify token
      const result = this.db.prepare(`
        UPDATE publishing_jobs
        SET status = 'SUCCEEDED',
            external_post_id = ?,
            provider_response = ?,
            finished_at = ?,
            lease_expires_at = NULL,
            updated_at = ?
        WHERE id = ? AND lease_token = ?
      `).run(response.externalPostId ?? null, rawResponseStr, now, now, jobId, leaseToken);

      if (Number(result.changes) === 0) {
        // Fencing token rejected: job was reclaimed by another worker
        return false;
      }

      // Record attempt
      this.db.prepare(`
        INSERT INTO publishing_attempts (
          id, job_id, attempt_number, status, http_status, response_payload, executed_at, duration_ms
        ) VALUES (?, ?, ?, 'SUCCESS', ?, ?, ?, ?)
      `).run(
        randomUUID(),
        jobId,
        attemptNumber,
        response.httpStatus,
        rawResponseStr,
        now,
        response.durationMs
      );

      // Update variant
      const jobRow = this.db.prepare("SELECT post_id, post_variant_id FROM publishing_jobs WHERE id = ?").get(jobId) as any;
      if (jobRow) {
        this.db.prepare(`
          UPDATE post_variants
          SET external_post_id = ?, external_url = ?, updated_at = ?
          WHERE id = ?
        `).run(response.externalPostId ?? null, response.externalUrl ?? null, now, jobRow.post_variant_id);

        this.syncParentPostStatus(jobRow.post_id);
      }

      return true;
    }, this.db);
  }

  failJob(
    jobId: string,
    leaseToken: number,
    response: PublishingResponse,
    action: ActionOnFailure,
    nextRetryAt: string | null,
    attemptNumber: number
  ): boolean {
    return withTransaction(() => {
      const now = new Date().toISOString();
      const rawResponseStr = JSON.stringify(response.rawResponse || {});

      const result = this.db.prepare(`
        UPDATE publishing_jobs
        SET status = ?,
            last_error_code = ?,
            last_error_message = ?,
            next_retry_at = ?,
            finished_at = ?,
            lease_expires_at = NULL,
            updated_at = ?
        WHERE id = ? AND lease_token = ?
      `).run(
        action,
        response.errorCode ?? "UNKNOWN_ERROR",
        response.errorMessage ?? "Publishing failed",
        nextRetryAt,
        action === "PERMANENTLY_FAILED" ? now : null,
        now,
        jobId,
        leaseToken
      );

      if (Number(result.changes) === 0) {
        return false;
      }

      const attemptStatus = action === "RETRY_WAIT" ? "RETRY" : "FATAL";
      this.db.prepare(`
        INSERT INTO publishing_attempts (
          id, job_id, attempt_number, status, http_status, response_payload, error_code, error_message, executed_at, duration_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        jobId,
        attemptNumber,
        attemptStatus,
        response.httpStatus,
        rawResponseStr,
        response.errorCode ?? null,
        response.errorMessage ?? null,
        now,
        response.durationMs
      );

      const jobRow = this.db.prepare("SELECT post_id, platform FROM publishing_jobs WHERE id = ?").get(jobId) as any;
      if (jobRow?.post_id) {
        this.syncParentPostStatus(jobRow.post_id);
      }

      // Owner alert only once retries are exhausted or a person must act (RETRY_WAIT is still automatic).
      if (action !== "RETRY_WAIT") {
        this.alertFinalFailure(jobId, jobRow, action, response, attemptNumber);
      }

      return true;
    }, this.db);
  }

  releaseLease(jobId: string, leaseToken: number): boolean {
    const now = new Date().toISOString();
    const result = this.db.prepare(`
      UPDATE publishing_jobs
      SET status = 'QUEUED',
          lease_owner = NULL,
          lease_expires_at = NULL,
          updated_at = ?
      WHERE id = ? AND lease_token = ? AND status = 'PROCESSING'
    `).run(now, jobId, leaseToken);

    return Number(result.changes) > 0;
  }

  private alertFinalFailure(
    jobId: string,
    jobRow: { post_id?: string; platform?: string } | undefined,
    action: ActionOnFailure,
    response: PublishingResponse,
    attemptNumber: number
  ): void {
    try {
      const post = jobRow?.post_id
        ? (this.db.prepare("SELECT title FROM posts WHERE id = ?").get(jobRow.post_id) as { title: string } | undefined)
        : undefined;
      const platform = jobRow?.platform ?? "unknown platform";
      const what =
        action === "OUTCOME_UNKNOWN"
          ? "may or may not have been published (the platform did not confirm)"
          : action === "NEEDS_ATTENTION"
          ? "needs your attention"
          : `failed after ${attemptNumber} attempt${attemptNumber === 1 ? "" : "s"}`;
      NotificationService.notify({
        db: this.db,
        kind: "PUBLISH_FAILED",
        severity: "ERROR",
        title: `${platform}: "${post?.title ?? "post"}" ${what}`,
        body: `${response.errorCode ?? "UNKNOWN_ERROR"}: ${response.errorMessage ?? "Publishing failed"}. Open Calendar & Publishing → Publishing Queue to retry, reconcile or cancel.`,
        entityType: "publishing_job",
        entityId: jobId,
        dedupeKey: `publish-failed:${jobId}:${attemptNumber}:${action}`,
      });
    } catch (err) {
      // An alert must never break the worker.
      console.error("[LeaseManager] Could not record failure alert:", err);
    }
  }

  syncParentPostStatus(postId: string): void {
    if (!postId) return;
    const jobs = this.db.prepare(`
      SELECT status FROM publishing_jobs WHERE post_id = ?
    `).all(postId) as Array<{ status: JobStatus }>;

    if (jobs.length === 0) return;

    const allSucceeded = jobs.every((j) => j.status === "SUCCEEDED");
    const anySucceeded = jobs.some((j) => j.status === "SUCCEEDED");
    const anyFailed = jobs.some((j) => j.status === "PERMANENTLY_FAILED" || j.status === "NEEDS_ATTENTION");
    const allFailed = jobs.every((j) => j.status === "PERMANENTLY_FAILED" || j.status === "NEEDS_ATTENTION");

    const now = new Date().toISOString();

    if (allSucceeded) {
      this.db.prepare(`
        UPDATE posts
        SET status = 'PUBLISHED', published_at = COALESCE(published_at, ?), updated_at = ?
        WHERE id = ?
      `).run(now, now, postId);
    } else if (anySucceeded && anyFailed) {
      this.db.prepare(`
        UPDATE posts
        SET status = 'PARTIALLY_PUBLISHED', published_at = COALESCE(published_at, ?), updated_at = ?
        WHERE id = ?
      `).run(now, now, postId);
    } else if (allFailed) {
      this.db.prepare(`
        UPDATE posts
        SET status = 'FAILED', updated_at = ?
        WHERE id = ?
      `).run(now, postId);
    }
  }
}
