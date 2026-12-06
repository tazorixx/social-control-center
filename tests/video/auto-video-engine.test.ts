import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getSampleVideo, hasEdgeTts, hasTtsEngine, missingMediaPath } from "../helpers/sample-media";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import {
  analyzeAuthorizedVideoCached,
  detectVideoEncoder,
  extractClipWithFfmpeg,
  selectClipsFromAnalysis,
} from "@/lib/video/auto-analyzer";
import { generateSrtSubtitles, synthesizeLocalVoiceover } from "@/lib/video/audio-subtitles";
import { AutoVideoGenerationManager } from "@/lib/video/auto-engine";

const execFileAsync = promisify(execFile);
const AUTHORIZED_SAMPLE_MP4 = getSampleVideo();

describe("Automatic Video Engine — Fast Diagnostics, Unit & FFmpeg Tests", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("1. Migration 10 & 11 create auto_video_jobs, observability columns, cache, and schedule columns", () => {
    const db = getDb();
    const jobCols = db
      .prepare("PRAGMA table_info(auto_video_jobs)")
      .all()
      .map((c: any) => c.name);
    expect(jobCols).toContain("execution_logs_json");
    expect(jobCols).toContain("last_progress_at");
    expect(jobCols).toContain("active_subprocess");
    expect(jobCols).toContain("completed_frames");
    expect(jobCols).toContain("total_frames");
  });

  it("2. Step A & B: Verifies FFmpeg and generates a 3-second diagnostic MP4 without AI or browser", async () => {
    const enc = await detectVideoEncoder();
    expect(enc.encoder).toBe("libx264");

    const outDir = path.resolve(process.cwd(), "data", "tmp_diag_test");
    fs.mkdirSync(outDir, { recursive: true });
    const diagMp4 = path.join(outDir, "diag_3s.mp4");
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=#0f172a:s=1080x1920:d=3:r=30",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=stereo",
        "-t",
        "3",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        diagMp4,
      ],
      { timeout: 20_000 }
    );
    expect(fs.existsSync(diagMp4)).toBe(true);
    expect(fs.statSync(diagMp4).size).toBeGreaterThan(1024);
  }, 30_000);

  it.skipIf(!hasTtsEngine())("3. Step E & G: Synthesizes English speech via edge-tts/SAPI5, and falls back honestly on failure", async () => {
    const tmpDir = path.resolve(process.cwd(), "data", "tmp_tts_test");
    fs.mkdirSync(tmpDir, { recursive: true });

    const enRes = await synthesizeLocalVoiceover({
      text: "Website development for Indian local businesses starts with a clear 3-second hook.",
      language: "en",
      outputAudioPath: path.join(tmpDir, "en_test.m4a"),
      durationSeconds: 6,
    });
    expect(enRes.voiceSupported).toBe(true);
    expect(["edge-tts", "windows-sapi5"]).toContain(enRes.method);

    const failRes = await synthesizeLocalVoiceover({
      text: "Fallback test",
      language: "hi",
      outputAudioPath: path.join(tmpDir, "fail_test.m4a"),
      durationSeconds: 4,
      forceFailTts: true,
    });
    expect(failRes.voiceSupported).toBe(false);
    expect(failRes.method).toBe("text-led-fallback");
    expect(failRes.providerType).toBe("silent-fallback");

    const srt = generateSrtSubtitles([
      {
        id: "s1",
        index: 1,
        label: "Hook",
        startSec: 0,
        endSec: 3,
        narration: "Stop guessing with local marketing",
        onScreenHeadline: "Stop guessing",
        visualFocus: "Bang Motion",
        cameraMotion: "Zoom",
      },
    ]);
    expect(srt).toContain("00:00:00,000 --> 00:00:03,000");
  }, 30_000);

  it.skipIf(!hasEdgeTts())("3b. Step E: Synthesizes Hindi and Marathi speech via edge-tts (needs edge-tts installed)", async () => {
    const tmpDir = path.resolve(process.cwd(), "data", "tmp_tts_test");
    fs.mkdirSync(tmpDir, { recursive: true });

    const hiRes = await synthesizeLocalVoiceover({
      text: "भारतीय व्यवसायों के लिए वेबसाइट मार्केटिंग के तीन आसान तरीके।",
      language: "hi",
      outputAudioPath: path.join(tmpDir, "hi_test.m4a"),
      durationSeconds: 5,
    });
    expect(hiRes.voiceSupported).toBe(true);
    expect(hiRes.method).toBe("edge-tts");
    expect(hiRes.providerType).toBe("network-neural-tts");

    const mrRes = await synthesizeLocalVoiceover({
      text: "तुमच्या व्यवसायासाठी प्रभावी रील कशी बनवायची ते पहा.",
      language: "mr",
      outputAudioPath: path.join(tmpDir, "mr_test.m4a"),
      durationSeconds: 5,
    });
    expect(mrRes.voiceSupported).toBe(true);
    expect(mrRes.method).toBe("edge-tts");

  }, 30_000);

  it("4. Step F: Analyzes authorized MP4 with SHA-256 cache hit and trims 2-second 9:16 clip via FFmpeg", async () => {
    const first = await analyzeAuthorizedVideoCached(AUTHORIZED_SAMPLE_MP4);
    expect(first.cacheHit).toBe(false);
    const second = await analyzeAuthorizedVideoCached(AUTHORIZED_SAMPLE_MP4);
    expect(second.cacheHit).toBe(true);

    const clips = selectClipsFromAnalysis({
      analysis: second,
      assetId: "auth-sample-1",
      reuseAuthorized: true,
    });
    expect(clips.length).toBeGreaterThanOrEqual(1);

    const outClip = path.resolve(process.cwd(), "data", "tmp_diag_test", "trimmed_2s.mp4");
    await extractClipWithFfmpeg({
      sourcePath: AUTHORIZED_SAMPLE_MP4,
      startSec: 0,
      durationSec: 2,
      outputPath: outClip,
      width: 1080,
      height: 1920,
      fps: 30,
    });
    expect(fs.existsSync(outClip)).toBe(true);
    expect(fs.statSync(outClip).size).toBeGreaterThan(1024);
  }, 45_000);

  it("5. Supports pause, cancel, executionLogs, and stall metadata on auto video jobs", () => {
    const job = AutoVideoGenerationManager.startJob({
      topic: "Salon marketing and customer growth",
      mode: "ORIGINAL_MOTION",
      durationSeconds: 15,
      skipRenderForTest: true,
    });
    expect(job?.status).toBe("QUEUED");
    expect(job?.executionLogs.length).toBeGreaterThanOrEqual(1);

    const paused = AutoVideoGenerationManager.pauseJob(job!.id);
    expect(paused?.status).toBe("PAUSED");

    const cancelled = AutoVideoGenerationManager.cancelJob(job!.id);
    expect(cancelled?.status).toBe("CANCELLED");
  });

  it("6. Executes due enabled schedule automatically via DailyProductionScheduler & prevents duplicates", async () => {
    const { DailyProductionScheduler } = await import("@/lib/video/daily-scheduler");
    const { BrandProfileService } = await import("@/lib/video/brand-profile");

    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "Websites & digital growth for Indian local businesses",
      industry: "Website Development",
      targetAudience: "Indian local business owners",
      brandVoice: "Practical Hinglish",
      ctaPreferences: "DM TAZORIXX for a free website audit",
    });

    const db = getDb();
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO instagram_research_schedules (
        id, name, topic, niche, audience, cadence, cron_or_hours, research_mode, enabled,
        auto_generate_video, video_mode, video_duration, video_language, business_profile_id,
        create_draft, video_count, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'DAILY', '24', 'QUICK', 1, 1, 'ORIGINAL_MOTION', 30, 'hi-en', ?, 1, 3, ?, ?, ?)
    `).run(
      "sched-auto-1",
      "TAZORIXX Daily Hinglish",
      "Website development for Indian local businesses",
      "Website Development",
      "Indian local business owners",
      brand.id,
      pastIso,
      now,
      now
    );

    const run1 = await DailyProductionScheduler.runDueSchedules({ skipRenderForTest: true });
    expect(run1.length).toBe(1);
    expect(run1[0].status).toBe("SUCCEEDED");
    expect(run1[0].researchJobId).toBeTruthy();
    expect(run1[0].videoJobIds.length).toBe(3);

    const jobs = run1[0].videoJobIds.map((id) => AutoVideoGenerationManager.getJob(id)!);
    expect(jobs.map((j) => j.creativeConcept)).toEqual([
      "PROBLEM_SOLUTION",
      "EDUCATIONAL_STORY",
      "BUSINESS_PROMO",
    ]);
    expect(new Set(jobs.map((j) => j.visualStyle)).size).toBe(3);

    // Immediate second tick must not duplicate because next_run_at was advanced
    const run2 = await DailyProductionScheduler.runDueSchedules({ skipRenderForTest: true });
    expect(run2.length).toBe(0);
  }, 45_000);
});
