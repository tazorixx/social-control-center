import { chromium } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const execFileAsync = promisify(execFile);

export interface LocalRenderOptions {
  projectId: string;
  htmlSource: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  audioPath?: string | null;
  subtitleSrt?: string | null;
  videoBitrate?: string;
  onProgress?: (pct: number) => void;
}

export interface LocalRenderResult {
  mp4Path: string;
  thumbnailPath: string;
  keyframePaths: string[];
  totalFrames: number;
  renderDurationMs: number;
  fileSizeBytes: number;
}

/**
 * Renders a Bang Motion HTML composition locally using Playwright Chromium
 * (deterministic window.OPENER.seek(t) frame capture) + FFmpeg H.264 encoding.
 * Zero cloud rendering fees.
 */
export async function renderBangMotionToMp4(
  options: LocalRenderOptions
): Promise<LocalRenderResult> {
  if (!/^[a-zA-Z0-9_-]+$/.test(options.projectId)) {
    throw new Error(`Invalid projectId "${options.projectId}" for local rendering.`);
  }
  const startMs = Date.now();
  const rendersRoot = path.resolve(process.cwd(), "data", "video_renders");
  const baseDir = path.resolve(rendersRoot, options.projectId);
  if (!baseDir.startsWith(rendersRoot + path.sep)) {
    throw new Error("Path traversal detected in render output directory.");
  }
  const framesDir = path.join(baseDir, "frames");
  const keyframesDir = path.join(baseDir, "keyframes");

  fs.mkdirSync(framesDir, { recursive: true });
  fs.mkdirSync(keyframesDir, { recursive: true });

  const htmlFilePath = path.join(baseDir, "index.html");
  const mp4Path = path.join(baseDir, "output.mp4");
  const thumbnailPath = path.join(baseDir, "thumbnail.jpg");

  await fs.promises.writeFile(htmlFilePath, options.htmlSource, "utf8");

  const totalFrames = Math.max(1, Math.ceil(options.durationSeconds * options.fps));
  const keyframeIndices = new Set<number>([
    0,
    Math.min(totalFrames - 1, Math.floor(totalFrames * 0.25)),
    Math.min(totalFrames - 1, Math.floor(totalFrames * 0.5)),
    Math.max(0, totalFrames - 1),
  ]);
  const keyframePaths: string[] = [];

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: options.width, height: options.height },
      deviceScaleFactor: 1,
    });

    const fileUrl = `${pathToFileURL(htmlFilePath).href}?clean=1`;
    await page.goto(fileUrl, { waitUntil: "domcontentloaded" });
    await page.waitForFunction("window.OPENER && window.OPENER.ready === true", {
      timeout: 15_000,
    });

    for (let i = 0; i < totalFrames; i++) {
      const t = i / options.fps;
      await page.evaluate(async (time) => {
        (window as any).OPENER.seek(time);
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r))
        );
      }, t);

      const framePath = path.join(
        framesDir,
        `f${String(i).padStart(5, "0")}.png`
      );
      await page.screenshot({
        path: framePath,
        clip: { x: 0, y: 0, width: options.width, height: options.height },
      });

      if (keyframeIndices.has(i)) {
        const kfPath = path.join(keyframesDir, `kf_${i}.png`);
        await fs.promises.copyFile(framePath, kfPath);
        keyframePaths.push(kfPath);
      }

      if (options.onProgress && i % Math.max(1, Math.floor(totalFrames / 10)) === 0) {
        options.onProgress(Math.min(80, Math.round((i / totalFrames) * 80)));
      }
    }
  } finally {
    await browser.close();
  }

  // Encode PNG frame sequence (+ optional audio) to MP4 using FFmpeg
  const framePattern = path.join(framesDir, "f%05d.png");
  const ffmpegArgs: string[] = [
    "-y",
    "-framerate",
    String(options.fps),
    "-i",
    framePattern,
  ];

  if (options.audioPath && fs.existsSync(options.audioPath)) {
    ffmpegArgs.push("-i", options.audioPath);
  }

  ffmpegArgs.push(
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    options.videoBitrate || "4M",
    "-movflags",
    "+faststart"
  );

  if (options.audioPath && fs.existsSync(options.audioPath)) {
    ffmpegArgs.push("-c:a", "aac", "-b:a", "128k", "-shortest");
  }

  ffmpegArgs.push(mp4Path);

  await execFileAsync("ffmpeg", ffmpegArgs, { timeout: 120_000 });

  // Generate thumbnail from midpoint keyframe
  const midFrame = keyframePaths[Math.floor(keyframePaths.length / 2)] || keyframePaths[0];
  if (midFrame && fs.existsSync(midFrame)) {
    await execFileAsync(
      "ffmpeg",
      ["-y", "-i", midFrame, "-q:v", "3", thumbnailPath],
      { timeout: 15_000 }
    );
  }

  // Clean up raw PNG frames to save disk space
  await fs.promises.rm(framesDir, { recursive: true, force: true });

  if (options.onProgress) options.onProgress(100);

  const fileSizeBytes = fs.existsSync(mp4Path) ? fs.statSync(mp4Path).size : 0;
  return {
    mp4Path,
    thumbnailPath,
    keyframePaths,
    totalFrames,
    renderDurationMs: Date.now() - startMs,
    fileSizeBytes,
  };
}
