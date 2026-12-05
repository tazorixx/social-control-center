import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { researchLabPython } from "@/lib/config/paths";

const execFileAsync = promisify(execFile);
const LAB_PYTHON = researchLabPython();
const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv"]);

export interface AnalyzedVideoScene {
  sceneIndex: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  motionIntensity: number;
}

export interface AnalyzedVideoResult {
  sha256Hash: string;
  filePath: string;
  cacheHit: boolean;
  analysisDurationMs: number;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: string;
  fps: number;
  transcriptSegments: Array<{ start: number; end: number; text: string }>;
  scenes: AnalyzedVideoScene[];
  hook1s: string;
  hook3s: string;
  hook5s: string;
  motionIntensity: number;
  editingPace: number;
  storytellingStructure: string;
  ctaDetected: boolean;
}

export interface CandidateClipSegment {
  assetId: string;
  filePath: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  sceneDescription: string;
  topicRelevance: number;
  visualQuality: number;
  audioAvailable: boolean;
  reuseAuthorized: boolean;
  role: "opening_hook" | "product_demo" | "problem_explanation" | "b_roll" | "closing_sequence";
  reason: string;
}

export function validateSafeLocalVideoPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes("\0")) {
    throw new Error("Invalid video file path.");
  }
  const resolved = path.resolve(trimmed);
  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_VIDEO_EXTS.has(ext)) {
    throw new Error(`Unsupported video extension "${ext}". Allowed: .mp4, .mov, .webm, .mkv`);
  }
  if (!fs.existsSync(/*turbopackIgnore: true*/ resolved)) {
    throw new Error(`Authorized video file not found: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error("Video file is empty or not a regular file.");
  }
  return resolved;
}

export function computeFileSha256(filePath: string): string {
  const hash = createHash("sha256");
  const buf = fs.readFileSync(filePath);
  hash.update(buf);
  return hash.digest("hex");
}

export async function detectVideoEncoder(): Promise<{
  encoder: string;
  hardwareAccelerated: boolean;
  availableEncoders: string[];
}> {
  try {
    const { stdout } = await execFileAsync("ffmpeg", ["-hide_banner", "-encoders"], {
      timeout: 8000,
    });
    const candidates = ["h264_nvenc", "h264_qsv", "h264_amf"].filter((e) => stdout.includes(e));
    return {
      encoder: "libx264", // Default to libx264 unless verified working on device; candidates reported accurately
      hardwareAccelerated: false,
      availableEncoders: candidates,
    };
  } catch {
    return { encoder: "libx264", hardwareAccelerated: false, availableEncoders: [] };
  }
}

export async function analyzeAuthorizedVideoCached(
  rawVideoPath: string
): Promise<AnalyzedVideoResult> {
  const startMs = Date.now();
  const filePath = validateSafeLocalVideoPath(rawVideoPath);
  const sha256Hash = computeFileSha256(filePath);

  const db = getDb();
  const cached = db
    .prepare("SELECT * FROM video_analysis_cache WHERE sha256_hash = ?")
    .get(sha256Hash) as any;

  if (cached) {
    return {
      sha256Hash,
      filePath,
      cacheHit: true,
      analysisDurationMs: Date.now() - startMs,
      durationSec: Number(cached.duration_sec || 0),
      width: Number(cached.width || 1080),
      height: Number(cached.height || 1920),
      aspectRatio: String(cached.aspect_ratio || "9:16"),
      fps: Number(cached.fps || 30),
      transcriptSegments: JSON.parse(cached.transcript_json || "[]"),
      scenes: JSON.parse(cached.scenes_json || "[]"),
      hook1s: String(cached.hook_1s || ""),
      hook3s: String(cached.hook_3s || ""),
      hook5s: String(cached.hook_5s || ""),
      motionIntensity: Number(cached.motion_intensity || 0),
      editingPace: Number(cached.editing_pace || 0),
      storytellingStructure: String(cached.storytelling_structure || "hook-value-cta"),
      ctaDetected: Boolean(cached.cta_detected),
    };
  }

  let durationSec = 4;
  let width = 1080;
  let height = 1920;
  let fps = 30;
  let scenes: AnalyzedVideoScene[] = [];
  let transcriptSegments: Array<{ start: number; end: number; text: string }> = [];
  let motionIntensity = 0.4;

  // Probe via ffmpeg -i (works even when ffprobe is not on PATH)
  try {
    let stderr = "";
    try {
      await execFileAsync("ffmpeg", ["-i", filePath], { timeout: 10_000 });
    } catch (err: any) {
      stderr = String(err?.stderr || "");
    }
    const durMatch = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
    if (durMatch) {
      durationSec =
        Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
    }
    const dimMatch = /\b(\d{3,4})x(\d{3,4})\b/.exec(stderr);
    if (dimMatch) {
      width = Number(dimMatch[1]);
      height = Number(dimMatch[2]);
    }
    const fpsMatch = /(\d+(?:\.\d+)?)\s*fps/.exec(stderr);
    if (fpsMatch) {
      fps = Math.round(Number(fpsMatch[1]));
    }
  } catch {
    /* keep defaults */
  }

  // Run PySceneDetect + OpenCV + Faster Whisper via research lab venv if present
  if (fs.existsSync(/*turbopackIgnore: true*/ LAB_PYTHON)) {
    const pyScript = `
import json, sys, cv2
from scenedetect import open_video, SceneManager
from scenedetect.detectors import ContentDetector
from faster_whisper import WhisperModel

path = sys.argv[1]
cap = cv2.VideoCapture(path)
fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
frame_count = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1080)
h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 1920)
dur = float(frame_count / fps) if fps > 0 and frame_count > 0 else 0.0

# Sample motion intensity via frame diff
prev = None
diffs = []
step = max(1, int(fps // 2))
idx = 0
while idx < min(frame_count, fps * 20):
    cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
    ok, frame = cap.read()
    if not ok:
        break
    gray = cv2.cvtColor(cv2.resize(frame, (160, 160)), cv2.COLOR_BGR2GRAY)
    if prev is not None:
        diffs.append(float(cv2.absdiff(gray, prev).mean()) / 255.0)
    prev = gray
    idx += step
cap.release()
motion = round(sum(diffs) / len(diffs), 3) if diffs else 0.25

scenes_out = []
try:
    video = open_video(path)
    sm = SceneManager()
    sm.add_detector(ContentDetector(threshold=27.0))
    sm.detect_scenes(video)
    for i, (s, e) in enumerate(sm.get_scene_list()):
        s_sec = round(s.get_seconds(), 2)
        e_sec = round(e.get_seconds(), 2)
        scenes_out.append({
            "sceneIndex": i,
            "startSec": s_sec,
            "endSec": e_sec,
            "durationSec": round(max(0.2, e_sec - s_sec), 2),
            "motionIntensity": motion
        })
except Exception:
    pass

if not scenes_out and dur > 0:
    scenes_out = [{"sceneIndex": 0, "startSec": 0.0, "endSec": round(dur, 2), "durationSec": round(dur, 2), "motionIntensity": motion}]

segs_out = []
try:
    model = WhisperModel("tiny", device="cpu", compute_type="int8")
    segments, _ = model.transcribe(path, beam_size=1)
    for seg in segments:
        txt = (seg.text or "").strip()
        if txt:
            segs_out.append({"start": round(seg.start, 2), "end": round(seg.end, 2), "text": txt})
except Exception:
    pass

print(json.dumps({
    "durationSec": round(dur, 2),
    "width": w,
    "height": h,
    "fps": round(fps, 2),
    "motionIntensity": motion,
    "scenes": scenes_out,
    "transcriptSegments": segs_out
}))
`;
    try {
      const { stdout } = await execFileAsync(LAB_PYTHON, ["-c", pyScript, filePath], {
        timeout: 45_000,
      });
      const parsed = JSON.parse(stdout.trim());
      if (parsed.durationSec > 0) durationSec = parsed.durationSec;
      if (parsed.width > 0) width = parsed.width;
      if (parsed.height > 0) height = parsed.height;
      if (parsed.fps > 0) fps = Math.round(parsed.fps);
      if (typeof parsed.motionIntensity === "number") motionIntensity = parsed.motionIntensity;
      if (Array.isArray(parsed.scenes) && parsed.scenes.length > 0) scenes = parsed.scenes;
      if (Array.isArray(parsed.transcriptSegments)) transcriptSegments = parsed.transcriptSegments;
    } catch {
      /* fallback to ffmpeg metadata */
    }
  }

  if (scenes.length === 0) {
    scenes = [
      {
        sceneIndex: 0,
        startSec: 0,
        endSec: Number(durationSec.toFixed(2)),
        durationSec: Number(durationSec.toFixed(2)),
        motionIntensity,
      },
    ];
  }

  const hook1s = transcriptSegments
    .filter((s) => s.start <= 1.2)
    .map((s) => s.text)
    .join(" ")
    .trim();
  const hook3s = transcriptSegments
    .filter((s) => s.start <= 3.2)
    .map((s) => s.text)
    .join(" ")
    .trim();
  const hook5s = transcriptSegments
    .filter((s) => s.start <= 5.2)
    .map((s) => s.text)
    .join(" ")
    .trim();

  const fullTranscript = transcriptSegments.map((s) => s.text).join(" ").toLowerCase();
  const ctaDetected = /(follow|dm|comment|link in bio|save|share|book|call|visit)/i.test(
    fullTranscript
  );
  const editingPace = durationSec > 0 ? Number(((scenes.length / durationSec) * 60).toFixed(1)) : 0;
  const aspectRatio = width > height ? "16:9" : width === height ? "1:1" : "9:16";
  const storytellingStructure =
    scenes.length >= 3 ? "hook -> problem/demo -> payoff/cta" : "single-beat visual opener";

  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR REPLACE INTO video_analysis_cache (
      sha256_hash, file_path, duration_sec, width, height, aspect_ratio, fps,
      transcript_json, scenes_json, hook_1s, hook_3s, hook_5s,
      motion_intensity, editing_pace, storytelling_structure, cta_detected, analyzed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sha256Hash,
    filePath,
    durationSec,
    width,
    height,
    aspectRatio,
    fps,
    JSON.stringify(transcriptSegments),
    JSON.stringify(scenes),
    hook1s,
    hook3s,
    hook5s,
    motionIntensity,
    editingPace,
    storytellingStructure,
    ctaDetected ? 1 : 0,
    now
  );

  return {
    sha256Hash,
    filePath,
    cacheHit: false,
    analysisDurationMs: Date.now() - startMs,
    durationSec,
    width,
    height,
    aspectRatio,
    fps,
    transcriptSegments,
    scenes,
    hook1s,
    hook3s,
    hook5s,
    motionIntensity,
    editingPace,
    storytellingStructure,
    ctaDetected,
  };
}

export function selectClipsFromAnalysis(params: {
  analysis: AnalyzedVideoResult;
  assetId: string;
  reuseAuthorized: boolean;
  maxClips?: number;
}): CandidateClipSegment[] {
  const roles: CandidateClipSegment["role"][] = [
    "opening_hook",
    "product_demo",
    "b_roll",
    "closing_sequence",
  ];
  const maxClips = params.maxClips ?? 3;
  return params.analysis.scenes.slice(0, maxClips).map((scene, idx) => {
    const role = roles[idx % roles.length];
    return {
      assetId: params.assetId,
      filePath: params.analysis.filePath,
      startSec: scene.startSec,
      endSec: scene.endSec,
      durationSec: Math.max(1, Math.min(6, scene.durationSec)),
      sceneDescription: `Scene ${idx + 1} (${scene.startSec}s–${scene.endSec}s, motion=${scene.motionIntensity})`,
      topicRelevance: 0.85,
      visualQuality: params.analysis.width >= 720 ? 0.9 : 0.7,
      audioAvailable: params.analysis.transcriptSegments.length > 0,
      reuseAuthorized: params.reuseAuthorized,
      role,
      reason: params.reuseAuthorized
        ? `Authorized clip selected for ${role} based on scene boundary & motion`
        : `Inspiration-only reference; replaced with original Bang Motion visual`,
    };
  });
}

export async function extractClipWithFfmpeg(params: {
  sourcePath: string;
  startSec: number;
  durationSec: number;
  outputPath: string;
  width: number;
  height: number;
  fps: number;
}): Promise<string> {
  const safeSrc = validateSafeLocalVideoPath(params.sourcePath);
  const dir = path.dirname(params.outputPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  await execFileAsync(
    "ffmpeg",
    [
      "-y",
      "-ss",
      String(Math.max(0, params.startSec)),
      "-t",
      String(Math.max(1, params.durationSec)),
      "-i",
      safeSrc,
      "-filter_complex",
      `[0:v]scale=${params.width}:${params.height}:force_original_aspect_ratio=increase,crop=${params.width}:${params.height},gblur=sigma=24[bg];[0:v]scale=${params.width}:${params.height}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,fps=${params.fps}[outv]`,
      "-map",
      "[outv]",
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-pix_fmt",
      "yuv420p",
      params.outputPath,
    ],
    { timeout: 30_000 }
  );

  return params.outputPath;
}
