import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { MediaService, MediaAssetRecord } from "@/lib/services/media";
import { generateSafeAssSubtitles, synthesizeLocalVoiceover } from "@/lib/video/audio-subtitles";
import { VideoLanguage } from "@/lib/video/types";

const execFileAsync = promisify(execFile);

export class GeminiVideoAssembler {
  static async assemble30sReel(params: {
    jobId: string;
    clipPaths: string[];
    title?: string;
    storyboard?: Array<{ startSec: number; endSec: number; narration: string }>;
    language?: VideoLanguage;
    highlightKeyword?: string;
  }): Promise<{ asset: MediaAssetRecord; outputPath: string; durationSeconds: number }> {
    const validClips = params.clipPaths.filter((p) => p && fs.existsSync(p));
    if (validClips.length === 0) {
      throw new Error("No valid downloaded scene clips found to assemble.");
    }

    const workDir = path.resolve(process.cwd(), "data", "tmp_gemini_assembly", randomUUID());
    fs.mkdirSync(workDir, { recursive: true });

    const hasStoryboard = Boolean(params.storyboard && params.storyboard.length > 0);
    const normalizedPaths: string[] = [];
    for (let i = 0; i < validClips.length; i++) {
      const normPath = path.join(workDir, `norm_${i}.mp4`);
      const audioArgs = hasStoryboard
        ? ["-an"]
        : ["-c:a", "aac", "-ar", "44100", "-ac", "2"];
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          validClips[i],
          "-vf",
          "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          ...audioArgs,
          normPath,
        ],
        { timeout: 60_000 }
      );
      normalizedPaths.push(normPath);
    }

    const concatList = path.join(workDir, "concat.txt");
    fs.writeFileSync(
      concatList,
      normalizedPaths.map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"),
      "utf8"
    );

    const finalPath = path.join(workDir, "final_30s.mp4");
    if (hasStoryboard && params.storyboard) {
      const concatVideoPath = path.join(workDir, "concat_video.mp4");
      await execFileAsync(
        "ffmpeg",
        ["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-c:v", "copy", "-an", concatVideoPath],
        { timeout: 60_000 }
      );

      const assContent = generateSafeAssSubtitles({
        storyboard: params.storyboard,
        width: 1080,
        height: 1920,
        highlightKeyword: params.highlightKeyword,
      });
      fs.writeFileSync(path.join(workDir, "subtitles.ass"), assContent, "utf8");

      const fullNarration = params.storyboard
        .map((s) => s.narration.trim())
        .filter(Boolean)
        .join(" ");
      const voiceoverPath = path.join(workDir, "voiceover.m4a");
      await synthesizeLocalVoiceover({
        text: fullNarration,
        language: params.language || "hi-en",
        outputAudioPath: voiceoverPath,
        durationSeconds: 30,
      });

      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-stream_loop",
          "-1",
          "-i",
          "concat_video.mp4",
          "-i",
          "voiceover.m4a",
          "-vf",
          "ass=subtitles.ass",
          "-map",
          "0:v",
          "-map",
          "1:a",
          "-t",
          "30",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "44100",
          "-ac",
          "2",
          "final_30s.mp4",
        ],
        { cwd: workDir, timeout: 120_000 }
      );
    } else {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          concatList,
          "-t",
          "30",
          "-c:v",
          "libx264",
          "-c:a",
          "aac",
          finalPath,
        ],
        { timeout: 60_000 }
      );
    }

    const buf = fs.readFileSync(finalPath);
    const asset = await MediaService.uploadMedia({
      buffer: buf,
      fileName: `${(params.title || "gemini-30s-reel").toLowerCase().replace(/[^a-z0-9]/g, "-")}.mp4`,
      mimeType: "video/mp4",
      altText: params.title || "Assembled 30s Gemini Reel",
      tags: ["gemini-assembled", "reel", "1080x1920", "30s"],
      width: 1080,
      height: 1920,
      durationSeconds: 30,
    });

    getDb()
      .prepare("UPDATE gemini_generation_jobs SET final_assembled_media_id = ?, status = 'COMPLETED', updated_at = ? WHERE id = ?")
      .run(asset.id, new Date().toISOString(), params.jobId);

    return { asset, outputPath: asset.file_path, durationSeconds: 30 };
  }

  /**
   * Assembles a 4-part AI Reel (4 x 8s = 32s, or exact 30s trimming the final 2s hold)
   * while normalizing audio levels and preserving native synchronized presenter speech.
   */
  static async assembleFourPartReel(params: {
    packageId: string;
    sceneClipPaths: string[];
    title?: string;
    exactThirtySeconds?: boolean;
    part4DialogueEndSec?: number;
    storyboard?: Array<{ startSec: number; endSec: number; narration: string }>;
    language?: VideoLanguage;
    highlightKeyword?: string;
    burnSubtitles?: boolean;
    allowFlexibleSceneDuration?: boolean;
  }): Promise<{ asset: MediaAssetRecord; outputPath: string; durationSeconds: number }> {
    const validClips = params.sceneClipPaths.filter((p) => p && fs.existsSync(p));
    if (validClips.length !== 4) {
      throw new Error(`Four-part Reel assembly requires all 4 valid scene clips (found ${validClips.length}/4).`);
    }
    if (params.exactThirtySeconds && params.part4DialogueEndSec !== undefined && params.part4DialogueEndSec > 6.0) {
      throw new Error(
        `Cannot trim final 2 seconds for exact 30s output: Part 4 spoken dialogue ends at ${params.part4DialogueEndSec}s (> 6.0s).`
      );
    }

    const workDir = path.resolve(process.cwd(), "data", "tmp_gemini_assembly", randomUUID());
    fs.mkdirSync(workDir, { recursive: true });

    const { probeVideoMedia, isValidEightSecondSceneDuration } = await import("@/lib/gemini/download-watcher");
    const normalizedPaths: string[] = [];
    let totalMeasuredDuration = 0;

    for (let i = 0; i < validClips.length; i++) {
      const probe = await probeVideoMedia(validClips[i]);
      const durationValid = params.allowFlexibleSceneDuration
        ? probe.durationSeconds >= 2
        : isValidEightSecondSceneDuration(probe.durationSeconds);
      if (!probe.hasVideo || !durationValid) {
        throw new Error(
          `Scene ${i + 1} duration is ${probe.durationSeconds}s. Four-part Reel requires valid scene clips.`
        );
      }
      totalMeasuredDuration += probe.durationSeconds;
      const normPath = path.join(workDir, `part_${i + 1}.mp4`);

      if (probe.hasAudio) {
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-i",
            validClips[i],
            "-vf",
            "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
            "-af",
            "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-ar",
            "44100",
            "-ac",
            "2",
            normPath,
          ],
          { timeout: 60_000 }
        );
      } else {
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-i",
            validClips[i],
            "-f",
            "lavfi",
            "-i",
            "anullsrc=channel_layout=stereo:sample_rate=44100",
            "-vf",
            "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30",
            "-shortest",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-ar",
            "44100",
            "-ac",
            "2",
            normPath,
          ],
          { timeout: 60_000 }
        );
      }
      normalizedPaths.push(normPath);
    }

    const concatList = path.join(workDir, "concat.txt");
    fs.writeFileSync(
      concatList,
      normalizedPaths.map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"),
      "utf8"
    );

    const targetDuration = params.exactThirtySeconds ? 30 : Math.min(32, Math.max(8, totalMeasuredDuration));
    const finalName = "final_four_part_reel.mp4";
    const finalPath = path.join(workDir, finalName);

    if (params.burnSubtitles && params.storyboard && params.storyboard.length > 0) {
      const assContent = generateSafeAssSubtitles({
        storyboard: params.storyboard,
        width: 1080,
        height: 1920,
        highlightKeyword: params.highlightKeyword,
      });
      fs.writeFileSync(path.join(workDir, "subtitles.ass"), assContent, "utf8");
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          "concat.txt",
          "-vf",
          "ass=subtitles.ass",
          "-t",
          String(targetDuration),
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "44100",
          "-ac",
          "2",
          finalName,
        ],
        { cwd: workDir, timeout: 120_000 }
      );
    } else {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          "concat.txt",
          "-t",
          String(targetDuration),
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-ar",
          "44100",
          "-ac",
          "2",
          finalName,
        ],
        { cwd: workDir, timeout: 120_000 }
      );
    }

    const buf = fs.readFileSync(finalPath);
    const asset = await MediaService.uploadMedia({
      buffer: buf,
      fileName: `${(params.title || "four-part-ai-reel").toLowerCase().replace(/[^a-z0-9]/g, "-")}.mp4`,
      mimeType: "video/mp4",
      altText: params.title || "Four-Part AI Reel",
      tags: ["gemini-assembled", "four-part-reel", "1080x1920", `${targetDuration}s`],
      width: 1080,
      height: 1920,
      durationSeconds: targetDuration,
    });

    const db = getDb();
    const now = new Date().toISOString();
    const pkgRow = db
      .prepare("SELECT daily_content_item_ids_json FROM creative_production_packages WHERE id = ?")
      .get(params.packageId) as { daily_content_item_ids_json?: string } | undefined;

    if (pkgRow) {
      db.prepare("UPDATE creative_production_packages SET status = 'COMPLETED', updated_at = ? WHERE id = ?").run(
        now,
        params.packageId
      );
      const dciIds: string[] = JSON.parse(pkgRow.daily_content_item_ids_json || "[]");
      for (const dciId of dciIds) {
        const dci = db.prepare("SELECT format FROM daily_content_items WHERE id = ?").get(dciId) as any;
        if (dci?.format === "REEL") {
          db.prepare(
            "UPDATE daily_content_items SET media_ids_json = ?, generation_status = 'COMPLETED', publishing_status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?"
          ).run(JSON.stringify([asset.id]), now, dciId);
        }
      }
    }

    return { asset, outputPath: asset.file_path, durationSeconds: targetDuration };
  }
}
