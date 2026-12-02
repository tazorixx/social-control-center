import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";

export type WatermarkJobStatus =
  | "DOWNLOADED"
  | "WATERMARK_PROCESSING"
  | "WATERMARK_VERIFICATION"
  | "MEDIA_LIBRARY_IMPORT"
  | "PENDING_APPROVAL"
  | "WATERMARK_PROCESSING_FAILED"
  | "WATERMARK_VERIFICATION_FAILED"
  | "ACTION_REQUIRED";

export interface WatermarkJobRecord {
  id: string;
  job_id: string | null;
  media_asset_id: string | null;
  kind: "image" | "video";
  source_file_name: string;
  source_path: string;
  processed_file_path: string | null;
  sha256_hash: string;
  status: WatermarkJobStatus;
  error_message: string | null;
  meta_json: string;
  attempts: number;
  created_at: string;
  updated_at: string;
}

export interface WatermarkProcessResult {
  ok: boolean;
  status: WatermarkJobStatus;
  cleanedBuffer?: Buffer;
  processedFilePath?: string;
  meta?: Record<string, unknown>;
  error?: string;
}

// Sequential lock for heavy video processing so CPU/RAM are not overloaded
let videoQueueTail: Promise<void> = Promise.resolve();

function runInVideoQueue<T>(fn: () => Promise<T>): Promise<T> {
  const prev = videoQueueTail;
  let release!: () => void;
  videoQueueTail = new Promise<void>((res) => {
    release = res;
  });
  return prev.then(fn).finally(() => release());
}

async function createSharpImageCodec() {
  const sharpMod = await import("sharp");
  const sharp = (sharpMod as any).default ?? sharpMod;
  return {
    async decodeImageData(buffer: Buffer | Uint8Array | ArrayBuffer) {
      const { data, info } = await sharp(Buffer.from(buffer as any))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return {
        width: info.width,
        height: info.height,
        data: Uint8ClampedArray.from(data),
      };
    },
    async encodeImageData(
      imageData: { width: number; height: number; data: Uint8ClampedArray },
      context: { mimeType?: string; filePath?: string } = {}
    ) {
      const mime = String(context.mimeType || "").toLowerCase();
      const ext = path.extname(context.filePath || "").toLowerCase();
      let enc = sharp(Buffer.from(imageData.data), {
        raw: { width: imageData.width, height: imageData.height, channels: 4 },
      });
      if (mime === "image/jpeg" || ext === ".jpg" || ext === ".jpeg") {
        enc = enc.jpeg({ quality: 95 });
      } else if (mime === "image/webp" || ext === ".webp") {
        enc = enc.webp({ quality: 95 });
      } else {
        enc = enc.png();
      }
      return enc.toBuffer();
    },
  };
}

export class GeminiWatermarkProcessor {
  static getWorkDir(): string {
    const dir = path.resolve(process.cwd(), "data", "tmp_watermark_clean");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  static upsertJobState(params: {
    sha256Hash: string;
    jobId?: string | null;
    kind: "image" | "video";
    sourceFileName: string;
    sourcePath: string;
    status: WatermarkJobStatus;
    processedFilePath?: string | null;
    mediaAssetId?: string | null;
    errorMessage?: string | null;
    meta?: Record<string, unknown>;
    incrementAttempt?: boolean;
  }): WatermarkJobRecord {
    const db = getDb();
    const now = new Date().toISOString();
    const existing = db
      .prepare("SELECT * FROM gemini_watermark_jobs WHERE sha256_hash = ?")
      .get(params.sha256Hash) as unknown as WatermarkJobRecord | undefined;

    if (existing) {
      const nextAttempts = params.incrementAttempt ? existing.attempts + 1 : existing.attempts;
      db.prepare(
        `UPDATE gemini_watermark_jobs
         SET job_id = COALESCE(?, job_id),
             media_asset_id = COALESCE(?, media_asset_id),
             processed_file_path = COALESCE(?, processed_file_path),
             status = ?,
             error_message = ?,
             meta_json = ?,
             attempts = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        params.jobId ?? null,
        params.mediaAssetId ?? null,
        params.processedFilePath ?? null,
        params.status,
        params.errorMessage ?? null,
        JSON.stringify(params.meta ?? {}),
        nextAttempts,
        now,
        existing.id
      );
      return db.prepare("SELECT * FROM gemini_watermark_jobs WHERE id = ?").get(existing.id) as unknown as WatermarkJobRecord;
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO gemini_watermark_jobs (
        id, job_id, media_asset_id, kind, source_file_name, source_path, processed_file_path,
        sha256_hash, status, error_message, meta_json, attempts, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.jobId ?? null,
      params.mediaAssetId ?? null,
      params.kind,
      params.sourceFileName,
      params.sourcePath,
      params.processedFilePath ?? null,
      params.sha256Hash,
      params.status,
      params.errorMessage ?? null,
      JSON.stringify(params.meta ?? {}),
      params.incrementAttempt ? 1 : 0,
      now,
      now
    );
    return db.prepare("SELECT * FROM gemini_watermark_jobs WHERE id = ?").get(id) as unknown as WatermarkJobRecord;
  }

  static listJobs(limit = 30): WatermarkJobRecord[] {
    return getDb()
      .prepare("SELECT * FROM gemini_watermark_jobs ORDER BY updated_at DESC LIMIT ?")
      .all(limit) as unknown as WatermarkJobRecord[];
  }

  static getJobById(id: string): WatermarkJobRecord | null {
    return (getDb().prepare("SELECT * FROM gemini_watermark_jobs WHERE id = ?").get(id) as unknown as WatermarkJobRecord) || null;
  }

  static async processImage(params: {
    sourcePath: string;
    mimeType: string;
    signal?: AbortSignal;
  }): Promise<WatermarkProcessResult> {
    if (params.signal?.aborted) {
      return { ok: false, status: "WATERMARK_PROCESSING_FAILED", error: "Processing cancelled." };
    }
    if (!fs.existsSync(params.sourcePath)) {
      return { ok: false, status: "WATERMARK_PROCESSING_FAILED", error: `Source image not found: ${params.sourcePath}` };
    }

    try {
      const inputBuffer = fs.readFileSync(params.sourcePath);
      const { removeWatermarkFromBuffer } = await import("@pilio/gemini-watermark-remover/node");
      const codec = await createSharpImageCodec();

      const res = await removeWatermarkFromBuffer(inputBuffer, {
        mimeType: params.mimeType,
        filePath: params.sourcePath,
        decodeImageData: codec.decodeImageData,
        encodeImageData: codec.encodeImageData,
      });

      if (params.signal?.aborted) {
        return { ok: false, status: "WATERMARK_PROCESSING_FAILED", error: "Processing cancelled." };
      }

      const meta = (res.meta || {}) as unknown as Record<string, unknown>;
      if (!res.meta?.applied) {
        return {
          ok: false,
          status: "WATERMARK_VERIFICATION_FAILED",
          meta,
          error:
            res.meta?.skipReason ||
            "Gemini watermark was not confidently detected on this image. Original preserved.",
        };
      }

      const outPath = path.join(
        this.getWorkDir(),
        `${randomUUID()}_clean${path.extname(params.sourcePath) || ".png"}`
      );
      fs.writeFileSync(outPath, res.buffer);

      return {
        ok: true,
        status: "WATERMARK_VERIFICATION",
        cleanedBuffer: res.buffer,
        processedFilePath: outPath,
        meta,
      };
    } catch (err: any) {
      return {
        ok: false,
        status: "WATERMARK_PROCESSING_FAILED",
        error: err?.message || "Image watermark removal failed.",
      };
    }
  }

  static async processVideo(params: {
    sourcePath: string;
    mimeType: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    onProgress?: (pct: number | null, text: string) => void;
  }): Promise<WatermarkProcessResult> {
    if (params.signal?.aborted) {
      return { ok: false, status: "WATERMARK_PROCESSING_FAILED", error: "Processing cancelled." };
    }
    if (!fs.existsSync(params.sourcePath)) {
      return { ok: false, status: "WATERMARK_PROCESSING_FAILED", error: `Source video not found: ${params.sourcePath}` };
    }

    return runInVideoQueue(async () => {
      if (params.signal?.aborted) {
        return { ok: false, status: "WATERMARK_PROCESSING_FAILED", error: "Processing cancelled." };
      }
      const outPath = path.join(
        this.getWorkDir(),
        `${randomUUID()}_clean${path.extname(params.sourcePath) || ".mp4"}`
      );

      try {
        const { removeVideoWatermarkFromFile } = await import("@pilio/gemini-watermark-remover/video");
        const res = await removeVideoWatermarkFromFile(params.sourcePath, {
          outputPath: outPath,
          mimeType: params.mimeType,
          timeoutMs: params.timeoutMs ?? 240_000,
          onProgress: (p) => {
            params.onProgress?.(p.progress, p.progressText || p.status);
          },
        });

        if (params.signal?.aborted) {
          if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
          return { ok: false, status: "WATERMARK_PROCESSING_FAILED", error: "Processing cancelled." };
        }

        if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1024) {
          return {
            ok: false,
            status: "WATERMARK_VERIFICATION_FAILED",
            meta: (res.meta || {}) as Record<string, unknown>,
            error: "Processed video output is missing or empty.",
          };
        }

        const metaObj = (res.meta || {}) as Record<string, unknown>;
        if (metaObj.status === "skipped" || metaObj.applied === false) {
          fs.rmSync(outPath, { force: true });
          return {
            ok: false,
            status: "WATERMARK_VERIFICATION_FAILED",
            meta: metaObj,
            error: String(metaObj.skipReason || "Video watermark was not confidently detected."),
          };
        }

        return {
          ok: true,
          status: "WATERMARK_VERIFICATION",
          cleanedBuffer: fs.readFileSync(outPath),
          processedFilePath: outPath,
          meta: metaObj,
        };
      } catch (err: any) {
        if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
        return {
          ok: false,
          status: "WATERMARK_PROCESSING_FAILED",
          error: err?.message || "Video watermark removal failed.",
        };
      }
    });
  }
}
