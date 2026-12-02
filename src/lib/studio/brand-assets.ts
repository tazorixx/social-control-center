import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { MediaService, MediaAssetRecord } from "@/lib/services/media";
export {
  UNIVERSAL_BRAND_LOGO_INSTRUCTION_VERSION,
  UNIVERSAL_BRAND_LOGO_INSTRUCTION,
  appendUniversalBrandLogoInstruction,
} from "@/lib/studio/brand-logo-prompt";

export interface BrandAssetRecord {
  id: string;
  businessProfileId: string | null;
  mediaAssetId: string;
  brandName: string;
  assetName: string;
  hasTransparency: boolean;
  usageNotes: string;
  isDefault: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  media: MediaAssetRecord | null;
}

function toBrandAssetRecord(row: any): BrandAssetRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id ?? null,
    mediaAssetId: row.media_asset_id,
    brandName: row.brand_name,
    assetName: row.asset_name,
    hasTransparency: Boolean(row.has_transparency),
    usageNotes: row.usage_notes || "",
    isDefault: Boolean(row.is_default),
    archived: Boolean(row.archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    media: MediaService.getMediaById(row.media_asset_id),
  };
}

async function inspectLogoImage(buffer: Buffer, mimeType: string): Promise<{
  width?: number;
  height?: number;
  hasTransparency: boolean;
}> {
  if (mimeType === "image/svg+xml") {
    return { hasTransparency: true };
  }
  try {
    const sharpMod = await import("sharp");
    const sharp = (sharpMod as any).default ?? sharpMod;
    const meta = await sharp(buffer).metadata();
    let hasTransparency = Boolean(meta.hasAlpha);
    if (meta.hasAlpha) {
      const { data } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let foundTransparent = false;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) {
          foundTransparent = true;
          break;
        }
      }
      hasTransparency = foundTransparent;
    }
    return {
      width: meta.width,
      height: meta.height,
      hasTransparency,
    };
  } catch {
    return { hasTransparency: false };
  }
}

/**
 * Removes a uniform solid border/background from a raster logo while preserving
 * the logo core and transparent pixels, without adding any rectangle/circle/frame.
 */
export async function removeUniformLogoBackground(buffer: Buffer): Promise<{
  ok: boolean;
  buffer?: Buffer;
  error?: string;
}> {
  try {
    const sharpMod = await import("sharp");
    const sharp = (sharpMod as any).default ?? sharpMod;
    const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const w = info.width;
    const h = info.height;
    if (w < 4 || h < 4) {
      return { ok: false, error: "Logo dimensions too small for background removal." };
    }

    // Sample 4 corners to verify a uniform background exists
    const idx = (x: number, y: number) => (y * w + x) * 4;
    const corners = [idx(0, 0), idx(w - 1, 0), idx(0, h - 1), idx(w - 1, h - 1)];
    const bgR = data[corners[0]];
    const bgG = data[corners[0] + 1];
    const bgB = data[corners[0] + 2];
    const bgA = data[corners[0] + 3];

    if (bgA < 20) {
      // Already transparent
      const out = await sharp(buffer).png().toBuffer();
      return { ok: true, buffer: out };
    }

    const colorDist = (p: number) =>
      Math.abs(data[p] - bgR) + Math.abs(data[p + 1] - bgG) + Math.abs(data[p + 2] - bgB);

    const uniformCorners = corners.filter((c) => colorDist(c) < 35).length;
    if (uniformCorners < 3) {
      return {
        ok: false,
        error:
          "Logo does not have a uniform solid background; automatic removal was skipped to avoid damaging the logo.",
      };
    }

    // Flood-fill from outer edges so interior logo colours matching the background are preserved
    const visited = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;

    const pushIfBg = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const pos = y * w + x;
      if (visited[pos]) return;
      const p = pos * 4;
      if (colorDist(p) <= 38) {
        visited[pos] = 1;
        queue[tail++] = pos;
      }
    };

    for (let x = 0; x < w; x++) {
      pushIfBg(x, 0);
      pushIfBg(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
      pushIfBg(0, y);
      pushIfBg(w - 1, y);
    }

    const outData = Buffer.from(data);
    while (head < tail) {
      const pos = queue[head++];
      outData[pos * 4 + 3] = 0;
      const x = pos % w;
      const y = (pos - x) / w;
      pushIfBg(x + 1, y);
      pushIfBg(x - 1, y);
      pushIfBg(x, y + 1);
      pushIfBg(x, y - 1);
    }

    const pngBuf = await sharp(outData, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
    return { ok: true, buffer: pngBuf };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Failed to remove logo background." };
  }
}

export class BrandAssetService {
  static listBrandAssets(businessProfileId?: string | null): BrandAssetRecord[] {
    const db = getDb();
    const rows = businessProfileId
      ? (db
          .prepare(
            `SELECT * FROM brand_assets
             WHERE archived = 0 AND (business_profile_id = ? OR business_profile_id IS NULL)
             ORDER BY is_default DESC, created_at DESC`
          )
          .all(businessProfileId) as any[])
      : (db
          .prepare("SELECT * FROM brand_assets WHERE archived = 0 ORDER BY is_default DESC, created_at DESC")
          .all() as any[]);
    return rows.map(toBrandAssetRecord).filter((b) => b.media && !b.media.deleted_at);
  }

  static getBrandAssetById(id: string): BrandAssetRecord | null {
    const row = getDb().prepare("SELECT * FROM brand_assets WHERE id = ?").get(id) as any;
    return row ? toBrandAssetRecord(row) : null;
  }

  static async uploadBrandLogo(params: {
    businessProfileId?: string | null;
    brandName: string;
    assetName: string;
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    usageNotes?: string;
    isDefault?: boolean;
    removeBackground?: boolean;
  }): Promise<{ brandAsset: BrandAssetRecord; originalMedia: MediaAssetRecord; backgroundRemoved: boolean; note?: string }> {
    const allowed = new Set(["image/png", "image/webp", "image/jpeg", "image/svg+xml"]);
    const mime = params.mimeType.toLowerCase();
    if (!allowed.has(mime)) {
      throw new Error("Unsupported logo format. Allowed: PNG, WebP, JPG/JPEG, or SVG.");
    }

    // Always preserve original uploaded logo in Media Library
    const origInfo = await inspectLogoImage(params.buffer, mime);
    const originalMedia = await MediaService.uploadMedia({
      buffer: params.buffer,
      fileName: params.fileName,
      mimeType: mime,
      altText: `${params.brandName} — ${params.assetName} (Original)`,
      tags: ["brand-logo", "brand-logo-original", params.brandName],
      width: origInfo.width,
      height: origInfo.height,
      isBrandAsset: true,
    });

    let activeMedia = originalMedia;
    let hasTransparency = origInfo.hasTransparency;
    let backgroundRemoved = false;
    let note: string | undefined;

    if (params.removeBackground && mime !== "image/svg+xml") {
      const bgRes = await removeUniformLogoBackground(params.buffer);
      if (bgRes.ok && bgRes.buffer) {
        const cleanInfo = await inspectLogoImage(bgRes.buffer, "image/png");
        activeMedia = await MediaService.uploadMedia({
          buffer: bgRes.buffer,
          fileName: `${params.fileName.replace(/\.[^.]+$/, "")}_transparent.png`,
          mimeType: "image/png",
          altText: `${params.brandName} — ${params.assetName} (Transparent)`,
          tags: ["brand-logo", "brand-logo-transparent", params.brandName],
          width: cleanInfo.width,
          height: cleanInfo.height,
          isBrandAsset: true,
        });
        hasTransparency = true;
        backgroundRemoved = true;
      } else {
        note = bgRes.error;
      }
    }

    const db = getDb();
    const id = randomUUID();
    const now = new Date().toISOString();

    if (params.isDefault) {
      db.prepare("UPDATE brand_assets SET is_default = 0 WHERE business_profile_id IS ?").run(
        params.businessProfileId ?? null
      );
    }

    db.prepare(
      `INSERT INTO brand_assets (
        id, business_profile_id, media_asset_id, brand_name, asset_name,
        has_transparency, usage_notes, is_default, archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      id,
      params.businessProfileId ?? null,
      activeMedia.id,
      params.brandName.trim(),
      params.assetName.trim(),
      hasTransparency ? 1 : 0,
      (params.usageNotes || "").trim(),
      params.isDefault ? 1 : 0,
      now,
      now
    );

    return {
      brandAsset: this.getBrandAssetById(id)!,
      originalMedia,
      backgroundRemoved,
      note,
    };
  }

  static setDefaultBrandAsset(id: string): BrandAssetRecord {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM brand_assets WHERE id = ?").get(id) as any;
    if (!cur) throw new Error("Brand asset not found.");
    db.prepare("UPDATE brand_assets SET is_default = 0 WHERE business_profile_id IS ?").run(
      cur.business_profile_id ?? null
    );
    db.prepare("UPDATE brand_assets SET is_default = 1, updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      id
    );
    return this.getBrandAssetById(id)!;
  }

  static archiveBrandAsset(id: string): void {
    getDb()
      .prepare("UPDATE brand_assets SET archived = 1, is_default = 0, updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id);
  }
}
