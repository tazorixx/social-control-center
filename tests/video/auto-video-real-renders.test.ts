import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getSampleVideo, hasTtsEngine, missingMediaPath } from "../helpers/sample-media";
import { initDatabase, closeDatabase } from "@/lib/db";
import { AutoVideoGenerationManager } from "@/lib/video/auto-engine";

const execFileAsync = promisify(execFile);
const AUTHORIZED_SAMPLE_MP4 = getSampleVideo();

async function probeMp4WithFfmpeg(mp4Path: string) {
  let stderr = "";
  try {
    await execFileAsync("ffmpeg", ["-i", mp4Path]);
  } catch (err: any) {
    stderr = String(err?.stderr || "");
  }
  const hasH264 = /Video:\s*h264/i.test(stderr);
  const has1080x1920 = /\b1080x1920\b/.test(stderr);
  const hasAac = /Audio:\s*aac/i.test(stderr);
  const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const durationSec = durMatch
    ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
    : 0;
  return { hasH264, has1080x1920, hasAac, durationSec };
}

describe("Automatic Video Engine — Sequential Real MP4 Renders (CDP Pipe Renderer)", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("1. Step D: Renders 8-second Bang Motion diagnostic MP4 via fast CDP pipe", async () => {
    const job8 = AutoVideoGenerationManager.startJob({
      topic: "Diagnostic 8s Bang Motion Test",
      mode: "ORIGINAL_MOTION",
      durationSeconds: 8,
      language: "en",
      skipRenderForTest: true,
    });
    await AutoVideoGenerationManager.executeJob(job8!.id);
    const done = AutoVideoGenerationManager.getJob(job8!.id)!;
    expect(done.errorMessage).toBeNull();
    expect(done.status).toBe("COMPLETED");
    expect(done.executionLogs.length).toBeGreaterThanOrEqual(2);
    const probe = await probeMp4WithFfmpeg(done.outputMp4Path!);
    expect(probe.hasH264 && probe.has1080x1920 && probe.hasAac).toBe(true);
    console.log("REAL_MP4_8S", JSON.stringify({ mp4: done.outputMp4Path, renderMs: done.renderDurationMs, probe, logs: done.executionLogs }));
  }, 120_000);

  it("2. Step H: Renders REAL 15s Original Motion MP4 (Website development for Indian local businesses)", async () => {
    const job15 = AutoVideoGenerationManager.startJob({
      topic: "Website development for Indian local businesses",
      mode: "ORIGINAL_MOTION",
      durationSeconds: 15,
      language: "en",
      skipRenderForTest: true,
    });
    await AutoVideoGenerationManager.executeJob(job15!.id);
    const done15 = AutoVideoGenerationManager.getJob(job15!.id)!;
    expect(done15.errorMessage).toBeNull();
    expect(done15.status).toBe("COMPLETED");
    const probe15 = await probeMp4WithFfmpeg(done15.outputMp4Path!);
    expect(probe15.hasH264 && probe15.has1080x1920 && probe15.hasAac).toBe(true);
    console.log("REAL_MP4_15S", JSON.stringify({ mp4: done15.outputMp4Path, mediaId: done15.outputMediaAssetId, renderMs: done15.renderDurationMs, probe: probe15, storyboard: done15.storyboard }));
  }, 180_000);

  it("3. Renders REAL 30s Hybrid Reel MP4 (Salon marketing and customer growth)", async () => {
    AutoVideoGenerationManager.registerAuthorizedMedia({
      filePath: AUTHORIZED_SAMPLE_MP4,
      sourceType: "USER_UPLOAD",
      reuseAuthorized: true,
      licenseNote: "Lab benchmark authorized sample MP4",
    });

    const job30 = AutoVideoGenerationManager.startJob({
      topic: "Salon marketing and customer growth",
      mode: "HYBRID_REEL",
      durationSeconds: 30,
      language: "en",
      authorizedVideoPaths: [AUTHORIZED_SAMPLE_MP4, missingMediaPath()],
      skipRenderForTest: true,
    });
    await AutoVideoGenerationManager.executeJob(job30!.id, {
      authorizedVideoPaths: [AUTHORIZED_SAMPLE_MP4, missingMediaPath()],
    });
    const done30 = AutoVideoGenerationManager.getJob(job30!.id)!;
    expect(done30.errorMessage).toBeNull();
    expect(done30.status).toBe("COMPLETED");
    const probe30 = await probeMp4WithFfmpeg(done30.outputMp4Path!);
    expect(probe30.hasH264 && probe30.has1080x1920 && probe30.hasAac).toBe(true);
    console.log("REAL_MP4_30S", JSON.stringify({ mp4: done30.outputMp4Path, mediaId: done30.outputMediaAssetId, renderMs: done30.renderDurationMs, probe: probe30 }));
  }, 240_000);

  it("4. Renders REAL 60s Educational Reel MP4 (Real estate marketing India) & creates Content Studio draft", async () => {
    const job60 = AutoVideoGenerationManager.startJob({
      topic: "Real estate marketing India",
      mode: "EDUCATIONAL",
      durationSeconds: 60,
      language: "en",
      skipRenderForTest: true,
    });
    await AutoVideoGenerationManager.executeJob(job60!.id);
    const done60 = AutoVideoGenerationManager.getJob(job60!.id)!;
    expect(done60.errorMessage).toBeNull();
    expect(done60.status).toBe("COMPLETED");
    const probe60 = await probeMp4WithFfmpeg(done60.outputMp4Path!);
    expect(probe60.hasH264 && probe60.has1080x1920 && probe60.hasAac).toBe(true);

    const draft = AutoVideoGenerationManager.createDraftFromAutoJob(done60.id);
    expect(draft.status).toBe("DRAFT");
    console.log("REAL_MP4_60S", JSON.stringify({ mp4: done60.outputMp4Path, mediaId: done60.outputMediaAssetId, renderMs: done60.renderDurationMs, probe: probe60, draftId: draft.id }));
  }, 360_000);

  it("5. Acceptance Test: TAZORIXX · Website development for Indian local businesses · 30s Hinglish (Live Research -> MP4)", async () => {
    const { BrandProfileService } = await import("@/lib/video/brand-profile");
    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "High-converting mobile websites & WhatsApp lead systems for Indian local businesses",
      industry: "Website Development",
      targetAudience: "Indian local business owners",
      brandVoice: "Clear, practical Hinglish",
      primaryColor: "#0f172a",
      secondaryColor: "#38bdf8",
      accentColor: "#f59e0b",
      ctaPreferences: "DM TAZORIXX for a free website audit",
    });

    const out = await AutoVideoGenerationManager.researchAndGenerate({
      businessProfileId: brand.id,
      topic: "Website development for Indian local businesses",
      mode: "ORIGINAL_MOTION",
      creativeConcept: "PROBLEM_SOLUTION",
      durationSeconds: 30,
      language: "hi-en",
      variationCount: 1,
      waitForRender: true,
    });

    const done = out.jobs[0]!;
    expect(done).toBeTruthy();
    expect(done.errorMessage).toBeNull();
    expect(done.status).toBe("COMPLETED");
    expect(done.researchJobId).toBe(out.researchJob?.id);
    expect(done.outputMp4Path && fs.existsSync(done.outputMp4Path)).toBe(true);
    const probe = await probeMp4WithFfmpeg(done.outputMp4Path!);
    expect(probe.hasH264 && probe.has1080x1920 && probe.hasAac).toBe(true);

    console.log(
      "ACCEPTANCE_TAZORIXX",
      JSON.stringify({
        instagramStatus: out.instagramStatus,
        researchJobId: done.researchJobId,
        videoJobId: done.id,
        instagramRefCount: done.instagramRefCount,
        externalRefCount: done.externalRefCount,
        selectedHook: done.selectedHook,
        scriptText: done.scriptText,
        selectedReferences: done.selectedReferences,
        assetManifest: done.assetManifest,
        mp4: done.outputMp4Path,
        mediaId: done.outputMediaAssetId,
        renderMs: done.renderDurationMs,
        probe,
      })
    );
  }, 240_000);
});
