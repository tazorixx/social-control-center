import { getDb, withTransaction } from "@/lib/db";
import { randomUUID } from "node:crypto";

export type PostStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "SCHEDULED"
  | "PUBLISHED"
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
    customizedContent?: string;
    mediaIds?: string[];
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
    customizedContent?: string;
    mediaIds?: string[];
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
      const status: PostStatus = input.scheduledAt ? "SCHEDULED" : "DRAFT";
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

        db.prepare(`
          INSERT INTO post_variants (id, post_id, platform, customized_content, media_ids, platform_metadata, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, '{}', ?, ?)
        `).run(variantId, id, platform, content, mediaIdsJson, now, now);

        createdVariants.push({
          id: variantId,
          post_id: id,
          platform,
          account_id: null,
          customized_content: content,
          media_ids: mediaIdsJson,
          external_post_id: null,
          external_url: null,
          platform_metadata: "{}",
          created_at: now,
          updated_at: now,
        });

        // If scheduled, also queue a publishing job
        if (status === "SCHEDULED" && input.scheduledAt) {
          const jobId = randomUUID();
          const idempotencyKey = `job-${id}-${platform}-${input.scheduledAt}`;
          db.prepare(`
            INSERT INTO publishing_jobs (id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?)
          `).run(jobId, id, variantId, platform, idempotencyKey, input.scheduledAt, now, now);
        }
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
      const newStatus = input.status !== undefined ? input.status : existing.status;
      const newScheduledAt = input.scheduledAt !== undefined ? input.scheduledAt : existing.scheduled_at;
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

          const existingVariant = db.prepare("SELECT id FROM post_variants WHERE post_id = ? AND platform = ?").get(id, v.platform) as { id: string } | undefined;
          if (existingVariant) {
            db.prepare(`
              UPDATE post_variants
              SET customized_content = ?, media_ids = ?, updated_at = ?
              WHERE id = ?
            `).run(content, mediaIds, now, existingVariant.id);
          } else {
            const variantId = randomUUID();
            db.prepare(`
              INSERT INTO post_variants (id, post_id, platform, customized_content, media_ids, platform_metadata, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, '{}', ?, ?)
            `).run(variantId, id, v.platform, content, mediaIds, now, now);
          }
        }
      }

      // If scheduled time was changed or post is cancelled/rescheduled, adjust publishing jobs
      if (newStatus === "SCHEDULED" && newScheduledAt) {
        // Cancel old queued jobs
        db.prepare("UPDATE publishing_jobs SET status = 'CANCELLED' WHERE post_id = ? AND status = 'QUEUED'").run(id);

        // Fetch current variants
        const currentVariants = db.prepare("SELECT * FROM post_variants WHERE post_id = ?").all(id) as unknown as PostVariantRecord[];
        for (const variant of currentVariants) {
          const jobId = randomUUID();
          const idempotencyKey = `job-${id}-${variant.platform}-${newScheduledAt}`;
          db.prepare(`
            INSERT INTO publishing_jobs (id, post_id, post_variant_id, platform, status, idempotency_key, run_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?)
          `).run(jobId, id, variant.id, variant.platform, idempotencyKey, newScheduledAt, now, now);
        }
      } else if (newStatus !== "SCHEDULED") {
        // Cancel queued jobs if post is no longer scheduled
        db.prepare("UPDATE publishing_jobs SET status = 'CANCELLED' WHERE post_id = ? AND status = 'QUEUED'").run(id);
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
