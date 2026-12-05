import { describe, it, expect, afterEach, vi } from "vitest";
import path from "node:path";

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

afterEach(() => {
  Object.defineProperty(process, "platform", { value: realPlatform });
  vi.unstubAllEnvs();
});

describe("machine path configuration", () => {
  it("keeps the historical D:\\Hermes defaults on Windows when nothing is configured", async () => {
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
