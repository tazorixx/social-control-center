import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { StoryboardScene, VideoLanguage } from "@/lib/video/types";

const execFileAsync = promisify(execFile);

function resolveEdgeTtsBinary(): string {
  const configured = process.env.EDGE_TTS_BIN?.trim();
  if (configured && fs.existsSync(/*turbopackIgnore: true*/ configured)) return configured;
  const localLabBin = path.resolve(process.cwd(), "..", "social-research-lab", ".venv", "Scripts", "edge-tts.exe");
  if (fs.existsSync(/*turbopackIgnore: true*/ localLabBin)) return localLabBin;
  return "edge-tts";
}

const VOICE_BY_LANGUAGE: Record<VideoLanguage, string> = {
  en: "en-IN-NeerjaNeural",
  hi: "hi-IN-SwaraNeural",
  mr: "mr-IN-AarohiNeural",
  "hi-en": "en-IN-PrabhatNeural",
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

function formatAssTime(seconds: number): string {
  const totalCs = Math.max(0, Math.round(seconds * 100));
  const hrs = Math.floor(totalCs / 360_000);
  const mins = Math.floor((totalCs % 360_000) / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function segmentCueLines(text: string, maxCharsPerLine = 28): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const cues: string[] = [];
  let line1 = "";
  let line2 = "";
  for (const w of words) {
    if (!line1) {
      line1 = w;
    } else if ((line1 + " " + w).length <= maxCharsPerLine && !line2) {
      line1 += " " + w;
    } else if (!line2) {
      line2 = w;
    } else if ((line2 + " " + w).length <= maxCharsPerLine) {
      line2 += " " + w;
    } else {
      cues.push(line2 ? `${line1}\\N${line2}` : line1);
      line1 = w;
      line2 = "";
    }
  }
  if (line1) cues.push(line2 ? `${line1}\\N${line2}` : line1);
  return cues;
}

/**
 * Generates resolution-aware ASS subtitles with explicit PlayResX/PlayResY,
 * safe margins, max 2 lines per cue, and short natural phrase segmentation.
 */
export function generateSafeAssSubtitles(params: {
  storyboard: Array<{ startSec: number; endSec: number; narration: string }>;
  width?: number;
  height?: number;
  highlightKeyword?: string;
}): string {
  const width = params.width || 1080;
  const height = params.height || 1920;
  const fontSize = Math.round(height * 0.025); // 48px on 1080x1920
  const marginH = Math.round(width * 0.07);  // 76px
  const marginV = Math.round(height * 0.14); // 268px above bottom UI

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,Arial,${fontSize},&H00FFFFFF,&H0000BFFF,&H000F172A,&H900F172A,-1,0,0,0,100,100,0,0,1,3,1,2,${marginH},${marginH},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const dialogues: string[] = [];
  for (const scene of params.storyboard) {
    const cues = segmentCueLines(scene.narration || "");
    if (cues.length === 0) continue;
    const dur = Math.max(0.5, scene.endSec - scene.startSec);
    const step = dur / cues.length;
    cues.forEach((cue, i) => {
      const s = formatAssTime(scene.startSec + i * step);
      const e = formatAssTime(scene.startSec + (i + 1) * step);
      let styled = cue;
      if (params.highlightKeyword) {
        const kw = params.highlightKeyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        styled = styled.replace(
          new RegExp(`(${kw})`, "gi"),
          "{\\c&H000BF59E&}$1{\\c&H00FFFFFF&}"
        );
      }
      dialogues.push(`Dialogue: 0,${s},${e},Default,,0,0,0,,{\\fad(120,120)}${styled}`);
    });
  }

  return [...header, ...dialogues, ""].join("\n");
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

export interface LocalVoiceoverResult {
  audioPath: string | null;
  method: "edge-tts" | "windows-sapi5" | "text-led-fallback" | "none";
  providerType: "network-neural-tts" | "offline-local-sapi5" | "silent-fallback";
  voice: string;
  voiceSupported: boolean;
  speakingSpeed: number;
  actualSpeechDurationSec?: number;
  subtitleVtt?: string | null;
  fallbackReason?: string;
}

/**
 * Generates real spoken voiceover audio for supported languages (English, Indian English,
 * Hindi, Marathi, Hinglish) using edge-tts (network neural TTS) or Windows SAPI5 (offline
 * local English), captures actual VTT word/cue timing when available, and honestly reports
 * text-led fallback if both fail.
 */
export async function synthesizeLocalVoiceover(params: {
  text: string;
  language: VideoLanguage;
  voiceName?: string;
  speakingSpeed?: number;
  outputAudioPath: string;
  durationSeconds: number;
  forceFailTts?: boolean;
}): Promise<LocalVoiceoverResult> {
  const dir = path.dirname(params.outputAudioPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const speed = Math.max(0.7, Math.min(1.4, params.speakingSpeed ?? 1.0));
  const requestedVoice = params.voiceName?.trim() || VOICE_BY_LANGUAGE[params.language] || "Microsoft Zira";

  if (!params.forceFailTts) {
    // 1. Try edge-tts (supports hi-IN, mr-IN, en-IN, hi-en; network-based neural TTS)
    const edgeBin = resolveEdgeTtsBinary();
    const edgeVoice =
      requestedVoice.includes("Neural")
        ? requestedVoice
        : VOICE_BY_LANGUAGE[params.language] || VOICE_BY_LANGUAGE.en;
    const ratePct = Math.round((speed - 1.0) * 100);
    const rateArg = `${ratePct >= 0 ? "+" : ""}${ratePct}%`;
    const rawMp3 = `${params.outputAudioPath}.mp3`;
    const rawVtt = `${params.outputAudioPath}.vtt`;
    try {
      await execFileAsync(
        edgeBin,
        [
          "--voice",
          edgeVoice,
          `--rate=${rateArg}`,
          "--text",
          params.text.slice(0, 1800),
          "--write-media",
          rawMp3,
          "--write-subtitles",
          rawVtt,
        ],
        { timeout: 25_000 }
      );
      if (fs.existsSync(rawMp3) && fs.statSync(rawMp3).size > 256) {
        let actualSpeechDurationSec: number | undefined;
        try {
          await execFileAsync("ffmpeg", ["-i", rawMp3], { timeout: 8000 });
        } catch (durErr: any) {
          const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(String(durErr?.stderr || ""));
          if (m) actualSpeechDurationSec = Number((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])).toFixed(2));
        }

        const subtitleVtt = fs.existsSync(rawVtt) ? fs.readFileSync(rawVtt, "utf8") : null;
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-i",
            rawMp3,
            "-af",
            `apad=whole_dur=${params.durationSeconds}`,
            "-t",
            String(params.durationSeconds),
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            params.outputAudioPath,
          ],
          { timeout: 20_000 }
        );
        try {
          if (fs.existsSync(rawMp3)) fs.rmSync(rawMp3, { force: true });
          if (fs.existsSync(rawVtt)) fs.rmSync(rawVtt, { force: true });
        } catch {
          /* ignore */
        }
        if (fs.existsSync(params.outputAudioPath) && fs.statSync(params.outputAudioPath).size > 0) {
          return {
            audioPath: params.outputAudioPath,
            method: "edge-tts",
            providerType: "network-neural-tts",
            voice: edgeVoice,
            voiceSupported: true,
            speakingSpeed: speed,
            actualSpeechDurationSec,
            subtitleVtt,
          };
        }
      }
    } catch {
      try {
        if (fs.existsSync(rawMp3)) fs.rmSync(rawMp3, { force: true });
        if (fs.existsSync(rawVtt)) fs.rmSync(rawVtt, { force: true });
      } catch {
        /* ignore */
      }
    }

    // 2. Offline fallback: Windows SAPI5 for English / Hinglish
    if (process.platform === "win32" && (params.language === "en" || params.language === "hi-en")) {
      const wavPath = `${params.outputAudioPath}.wav`;
      const sapiRate = Math.max(-5, Math.min(5, Math.round((speed - 1.0) * 10)));
      const safeVoice = requestedVoice.replace(/[^a-zA-Z0-9 _-]/g, "") || "Microsoft Zira";
      const safeText = params.text.replace(/[\r\n]+/g, " ").replace(/'/g, " ").slice(0, 1200);
      const psScript = [
        "Add-Type -AssemblyName System.Speech;",
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;",
        `$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Name -like '*${safeVoice}*' } | Select-Object -First 1;`,
        "if ($v) { $s.SelectVoice($v.VoiceInfo.Name) };",
        `$s.Rate = ${sapiRate};`,
        `$s.SetOutputToWaveFile('${wavPath.replace(/'/g, "''")}');`,
        `$s.Speak('${safeText}');`,
        "$s.Dispose();",
      ].join(" ");

      try {
        await execFileAsync("powershell", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
          timeout: 25_000,
        });
        if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 256) {
          await execFileAsync(
            "ffmpeg",
            [
              "-y",
              "-i",
              wavPath,
              "-af",
              `apad=whole_dur=${params.durationSeconds}`,
              "-t",
              String(params.durationSeconds),
              "-c:a",
              "aac",
              "-b:a",
              "128k",
              params.outputAudioPath,
            ],
            { timeout: 20_000 }
          );
          try {
            fs.rmSync(wavPath, { force: true });
          } catch {
            /* ignore */
          }
          if (fs.existsSync(params.outputAudioPath) && fs.statSync(params.outputAudioPath).size > 0) {
            return {
              audioPath: params.outputAudioPath,
              method: "windows-sapi5",
              providerType: "offline-local-sapi5",
              voice: safeVoice,
              voiceSupported: true,
              speakingSpeed: speed,
            };
          }
        }
      } catch {
        try {
          if (fs.existsSync(wavPath)) fs.rmSync(wavPath, { force: true });
        } catch {
          /* ignore */
        }
      }
    }
  }

  // 3. Honest text-led fallback (never falsely claim silent AAC is spoken voiceover)
  const fallbackReason =
    params.forceFailTts
      ? "Voiceover provider intentionally disabled/failed; using text-led video fallback."
      : `No spoken TTS voice available for language "${params.language}"; using text-led video fallback with silent AAC bed.`;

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
      return {
        audioPath: params.outputAudioPath,
        method: "text-led-fallback",
        providerType: "silent-fallback",
        voice: "text-led-silent-bed",
        voiceSupported: false,
        speakingSpeed: speed,
        fallbackReason,
      };
    }
  } catch {
    /* ignore */
  }

  return {
    audioPath: null,
    method: "none",
    providerType: "silent-fallback",
    voice: requestedVoice,
    voiceSupported: false,
    speakingSpeed: speed,
    fallbackReason,
  };
}
