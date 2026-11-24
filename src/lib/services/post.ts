import { getDb } from "@/lib/db";
import { randomUUID } from "node:crypto";

export type PostStatus = "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "SCHEDULED" | "PUBLISHED" | "FAILED";
export type SocialPlatform = "x" | "instagram" | "facebook" | "youtube" | "linkedin";

export interface CreatePostInput {
  title: string;
  masterContent: string;
  platforms?: SocialPlatform[];
  scheduledAt?: string | null;
  tags?: string[];
  createdBy?: string;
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

    const platforms: SocialPlatform[] = input.platforms && input.platforms.length > 0
      ? input.platforms
      : ["x", "linkedin"];

    const createdVariants: PostVariantRecord[] = [];
    for (const platform of platforms) {
      const variantId = randomUUID();
      db.prepare(`
        INSERT INTO post_variants (id, post_id, platform, customized_content, media_ids, platform_metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, '[]', '{}', ?, ?)
      `).run(variantId, id, platform, input.masterContent.trim(), now, now);

      createdVariants.push({
        id: variantId,
        post_id: id,
        platform,
        account_id: null,
        customized_content: input.masterContent.trim(),
        media_ids: "[]",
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
          INSERT INTO publishing_jobs (id, post_variant_id, status, idempotency_key, run_at, created_at, updated_at)
          VALUES (?, ?, 'QUEUED', ?, ?, ?, ?)
        `).run(jobId, variantId, idempotencyKey, input.scheduledAt, now, now);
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
  }

  static deletePost(id: string): boolean {
    const db = getDb();
    const result = db.prepare("DELETE FROM posts WHERE id = ?").run(id);
    return Number(result.changes) > 0;
  }
}
