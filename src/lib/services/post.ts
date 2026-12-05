import { getDb, withTransaction } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { JobService } from "@/lib/services/job";
import { PublishingPolicyService } from "@/lib/services/publishing-policy";

export type PostStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "SCHEDULED"
  | "PUBLISHED"
  | "PARTIALLY_PUBLISHED"
  | "FAILED"
  | "ARCHIVED";
export type SocialPlatform = "x" | "instagram" | "facebook" | "youtube" | "linkedin";

export interface CreatePostInput {
  title: string;
  masterContent: string;
  platforms?: SocialPlatform[];
  scheduledAt?: string | null;
  tags?: string[];
  createdBy?: string;
  platformVariants?: Array<{
    platform: SocialPlatform;
    accountId?: string | null;
    customizedContent?: string;
    mediaIds?: string[];
    platformMetadata?: Record<string, unknown>;
  }>;
}

export interface UpdatePostInput {
  title?: string;
  masterContent?: string;
  status?: PostStatus;
  scheduledAt?: string | null;
  tags?: string[];
  rejectionReason?: string | null;
  platformVariants?: Array<{
    platform: SocialPlatform;
    accountId?: string | null;
    customizedContent?: string;
    mediaIds?: string[];
    platformMetadata?: Record<string, unknown>;
  }>;
}

export interface PostRecord {
  id: string;
  title: string;
  master_content: string;
  status: PostStatus;
  scheduled_at: string | null;
  published_at: string | null;
  created_by: string;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  tags: string;
  created_at: string;
  updated_at: string;
  variants?: PostVariantRecord[];
}

export interface PostVariantRecord {
  id: string;
  post_id: string;
  platform: SocialPlatform;
  account_id: string | null;
  customized_content: string;
  media_ids: string;
  external_post_id: string | null;
  external_url: string | null;
  platform_metadata: string;
  created_at: string;
  updated_at: string;
}

/** Statuses a client may set directly. Everything else goes through approval actions or the worker. */
const CLIENT_SETTABLE_STATUSES: ReadonlySet<PostStatus> = new Set<PostStatus>(["DRAFT", "SCHEDULED", "ARCHIVED"]);

export class PostStatusError extends Error {}

function writeAuditLog(action: string, postId: string, actor: string, details: Record<string, unknown>): void {
  getDb()
    .prepare(
      `INSERT INTO audit_logs (id, action, entity_type, entity_id, actor, details, created_at)
       VALUES (?, ?, 'post', ?, ?, ?, ?)`
    )
    .run(randomUUID(), action, postId, actor, JSON.stringify(details), new Date().toISOString());
}

export class PostService {
  static listPosts(status?: string): PostRecord[] {
    const db = getDb();
    let query = "SELECT * FROM posts";
    const params: any[] = [];
    if (status && status !== "ALL") {
      query += " WHERE status = ?";
      params.push(status);
    }
    query += " ORDER BY created_at DESC";

    const posts = db.prepare(query).all(...params) as unknown as PostRecord[];
    const variants = db.prepare("SELECT * FROM post_variants").all() as unknown as PostVariantRecord[];

    const variantsByPost = new Map<string, PostVariantRecord[]>();
    for (const v of variants) {
      if (!variantsByPost.has(v.post_id)) {
        variantsByPost.set(v.post_id, []);
      }
      variantsByPost.get(v.post_id)!.push(v);
    }

    return posts.map((post) => ({
      ...post,
      variants: variantsByPost.get(post.id) || [],
    }));
  }

  static getPostById(id: string): PostRecord | null {
    const db = getDb();
    const post = db.prepare("SELECT * FROM posts WHERE id = ?").get(id) as unknown as PostRecord | undefined;
    if (!post) return null;

    const variants = db.prepare("SELECT * FROM post_variants WHERE post_id = ?").all(id) as unknown as PostVariantRecord[];
    return {
      ...post,
      variants,
    };
  }

  static createPost(input: CreatePostInput): PostRecord {
    const db = getDb();
    if (!input.title?.trim()) {
      throw new Error("Post title is required.");
    }
    if (!input.masterContent?.trim()) {
      throw new Error("Post content cannot be empty.");
    }

    return withTransaction(() => {
      const id = randomUUID();
      const now = new Date().toISOString();
      // With a schedule: DIRECT policy schedules immediately (audit-logged), REQUIRED waits for approval.
      const direct = PublishingPolicyService.isDirect();
      const status: PostStatus = input.scheduledAt ? (direct ? "SCHEDULED" : "PENDING_APPROVAL") : "DRAFT";
      const tagsJson = JSON.stringify(input.tags ?? []);
      const createdBy = input.createdBy ?? "Owner";

      db.prepare(`
        INSERT INTO posts (id, title, master_content, status, scheduled_at, created_by, tags, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        input.title.trim(),
        input.masterContent.trim(),
        status,
        input.scheduledAt ?? null,
        createdBy,
        tagsJson,
        now,
        now
      );

      const platforms: SocialPlatform[] =
        input.platforms && input.platforms.length > 0
          ? input.platforms
          : input.platformVariants && input.platformVariants.length > 0
          ? input.platformVariants.map((v) => v.platform)
          : ["x", "linkedin"];

      const createdVariants: PostVariantRecord[] = [];
      for (const platform of platforms) {
        const variantCustom = input.platformVariants?.find((v) => v.platform === platform);
        const variantId = randomUUID();
        const content = variantCustom?.customizedContent?.trim() || input.masterContent.trim();
        const mediaIdsJson = JSON.stringify(variantCustom?.mediaIds ?? []);
        const accountId = variantCustom?.accountId ?? null;
        const metadataJson = JSON.stringify(variantCustom?.platformMetadata ?? {});

        db.prepare(`
          INSERT INTO post_variants (id, post_id, platform, account_id, customized_content, media_ids, platform_metadata, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(variantId, id, platform, accountId, content, mediaIdsJson, metadataJson, now, now);

        createdVariants.push({
          id: variantId,
          post_id: id,
          platform,
          account_id: accountId,
          customized_content: content,
          media_ids: mediaIdsJson,
          external_post_id: null,
          external_url: null,
          platform_metadata: metadataJson,
          created_at: now,
          updated_at: now,
        });
      }

      // If scheduled, queue publishing jobs with snapshot payloads
      if (status === "SCHEDULED" && input.scheduledAt) {
        JobService.createJobsForPost(id, input.scheduledAt);
        writeAuditLog("DIRECT_SCHEDULE", id, createdBy, {
          reason: "Publishing policy approvalMode=DIRECT: scheduled without an approval step",
          scheduledAt: input.scheduledAt,
          platforms,
        });
      }

      return {
        id,
        title: input.title.trim(),
        master_content: input.masterContent.trim(),
        status,
        scheduled_at: input.scheduledAt ?? null,
        published_at: null,
        created_by: createdBy,
        approved_by: null,
        approved_at: null,
        rejection_reason: null,
        tags: tagsJson,
        created_at: now,
        updated_at: now,
        variants: createdVariants,
      };
    }, db);
  }

  static updatePost(id: string, input: UpdatePostInput): PostRecord {
    const db = getDb();
    const existing = this.getPostById(id);
    if (!existing) {
      throw new Error(`Post with id "${id}" not found.`);
    }

    return withTransaction(() => {
      const now = new Date().toISOString();
      const newTitle = input.title !== undefined ? input.title.trim() : existing.title;
      const newContent = input.masterContent !== undefined ? input.masterContent.trim() : existing.master_content;
      if (
        input.status !== undefined &&
        input.status !== existing.status &&
        !CLIENT_SETTABLE_STATUSES.has(input.status)
      ) {
        throw new PostStatusError(
          `Status "${input.status}" cannot be set directly. Use the approval actions (submit / approve / reject) instead.`
        );
      }

      let newStatus: PostStatus = input.status !== undefined ? input.status : existing.status;
      const newScheduledAt = input.scheduledAt !== undefined ? input.scheduledAt : existing.scheduled_at;

      const contentChanged =
        (input.title !== undefined && input.title.trim() !== existing.title) ||
        (input.masterContent !== undefined && input.masterContent.trim() !== existing.master_content) ||
        (input.platformVariants !== undefined && input.platformVariants.length > 0);
      const direct = PublishingPolicyService.isDirect();
      const wasApproved = existing.status === "APPROVED" || existing.status === "SCHEDULED";
      let directScheduled = false;

      if (newStatus === "SCHEDULED") {
        if (!newScheduledAt) {
          throw new PostStatusError("A scheduled post needs a date and time.");
        }
        if (!direct && !(wasApproved && !contentChanged)) {
          // Approval required: unapproved (or edited) posts wait for approval with their time kept.
          newStatus = "PENDING_APPROVAL";
        } else if (direct && existing.status !== "SCHEDULED" && !wasApproved) {
          directScheduled = true;
        }
      } else if (!direct && contentChanged && existing.status === "APPROVED") {
        // Approved content was edited: it must be approved again.
        newStatus = "PENDING_APPROVAL";
      }
      const newTags = input.tags !== undefined ? JSON.stringify(input.tags) : existing.tags;
      const newRejectionReason = input.rejectionReason !== undefined ? input.rejectionReason : existing.rejection_reason;

      db.prepare(`
        UPDATE posts
        SET title = ?, master_content = ?, status = ?, scheduled_at = ?, tags = ?, rejection_reason = ?, updated_at = ?
        WHERE id = ?
      `).run(newTitle, newContent, newStatus, newScheduledAt, newTags, newRejectionReason, now, id);

      // If variants are provided in the update, update or insert them
      if (input.platformVariants && input.platformVariants.length > 0) {
        for (const v of input.platformVariants) {
          const content = v.customizedContent !== undefined ? v.customizedContent.trim() : newContent;
          const mediaIds = JSON.stringify(v.mediaIds ?? []);

          const existingVariant = db.prepare("SELECT id, account_id, platform_metadata FROM post_variants WHERE post_id = ? AND platform = ?").get(id, v.platform) as { id: string; account_id: string | null; platform_metadata: string } | undefined;
          if (existingVariant) {
            const nextAccountId = v.accountId !== undefined ? v.accountId : existingVariant.account_id;
            const nextMetadata = v.platformMetadata !== undefined ? JSON.stringify(v.platformMetadata) : existingVariant.platform_metadata;
            db.prepare(`
              UPDATE post_variants
              SET customized_content = ?, media_ids = ?, account_id = ?, platform_metadata = ?, updated_at = ?
              WHERE id = ?
            `).run(content, mediaIds, nextAccountId, nextMetadata, now, existingVariant.id);
          } else {
            const variantId = randomUUID();
            const metadataJson = JSON.stringify(v.platformMetadata ?? {});
            db.prepare(`
              INSERT INTO post_variants (id, post_id, platform, account_id, customized_content, media_ids, platform_metadata, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(variantId, id, v.platform, v.accountId ?? null, content, mediaIds, metadataJson, now, now);
          }
        }
      }

      // If scheduled time was changed or post is cancelled/rescheduled, adjust publishing jobs
      if (newStatus === "SCHEDULED" && newScheduledAt) {
        JobService.rescheduleJobsForPost(id, newScheduledAt);
        if (directScheduled) {
          writeAuditLog("DIRECT_SCHEDULE", id, existing.created_by || "Owner", {
            reason: "Publishing policy approvalMode=DIRECT: scheduled without an approval step",
            previousStatus: existing.status,
            scheduledAt: newScheduledAt,
          });
        }
      } else if (newStatus !== "SCHEDULED") {
        JobService.cancelJobsForPost(id);
      }

      return this.getPostById(id)!;
    }, db);
  }

  static duplicatePost(id: string): PostRecord {
    const original = this.getPostById(id);
    if (!original) {
      throw new Error(`Cannot duplicate post: post with id "${id}" does not exist.`);
    }

    const duplicatedVariants = original.variants?.map((v) => {
      let parsedMedia: string[] = [];
      try { parsedMedia = JSON.parse(v.media_ids); } catch { /* ignore */ }
      return {
        platform: v.platform,
        customizedContent: v.customized_content,
        mediaIds: parsedMedia,
      };
    });

    let originalTags: string[] = [];
    try { originalTags = JSON.parse(original.tags); } catch { /* ignore */ }

    return this.createPost({
      title: `${original.title} (Copy)`,
      masterContent: original.master_content,
      scheduledAt: null, // Duplicated posts always reset to unscheduled draft
      tags: originalTags,
      createdBy: original.created_by,
      platformVariants: duplicatedVariants,
    });
  }

  static archivePost(id: string): PostRecord {
    return this.updatePost(id, { status: "ARCHIVED" });
  }

  static deletePost(id: string): boolean {
    const db = getDb();
    return withTransaction(() => {
      const result = db.prepare("DELETE FROM posts WHERE id = ?").run(id);
      return Number(result.changes) > 0;
    }, db);
  }
}
