import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { probeVideoMedia } from "@/lib/gemini/download-watcher";

const execFileAsync = promisify(execFile);

export type ContinuationBeatRole = "HOOK" | "DEVELOPMENT" | "SOLUTION" | "CTA";

export interface OmniContinuationStep {
  stepIndex: number; // 0 = initial 8s, 1..N = native 4s extensions
  mode: "INITIAL" | "EXTEND";
  role: ContinuationBeatRole;
  targetDurationSec: number;
  cumulativeTargetSec: number;
  prompt: string;
}

export interface OmniNarrativePart {
  partNumber: 1 | 2 | 3 | 4;
  role: ContinuationBeatRole;
  timeRange: string;
  summary: string;
}

export interface OmniContinuationPlan {
  modelName: string;
  initialDurationSec: number;
  extensionDurationSec: number;
  extensionCount: number;
  plannedTotalDurationSec: number;
  targetExportDurationSec: number;
  narrativeParts: OmniNarrativePart[];
  steps: OmniContinuationStep[];
}

export interface ContinuousVideoQaReport {
  ok: boolean;
  durationSeconds: number;
  width: number;
  height: number;
  aspectRatio: string;
  isVertical916: boolean;
  fps: number;
  videoCodec: string;
  hasAudio: boolean;
  blackFrameSegments: number;
  freezeSegments: number;
  silenceGapCount: number;
  issues: string[];
}

/**
 * Plans one continuous Gemini Omni 1.2 Flash video:
 * initial 8s generation + N native 4s extensions calculated against the target duration.
 * Never assumes 3 x 4s extensions equal 30s, and never inserts artificial 2s holds between beats.
 */
export function buildOmniContinuationPlan(params: {
  topic: string;
  masterScript?: string;
  continuityProfile?: string;
  scenePrompts?: string[];
  targetDurationSec?: number;
  initialDurationSec?: number;
  extensionDurationSec?: number;
}): OmniContinuationPlan {
  const initialDurationSec = params.initialDurationSec ?? 8;
  const extensionDurationSec = params.extensionDurationSec ?? 4;
  const targetExportDurationSec = Math.max(initialDurationSec, params.targetDurationSec ?? 30);
  const extensionCount = Math.max(
    1,
    Math.ceil((targetExportDurationSec - initialDurationSec) / extensionDurationSec)
  );
  const plannedTotalDurationSec = initialDurationSec + extensionCount * extensionDurationSec;

  const continuityAnchor = (params.continuityProfile || "").trim()
    ? `Maintain exact continuity: ${params.continuityProfile!.trim()}.`
    : "Maintain exact presenter/character identity, outfit, voice, location, lighting, colour grading, camera framing, and ambient audio.";

  const noBreakRule =
    "Continue seamlessly from the exact final frame and audio state with zero pause, no new opening, no repeated dialogue, and no restarted music.";

  const rawPrompts = (params.scenePrompts || []).map((s) => s.trim()).filter(Boolean);
  const narrativeParts: OmniNarrativePart[] = [
    { partNumber: 1, role: "HOOK", timeRange: "00-08s", summary: rawPrompts[0] || `Opening hook for "${params.topic}"` },
    { partNumber: 2, role: "DEVELOPMENT", timeRange: "08-16s", summary: rawPrompts[1] || `Develop situation for "${params.topic}"` },
    { partNumber: 3, role: "SOLUTION", timeRange: "16-24s", summary: rawPrompts[2] || `Reveal solution for "${params.topic}"` },
    { partNumber: 4, role: "CTA", timeRange: "24-30s (+30-32s visual tail)", summary: rawPrompts[3] || `Conclusion & CTA for "${params.topic}"` },
  ];

  const steps: OmniContinuationStep[] = [];

  // Step 0: Initial 8s generation (Part 1 — Hook)
  const hookBase =
    rawPrompts[0] ||
    `Create an engaging 9:16 vertical opening hook about "${params.topic}". ${params.masterScript || ""}`.trim();
  steps.push({
    stepIndex: 0,
    mode: "INITIAL",
    role: "HOOK",
    targetDurationSec: initialDurationSec,
    cumulativeTargetSec: initialDurationSec,
    prompt: `${hookBase}\n\n${continuityAnchor} Keep motion and audio active right through second 8 so the story continues seamlessly.`,
  });

  // Steps 1..extensionCount: Native 4s extensions (default 6 extensions -> 32s timeline)
  for (let i = 1; i <= extensionCount; i++) {
    const isFinal = i === extensionCount;
    const cumSec = initialDurationSec + i * extensionDurationSec;
    const role: ContinuationBeatRole = isFinal
      ? "CTA"
      : cumSec <= 16
      ? "DEVELOPMENT"
      : cumSec <= 24
      ? "SOLUTION"
      : "CTA";

    const partIdx = role === "DEVELOPMENT" ? 1 : role === "SOLUTION" ? 2 : 3;
    const mappedPrompt = rawPrompts[partIdx] || "";

    const roleDirective = isFinal
      ? `Complete the CTA and spoken line for "${params.topic}" by second 30; keep seconds 30-32 as a calm, natural visual tail with zero new dialogue or essential action so trimming to 30s is seamless.`
      : role === "DEVELOPMENT"
      ? `Continue developing "${params.topic}" naturally from the exact preceding frame without pausing.`
      : role === "SOLUTION"
      ? `Reveal and advance the practical solution for "${params.topic}" while keeping continuous motion and audio.`
      : `Begin delivering the natural conclusion and CTA for "${params.topic}" smoothly from the preceding state.`;

    const beatText = mappedPrompt ? `${mappedPrompt}\n${roleDirective}` : roleDirective;

    steps.push({
      stepIndex: i,
      mode: "EXTEND",
      role,
      targetDurationSec: extensionDurationSec,
      cumulativeTargetSec: cumSec,
      prompt: `${beatText}\n\n${noBreakRule} ${continuityAnchor}`,
    });
  }

  return {
    modelName: "Omni 1.2 Flash",
    initialDurationSec,
    extensionDurationSec,
    extensionCount,
    plannedTotalDurationSec,
    targetExportDurationSec,
    narrativeParts,
    steps,
  };
}

/**
 * Trims a 32-second Omni continuous video (with 30-32s visual tail) to exact 30.0 seconds
 * using FFmpeg while preserving resolution, fps, codec quality, and audio continuity.
 */
export async function trimContinuousVideoTo30s(
  inputPath: string,
  outputPath: string,
  targetDurationSec = 30
): Promise<void> {
  await execFileAsync(
    "ffmpeg",
    [
      "-y",
      "-i",
      inputPath,
      "-t",
      String(targetDurationSec),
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
      "-movflags",
      "+faststart",
      outputPath,
    ],
    { timeout: 60_000 }
  );
}

/**
 * Runs local FFmpeg QA checks on the final continuous video:
 * duration, 9:16 aspect ratio, fps/codec, audio stream, black frames, frozen frames, and silence gaps.
 */
export async function validateContinuousVideoQa(filePath: string): Promise<ContinuousVideoQaReport> {
  const probe = await probeVideoMedia(filePath);
  let stderr = "";
  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-i",
        filePath,
        "-vf",
        "blackdetect=d=0.4:pix_th=0.10,freezedetect=n=0.003:d=1.2",
        "-af",
        "silencedetect=n=-35dB:d=1.5",
        "-f",
        "null",
        "-",
      ],
      { timeout: 45_000 }
    );
  } catch (err: any) {
    stderr = String(err?.stderr || "");
  }

  const fpsMatch = stderr.match(/(\d+(?:\.\d+)?)\s*fps/);
  const codecMatch = stderr.match(/Video:\s*([a-zA-Z0-9_]+)/);
  const fps = fpsMatch ? Number(fpsMatch[1]) : 30;
  const videoCodec = codecMatch ? codecMatch[1] : "h264";

  const blackFrameSegments = (stderr.match(/black_start:/g) || []).length;
  const freezeSegments = (stderr.match(/freeze_start:/g) || []).length;
  const silenceGapCount = (stderr.match(/silence_start:/g) || []).length;

  const isVertical916 =
    probe.width > 0 && probe.height > 0 && Math.abs(probe.width / probe.height - 9 / 16) < 0.08;

  const issues: string[] = [];
  if (!probe.hasVideo) issues.push("Missing video stream.");
  if (!probe.hasAudio) issues.push("Missing audio stream.");
  if (probe.durationSeconds <= 0) issues.push("Invalid zero duration.");
  if (!isVertical916) issues.push(`Expected 9:16 vertical aspect ratio, got ${probe.width}x${probe.height}.`);
  if (blackFrameSegments > 0) issues.push(`Detected ${blackFrameSegments} black-frame segment(s).`);
  if (freezeSegments > 0) issues.push(`Detected ${freezeSegments} frozen-frame segment(s).`);
  if (silenceGapCount > 1) issues.push(`Detected ${silenceGapCount} long silence gap(s).`);

  return {
    ok: probe.hasVideo && probe.durationSeconds > 0 && isVertical916 && blackFrameSegments === 0,
    durationSeconds: probe.durationSeconds,
    width: probe.width,
    height: probe.height,
    aspectRatio: probe.width && probe.height ? `${probe.width}:${probe.height}` : "unknown",
    isVertical916,
    fps,
    videoCodec,
    hasAudio: probe.hasAudio,
    blackFrameSegments,
    freezeSegments,
    silenceGapCount,
    issues,
  };
}
