import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import { BrandProfileRecord, VideoProjectRecord, VideoQualityReport } from "@/lib/video/types";

const execFileAsync = promisify(execFile);

export async function inspectVideoQuality(params: {
  project: VideoProjectRecord;
  brand: BrandProfileRecord | null;
  mp4Path: string | null;
  keyframePaths: string[];
}): Promise<VideoQualityReport> {
  const checks: Array<{ name: string; passed: boolean; detail: string }> = [];

  // 1. Anti-PPT structural check (Bang Motion rule)
  const hasSectionSlides = /<section[\s>]/i.test(params.project.htmlSource);
  const hasContinuousSeek = params.project.htmlSource.includes("window.OPENER") &&
    params.project.htmlSource.includes("seek");
  const antiPptPassed = !hasSectionSlides && hasContinuousSeek;
  checks.push({
    name: "Anti-PPT Motion Check",
    passed: antiPptPassed,
    detail: antiPptPassed
      ? "Uses continuous camera rig + window.OPENER.seek without <section> slide fades."
      : "Failed Bang Motion anti-PPT structure check.",
  });

  // 2. Forbidden claims check from Brand Profile
  const combinedText = `${params.project.title} ${params.project.selectedHook} ${params.project.scriptText}`.toLowerCase();
  const forbidden = params.brand?.forbiddenClaims ?? [];
  const violated = forbidden.filter((c) => c.trim() && combinedText.includes(c.trim().toLowerCase()));
  const forbiddenClaimsClean = violated.length === 0;
  checks.push({
    name: "Brand Forbidden Claims Check",
    passed: forbiddenClaimsClean,
    detail: forbiddenClaimsClean
      ? "No forbidden claims detected in script or hooks."
      : `Detected forbidden claim(s): ${violated.join(", ")}`,
  });

  // 3. Keyframe snapshot verification
  const existingKeyframes = params.keyframePaths.filter((p) => fs.existsSync(p) && fs.statSync(p).size > 0);
  const keyframesOk = existingKeyframes.length >= 2;
  checks.push({
    name: "Keyframe Snapshot Inspection",
    passed: keyframesOk,
    detail: `${existingKeyframes.length} keyframe PNGs captured and verified non-empty.`,
  });

  // 4. FFprobe MP4 stream verification
  let streamVerified = false;
  if (params.mp4Path && fs.existsSync(params.mp4Path)) {
    const fileSize = fs.statSync(params.mp4Path).size;
    try {
      const { stdout } = await execFileAsync("ffprobe", [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=codec_name,width,height,r_frame_rate",
        "-of",
        "json",
        params.mp4Path,
      ]);
      const parsed = JSON.parse(stdout) as { streams?: Array<any> };
      const stream = parsed.streams?.[0];
      streamVerified = Boolean(
        stream &&
          stream.codec_name === "h264" &&
          Number(stream.width) === params.project.width &&
          Number(stream.height) === params.project.height &&
          fileSize > 1024
      );
      checks.push({
        name: "MP4 Stream & Resolution Check",
        passed: streamVerified,
        detail: stream
          ? `Codec=${stream.codec_name}, ${stream.width}x${stream.height}, fps=${stream.r_frame_rate}, size=${fileSize} bytes`
          : "No video stream found.",
      });
    } catch {
      // Fallback when ffprobe is not on PATH: inspect via ffmpeg -i (prints stream metadata to stderr)
      try {
        let stderrOut = "";
        try {
          await execFileAsync("ffmpeg", ["-i", params.mp4Path]);
        } catch (ffErr: any) {
          stderrOut = String(ffErr?.stderr || "");
        }
        const hasH264 = /Video:\s*h264/i.test(stderrOut);
        const dimRegex = new RegExp(`\\b${params.project.width}x${params.project.height}\\b`);
        const hasDims = dimRegex.test(stderrOut);
        streamVerified = hasH264 && hasDims && fileSize > 1024;
        checks.push({
          name: "MP4 Stream & Resolution Check",
          passed: streamVerified,
          detail: streamVerified
            ? `Verified via ffmpeg -i: h264, ${params.project.width}x${params.project.height}, size=${fileSize} bytes`
            : `ffmpeg stream check failed (h264=${hasH264}, dims=${hasDims}, size=${fileSize})`,
        });
      } catch (innerErr: any) {
        checks.push({
          name: "MP4 Stream & Resolution Check",
          passed: false,
          detail: innerErr?.message || "MP4 stream verification failed",
        });
      }
    }

    // 5. Full MP4 decode integrity check (detects corrupt frames/streams)
    try {
      const { stderr: decodeErr } = await execFileAsync(
        "ffmpeg",
        ["-v", "error", "-i", params.mp4Path, "-f", "null", "-"],
        { timeout: 25_000 }
      );
      const cleanDecode = decodeErr.trim().length === 0;
      checks.push({
        name: "Full Decode Integrity Check",
        passed: cleanDecode,
        detail: cleanDecode
          ? "Zero decode errors across full MP4 stream."
          : `Decode warnings/errors: ${decodeErr.trim().slice(0, 180)}`,
      });
    } catch (decErr: any) {
      checks.push({
        name: "Full Decode Integrity Check",
        passed: false,
        detail: decErr?.message || "MP4 full decode failed.",
      });
    }
  } else {
    checks.push({
      name: "MP4 Stream & Resolution Check",
      passed: false,
      detail: "MP4 file not generated yet.",
    });
  }

  return {
    passed: checks.every((c) => c.passed),
    antiPptPassed,
    forbiddenClaimsClean,
    streamVerified,
    checks,
    keyframePaths: existingKeyframes,
    checkedAt: new Date().toISOString(),
  };
}
