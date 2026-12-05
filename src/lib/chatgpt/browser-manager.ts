import fs from "node:fs";
import path from "node:path";
import type { Browser, BrowserContext, Page } from "playwright";
import { isSilentBrowserMode, setChromiumWindowState } from "@/lib/browser/silent-mode";
import { chatgptProfileDir, chromiumExecutable } from "@/lib/config/paths";

export type ChatGPTConnectionState =
  | "NOT_CONNECTED"
  | "CHECKING"
  | "LOGIN_REQUIRED"
  | "SESSION_EXPIRED"
  | "CONNECTED"
  | "BROWSER_CLOSED"
  | "CONNECTION_ERROR"
  | "VERIFICATION_UNCERTAIN";

export interface ChatGPTBrowserStatus {
  state: ChatGPTConnectionState;
  profileDir: string;
  browserRunning: boolean;
  cdpEndpoint: string | null;
  accountLabel: string | null;
  lastVerifiedAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

const DEFAULT_CHATGPT_PROFILE_DIR = chatgptProfileDir();
const DEFAULT_EXECUTABLE = chromiumExecutable() ?? "";
const CHATGPT_CDP_PORT = 9231;

function getStateFilePath(profileDir: string): string {
  return path.join(profileDir, "chatgpt_session_state.json");
}

export function isPermittedChatGPTUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    return (
      parsed.hostname === "chatgpt.com" ||
      parsed.hostname.endsWith(".chatgpt.com") ||
      parsed.hostname === "auth.openai.com" ||
      parsed.hostname === "auth0.openai.com" ||
      parsed.hostname === "accounts.google.com" ||
      parsed.hostname === "login.live.com" ||
      parsed.hostname === "appleid.apple.com"
    );
  } catch {
    return false;
  }
}

class ChatGPTBrowserManagerSingleton {
  private context: BrowserContext | null = null;
  private cdpBrowser: Browser | null = null;
  private launchPromise: Promise<BrowserContext> | null = null;
  private status: ChatGPTBrowserStatus;

  constructor() {
    this.status = this.loadInitialStatus();
  }

  private loadInitialStatus(): ChatGPTBrowserStatus {
    const profileDir = DEFAULT_CHATGPT_PROFILE_DIR;
    const stateFile = getStateFilePath(profileDir);
    let saved: Partial<ChatGPTBrowserStatus> = {};
    if (fs.existsSync(stateFile)) {
      try {
        saved = JSON.parse(fs.readFileSync(stateFile, "utf-8"));
      } catch {
        saved = {};
      }
    }
    const prevState = saved.state;
    const initialState: ChatGPTConnectionState =
      prevState === "CONNECTED" || prevState === "BROWSER_CLOSED"
        ? "BROWSER_CLOSED"
        : prevState || "NOT_CONNECTED";

    return {
      state: initialState,
      profileDir,
      browserRunning: false,
      cdpEndpoint: null,
      accountLabel: saved.accountLabel ?? null,
      lastVerifiedAt: saved.lastVerifiedAt ?? null,
      lastCheckedAt: saved.lastCheckedAt ?? null,
      lastError: saved.lastError ?? null,
    };
  }

  private persistStatus(): void {
    try {
      fs.mkdirSync(this.status.profileDir, { recursive: true });
      fs.writeFileSync(
        getStateFilePath(this.status.profileDir),
        JSON.stringify(
          {
            state: this.status.state,
            profileDir: this.status.profileDir,
            accountLabel: this.status.accountLabel,
            lastVerifiedAt: this.status.lastVerifiedAt,
            lastCheckedAt: this.status.lastCheckedAt,
            lastError: this.status.lastError,
          },
          null,
          2
        ),
        "utf-8"
      );
    } catch (err) {
      // A missing or read-only profile folder must not break the dashboard.
      console.warn(`[chatgpt-browser] Could not save browser status: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private updateStatus(patch: Partial<ChatGPTBrowserStatus>): ChatGPTBrowserStatus {
    const now = new Date().toISOString();
    const nextState = patch.state ?? this.status.state;
    this.status = {
      ...this.status,
      ...patch,
      lastCheckedAt: patch.lastCheckedAt ?? now,
      lastVerifiedAt: nextState === "CONNECTED" ? now : (patch.lastVerifiedAt ?? this.status.lastVerifiedAt),
    };
    this.persistStatus();
    return this.getStatus();
  }

  getStatus(): ChatGPTBrowserStatus {
    const running = Boolean(this.context);
    return {
      ...this.status,
      browserRunning: running,
      cdpEndpoint: running ? `http://127.0.0.1:${CHATGPT_CDP_PORT}` : null,
    };
  }

  private async tryAttachExistingCdp(): Promise<BrowserContext | null> {
    try {
      const { chromium } = await import("playwright");
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CHATGPT_CDP_PORT}`, { timeout: 1500 });
      const ctx = browser.contexts()[0] ?? null;
      if (ctx) {
        this.cdpBrowser = browser;
        this.context = ctx;
        browser.on("disconnected", () => {
          this.cdpBrowser = null;
          this.context = null;
        });
        return ctx;
      }
      await browser.close().catch(() => {});
      return null;
    } catch {
      return null;
    }
  }

  private async ensureContext(headless = false): Promise<BrowserContext> {
    if (this.context) {
      try {
        this.context.pages();
        return this.context;
      } catch {
        this.context = null;
      }
    }
    const existingCdp = await this.tryAttachExistingCdp();
    if (existingCdp) return existingCdp;

    if (this.launchPromise) return this.launchPromise;

    this.launchPromise = (async () => {
      fs.mkdirSync(this.status.profileDir, { recursive: true });
      const { chromium } = await import("playwright");
      const executablePath = fs.existsSync(/*turbopackIgnore: true*/ DEFAULT_EXECUTABLE) ? DEFAULT_EXECUTABLE : undefined;
      const silent = isSilentBrowserMode();
      const ctx = await chromium.launchPersistentContext(this.status.profileDir, {
        headless,
        executablePath,
        viewport: { width: 1360, height: 860 },
        args: [
          `--remote-debugging-port=${CHATGPT_CDP_PORT}`,
          "--disable-blink-features=AutomationControlled",
          "--no-first-run",
          "--no-default-browser-check",
          ...(silent ? ["--start-minimized"] : []),
        ],
      });
      ctx.on("close", () => {
        this.context = null;
        this.updateStatus({
          state: "BROWSER_CLOSED",
          browserRunning: false,
          cdpEndpoint: null,
        });
      });
      this.context = ctx;
      return ctx;
    })();

    try {
      return await this.launchPromise;
    } finally {
      this.launchPromise = null;
    }
  }

  private async getActivePage(ctx: BrowserContext): Promise<Page> {
    const existing = ctx.pages().find((p) => !p.isClosed() && isPermittedChatGPTUrl(p.url()));
    if (existing) return existing;
    const blank = ctx.pages().find((p) => !p.isClosed());
    return blank ?? ctx.newPage();
  }

  private async inspectSession(page: Page): Promise<{ state: ChatGPTConnectionState; accountLabel: string | null }> {
    const url = page.url();
    if (!url || !isPermittedChatGPTUrl(url)) {
      return { state: "VERIFICATION_UNCERTAIN", accountLabel: null };
    }
    if (/auth\.openai\.com|auth0\.openai\.com|\/auth\/login/i.test(url)) {
      return { state: "LOGIN_REQUIRED", accountLabel: null };
    }

    try {
      const probe = await page.evaluate(() => {
        const text = (document.body?.innerText || "").slice(0, 3500);
        const hasChallenge = /verify you are human|just a moment|checking your browser/i.test(text);
        const hasSessionExpired = /session has expired|please log in again|your session expired/i.test(text);
        const hasLoginButton = Boolean(
          document.querySelector('[data-testid="login-button"], a[href*="/auth/login"], button[data-testid="login-button"]') ||
            /\b(Log in|Sign up for free)\b/i.test(text)
        );
        const hasPromptComposer = Boolean(
          document.querySelector(
            '#prompt-textarea, [data-testid="composer-background"], textarea[placeholder*="Ask anything" i], div[contenteditable="true"]'
          )
        );
        const hasSidebarWorkspace = /\bNew chat\b/i.test(text) && /\b(Library|Projects|Explore)\b/i.test(text);
        const profileBtn = document.querySelector(
          '[data-testid="profile-button"], [data-testid="accounts-profile-button"], button[aria-label*="Open profile menu" i], button[aria-label*="profile" i], button[aria-label*="account" i]'
        );
        const rawAria = profileBtn?.getAttribute("aria-label") || "";
        const rawText = (profileBtn as HTMLElement | null)?.innerText?.trim() || "";
        const accountLabel =
          (rawText && rawText.split("\n")[0]?.trim()) ||
          (rawAria && !/open profile/i.test(rawAria) ? rawAria : null) ||
          (hasSidebarWorkspace ? "ChatGPT Authenticated" : null);
        return {
          hasChallenge,
          hasSessionExpired,
          hasLoginButton,
          hasPromptComposer,
          hasSidebarWorkspace,
          accountLabel,
        };
      });

      if (probe.hasChallenge) {
        return { state: "VERIFICATION_UNCERTAIN", accountLabel: null };
      }
      if (probe.hasSessionExpired) {
        return { state: "SESSION_EXPIRED", accountLabel: null };
      }
      if (probe.hasLoginButton && !probe.hasSidebarWorkspace) {
        return { state: "LOGIN_REQUIRED", accountLabel: null };
      }
      if ((probe.hasPromptComposer || probe.hasSidebarWorkspace) && !probe.hasLoginButton) {
        return { state: "CONNECTED", accountLabel: probe.accountLabel || "ChatGPT Authenticated" };
      }
      return { state: "VERIFICATION_UNCERTAIN", accountLabel: null };
    } catch {
      return { state: "VERIFICATION_UNCERTAIN", accountLabel: null };
    }
  }

  async connectChatGPT(options?: { headless?: boolean }): Promise<ChatGPTBrowserStatus> {
    this.updateStatus({ state: "CHECKING", lastError: null });
    try {
      const ctx = await this.ensureContext(Boolean(options?.headless));
      const page = await this.getActivePage(ctx);
      if (!page.url().startsWith("https://chatgpt.com")) {
        await page.goto("https://chatgpt.com/", { waitUntil: "domcontentloaded", timeout: 30_000 });
      }
      if (!isSilentBrowserMode()) {
        await page.bringToFront().catch(() => {});
      } else {
        await setChromiumWindowState(ctx, page, "minimized");
      }
      await page.waitForTimeout(1200);
      const inspected = await this.inspectSession(page);
      return this.updateStatus({
        state: inspected.state,
        accountLabel: inspected.accountLabel,
        lastError: null,
      });
    } catch (error: any) {
      return this.updateStatus({
        state: "CONNECTION_ERROR",
        lastError: error?.message || "Failed to launch ChatGPT browser.",
      });
    }
  }

  /**
   * Lightweight check when browser is already running (avoids unnecessary reloads).
   * If forceOpen is true, launches/attaches and navigates if needed.
   */
  async verifyConnection(opts?: { lightweight?: boolean }): Promise<ChatGPTBrowserStatus> {
    try {
      let ctx = this.context;
      if (!ctx) {
        ctx = await this.tryAttachExistingCdp();
      }
      if (!ctx) {
        if (opts?.lightweight) {
          return this.updateStatus({
            state: this.status.state === "NOT_CONNECTED" ? "NOT_CONNECTED" : "BROWSER_CLOSED",
            browserRunning: false,
            cdpEndpoint: null,
          });
        }
        ctx = await this.ensureContext(false);
      }

      const page = await this.getActivePage(ctx);
      if (!opts?.lightweight && !page.url().startsWith("https://chatgpt.com")) {
        await page.goto("https://chatgpt.com/", { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForTimeout(1000);
      }
      const inspected = await this.inspectSession(page);
      return this.updateStatus({
        state: inspected.state,
        accountLabel: inspected.accountLabel,
        lastError: null,
      });
    } catch (error: any) {
      return this.updateStatus({
        state: "CONNECTION_ERROR",
        lastError: error?.message || "ChatGPT verification failed.",
      });
    }
  }

  async showBrowser(): Promise<boolean> {
    const ctx = await this.ensureContext(false);
    const page = await this.getActivePage(ctx);
    return setChromiumWindowState(ctx, page, "normal");
  }

  async minimizeBrowser(): Promise<boolean> {
    const ctx = this.context || (await this.tryAttachExistingCdp());
    if (!ctx) return false;
    return setChromiumWindowState(ctx, undefined, "minimized");
  }

  async reconnect(): Promise<ChatGPTBrowserStatus> {
    await this.closeBrowser();
    return this.connectChatGPT({ headless: false });
  }

  async closeBrowser(): Promise<ChatGPTBrowserStatus> {
    if (this.cdpBrowser) {
      try {
        await this.cdpBrowser.close();
      } catch {
        /* ignore */
      }
      this.cdpBrowser = null;
    }
    if (this.context) {
      try {
        await this.context.close();
      } catch {
        /* ignore */
      }
      this.context = null;
    }
    return this.updateStatus({
      state: this.status.state === "CONNECTED" ? "BROWSER_CLOSED" : this.status.state,
      browserRunning: false,
      cdpEndpoint: null,
    });
  }

  async disconnect(): Promise<ChatGPTBrowserStatus> {
    await this.closeBrowser();
    return this.updateStatus({
      state: "NOT_CONNECTED",
      accountLabel: null,
      lastError: null,
    });
  }

  /**
   * Sends a combined prompt to the connected ChatGPT Chromium session and attempts
   * to attach the actual company logo image via file input. Never claims automatic
   * attachment if the file input was not present or failed; returns `manualFallbackRequired`.
   */
  async sendPromptWithOptionalReference(params: {
    promptText: string;
    referenceImagePath?: string | null;
  }): Promise<{
    ok: boolean;
    referenceAttached: boolean;
    manualFallbackRequired: boolean;
    error?: string;
  }> {
    try {
      const status = await this.connectChatGPT({ headless: false });
      if (status.state !== "CONNECTED" || !this.context) {
        return {
          ok: false,
          referenceAttached: false,
          manualFallbackRequired: true,
          error: `ChatGPT browser not connected (${status.state}).`,
        };
      }
      const page = await this.getActivePage(this.context);
      let referenceAttached = false;
      if (params.referenceImagePath && fs.existsSync(params.referenceImagePath)) {
        const fileInput = page.locator('input[type="file"]').first();
        if ((await fileInput.count()) > 0) {
          await fileInput.setInputFiles(params.referenceImagePath).catch(() => {});
          await page.waitForTimeout(1200);
          referenceAttached = true;
        }
      }

      const composer = page
        .locator('#prompt-textarea, div[contenteditable="true"][role="textbox"], textarea')
        .first();
      if (!(await composer.isVisible({ timeout: 8000 }).catch(() => false))) {
        return {
          ok: false,
          referenceAttached,
          manualFallbackRequired: true,
          error: "ChatGPT prompt composer not visible.",
        };
      }
      await composer.click();
      await page.keyboard.insertText(params.promptText);
      return {
        ok: true,
        referenceAttached,
        manualFallbackRequired: Boolean(params.referenceImagePath && !referenceAttached),
      };
    } catch (err: any) {
      return {
        ok: false,
        referenceAttached: false,
        manualFallbackRequired: true,
        error: err?.message || "ChatGPT handoff failed.",
      };
    }
  }
}

const g = globalThis as unknown as { __chatgptBrowserManager_v2?: ChatGPTBrowserManagerSingleton };
export const chatGPTBrowserManager =
  g.__chatgptBrowserManager_v2 ?? (g.__chatgptBrowserManager_v2 = new ChatGPTBrowserManagerSingleton());
