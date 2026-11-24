import { getDb, withTransaction } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { PostVariantRecord } from "@/lib/services/post";

export interface PublishingJobRecord {
  id: string;
  post_id: string;
  post_variant_id: string;
  platform: string;
  account_id: string | null;
  status: "QUEUED" | "PROCESSING" | "SUCCESS" | "RETRY" | "FAILED" | "CANCELLED";
  idempotency_key: string;
  run_at: string;
  timezone: string;
  attempts_count: number;
  max_attempts: number;
  next_retry_at: string | null;
  locked_by: string | null;
  locked_at: string | null;
  lease_expires_at: string | null;
  last_error: string | null;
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

        // Ensure no duplicate active job exists with same idempotency key
        const existing = db.prepare("SELECT id FROM publishing_jobs WHERE idempotency_key = ?").get(idempotencyKey);
        if (existing) continue;

        db.prepare(`
          INSERT INTO publishing_jobs (
            id, post_id, post_variant_id, platform, status, idempotency_key,
            run_at, timezone, attempts_count, max_attempts, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'QUEUED', ?, ?, ?, 0, 3, ?, ?)
        `).run(jobId, postId, variant.id, variant.platform, idempotencyKey, scheduledAt, timezone, now, now);

        createdJobs.push({
          id: jobId,
          post_id: postId,
          post_variant_id: variant.id,
          platform: variant.platform,
          account_id: null,
          status: "QUEUED",
          idempotency_key: idempotencyKey,
          run_at: scheduledAt,
          timezone,
          attempts_count: 0,
          max_attempts: 3,
          next_retry_at: null,
          locked_by: null,
          locked_at: null,
          lease_expires_at: null,
          last_error: null,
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
      // Cancel previous queued jobs
      db.prepare("UPDATE publishing_jobs SET status = 'CANCELLED' WHERE post_id = ? AND status = 'QUEUED'").run(postId);
      // Create new queued jobs
      this.createJobsForPost(postId, newScheduledAt);
    }, db);
  }

  static cancelJobsForPost(postId: string): void {
    const db = getDb();
    db.prepare("UPDATE publishing_jobs SET status = 'CANCELLED' WHERE post_id = ? AND status = 'QUEUED'").run(postId);
  }

  static listJobs(filters?: { status?: string; platform?: string }): PublishingJobRecord[] {
    const db = getDb();
    let query = "SELECT * FROM publishing_jobs";
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters?.status) {
      conditions.push("status = ?");
      params.push(filters.status);
    }
    if (filters?.platform) {
      conditions.push("platform = ?");
      params.push(filters.platform);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(" AND ")}`;
    }
    query += " ORDER BY run_at ASC";

    return db.prepare(query).all(...params) as unknown as PublishingJobRecord[];
  }
}
