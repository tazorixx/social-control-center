import { getDb, withTransaction } from "@/lib/db";
import { PostService, PostRecord, PostStatus } from "@/lib/services/post";
import { JobService } from "@/lib/services/job";
import { createHash, randomUUID } from "node:crypto";

export interface AuditLogRecord {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  actor: string;
  details: string;
  created_at: string;
}

export const DEFAULT_LOCAL_ACTOR = "Local Owner / Admin";

export class ApprovalService {
  static recordAuditLog(
    action: string,
    entityType: string,
    entityId: string,
    actor: string,
    details: Record<string, any>
  ): AuditLogRecord {
    const db = getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    const detailsJson = JSON.stringify(details);

    db.prepare(`
      INSERT INTO audit_logs (id, action, entity_type, entity_id, actor, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, action, entityType, entityId, actor, detailsJson, now);

    return {
      id,
      action,
      entity_type: entityType,
      entity_id: entityId,
      actor,
      details: detailsJson,
      created_at: now,
    };
  }

  static getApprovalHistory(postId: string): AuditLogRecord[] {
    const db = getDb();
    return db
      .prepare("SELECT * FROM audit_logs WHERE entity_type = 'post' AND entity_id = ? ORDER BY created_at ASC")
      .all(postId) as unknown as AuditLogRecord[];
  }

  static submitForApproval(postId: string, actor: string = DEFAULT_LOCAL_ACTOR): PostRecord {
    const post = PostService.getPostById(postId);
    if (!post) throw new Error(`Post with id "${postId}" not found.`);

    if (post.status !== "DRAFT" && post.status !== "REJECTED" && post.status !== "SCHEDULED") {
      throw new Error(`Cannot submit post for approval from status "${post.status}". Post must be in DRAFT, REJECTED, or SCHEDULED status.`);
    }

    const db = getDb();
    return withTransaction(() => {
      const now = new Date().toISOString();
      db.prepare(`
        UPDATE posts
        SET status = 'PENDING_APPROVAL', updated_at = ?
        WHERE id = ?
      `).run(now, postId);

      // A post waiting for approval must not publish: stop any queued jobs.
      JobService.cancelJobsForPost(postId);

      this.recordAuditLog("SUBMIT_FOR_APPROVAL", "post", postId, actor, {
        previousStatus: post.status,
        newStatus: "PENDING_APPROVAL",
      });

      return PostService.getPostById(postId)!;
    }, db);
  }

  static approvePost(postId: string, actor: string = DEFAULT_LOCAL_ACTOR): PostRecord {
    const post = PostService.getPostById(postId);
    if (!post) throw new Error(`Post with id "${postId}" not found.`);

    if (post.status !== "PENDING_APPROVAL") {
      throw new Error(`Cannot approve post with status "${post.status}". Post must be in PENDING_APPROVAL status.`);
    }

    const db = getDb();
    return withTransaction(() => {
      const now = new Date().toISOString();
      // If the post has a scheduled_at time, moving to APPROVED transitions directly to SCHEDULED
      const newStatus: PostStatus = post.scheduled_at ? "SCHEDULED" : "APPROVED";
      const snapshotObj = {
        title: post.title,
        masterContent: post.master_content,
        scheduledAt: post.scheduled_at,
        variants: (post.variants || []).map((v: any) => ({
          platform: v.platform,
          accountId: v.account_id ?? null,
          customizedContent: v.customized_content ?? null,
          mediaIds: v.media_ids ?? null,
        })),
      };
      const snapshotJson = JSON.stringify(snapshotObj);
      const contentHash = createHash("sha256").update(snapshotJson).digest("hex");

      db.prepare(`
        UPDATE posts
        SET status = ?, approved_by = ?, approved_at = ?, approved_content_hash = ?, approved_snapshot_json = ?, rejection_reason = NULL, updated_at = ?
        WHERE id = ?
      `).run(newStatus, actor, now, contentHash, snapshotJson, now, postId);

      // Approval of a scheduled post: (re)create jobs for the approved content and time only.
      // (Previously every CANCELLED job was reactivated, including ones for old time slots.)
      if (newStatus === "SCHEDULED" && post.scheduled_at) {
        JobService.rescheduleJobsForPost(postId, post.scheduled_at);
      }

      this.recordAuditLog("APPROVE", "post", postId, actor, {
        previousStatus: post.status,
        newStatus,
        approvedAt: now,
      });

      return PostService.getPostById(postId)!;
    }, db);
  }

  static rejectPost(postId: string, reason: string, actor: string = DEFAULT_LOCAL_ACTOR): PostRecord {
    if (!reason || !reason.trim()) {
      throw new Error("Mandatory feedback / rejection reason is required when rejecting a post.");
    }

    const post = PostService.getPostById(postId);
    if (!post) throw new Error(`Post with id "${postId}" not found.`);

    if (post.status !== "PENDING_APPROVAL") {
      throw new Error(`Cannot reject post with status "${post.status}". Post must be in PENDING_APPROVAL status.`);
    }

    const db = getDb();
    return withTransaction(() => {
      const now = new Date().toISOString();

      db.prepare(`
        UPDATE posts
        SET status = 'REJECTED', rejection_reason = ?, updated_at = ?
        WHERE id = ?
      `).run(reason.trim(), now, postId);

      // Cancel any queued publishing jobs
      JobService.cancelJobsForPost(postId);

      this.recordAuditLog("REJECT", "post", postId, actor, {
        previousStatus: post.status,
        newStatus: "REJECTED",
        rejectionReason: reason.trim(),
      });

      return PostService.getPostById(postId)!;
    }, db);
  }

  static resubmitPost(postId: string, actor: string = DEFAULT_LOCAL_ACTOR): PostRecord {
    const post = PostService.getPostById(postId);
    if (!post) throw new Error(`Post with id "${postId}" not found.`);

    if (post.status !== "REJECTED") {
      throw new Error(`Cannot resubmit post with status "${post.status}". Only REJECTED posts can be resubmitted.`);
    }

    const db = getDb();
    return withTransaction(() => {
      const now = new Date().toISOString();

      db.prepare(`
        UPDATE posts
        SET status = 'PENDING_APPROVAL', updated_at = ?
        WHERE id = ?
      `).run(now, postId);

      this.recordAuditLog("RESUBMIT", "post", postId, actor, {
        previousStatus: "REJECTED",
        newStatus: "PENDING_APPROVAL",
        clearedRejectionReason: post.rejection_reason,
      });

      return PostService.getPostById(postId)!;
    }, db);
  }
}
