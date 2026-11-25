import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { StoryboardScene, VideoLanguage } from "@/lib/video/types";

const execFileAsync = promisify(execFile);

const VOICE_BY_LANGUAGE: Record<VideoLanguage, string> = {
  en: "en-US-AriaNeural",
  hi: "hi-IN-SwaraNeural",
  mr: "mr-IN-AarohiNeural",
  "hi-en": "en-IN-NeerjaNeural",
};

function formatSrtTime(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hrs = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return (
    String(hrs).padStart(2, "0") +
    ":" +
    String(mins).padStart(2, "0") +
    ":" +
    String(secs).padStart(2, "0") +
    "," +
    String(ms).padStart(3, "0")
  );
}

/**
 * Generates an SRT subtitle track synchronized to the storyboard scenes.
 */
export function generateSrtSubtitles(storyboard: StoryboardScene[]): string {
  return storyboard
    .map((scene, idx) => {
      const start = formatSrtTime(scene.startSec);
      const end = formatSrtTime(scene.endSec);
      return `${idx + 1}\n${start} --> ${end}\n${scene.narration.trim()}`;
    })
    .join("\n\n") + "\n";
}

/**
 * Generates local voice-over audio using edge-tts (if reachable) or falls back
 * to a clean FFmpeg ambient/silent audio bed so zero-budget local rendering never blocks.
 */
export async function generateVoiceoverOrFallback(params: {
  text: string;
  language: VideoLanguage;
  outputAudioPath: string;
  durationSeconds: number;
}): Promise<{
  audioPath: string | null;
  method: "edge-tts" | "ffmpeg-silent-track" | "none";
  voice: string;
}> {
  const dir = path.dirname(params.outputAudioPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const voice = VOICE_BY_LANGUAGE[params.language] || VOICE_BY_LANGUAGE.en;

  // Attempt local edge-tts first
  try {
    await execFileAsync(
      "edge-tts",
      ["--voice", voice, "--text", params.text, "--write-media", params.outputAudioPath],
      { timeout: 20_000 }
    );
    if (fs.existsSync(params.outputAudioPath) && fs.statSync(params.outputAudioPath).size > 0) {
      return { audioPath: params.outputAudioPath, method: "edge-tts", voice };
    }
  } catch {
    /* Fall back to FFmpeg silent/clean audio track if offline */
  }

  // Fallback: generate a clean silent AAC/MP3 track via FFmpeg so MP4 audio stream is valid
  try {
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=stereo",
        "-t",
        String(params.durationSeconds),
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        params.outputAudioPath,
      ],
      { timeout: 15_000 }
    );
    if (fs.existsSync(params.outputAudioPath)) {
      return { audioPath: params.outputAudioPath, method: "ffmpeg-silent-track", voice: "silent-bed" };
    }
  } catch {
    /* ignore */
  }

  return { audioPath: null, method: "none", voice };
}
