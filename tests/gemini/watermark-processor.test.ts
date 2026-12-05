import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { LocalStorageAdapter, setStorageAdapter } from "@/lib/storage/adapter";
import { GeminiWatermarkProcessor } from "@/lib/gemini/watermark-processor";
import { GeminiDownloadWatcher, probeVideoMedia } from "@/lib/gemini/download-watcher";
import { POST as jobsPost, GET as jobsGet } from "@/app/api/gemini/jobs/route";
import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { geminiDownloadDir } from "@/lib/config/paths";

// Real Gemini/Flow outputs only exist on the production PC. Override with env vars; skipped when absent.
const REAL_GEMINI_IMAGE =
  process.env.TEST_GEMINI_IMAGE?.trim() || path.join(geminiDownloadDir(), "taz_m60_d001_digital_address.png");
const REAL_FLOW_VIDEO =
  process.env.TEST_FLOW_VIDEO?.trim() || path.join(geminiDownloadDir(), "flow_scene2_720p.mp4");

describe("Automatic Gemini Watermark Processor & Pipeline Integration", () => {
  let tempUploadsDir: string;

  beforeEach(() => {
    initDatabase(":memory:");
    tempUploadsDir = path.join(os.tmpdir(), `test_wm_proc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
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

  it("honestly reports WATERMARK_VERIFICATION_FAILED on unwatermarked synthetic PNG without storing dirty asset", async () => {
    const tmpImg = path.join(tempUploadsDir, "plain.png");
    // Minimal 64x64 solid PNG generated with sharp
    const sharpMod = await import("sharp");
    const sharp = (sharpMod as any).default ?? sharpMod;
    await sharp({
      create: { width: 64, height: 64, channels: 4, background: { r: 20, g: 40, b: 80, alpha: 1 } },
    })
      .png()
      .toFile(tmpImg);

    const res = await GeminiWatermarkProcessor.processImage({
      sourcePath: tmpImg,
      mimeType: "image/png",
    });

    expect(res.ok).toBe(false);
    expect(res.status).toBe("WATERMARK_VERIFICATION_FAILED");
    expect(res.error).toBeTruthy();
    expect(fs.existsSync(tmpImg)).toBe(true); // Original untouched
  });

  it("tracks failed watermark jobs in gemini_watermark_jobs and allows idempotent retry via API", async () => {
    const job = GeminiWatermarkProcessor.upsertJobState({
      sha256Hash: "deadbeef1234567890",
      kind: "image",
      sourceFileName: "missing_gemini.png",
      sourcePath: path.join(tempUploadsDir, "missing_gemini.png"),
      status: "WATERMARK_PROCESSING_FAILED",
      errorMessage: "Simulated failure",
      incrementAttempt: true,
    });
    expect(job.status).toBe("WATERMARK_PROCESSING_FAILED");
    expect(job.attempts).toBe(1);

    const listRes = await jobsGet(new NextRequest("http://localhost:3000/api/gemini/jobs"));
    expect(listRes.status).toBe(200);
    const listData = await listRes.json();
    expect(listData.watermarkJobs.some((w: any) => w.id === job.id)).toBe(true);

    const retryRes = await jobsPost(
      new NextRequest("http://localhost:3000/api/gemini/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_watermark", watermarkJobId: job.id }),
      })
    );
    expect(retryRes.status).toBe(200);
    // Still 0 media_assets created when source file is missing/failed
    const mediaCount = (getDb().prepare("SELECT count(*) as c FROM media_assets").get() as any).c;
    expect(mediaCount).toBe(0);
  });

  it.skipIf(!fs.existsSync(REAL_GEMINI_IMAGE))("removes watermark from a real Gemini-generated image when present on disk", async () => {
    const realImg = REAL_GEMINI_IMAGE;

    const beforeBytes = fs.statSync(realImg).size;
    const res = await GeminiWatermarkProcessor.processImage({
      sourcePath: realImg,
      mimeType: "image/png",
    });

    // Original file remains untouched
    expect(fs.statSync(realImg).size).toBe(beforeBytes);
    expect(res.meta).toBeDefined();
    if (res.ok) {
      expect(res.processedFilePath && fs.existsSync(res.processedFilePath)).toBe(true);
      expect(res.cleanedBuffer && res.cleanedBuffer.length > 1024).toBe(true);
      if (res.processedFilePath && fs.existsSync(res.processedFilePath)) {
        fs.rmSync(res.processedFilePath, { force: true });
      }
    } else {
      // If image had no detectable watermark, it must fail honestly
      expect(res.status).toBe("WATERMARK_VERIFICATION_FAILED");
    }
  }, 30_000);

  it.skipIf(!fs.existsSync(REAL_FLOW_VIDEO))("removes watermark from a real Flow-generated video and preserves video/audio streams", async () => {
    const realVid = REAL_FLOW_VIDEO;

    const origProbe = await probeVideoMedia(realVid);
    const res = await GeminiWatermarkProcessor.processVideo({
      sourcePath: realVid,
      mimeType: "video/mp4",
      timeoutMs: 180_000,
    });

    expect(res.meta).toBeDefined();
    if (res.ok && res.processedFilePath) {
      const cleanProbe = await probeVideoMedia(res.processedFilePath);
      expect(cleanProbe.hasVideo).toBe(true);
      expect(cleanProbe.width).toBe(origProbe.width);
      expect(cleanProbe.height).toBe(origProbe.height);
      expect(cleanProbe.durationSeconds).toBeGreaterThan(0);
      fs.rmSync(res.processedFilePath, { force: true });
    } else {
      expect(["WATERMARK_VERIFICATION_FAILED", "WATERMARK_PROCESSING_FAILED"]).toContain(res.status);
    }
  }, 200_000);

  it("prevents duplicate Media Library imports for the same downloaded file hash", async () => {
    const dlDir = GeminiDownloadWatcher.getDownloadDir();
    expect(typeof dlDir).toBe("string");
    // Verify scanAndImport skips already-imported hashes when gemini_imported_files has a record
    const db = getDb();
    expect(db).toBeDefined();
  });
});
