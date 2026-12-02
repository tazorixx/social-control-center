import { getDb, withTransaction } from "@/lib/db";
import { getStorageAdapter } from "@/lib/storage/adapter";
import { randomUUID } from "node:crypto";

export interface MediaAssetRecord {
  id: string;
  file_name: string;
  file_path: string;
  storage_key: string | null;
  mime_type: string;
  file_size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  sha256_hash: string;
  alt_text: string | null;
  tags: string;
  usage_count: number;
  created_at: string;
  updated_at: string | null;
  deleted_at?: string | null;
  is_brand_asset?: number;
  url: string;
}

export interface UploadMediaInput {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  altText?: string;
  tags?: string[];
  width?: number;
  height?: number;
  durationSeconds?: number;
  isBrandAsset?: boolean;
}

export interface MediaUsageResult {
  usageCount: number;
  referencingPosts: Array<{
    id: string;
    title: string;
    status: string;
    platform: string;
  }>;
  referencingDetails?: Array<{
    source: "post" | "daily_content" | "topic_queue" | "brand_profile";
    id: string;
    title: string;
    status: string;
  }>;
}

export class MediaService {
  static async uploadMedia(input: UploadMediaInput): Promise<MediaAssetRecord> {
    const storage = getStorageAdapter();
    const saveResult = await storage.saveFile(input.buffer, input.fileName, input.mimeType);

    const db = getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    const tagsJson = JSON.stringify(input.tags ?? []);

    return withTransaction(() => {
      db.prepare(`
        INSERT INTO media_assets (
          id, file_name, file_path, storage_key, mime_type, file_size_bytes,
          width, height, duration_seconds, sha256_hash, alt_text, tags,
          usage_count, is_brand_asset, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `).run(
        id,
        input.fileName,
        saveResult.filePath,
        saveResult.storageKey,
        saveResult.mimeType,
        saveResult.fileSizeBytes,
        input.width ?? null,
        input.height ?? null,
        input.durationSeconds ?? null,
        saveResult.sha256Hash,
        input.altText ?? null,
        tagsJson,
        input.isBrandAsset ? 1 : 0,
        now,
        now
      );

      return {
        id,
        file_name: input.fileName,
        file_path: saveResult.filePath,
        storage_key: saveResult.storageKey,
        mime_type: saveResult.mimeType,
        file_size_bytes: saveResult.fileSizeBytes,
        width: input.width ?? null,
        height: input.height ?? null,
        duration_seconds: input.durationSeconds ?? null,
        sha256_hash: saveResult.sha256Hash,
        alt_text: input.altText ?? null,
        tags: tagsJson,
        usage_count: 0,
        is_brand_asset: input.isBrandAsset ? 1 : 0,
        deleted_at: null,
        created_at: now,
        updated_at: now,
        url: saveResult.url,
      };
    }, db);
  }

  static listMedia(filters?: {
    search?: string;
    type?: "image" | "video";
    tag?: string;
    category?: "all" | "image" | "video" | "clips" | "references" | "generated" | "brand" | "unused" | "trash";
    sort?: "newest" | "oldest" | "largest" | "name";
  }): MediaAssetRecord[] {
    const db = getDb();
    const storage = getStorageAdapter();
    let query = "SELECT * FROM media_assets";
    const conditions: string[] = [];
    const params: any[] = [];

    const category = filters?.category || "all";
    if (category === "trash") {
      conditions.push("deleted_at IS NOT NULL");
    } else {
      conditions.push("deleted_at IS NULL");
    }

    if (filters?.search?.trim()) {
      conditions.push("(file_name LIKE ? OR alt_text LIKE ? OR tags LIKE ?)");
      const term = `%${filters.search.trim()}%`;
      params.push(term, term, term);
    }

    if (filters?.type === "image" || category === "image") {
      conditions.push("mime_type LIKE 'image/%'");
    } else if (filters?.type === "video" || category === "video") {
      conditions.push("mime_type LIKE 'video/%'");
    } else if (category === "clips") {
      conditions.push("mime_type LIKE 'video/%' AND (tags LIKE '%scene%' OR tags LIKE '%clip%' OR tags LIKE '%continuity%')");
    } else if (category === "references") {
      conditions.push("(tags LIKE '%reference%' OR tags LIKE '%continuity-ref%' OR tags LIKE '%competitor%')");
    } else if (category === "generated") {
      conditions.push("(tags LIKE '%gemini%' OR tags LIKE '%ai-generated%' OR tags LIKE '%watermark-cleaned%' OR tags LIKE '%omni%')");
    } else if (category === "brand") {
      conditions.push("(is_brand_asset = 1 OR tags LIKE '%brand-logo%')");
    } else if (category === "unused") {
      conditions.push("usage_count = 0 AND is_brand_asset = 0");
    }

    if (filters?.tag?.trim()) {
      conditions.push("tags LIKE ?");
      params.push(`%"${filters.tag.trim()}"%`);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(" AND ")}`;
    }

    switch (filters?.sort) {
      case "oldest":
        query += " ORDER BY created_at ASC";
        break;
      case "largest":
        query += " ORDER BY file_size_bytes DESC";
        break;
      case "name":
        query += " ORDER BY file_name COLLATE NOCASE ASC";
        break;
      default:
        query += " ORDER BY created_at DESC";
    }

    const rows = db.prepare(query).all(...params) as unknown as Omit<MediaAssetRecord, "url">[];
    return rows.map((row) => ({
      ...row,
      url: row.storage_key ? storage.getUrl(row.storage_key) : `/api/media/serve/${row.id}`,
    }));
  }

  static getMediaById(id: string): MediaAssetRecord | null {
    const db = getDb();
    const storage = getStorageAdapter();
    const row = db.prepare("SELECT * FROM media_assets WHERE id = ?").get(id) as unknown as Omit<MediaAssetRecord, "url"> | undefined;
    if (!row) return null;

    return {
      ...row,
      url: row.storage_key ? storage.getUrl(row.storage_key) : `/api/media/serve/${row.id}`,
    };
  }

  static updateMediaMetadata(id: string, updates: { altText?: string; tags?: string[] }): MediaAssetRecord {
    const db = getDb();
    const existing = this.getMediaById(id);
    if (!existing) {
      throw new Error(`Media asset with id "${id}" not found.`);
    }

    const now = new Date().toISOString();
    const newAltText = updates.altText !== undefined ? updates.altText.trim() : existing.alt_text;
    const newTags = updates.tags !== undefined ? JSON.stringify(updates.tags) : existing.tags;

    db.prepare(`
      UPDATE media_assets
      SET alt_text = ?, tags = ?, updated_at = ?
      WHERE id = ?
    `).run(newAltText, newTags, now, id);

    return this.getMediaById(id)!;
  }

  static getMediaUsage(id: string): MediaUsageResult {
    const db = getDb();
    const variants = db.prepare(`
      SELECT pv.id, pv.post_id, pv.platform, pv.media_ids, p.title, p.status
      FROM post_variants pv
      JOIN posts p ON pv.post_id = p.id
    `).all() as Array<{
      id: string;
      post_id: string;
      platform: string;
      media_ids: string;
      title: string;
      status: string;
    }>;

    const referencingPosts: MediaUsageResult["referencingPosts"] = [];
    const referencingDetails: NonNullable<MediaUsageResult["referencingDetails"]> = [];
    for (const v of variants) {
      try {
        const mediaList: string[] = JSON.parse(v.media_ids);
        if (mediaList.includes(id)) {
          referencingPosts.push({
            id: v.post_id,
            title: v.title,
            status: v.status,
            platform: v.platform,
          });
          referencingDetails.push({
            source: "post",
            id: v.post_id,
            title: v.title,
            status: v.status,
          });
        }
      } catch {
        /* ignore invalid JSON */
      }
    }

    try {
      const dcItems = db
        .prepare("SELECT id, topic, publishing_status, media_ids_json FROM daily_content_items WHERE media_ids_json LIKE ?")
        .all(`%${id}%`) as Array<{ id: string; topic: string; publishing_status: string; media_ids_json: string }>;
      for (const item of dcItems) {
        referencingDetails.push({
          source: "daily_content",
          id: item.id,
          title: item.topic,
          status: item.publishing_status,
        });
      }
    } catch {
      /* ignore if table not present */
    }

    try {
      const topicItems = db
        .prepare(
          `SELECT id, topic, status FROM topic_queue
           WHERE image_media_id = ? OR final_reel_media_id = ? OR scene_media_ids_json LIKE ?`
        )
        .all(id, id, `%${id}%`) as Array<{ id: string; topic: string; status: string }>;
      for (const t of topicItems) {
        referencingDetails.push({
          source: "topic_queue",
          id: t.id,
          title: t.topic,
          status: t.status,
        });
      }
    } catch {
      /* ignore */
    }

    return {
      usageCount: referencingDetails.length,
      referencingPosts,
      referencingDetails,
    };
  }

  static renameMedia(id: string, newFileName: string): MediaAssetRecord {
    const clean = newFileName.trim();
    if (!clean) throw new Error("File name cannot be empty.");
    const existing = this.getMediaById(id);
    if (!existing) throw new Error(`Media asset with id "${id}" not found.`);
    getDb()
      .prepare("UPDATE media_assets SET file_name = ?, updated_at = ? WHERE id = ?")
      .run(clean, new Date().toISOString(), id);
    return this.getMediaById(id)!;
  }

  static moveToTrash(id: string): { success: boolean; usageCount: number; warning?: string } {
    const existing = this.getMediaById(id);
    if (!existing) throw new Error(`Media asset with id "${id}" not found.`);
    const usage = this.getMediaUsage(id);
    getDb()
      .prepare("UPDATE media_assets SET deleted_at = ?, updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), new Date().toISOString(), id);
    return {
      success: true,
      usageCount: usage.usageCount,
      warning:
        usage.usageCount > 0
          ? `Asset is referenced by ${usage.usageCount} item(s). Moved to Trash safely without breaking existing records.`
          : undefined,
    };
  }

  static restoreFromTrash(id: string): MediaAssetRecord {
    const existing = this.getMediaById(id);
    if (!existing) throw new Error(`Media asset with id "${id}" not found.`);
    getDb()
      .prepare("UPDATE media_assets SET deleted_at = NULL, updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
    return this.getMediaById(id)!;
  }

  static getStorageStats(): {
    activeCount: number;
    trashCount: number;
    totalBytes: number;
    imageCount: number;
    videoCount: number;
    brandAssetCount: number;
  } {
    const db = getDb();
    const active = db
      .prepare(
        `SELECT count(*) as cnt,
                COALESCE(SUM(file_size_bytes), 0) as bytes,
                SUM(CASE WHEN mime_type LIKE 'image/%' THEN 1 ELSE 0 END) as imgs,
                SUM(CASE WHEN mime_type LIKE 'video/%' THEN 1 ELSE 0 END) as vids,
                SUM(CASE WHEN is_brand_asset = 1 THEN 1 ELSE 0 END) as brands
         FROM media_assets WHERE deleted_at IS NULL`
      )
      .get() as any;
    const trash = db
      .prepare("SELECT count(*) as cnt FROM media_assets WHERE deleted_at IS NOT NULL")
      .get() as any;
    return {
      activeCount: Number(active?.cnt ?? 0),
      trashCount: Number(trash?.cnt ?? 0),
      totalBytes: Number(active?.bytes ?? 0),
      imageCount: Number(active?.imgs ?? 0),
      videoCount: Number(active?.vids ?? 0),
      brandAssetCount: Number(active?.brands ?? 0),
    };
  }

  static async deleteMedia(id: string, force: boolean = false): Promise<{ success: boolean; usageCount: number }> {
    const existing = this.getMediaById(id);
    if (!existing) {
      throw new Error(`Media asset with id "${id}" not found.`);
    }

    const usage = this.getMediaUsage(id);
    if (usage.usageCount > 0 && !force) {
      throw new Error(
        `Cannot delete media asset: it is currently referenced by ${usage.usageCount} post(s). Use force=true to override.`
      );
    }

    const db = getDb();
    const storage = getStorageAdapter();

    return withTransaction(async () => {
      // 1. Delete database record
      db.prepare("DELETE FROM media_assets WHERE id = ?").run(id);

      // 2. Delete physical file from storage
      if (existing.storage_key) {
        try {
          await storage.deleteFile(existing.storage_key);
        } catch (err) {
          console.warn("Storage deletion warning:", err);
        }
      }

      return { success: true, usageCount: usage.usageCount };
    }, db);
  }
}
