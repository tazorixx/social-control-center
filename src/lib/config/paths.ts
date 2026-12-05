import fs from "node:fs";
import path from "node:path";

/**
 * Central place for every machine-specific filesystem path.
 *
 * Each value can be overridden in `.env.local`. When a variable is not set:
 *  - on Windows the historical defaults under `HERMES_ROOT` (default `D:\Hermes`) are used,
 *    so the existing Tazorixx PC keeps working with no configuration change;
 *  - on any other OS everything lives under `<project>/data/hermes`.
 *
 * Values are read on every call (not cached) so tests and long-running
 * processes pick up environment changes.
 */

const isWindows = process.platform === "win32";

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

// Use the platform's own path rules so Windows defaults stay backslash paths.
const p = isWindows ? path.win32 : path;

/** Root folder for browser profiles, downloads and the research lab. */
export function hermesRoot(): string {
  return env("HERMES_ROOT") ?? (isWindows ? "D:\\Hermes" : path.resolve(process.cwd(), "data", "hermes"));
}

export function geminiProfileDir(): string {
  return env("GEMINI_BROWSER_PROFILE_DIR") ?? p.join(hermesRoot(), "gemini-creative-profile");
}

/** Parent folder for additional Gemini account profiles. */
export function geminiProfilesRoot(): string {
  return env("GEMINI_PROFILES_ROOT") ?? p.join(hermesRoot(), "gemini-profiles");
}

export function geminiDownloadDir(): string {
  return env("GEMINI_DOWNLOAD_DIR") ?? p.join(hermesRoot(), "gemini-downloads");
}

export function chatgptProfileDir(): string {
  return env("CHATGPT_BROWSER_PROFILE_DIR") ?? p.join(hermesRoot(), "chatgpt-creative-profile");
}

export function instagramProfileDir(): string {
  return env("IG_RESEARCH_PROFILE_DIR") ?? p.join(hermesRoot(), "instagram-research-profile");
}

/** Python research lab (yt-dlp, video analysis helpers). */
export function researchLabDir(): string {
  return env("RESEARCH_LAB_DIR") ?? p.join(hermesRoot(), "social-research-lab");
}

function venvBin(executable: string): string {
  return isWindows
    ? p.join(researchLabDir(), ".venv", "Scripts", `${executable}.exe`)
    : p.join(researchLabDir(), ".venv", "bin", executable);
}

export function researchLabPython(): string {
  return env("RESEARCH_LAB_PYTHON") ?? venvBin("python");
}

export function ytDlpExecutable(): string {
  return env("YTDLP_PATH") ?? venvBin("yt-dlp");
}

/** edge-tts CLI: configured path, then the research lab venv, then `edge-tts` on PATH. */
export function edgeTtsExecutable(): string {
  const configured = env("EDGE_TTS_BIN");
  if (configured && fs.existsSync(/*turbopackIgnore: true*/ configured)) return configured;
  const labBin = venvBin("edge-tts");
  if (fs.existsSync(/*turbopackIgnore: true*/ labBin)) return labBin;
  return "edge-tts";
}

/**
 * Chromium used for the persistent Gemini / ChatGPT / Instagram profiles.
 * Unset = let Playwright use its own bundled browser.
 * `IG_CHROMIUM_EXECUTABLE` is the historical name and is still honoured.
 */
export function chromiumExecutable(): string | undefined {
  return env("CHROMIUM_EXECUTABLE") ?? env("IG_CHROMIUM_EXECUTABLE");
}

/** Tesseract OCR binary. Falls back to the standard Windows install location, then `tesseract` on PATH. */
export function tesseractCandidates(): string[] {
  const configured = env("TESSERACT_PATH");
  if (configured) return [configured];
  return isWindows ? ["C:\\Program Files\\Tesseract-OCR\\tesseract.exe", "tesseract"] : ["tesseract"];
}
