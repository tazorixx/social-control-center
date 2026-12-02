import { chromium } from "@playwright/test";
import { ChildProcess, execFile, spawn } from "node:child_process";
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
  signal?: AbortSignal;
  onProgress?: (pct: number, completedFrames?: number, totalFrames?: number) => void;
  onSubprocessChange?: (name: string | null) => void;
}

export interface LocalRenderResult {
  mp4Path: string;
  thumbnailPath: string;
  keyframePaths: string[];
  totalFrames: number;
  renderDurationMs: number;
  fileSizeBytes: number;
  framesPerSecondAchieved: number;
}

/**
 * Renders a Bang Motion HTML composition locally using Playwright Chromium
 * (CDP Page.captureScreenshot JPEG) piped directly into FFmpeg H.264 stdin
 * (`image2pipe`), eliminating per-frame PNG compression and disk I/O.
 * Supports AbortSignal cancellation and kills child processes cleanly.
 */
export async function renderBangMotionToMp4(
  options: LocalRenderOptions
): Promise<LocalRenderResult> {
  if (!/^[a-zA-Z0-9_-]+$/.test(options.projectId)) {
    throw new Error(`Invalid projectId "${options.projectId}" for local rendering.`);
  }
  if (options.signal?.aborted) {
    throw new Error("Render aborted before start.");
  }

  const startMs = Date.now();
  const rendersRoot = path.resolve(process.cwd(), "data", "video_renders");
  const baseDir = path.resolve(rendersRoot, options.projectId);
  if (!baseDir.startsWith(rendersRoot + path.sep)) {
    throw new Error("Path traversal detected in render output directory.");
  }
  const keyframesDir = path.join(baseDir, "keyframes");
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

  const ffmpegArgs: string[] = [
    "-y",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "-framerate",
    String(options.fps),
    "-i",
    "pipe:0",
  ];

  const hasAudio = Boolean(options.audioPath && fs.existsSync(options.audioPath));
  if (hasAudio && options.audioPath) {
    ffmpegArgs.push("-i", options.audioPath);
  }

  ffmpegArgs.push(
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    options.videoBitrate || "4M",
    "-movflags",
    "+faststart"
  );

  if (hasAudio) {
    ffmpegArgs.push("-c:a", "aac", "-b:a", "128k", "-shortest");
  }
  ffmpegArgs.push(mp4Path);

  options.onSubprocessChange?.("chromium+ffmpeg-pipe");
  const ffmpegProc: ChildProcess = spawn("ffmpeg", ffmpegArgs, {
    stdio: ["pipe", "ignore", "pipe"],
  });

  let ffmpegStderr = "";
  ffmpegProc.stderr?.on("data", (chunk: Buffer) => {
    ffmpegStderr += chunk.toString();
    if (ffmpegStderr.length > 4096) {
      ffmpegStderr = ffmpegStderr.slice(-4096);
    }
  });

  const ffmpegExitPromise = new Promise<void>((resolve, reject) => {
    ffmpegProc.on("error", (err) => reject(err));
    ffmpegProc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg exited with code ${code}: ${ffmpegStderr.slice(-300)}`));
    });
  });

  const onAbort = () => {
    try {
      ffmpegProc.stdin?.destroy();
      ffmpegProc.kill("SIGKILL");
    } catch {
      /* ignore */
    }
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: options.width, height: options.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);

    const fileUrl = `${pathToFileURL(htmlFilePath).href}?clean=1`;
    await page.goto(fileUrl, { waitUntil: "domcontentloaded" });
    await page.waitForFunction("window.OPENER && window.OPENER.ready === true", {
      timeout: 15_000,
    });

    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) {
        throw new Error("Render cancelled by user or stall timeout.");
      }

      const t = i / options.fps;
      await page.evaluate((time) => {
        (window as any).OPENER.seek(time);
      }, t);

      const { data } = (await cdp.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: 94,
        fromSurface: true,
      })) as { data: string };

      const frameBuf = Buffer.from(data, "base64");

      if (keyframeIndices.has(i)) {
        const kfPath = path.join(keyframesDir, `kf_${i}.jpg`);
        await fs.promises.writeFile(kfPath, frameBuf);
        keyframePaths.push(kfPath);
      }

      if (ffmpegProc.stdin && !ffmpegProc.stdin.destroyed) {
        const canContinue = ffmpegProc.stdin.write(frameBuf);
        if (!canContinue) {
          await new Promise<void>((res) => ffmpegProc.stdin!.once("drain", res));
        }
      }

      if (
        options.onProgress &&
        (i === totalFrames - 1 || i % Math.max(1, Math.floor(totalFrames / 12)) === 0)
      ) {
        options.onProgress(Math.min(90, Math.round(((i + 1) / totalFrames) * 90)), i + 1, totalFrames);
      }
    }

    if (ffmpegProc.stdin && !ffmpegProc.stdin.destroyed) {
      ffmpegProc.stdin.end();
    }
    await ffmpegExitPromise;
  } catch (err) {
    onAbort();
    throw err;
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
    options.onSubprocessChange?.(null);
    await browser.close().catch(() => undefined);
  }

  // Generate thumbnail from midpoint keyframe
  const midFrame = keyframePaths[Math.floor(keyframePaths.length / 2)] || keyframePaths[0];
  if (midFrame && fs.existsSync(midFrame)) {
    await execFileAsync(
      "ffmpeg",
      ["-y", "-i", midFrame, "-q:v", "3", thumbnailPath],
      { timeout: 15_000 }
    );
  }

  if (options.onProgress) options.onProgress(100, totalFrames, totalFrames);

  const elapsedMs = Math.max(1, Date.now() - startMs);
  const fileSizeBytes = fs.existsSync(mp4Path) ? fs.statSync(mp4Path).size : 0;
  return {
    mp4Path,
    thumbnailPath,
    keyframePaths,
    totalFrames,
    renderDurationMs: elapsedMs,
    fileSizeBytes,
    framesPerSecondAchieved: Number(((totalFrames / elapsedMs) * 1000).toFixed(2)),
  };
}
