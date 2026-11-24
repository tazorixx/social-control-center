import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { MediaService } from "@/lib/services/media";
import { LocalStorageAdapter, setStorageAdapter } from "@/lib/storage/adapter";
import { PostService } from "@/lib/services/post";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

describe("Media Service & Storage Adapter Tests", () => {
  let tempUploadsDir: string;

  beforeEach(() => {
    initDatabase(":memory:");
    tempUploadsDir = path.join(os.tmpdir(), `test_uploads_${Date.now()}_${Math.random().toString(36).substring(7)}`);
    fs.mkdirSync(tempUploadsDir, { recursive: true });
    setStorageAdapter(new LocalStorageAdapter(tempUploadsDir));
  });

  afterEach(() => {
    closeDatabase();
    setStorageAdapter(null);
    if (fs.existsSync(tempUploadsDir)) {
      try { fs.rmSync(tempUploadsDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  function getValidPngBuffer(): Buffer {
    return Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
  }

  it("uploads a valid image, computes SHA-256, and saves file to storage", async () => {
    const pngBuffer = getValidPngBuffer();
    const media = await MediaService.uploadMedia({
      buffer: pngBuffer,
      fileName: "logo.png",
      mimeType: "image/png",
      altText: "Hermes Logo",
      tags: ["branding", "logo"],
    });

    expect(media.id).toBeDefined();
    expect(media.file_name).toBe("logo.png");
    expect(media.mime_type).toBe("image/png");
    expect(media.file_size_bytes).toBe(pngBuffer.length);
    expect(media.sha256_hash).toHaveLength(64);
    expect(media.alt_text).toBe("Hermes Logo");
    expect(media.url).toContain("/api/media/serve/");

    expect(fs.existsSync(media.file_path)).toBe(true);
  });

  it("rejects spoofed MIME types with invalid file signatures", async () => {
    const fakePng = Buffer.from("THIS IS PLAIN TEXT NOT A REAL PNG IMAGE");
    await expect(
      MediaService.uploadMedia({
        buffer: fakePng,
        fileName: "malicious.png",
        mimeType: "image/png",
      })
    ).rejects.toThrow("Invalid PNG file signature");
  });

  it("rejects unsupported MIME types", async () => {
    const exeBuffer = Buffer.from("MZ...................");
    await expect(
      MediaService.uploadMedia({
        buffer: exeBuffer,
        fileName: "script.exe",
        mimeType: "application/x-msdownload",
      })
    ).rejects.toThrow("Unsupported MIME type");
  });

  it("lists, filters, and searches media assets", async () => {
    const pngBuffer = getValidPngBuffer();
    await MediaService.uploadMedia({
      buffer: pngBuffer,
      fileName: "product_shot.png",
      mimeType: "image/png",
      altText: "Product showcase",
      tags: ["marketing"],
    });

    await MediaService.uploadMedia({
      buffer: pngBuffer,
      fileName: "banner_hero.png",
      mimeType: "image/png",
      altText: "Header banner",
      tags: ["web"],
    });

    const all = MediaService.listMedia();
    expect(all).toHaveLength(2);

    const searchByName = MediaService.listMedia({ search: "banner" });
    expect(searchByName).toHaveLength(1);
    expect(searchByName[0].file_name).toBe("banner_hero.png");

    const filterByTag = MediaService.listMedia({ tag: "marketing" });
    expect(filterByTag).toHaveLength(1);
    expect(filterByTag[0].file_name).toBe("product_shot.png");
  });

  it("tracks media usage across post variants and blocks unsafe deletion", async () => {
    const pngBuffer = getValidPngBuffer();
    const media = await MediaService.uploadMedia({
      buffer: pngBuffer,
      fileName: "shared_asset.png",
      mimeType: "image/png",
    });

    const usageInitial = MediaService.getMediaUsage(media.id);
    expect(usageInitial.usageCount).toBe(0);

    const post = PostService.createPost({
      title: "Post With Attached Image",
      masterContent: "Check out this visual!",
      platformVariants: [
        { platform: "x", mediaIds: [media.id] },
        { platform: "linkedin", mediaIds: [media.id] },
      ],
    });

    const usageAfter = MediaService.getMediaUsage(media.id);
    expect(usageAfter.usageCount).toBe(2);
    expect(usageAfter.referencingPosts[0].id).toBe(post.id);

    await expect(MediaService.deleteMedia(media.id, false)).rejects.toThrow(
      "Cannot delete media asset: it is currently referenced"
    );

    const deleteResult = await MediaService.deleteMedia(media.id, true);
    expect(deleteResult.success).toBe(true);
    expect(MediaService.getMediaById(media.id)).toBeNull();
    expect(fs.existsSync(media.file_path)).toBe(false);
  });
});
