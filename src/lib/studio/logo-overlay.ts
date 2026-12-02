import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { probeVideoMedia } from "@/lib/gemini/download-watcher";

const execFileAsync = promisify(execFile);

export type DynamicCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface DynamicLogoPlacement {
  corner: DynamicCorner;
  leftPx: number;
  topPx: number;
  logoWidthPx: number;
  logoHeightPx: number;
  marginPx: number;
  reason: string;
}

/**
 * Analyzes the 4 corner regions of a target image to choose the cleanest,
 * lowest-clutter corner dynamically (never a fixed hardcoded corner),
 * preserving the logo's exact aspect ratio and transparency.
 */
export async function analyzeDynamicLogoPlacement(params: {
  imagePath: string;
  logoPath: string;
}): Promise<DynamicLogoPlacement> {
  const sharpMod = await import("sharp");
  const sharp = (sharpMod as any).default ?? sharpMod;

  const imgMeta = await sharp(params.imagePath).metadata();
  const logoMeta = await sharp(params.logoPath).metadata();
  const W = imgMeta.width || 1080;
  const H = imgMeta.height || 1350;
  const lW = logoMeta.width || 200;
  const lH = logoMeta.height || 80;

  // Target logo width ~13% of canvas width, capped so tall logos stay subtle
  const targetLogoW = Math.max(64, Math.min(Math.round(W * 0.14), 220));
  const targetLogoH = Math.max(24, Math.round((targetLogoW * lH) / Math.max(1, lW)));
  const margin = Math.max(20, Math.round(W * 0.035));

  const { data } = await sharp(params.imagePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

  const regions: Array<{ corner: DynamicCorner; rx: number; ry: number; leftPx: number; topPx: number }> = [
    { corner: "top-right", rx: Math.max(0, W - targetLogoW - margin), ry: margin, leftPx: W - targetLogoW - margin, topPx: margin },
    { corner: "top-left", rx: margin, ry: margin, leftPx: margin, topPx: margin },
    { corner: "bottom-left", rx: margin, ry: Math.max(0, H - targetLogoH - margin), leftPx: margin, topPx: H - targetLogoH - margin },
    { corner: "bottom-right", rx: Math.max(0, W - targetLogoW - margin), ry: Math.max(0, H - targetLogoH - margin), leftPx: W - targetLogoW - margin, topPx: H - targetLogoH - margin },
  ];

  let bestRegion = regions[0];
  let lowestClutter = Number.POSITIVE_INFINITY;

  for (const reg of regions) {
    let sumLum = 0;
    let sumSq = 0;
    let count = 0;
    const step = 4;
    for (let y = reg.ry; y < Math.min(H, reg.ry + targetLogoH); y += step) {
      for (let x = reg.rx; x < Math.min(W, reg.rx + targetLogoW); x += step) {
        const p = (y * W + x) * 4;
        const lum = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
        sumLum += lum;
        sumSq += lum * lum;
        count++;
      }
    }
    const mean = count > 0 ? sumLum / count : 128;
    const variance = count > 0 ? Math.max(0, sumSq / count - mean * mean) : 9999;
    if (variance < lowestClutter) {
      lowestClutter = variance;
      bestRegion = reg;
    }
  }

  return {
    corner: bestRegion.corner,
    leftPx: Math.max(0, bestRegion.leftPx),
    topPx: Math.max(0, bestRegion.topPx),
    logoWidthPx: targetLogoW,
    logoHeightPx: targetLogoH,
    marginPx: margin,
    reason: `Selected ${bestRegion.corner} dynamically based on lowest visual clutter (variance ${Math.round(lowestClutter)}).`,
  };
}

/**
 * Applies the original transparent logo onto a generated image without
 * distorting aspect ratio, without adding any background container, and
 * without modifying the original source files.
 */
export async function applyDynamicLogoOverlayToImage(params: {
  imagePath: string;
  logoPath: string;
  outputPath: string;
}): Promise<{ ok: boolean; placement: DynamicLogoPlacement; outputPath: string }> {
  const sharpMod = await import("sharp");
  const sharp = (sharpMod as any).default ?? sharpMod;

  const placement = await analyzeDynamicLogoPlacement({
    imagePath: params.imagePath,
    logoPath: params.logoPath,
  });

  const resizedLogo = await sharp(params.logoPath)
    .resize(placement.logoWidthPx, placement.logoHeightPx, { fit: "inside", withoutEnlargement: false })
    .png()
    .toBuffer();

  fs.mkdirSync(path.dirname(params.outputPath), { recursive: true });
  await sharp(params.imagePath)
    .composite([{ input: resizedLogo, left: placement.leftPx, top: placement.topPx }])
    .toFile(params.outputPath);

  return { ok: true, placement, outputPath: params.outputPath };
}

/**
 * Applies the original transparent logo onto a generated video cleanly via FFmpeg
 * using proportional non-distorting scaling and top-right/clean-margin placement,
 * preserving audio, resolution, fps, and duration.
 */
export async function applyDynamicLogoOverlayToVideo(params: {
  videoPath: string;
  logoPath: string;
  outputPath: string;
  corner?: DynamicCorner;
}): Promise<{ ok: boolean; corner: DynamicCorner; outputPath: string }> {
  const probe = await probeVideoMedia(params.videoPath);
  const W = probe.width || 1080;
  const targetLogoW = Math.max(72, Math.min(Math.round(W * 0.14), 200));
  const margin = Math.max(24, Math.round(W * 0.035));
  const corner: DynamicCorner = params.corner || "top-right";

  const overlayPos =
    corner === "top-left"
      ? `${margin}:${margin}`
      : corner === "bottom-left"
      ? `${margin}:H-h-${margin}`
      : corner === "bottom-right"
      ? `W-w-${margin}:H-h-${margin}`
      : `W-w-${margin}:${margin}`;

  fs.mkdirSync(path.dirname(params.outputPath), { recursive: true });
  await execFileAsync(
    "ffmpeg",
    [
      "-y",
      "-i",
      params.videoPath,
      "-i",
      params.logoPath,
      "-filter_complex",
      `[1:v]scale=${targetLogoW}:-1:flags=lanczos[logo];[0:v][logo]overlay=${overlayPos}:format=auto[v]`,
      "-map",
      "[v]",
      ...(probe.hasAudio ? ["-map", "0:a", "-c:a", "copy"] : ["-an"]),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      params.outputPath,
    ],
    { timeout: 90_000 }
  );

  return { ok: true, corner, outputPath: params.outputPath };
}
