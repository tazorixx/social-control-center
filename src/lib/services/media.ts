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
}

export interface MediaUsageResult {
  usageCount: number;
  referencingPosts: Array<{
    id: string;
    title: string;
    status: string;
    platform: string;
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
          usage_count, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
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
        created_at: now,
        updated_at: now,
        url: saveResult.url,
      };
    }, db);
  }

  static listMedia(filters?: { search?: string; type?: "image" | "video"; tag?: string }): MediaAssetRecord[] {
    const db = getDb();
    const storage = getStorageAdapter();
    let query = "SELECT * FROM media_assets";
    const conditions: string[] = [];
    const params: any[] = [];

    if (filters?.search?.trim()) {
      conditions.push("(file_name LIKE ? OR alt_text LIKE ?)");
      const term = `%${filters.search.trim()}%`;
      params.push(term, term);
    }

    if (filters?.type === "image") {
      conditions.push("mime_type LIKE 'image/%'");
    } else if (filters?.type === "video") {
      conditions.push("mime_type LIKE 'video/%'");
    }

    if (filters?.tag?.trim()) {
      conditions.push("tags LIKE ?");
      params.push(`%"${filters.tag.trim()}"%`);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(" AND ")}`;
    }
    query += " ORDER BY created_at DESC";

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
        }
      } catch {
        /* ignore invalid JSON */
      }
    }

    return {
      usageCount: referencingPosts.length,
      referencingPosts,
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
