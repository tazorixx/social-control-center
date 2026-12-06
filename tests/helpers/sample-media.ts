import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { edgeTtsExecutable } from "@/lib/config/paths";

/**
 * Returns a real 15-second MP4 for video tests.
 *
 * Set TEST_SAMPLE_MP4 to use your own clip (e.g. the original
 * D:\Hermes\social-research-lab\video_bench\test_15s.mp4). Otherwise a
 * synthetic 9:16 clip with an audio track is generated once with FFmpeg
 * and cached under data/tmp_test_media/.
 */
export function getSampleVideo(): string {
  const configured = process.env.TEST_SAMPLE_MP4?.trim();
  if (configured && fs.existsSync(configured)) return configured;

  const dir = path.resolve(process.cwd(), "data", "tmp_test_media");
  const out = path.join(dir, "sample_15s.mp4");
  if (fs.existsSync(out) && fs.statSync(out).size > 1024) return out;

  fs.mkdirSync(dir, { recursive: true });
  execFileSync(
    "ffmpeg",
    [
      "-y", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "testsrc2=size=720x1280:rate=30:duration=15",
      "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=15",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest",
      out,
    ],
    { stdio: "pipe", timeout: 120_000 }
  );
  return out;
}

/** A path that is guaranteed not to exist, on any OS. */
export function missingMediaPath(): string {
  return path.resolve(process.cwd(), "data", "tmp_test_media", "does-not-exist.mp4");
}

/** True when a voice engine is available: Windows SAPI5, or the edge-tts CLI. */
/** Any voice engine: Windows SAPI5 (English only) or edge-tts. */
export function hasTtsEngine(): boolean {
  return process.platform === "win32" || hasEdgeTts();
}

/** edge-tts specifically: needed for Hindi and Marathi voices (SAPI5 has none). */
export function hasEdgeTts(): boolean {
  const bin = edgeTtsExecutable();
  try {
    execFileSync(bin, ["--version"], { stdio: "ignore", timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}
