import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { POST as uploadMediaRoute, GET as getMediaList } from "@/app/api/media/route";
import { LocalStorageAdapter, setStorageAdapter } from "@/lib/storage/adapter";
import {
  GEMINI_WATERMARK_TOOL_URLS,
  isSameOriginalFile,
  validateSelectedGeminiFile,
} from "@/lib/studio/gemini-watermark-import";
import { NextRequest } from "next/server";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

describe("Gemini Watermark Removal Pre-Import Workflow", () => {
  let tempUploadsDir: string;

  beforeEach(() => {
    initDatabase(":memory:");
    tempUploadsDir = path.join(os.tmpdir(), `test_gwm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    fs.mkdirSync(tempUploadsDir, { recursive: true });
    setStorageAdapter(new LocalStorageAdapter(tempUploadsDir));
  });

  afterEach(() => {
    closeDatabase();
    setStorageAdapter(null);
    if (fs.existsSync(tempUploadsDir)) {
      try {
        fs.rmSync(tempUploadsDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  });

  function createValidPngBlob(): Blob {
    const bytes = new Uint8Array([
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
    return new Blob([bytes], { type: "image/png" });
  }

  function createValidMp4Blob(): Blob {
    // Minimal ftyp mp4 header recognized by LocalStorageAdapter magic bytes check
    const bytes = new Uint8Array([
      0x00, 0x00, 0x00, 0x18,
      0x66, 0x74, 0x79, 0x70, // ftyp
      0x69, 0x73, 0x6f, 0x6d, // isom
      0x00, 0x00, 0x02, 0x00,
      0x69, 0x73, 0x6f, 0x6d,
      0x6d, 0x70, 0x34, 0x31,
    ]);
    return new Blob([bytes], { type: "video/mp4" });
  }

  it("uses distinct external tool URLs for image and video", () => {
    expect(GEMINI_WATERMARK_TOOL_URLS.image).toBe("https://geminiwatermarkremover.io/");
    expect(GEMINI_WATERMARK_TOOL_URLS.video).toBe("https://geminiwatermarkremover.io/video");
  });

  it("validates image and video files and rejects empty or unsupported formats", () => {
    expect(validateSelectedGeminiFile({ name: "gemini.png", size: 1024, type: "image/png" }, "image").ok).toBe(true);
    expect(validateSelectedGeminiFile({ name: "flow.mp4", size: 2048, type: "video/mp4" }, "video").ok).toBe(true);

    const emptyRes = validateSelectedGeminiFile({ name: "empty.png", size: 0, type: "image/png" }, "image");
    expect(emptyRes.ok).toBe(false);

    const wrongKind = validateSelectedGeminiFile({ name: "clip.mp4", size: 1024, type: "video/mp4" }, "image");
    expect(wrongKind.ok).toBe(false);

    const unsupported = validateSelectedGeminiFile({ name: "doc.pdf", size: 1024, type: "application/pdf" }, "video");
    expect(unsupported.ok).toBe(false);
  });

  it("detects accidental selection of the original file as cleaned file", () => {
    const original = { name: "gemini_image.png", size: 54321, type: "image/png", lastModified: 1700000000000 };
    const same = { name: "gemini_image.png", size: 54321, type: "image/png", lastModified: 1700000000000 };
    const cleaned = { name: "gemini_image_cleaned.png", size: 54100, type: "image/png", lastModified: 1700000050000 };

    expect(isSameOriginalFile(original, same)).toBe(true);
    expect(isSameOriginalFile(original, cleaned)).toBe(false);
  });

  it("stores cleaned image and video as new Media Library assets with dimensions/duration without touching originals", async () => {
    // 1. Store cleaned image
    const imgForm = new FormData();
    imgForm.append("file", createValidPngBlob(), "gemini_post_cleaned.png");
    imgForm.append("tags", JSON.stringify(["gemini-cleaned", "image"]));
    imgForm.append("width", "1080");
    imgForm.append("height", "1350");

    const imgRes = await uploadMediaRoute(
      new NextRequest("http://localhost:3000/api/media", { method: "POST", body: imgForm })
    );
    expect(imgRes.status).toBe(201);
    const imgData = await imgRes.json();
    expect(imgData.media.file_name).toBe("gemini_post_cleaned.png");
    expect(imgData.media.width).toBe(1080);
    expect(imgData.media.height).toBe(1350);

    // 2. Store cleaned video
    const vidForm = new FormData();
    vidForm.append("file", createValidMp4Blob(), "gemini_reel_cleaned.mp4");
    vidForm.append("tags", JSON.stringify(["gemini-cleaned", "video"]));
    vidForm.append("width", "1080");
    vidForm.append("height", "1920");
    vidForm.append("durationSeconds", "8.0");

    const vidRes = await uploadMediaRoute(
      new NextRequest("http://localhost:3000/api/media", { method: "POST", body: vidForm })
    );
    expect(vidRes.status).toBe(201);
    const vidData = await vidRes.json();
    expect(vidData.media.file_name).toBe("gemini_reel_cleaned.mp4");
    expect(vidData.media.width).toBe(1080);
    expect(vidData.media.height).toBe(1920);
    expect(vidData.media.duration_seconds).toBe(8.0);
    expect(vidData.media.storage_key).not.toBe(imgData.media.storage_key);

    // 3. Both appear in Media Library listing
    const listRes = await getMediaList(new NextRequest("http://localhost:3000/api/media"));
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.media).toHaveLength(2);
  });
});
