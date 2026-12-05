import { describe, it, expect, afterEach, vi } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

const realPlatform = process.platform;
const VARS = [
  "HERMES_ROOT", "GEMINI_BROWSER_PROFILE_DIR", "GEMINI_DOWNLOAD_DIR", "GEMINI_PROFILES_ROOT",
  "CHATGPT_BROWSER_PROFILE_DIR", "IG_RESEARCH_PROFILE_DIR", "RESEARCH_LAB_DIR", "RESEARCH_LAB_PYTHON",
  "YTDLP_PATH", "CHROMIUM_EXECUTABLE", "IG_CHROMIUM_EXECUTABLE", "TESSERACT_PATH",
];

async function loadPaths(platform: NodeJS.Platform, env: Record<string, string> = {}) {
  vi.resetModules();
  Object.defineProperty(process, "platform", { value: platform });
  for (const name of VARS) vi.stubEnv(name, "");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("@/lib/config/paths");
}

/** Pretend D:\\Hermes exists (or not) without touching the real disk. */
function fakeLegacyRoot(exists: boolean) {
  const real = fs.existsSync;
  vi.spyOn(fs, "existsSync").mockImplementation((p) => (String(p) === "D:\\Hermes" ? exists : real(p)));
}

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(process, "platform", { value: realPlatform });
  vi.unstubAllEnvs();
});

describe("machine path configuration", () => {
  it("keeps the historical D:\\Hermes defaults on Windows when that folder exists", async () => {
    fakeLegacyRoot(true);
    const p = await loadPaths("win32");
    expect(p.hermesRoot()).toBe("D:\\Hermes");
    expect(p.geminiProfileDir()).toBe("D:\\Hermes\\gemini-creative-profile");
    expect(p.geminiDownloadDir()).toBe("D:\\Hermes\\gemini-downloads");
    expect(p.geminiProfilesRoot()).toBe("D:\\Hermes\\gemini-profiles");
    expect(p.chatgptProfileDir()).toBe("D:\\Hermes\\chatgpt-creative-profile");
    expect(p.instagramProfileDir()).toBe("D:\\Hermes\\instagram-research-profile");
    expect(p.researchLabPython()).toBe("D:\\Hermes\\social-research-lab\\.venv\\Scripts\\python.exe");
    expect(p.ytDlpExecutable()).toBe("D:\\Hermes\\social-research-lab\\.venv\\Scripts\\yt-dlp.exe");
    expect(p.chromiumExecutable()).toBeUndefined();
  });

  it("falls back to the project's data folder on a Windows PC without D:\\Hermes", async () => {
    fakeLegacyRoot(false);
    const p = await loadPaths("win32");
    expect(p.hermesRoot()).toBe(path.win32.resolve(process.cwd(), "data", "hermes"));
    expect(p.hermesRoot().endsWith("data\\hermes")).toBe(true);
    expect(p.geminiDownloadDir().endsWith("data\\hermes\\gemini-downloads")).toBe(true);
  });

  it("ensureDir never throws when a folder cannot be created", async () => {
    const p = await loadPaths("linux");
    const blocker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "paths-")), "file");
    fs.writeFileSync(blocker, "x");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(p.ensureDir(path.join(blocker, "child"))).toBe(false);
    const ok = path.join(path.dirname(blocker), "made");
    expect(p.ensureDir(ok)).toBe(true);
    expect(fs.existsSync(ok)).toBe(true);
  });

  it("uses project-local folders on other operating systems", async () => {
    const p = await loadPaths("linux");
    const root = path.resolve(process.cwd(), "data", "hermes");
    expect(p.hermesRoot()).toBe(root);
    expect(p.geminiDownloadDir()).toBe(path.join(root, "gemini-downloads"));
    expect(p.researchLabPython()).toBe(path.join(root, "social-research-lab", ".venv", "bin", "python"));
  });

  it("honours HERMES_ROOT and per-path overrides, including the legacy Chromium variable", async () => {
    const p = await loadPaths("win32", {
      HERMES_ROOT: "E:\\Tazorixx",
      GEMINI_DOWNLOAD_DIR: "F:\\Downloads\\gemini",
      IG_CHROMIUM_EXECUTABLE: "C:\\chrome\\chrome.exe",
    });
    expect(p.geminiProfileDir()).toBe("E:\\Tazorixx\\gemini-creative-profile");
    expect(p.geminiDownloadDir()).toBe("F:\\Downloads\\gemini");
    expect(p.chromiumExecutable()).toBe("C:\\chrome\\chrome.exe");
  });
});
