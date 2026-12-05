import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { MediaService, MediaAssetRecord } from "@/lib/services/media";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";
import { GeminiWatermarkProcessor } from "@/lib/gemini/watermark-processor";

const execFileAsync = promisify(execFile);

export interface ImageProbeInfo {
  width: number;
  height: number;
  valid: boolean;
}

export async function createLightweightImagePreview(
  sourcePath: string,
  storageKey: string
): Promise<string | null> {
  try {
    const previewDir = path.resolve(process.cwd(), "data", "uploads", "previews");
    fs.mkdirSync(previewDir, { recursive: true });
    const outName = `${path.parse(storageKey).name}.webp`;
    const outPath = path.join(previewDir, outName);
    if (!fs.existsSync(outPath)) {
      await execFileAsync(
        "ffmpeg",
        ["-y", "-i", sourcePath, "-vf", "scale=480:-1", "-q:v", "80", outPath],
        { timeout: 15_000 }
      );
    }
    return fs.existsSync(outPath) ? outPath : null;
  } catch {
    return null;
  }
}

export function probeImageMedia(filePath: string): ImageProbeInfo {
  try {
    const buf = fs.readFileSync(filePath);
    if (buf.length < 24) return { width: 0, height: 0, valid: false };
    // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at 16..23
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      return { width, height, valid: width > 0 && height > 0 };
    }
    // JPEG: FF D8
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)) {
          const height = buf.readUInt16BE(i + 5);
          const width = buf.readUInt16BE(i + 7);
          return { width, height, valid: width > 0 && height > 0 };
        }
        if (len < 2) break;
        i += 2 + len;
      }
      return { width: 0, height: 0, valid: true };
    }
    // WebP: RIFF....WEBP
    if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      return { width: 0, height: 0, valid: true };
    }
    return { width: 0, height: 0, valid: false };
  } catch {
    return { width: 0, height: 0, valid: false };
  }
}

export interface VideoProbeInfo {
  durationSeconds: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
}

export async function probeVideoMedia(filePath: string): Promise<VideoProbeInfo> {
  try {
    await execFileAsync("ffmpeg", ["-i", filePath], { timeout: 10_000 });
  } catch (err: any) {
    const stderr = String(err?.stderr || "");
    const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const durationSeconds = durMatch
      ? Math.round(Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]))
      : 0;
    const resMatch = stderr.match(/Video:.*?,\s*(\d{2,5})x(\d{2,5})/);
    const width = resMatch ? Number(resMatch[1]) : 0;
    const height = resMatch ? Number(resMatch[2]) : 0;
    const hasVideo = /Stream\s+#\d+:\d+.*Video:/i.test(stderr);
    const hasAudio = /Stream\s+#\d+:\d+.*Audio:/i.test(stderr);
    return { durationSeconds, width, height, hasVideo, hasAudio };
  }
  return { durationSeconds: 0, width: 0, height: 0, hasVideo: false, hasAudio: false };
}

export function isValidEightSecondSceneDuration(durationSeconds: number): boolean {
  return durationSeconds >= 7 && durationSeconds <= 9;
}

export async function extractContinuityFrames(
  videoPath: string,
  labelPrefix = "scene1"
): Promise<{
  presenterAsset: MediaAssetRecord | null;
  presenterCandidates: MediaAssetRecord[];
  exitAsset: MediaAssetRecord | null;
  probe: VideoProbeInfo;
}> {
  const probe = await probeVideoMedia(videoPath);
  if (!probe.hasVideo) {
    return { presenterAsset: null, presenterCandidates: [], exitAsset: null, probe };
  }
  const tmpDir = path.resolve(process.cwd(), "data", "tmp_continuity", randomUUID());
  fs.mkdirSync(tmpDir, { recursive: true });
  const exitPath = path.join(tmpDir, `${labelPrefix}_exit.png`);

  const presenterCandidates: MediaAssetRecord[] = [];
  let exitAsset: MediaAssetRecord | null = null;
  const maxSeek = Math.max(1, (probe.durationSeconds || 8) - 1);
  const candidateTimes = [1.0, 2.5, 4.5].map((t) => Math.min(t, maxSeek));

  for (let i = 0; i < candidateTimes.length; i++) {
    const outPath = path.join(tmpDir, `${labelPrefix}_presenter_${i + 1}.png`);
    try {
      await execFileAsync(
        "ffmpeg",
        ["-y", "-ss", candidateTimes[i].toFixed(2), "-i", videoPath, "-frames:v", "1", outPath],
        { timeout: 15_000 }
      );
      if (fs.existsSync(outPath)) {
        const asset = await MediaService.uploadMedia({
          buffer: fs.readFileSync(outPath),
          fileName: `${labelPrefix}-presenter-candidate-${i + 1}.png`,
          mimeType: "image/png",
          altText: `${labelPrefix} Presenter Candidate ${i + 1} (${candidateTimes[i].toFixed(1)}s)`,
          tags: ["continuity-ref", "presenter-frame", labelPrefix],
          width: probe.width || undefined,
          height: probe.height || undefined,
        });
        presenterCandidates.push(asset);
      }
    } catch {
      /* ignore */
    }
  }
  const presenterAsset = presenterCandidates[0] || null;

  try {
    const exitSeek = Math.max(0.5, (probe.durationSeconds || 8) - 0.5).toFixed(2);
    await execFileAsync("ffmpeg", ["-y", "-ss", exitSeek, "-i", videoPath, "-frames:v", "1", exitPath], {
      timeout: 15_000,
    });
    if (fs.existsSync(exitPath)) {
      exitAsset = await MediaService.uploadMedia({
        buffer: fs.readFileSync(exitPath),
        fileName: `${labelPrefix}-exit-ref.png`,
        mimeType: "image/png",
        altText: `${labelPrefix} Exit Frame Continuity Reference`,
        tags: ["continuity-ref", "exit-frame", labelPrefix],
        width: probe.width || undefined,
        height: probe.height || undefined,
      });
    }
  } catch {
    /* ignore */
  }

  return { presenterAsset, presenterCandidates, exitAsset, probe };
}

const SUPPORTED_EXT_TO_MIME: Record<string, { mime: string; kind: "image" | "video" }> = {
  ".png": { mime: "image/png", kind: "image" },
  ".jpg": { mime: "image/jpeg", kind: "image" },
  ".jpeg": { mime: "image/jpeg", kind: "image" },
  ".webp": { mime: "image/webp", kind: "image" },
  ".mp4": { mime: "video/mp4", kind: "video" },
  ".mov": { mime: "video/quicktime", kind: "video" },
};

const IGNORED_PARTIAL_EXTS = new Set([".crdownload", ".tmp", ".part", ".download"]);

export interface ScanImportResult {
  downloadDir: string;
  scannedFiles: number;
  imported: Array<{
    importId: string;
    mediaAsset: MediaAssetRecord;
    kind: "image" | "video";
    assignedJobId: string | null;
    needsAssignment: boolean;
    candidateJobIds: string[];
  }>;
  watermarkFailures: Array<{
    watermarkJobId: string;
    fileName: string;
    kind: "image" | "video";
    status: string;
    error: string;
  }>;
  skippedDuplicates: number;
  ignoredPartial: number;
}

export class GeminiDownloadWatcher {
  static getDownloadDir(): string {
    return geminiBrowserManager.getStatus().downloadDir;
  }

  static async scanAndImport(opts?: {
    jobId?: string | null;
    skipWatermarkRemoval?: boolean;
    onlySha256?: string;
    signal?: AbortSignal;
  }): Promise<ScanImportResult> {
    const downloadDir = this.getDownloadDir();
    fs.mkdirSync(downloadDir, { recursive: true });

    const db = getDb();
    const entries = fs.readdirSync(downloadDir, { withFileTypes: true });
    let scannedFiles = 0;
    let skippedDuplicates = 0;
    let ignoredPartial = 0;
    const imported: ScanImportResult["imported"] = [];
    const watermarkFailures: ScanImportResult["watermarkFailures"] = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (IGNORED_PARTIAL_EXTS.has(ext)) {
        ignoredPartial++;
        continue;
      }
      const spec = SUPPORTED_EXT_TO_MIME[ext];
      if (!spec) continue;

      const fullPath = path.join(downloadDir, entry.name);
      const stat = fs.statSync(fullPath);
      if (stat.size < 1024) {
        ignoredPartial++;
        continue;
      }

      const rawBuffer = fs.readFileSync(fullPath);
      const sha256 = createHash("sha256").update(rawBuffer).digest("hex");
      if (opts?.onlySha256 && sha256 !== opts.onlySha256) continue;

      scannedFiles++;

      const existing = db
        .prepare("SELECT id FROM gemini_imported_files WHERE sha256_hash = ?")
        .get(sha256) as any;
      if (existing) {
        skippedDuplicates++;
        continue;
      }

      let probe: VideoProbeInfo | null = null;
      let imgProbe: ImageProbeInfo | null = null;
      if (spec.kind === "video") {
        probe = await probeVideoMedia(fullPath);
        if (!probe.hasVideo) {
          ignoredPartial++;
          continue;
        }
      } else {
        imgProbe = probeImageMedia(fullPath);
        if (!imgProbe.valid) {
          ignoredPartial++;
          continue;
        }
      }

      // Automatic Watermark Removal Stage (original file remains untouched in downloadDir)
      let finalBuffer: Buffer = rawBuffer;
      let watermarkStatus = "MEDIA_LIBRARY_IMPORT";
      let watermarkMeta: Record<string, unknown> = {};
      let tempCleanedPath: string | null = null;

      if (!opts?.skipWatermarkRemoval) {
        GeminiWatermarkProcessor.upsertJobState({
          sha256Hash: sha256,
          jobId: opts?.jobId ?? null,
          kind: spec.kind,
          sourceFileName: entry.name,
          sourcePath: fullPath,
          status: "WATERMARK_PROCESSING",
          incrementAttempt: true,
        });

        const wmRes =
          spec.kind === "image"
            ? await GeminiWatermarkProcessor.processImage({
                sourcePath: fullPath,
                mimeType: spec.mime,
                signal: opts?.signal,
              })
            : await GeminiWatermarkProcessor.processVideo({
                sourcePath: fullPath,
                mimeType: spec.mime,
                signal: opts?.signal,
              });

        if (!wmRes.ok || !wmRes.cleanedBuffer || !wmRes.processedFilePath) {
          const failedJob = GeminiWatermarkProcessor.upsertJobState({
            sha256Hash: sha256,
            jobId: opts?.jobId ?? null,
            kind: spec.kind,
            sourceFileName: entry.name,
            sourcePath: fullPath,
            status: wmRes.status,
            errorMessage: wmRes.error || "Watermark removal failed.",
            meta: wmRes.meta,
          });
          watermarkFailures.push({
            watermarkJobId: failedJob.id,
            fileName: entry.name,
            kind: spec.kind,
            status: failedJob.status,
            error: failedJob.error_message || "Watermark removal failed.",
          });
          continue;
        }

        // Validate processed output (dimensions / duration / video & audio tracks)
        if (spec.kind === "video") {
          const cleanProbe = await probeVideoMedia(wmRes.processedFilePath);
          if (!cleanProbe.hasVideo || cleanProbe.durationSeconds <= 0) {
            if (fs.existsSync(wmRes.processedFilePath)) fs.rmSync(wmRes.processedFilePath, { force: true });
            const failedJob = GeminiWatermarkProcessor.upsertJobState({
              sha256Hash: sha256,
              jobId: opts?.jobId ?? null,
              kind: spec.kind,
              sourceFileName: entry.name,
              sourcePath: fullPath,
              status: "WATERMARK_VERIFICATION_FAILED",
              errorMessage: "Cleaned video failed FFmpeg validation (missing video stream or duration).",
              meta: wmRes.meta,
            });
            watermarkFailures.push({
              watermarkJobId: failedJob.id,
              fileName: entry.name,
              kind: spec.kind,
              status: failedJob.status,
              error: failedJob.error_message || "Cleaned video verification failed.",
            });
            continue;
          }
          probe = cleanProbe;
        } else {
          const cleanImgProbe = probeImageMedia(wmRes.processedFilePath);
          if (!cleanImgProbe.valid) {
            if (fs.existsSync(wmRes.processedFilePath)) fs.rmSync(wmRes.processedFilePath, { force: true });
            const failedJob = GeminiWatermarkProcessor.upsertJobState({
              sha256Hash: sha256,
              jobId: opts?.jobId ?? null,
              kind: spec.kind,
              sourceFileName: entry.name,
              sourcePath: fullPath,
              status: "WATERMARK_VERIFICATION_FAILED",
              errorMessage: "Cleaned image failed header/dimension validation.",
              meta: wmRes.meta,
            });
            watermarkFailures.push({
              watermarkJobId: failedJob.id,
              fileName: entry.name,
              kind: spec.kind,
              status: failedJob.status,
              error: failedJob.error_message || "Cleaned image verification failed.",
            });
            continue;
          }
          imgProbe = cleanImgProbe;
        }

        finalBuffer = wmRes.cleanedBuffer;
        tempCleanedPath = wmRes.processedFilePath;
        watermarkMeta = wmRes.meta || {};
        watermarkStatus = "MEDIA_LIBRARY_IMPORT";
      }

      const asset = await MediaService.uploadMedia({
        buffer: finalBuffer,
        fileName: `gemini-${entry.name}`,
        mimeType: spec.mime,
        altText: `Gemini generated ${spec.kind} (${entry.name})`,
        tags: [
          "gemini-browser",
          "ai-generated",
          ...(opts?.skipWatermarkRemoval ? [] : ["watermark-cleaned"]),
          spec.kind,
          ...(probe?.hasAudio ? ["native-audio"] : []),
        ],
        width: probe?.width || imgProbe?.width || undefined,
        height: probe?.height || imgProbe?.height || undefined,
        durationSeconds: probe?.durationSeconds || undefined,
      });

      if (tempCleanedPath && fs.existsSync(/*turbopackIgnore: true*/ tempCleanedPath)) {
        fs.rmSync(tempCleanedPath, { force: true });
      }

      if (spec.kind === "image" && asset.file_path && asset.storage_key) {
        await createLightweightImagePreview(asset.file_path, asset.storage_key);
      }

      // Find matching waiting jobs (never blindly assign to oldest job when ambiguous)
      let assignedJobId: string | null = opts?.jobId || null;
      let candidateJobIds: string[] = [];
      let needsAssignment = false;

      if (!assignedJobId) {
        const expectedTypes = spec.kind === "image" ? ["IMAGE"] : ["VIDEO", "HYBRID_REEL"];
        const waitingJobs = db
          .prepare(
            `SELECT id, job_type, creative_brief_json FROM gemini_generation_jobs
             WHERE status IN ('WAITING_FOR_DOWNLOAD', 'WAITING_FOR_USER', 'GENERATING', 'PROMPT_READY')
             ORDER BY updated_at DESC`
          )
          .all() as any[];
        const matching = waitingJobs.filter((j) => expectedTypes.includes(j.job_type));
        candidateJobIds = matching.map((j) => j.id);

        const sceneHintMatch = entry.name.match(/(?:scene|part)[_\-\s]*([1-4])/i);
        if (sceneHintMatch) {
          const hintedScene = Number(sceneHintMatch[1]);
          const byScene = matching.find((j) => {
            try {
              const brief = JSON.parse(j.creative_brief_json || "{}");
              return Number(brief.sceneNumber) === hintedScene;
            } catch {
              return false;
            }
          });
          if (byScene) assignedJobId = byScene.id;
        }

        if (!assignedJobId) {
          if (matching.length === 1) {
            assignedJobId = matching[0].id;
          } else if (matching.length > 1) {
            needsAssignment = true;
          }
        }
      }

      const importId = randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO gemini_imported_files (
          id, job_id, media_asset_id, source_file_name, source_path, sha256_hash, file_size_bytes,
          watermark_status, watermark_meta_json, imported_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        importId,
        assignedJobId,
        asset.id,
        entry.name,
        fullPath,
        sha256,
        stat.size,
        watermarkStatus,
        JSON.stringify(watermarkMeta),
        now
      );

      if (!opts?.skipWatermarkRemoval) {
        GeminiWatermarkProcessor.upsertJobState({
          sha256Hash: sha256,
          jobId: assignedJobId,
          kind: spec.kind,
          sourceFileName: entry.name,
          sourcePath: fullPath,
          mediaAssetId: asset.id,
          status: "PENDING_APPROVAL",
          meta: watermarkMeta,
        });
      }

      if (assignedJobId) {
        this.attachAssetToJob(assignedJobId, asset.id);
      }

      imported.push({
        importId,
        mediaAsset: asset,
        kind: spec.kind,
        assignedJobId,
        needsAssignment,
        candidateJobIds,
      });
    }

    return {
      downloadDir,
      scannedFiles,
      imported,
      watermarkFailures,
      skippedDuplicates,
      ignoredPartial,
    };
  }

  static attachAssetToJob(jobId: string, mediaAssetId: string): void {
    const db = getDb();
    const job = db.prepare("SELECT * FROM gemini_generation_jobs WHERE id = ?").get(jobId) as any;
    if (!job) return;

    const existingIds: string[] = JSON.parse(job.imported_media_ids_json || "[]");
    const nextIds = Array.from(new Set([...existingIds, mediaAssetId]));
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE gemini_generation_jobs
      SET imported_media_ids_json = ?, final_media_id = ?, status = 'COMPLETED', updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(nextIds), mediaAssetId, now, jobId);

    db.prepare("UPDATE gemini_imported_files SET job_id = ? WHERE media_asset_id = ?").run(
      jobId,
      mediaAssetId
    );

    if (job.daily_content_item_id) {
      db.prepare(`
        UPDATE daily_content_items
        SET media_ids_json = ?, generation_status = 'COMPLETED', updated_at = ?
        WHERE id = ?
      `).run(JSON.stringify(nextIds), now, job.daily_content_item_id);
    }

    if (job.post_id) {
      const variants = db
        .prepare("SELECT id FROM post_variants WHERE post_id = ?")
        .all(job.post_id) as any[];
      for (const v of variants) {
        db.prepare("UPDATE post_variants SET media_ids = ?, updated_at = ? WHERE id = ?").run(
          JSON.stringify(nextIds),
          now,
          v.id
        );
      }
    }
  }

  static getImportStats(): { importedCount: number; lastImportedAt: string | null } {
    const db = getDb();
    const row = db
      .prepare("SELECT count(*) as cnt, MAX(imported_at) as last_at FROM gemini_imported_files")
      .get() as any;
    return {
      importedCount: Number(row?.cnt ?? 0),
      lastImportedAt: row?.last_at ?? null,
    };
  }
}
