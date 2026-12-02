import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";

const SETTINGS_PATH = path.resolve(process.cwd(), "data", "browser_settings.json");

export function isSilentBrowserMode(): boolean {
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf-8"));
      if (typeof parsed?.silentMode === "boolean") return parsed.silentMode;
    }
  } catch {
    /* default true */
  }
  return true;
}

export function setSilentBrowserMode(enabled: boolean): { silentMode: boolean } {
  fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify({ silentMode: enabled }, null, 2), "utf-8");
  return { silentMode: enabled };
}

export async function setChromiumWindowState(
  ctx: BrowserContext,
  page: Page | undefined,
  windowState: "minimized" | "normal"
): Promise<boolean> {
  try {
    const targetPage = page || ctx.pages().find((p) => !p.isClosed());
    if (!targetPage) return false;
    const cdp = await ctx.newCDPSession(targetPage);
    const { windowId } = (await cdp.send("Browser.getWindowForTarget")) as { windowId: number };
    await cdp.send("Browser.setWindowBounds", {
      windowId,
      bounds: { windowState },
    });
    if (windowState === "normal") {
      await targetPage.bringToFront().catch(() => {});
    }
    await cdp.detach().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function setCdpPortWindowState(
  port: number,
  windowState: "minimized" | "normal"
): Promise<boolean> {
  try {
    const { chromium } = await import("playwright");
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1500 });
    const ctx = browser.contexts()[0];
    if (!ctx) {
      await browser.close().catch(() => {});
      return false;
    }
    const ok = await setChromiumWindowState(ctx, undefined, windowState);
    await browser.close().catch(() => {});
    return ok;
  } catch {
    return false;
  }
}
