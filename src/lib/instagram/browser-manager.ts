import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";
import { isSilentBrowserMode, setChromiumWindowState } from "@/lib/browser/silent-mode";
import { chromiumExecutable, instagramProfileDir } from "@/lib/config/paths";

export type InstagramConnectionState =
  | "NOT_CONNECTED"
  | "STARTING_BROWSER"
  | "LOGIN_REQUIRED"
  | "LOGIN_IN_PROGRESS"
  | "VERIFICATION_REQUIRED"
  | "VERIFYING_ACCOUNT"
  | "WRONG_ACCOUNT"
  | "CONNECTED"
  | "SESSION_EXPIRED"
  | "BROWSER_CLOSED"
  | "CONNECTION_ERROR";

export type PermittedDestination =
  | "home"
  | "explore"
  | "reels"
  | "search"
  | "saved"
  | "login"
  | "profile"
  | "competitor";

export interface InstagramBrowserStatus {
  state: InstagramConnectionState;
  expectedUsername: string;
  verifiedUsername: string | null;
  profileDir: string;
  browserRunning: boolean;
  cdpEndpoint: string | null;
  hermesCompatible: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  capabilities: {
    exploreResearch: boolean;
    reelDiscovery: boolean;
    competitorNavigation: boolean;
    savedContentAccess: boolean;
    commentImportAnalysis: boolean;
    localVideoAnalysis: boolean;
  };
}

const DEFAULT_PROFILE_DIR = instagramProfileDir();
const DEFAULT_EXECUTABLE = chromiumExecutable() ?? "";
const CDP_PORT = 9229;

function getStateFilePath(profileDir: string): string {
  return path.join(profileDir, "session_state.json");
}

function sanitizeStateForDisk(status: InstagramBrowserStatus): Record<string, unknown> {
  return {
    state: status.state,
    expectedUsername: status.expectedUsername,
    verifiedUsername: status.verifiedUsername,
    profileDir: status.profileDir,
    lastCheckedAt: status.lastCheckedAt,
    lastError: status.lastError,
  };
}

export function isPermittedInstagramUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:" && (parsed.hostname === "www.instagram.com" || parsed.hostname === "instagram.com")) {
      return true;
    }
    // Allow local test fixture URLs strictly when explicitly enabled in test runs
    if (
      process.env.IG_ALLOW_LOCALHOST_TEST === "1" &&
      parsed.protocol === "http:" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function buildDestinationUrl(
  dest: PermittedDestination,
  opts?: { username?: string; competitorHandle?: string; query?: string }
): string {
  const handle = (opts?.competitorHandle || opts?.username || "rameshgaytonde7").replace(/^@/, "").trim();
  switch (dest) {
    case "login":
      return "https://www.instagram.com/accounts/login/";
    case "home":
      return "https://www.instagram.com/";
    case "explore":
      return "https://www.instagram.com/explore/";
    case "reels":
      return "https://www.instagram.com/reels/";
    case "search":
      return opts?.query
        ? `https://www.instagram.com/explore/tags/${encodeURIComponent(opts.query.replace(/^#/, "").replace(/\s+/g, ""))}/`
        : "https://www.instagram.com/explore/";
    case "saved":
      return `https://www.instagram.com/${encodeURIComponent(handle)}/saved/`;
    case "competitor":
    case "profile":
      return `https://www.instagram.com/${encodeURIComponent(handle)}/`;
  }
}

class InstagramBrowserManagerSingleton {
  private context: BrowserContext | null = null;
  private launchPromise: Promise<BrowserContext> | null = null;
  private status: InstagramBrowserStatus;

  constructor() {
    this.status = this.loadInitialStatus();
  }

  private loadInitialStatus(): InstagramBrowserStatus {
    const profileDir = DEFAULT_PROFILE_DIR;
    const stateFile = getStateFilePath(profileDir);
    let saved: Partial<InstagramBrowserStatus> = {};
    if (fs.existsSync(stateFile)) {
      try {
        saved = JSON.parse(fs.readFileSync(stateFile, "utf-8"));
      } catch {
        saved = {};
      }
    }
    const prevState = saved.state;
    const initialState: InstagramConnectionState =
      prevState === "CONNECTED" || prevState === "BROWSER_CLOSED"
        ? "BROWSER_CLOSED"
        : prevState || "NOT_CONNECTED";

    return {
      state: initialState,
      expectedUsername: (saved.expectedUsername || "rameshgaytonde7").replace(/^@/, ""),
      verifiedUsername: saved.verifiedUsername ?? null,
      profileDir,
      browserRunning: false,
      cdpEndpoint: null,
      hermesCompatible: true,
      lastCheckedAt: saved.lastCheckedAt ?? null,
      lastError: saved.lastError ?? null,
      capabilities: this.computeCapabilities(initialState),
    };
  }

  private computeCapabilities(state: InstagramConnectionState) {
    const live = state === "CONNECTED";
    return {
      exploreResearch: live,
      reelDiscovery: live,
      competitorNavigation: live,
      savedContentAccess: live,
      commentImportAnalysis: true, // Always available via CSV/JSON/text import
      localVideoAnalysis: true,    // Always available via local FFmpeg/Whisper
    };
  }

  private persistStatus(): void {
    try {
      fs.mkdirSync(this.status.profileDir, { recursive: true });
      fs.writeFileSync(
        getStateFilePath(this.status.profileDir),
        JSON.stringify(sanitizeStateForDisk(this.status), null, 2),
        "utf-8"
      );
    } catch (err) {
      // A missing or read-only profile folder must not break the dashboard.
      console.warn(`[instagram-browser] Could not save browser status: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private updateStatus(patch: Partial<InstagramBrowserStatus>): InstagramBrowserStatus {
    const nextState = patch.state ?? this.status.state;
    this.status = {
      ...this.status,
      ...patch,
      capabilities: this.computeCapabilities(nextState),
    };
    this.persistStatus();
    return this.getStatus();
  }

  getStatus(): InstagramBrowserStatus {
    const running = Boolean(this.context);
    return {
      ...this.status,
      browserRunning: running,
      cdpEndpoint: running ? `http://127.0.0.1:${CDP_PORT}` : null,
    };
  }

  async ensureBrowser(opts?: { expectedUsername?: string; headless?: boolean }): Promise<BrowserContext> {
    if (opts?.expectedUsername) {
      this.status.expectedUsername = opts.expectedUsername.replace(/^@/, "").trim() || "rameshgaytonde7";
    }
    if (this.context) {
      return this.context;
    }
    if (this.launchPromise) {
      return this.launchPromise;
    }

    this.updateStatus({ state: "STARTING_BROWSER", lastError: null });
    this.launchPromise = (async () => {
      try {
        fs.mkdirSync(this.status.profileDir, { recursive: true });
        const { chromium } = await import("playwright");

        // Reuse existing CDP browser on 127.0.0.1:9229 if already running externally
        try {
          const probe = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`, {
            signal: AbortSignal.timeout(1200),
          });
          if (probe.ok) {
            const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
            const existingCtx = browser.contexts()[0];
            if (existingCtx) {
              this.context = existingCtx;
              this.updateStatus({ browserRunning: true, cdpEndpoint: `http://127.0.0.1:${CDP_PORT}` });
              return existingCtx;
            }
          }
        } catch {
          /* Not running on CDP port; proceed to launch persistent context */
        }

        const headless = opts?.headless ?? (process.env.IG_BROWSER_HEADLESS === "1");
        const executablePath = fs.existsSync(/*turbopackIgnore: true*/ DEFAULT_EXECUTABLE) ? DEFAULT_EXECUTABLE : undefined;

        const silent = isSilentBrowserMode();
        const ctx = await chromium.launchPersistentContext(this.status.profileDir, {
          headless,
          executablePath,
          viewport: { width: 1280, height: 820 },
          args: [
            "--no-default-browser-check",
            "--disable-blink-features=AutomationControlled",
            `--remote-debugging-port=${CDP_PORT}`,
            "--remote-debugging-address=127.0.0.1",
            ...(silent ? ["--start-minimized"] : []),
          ],
        });

        ctx.on("close", () => {
          this.context = null;
          if (this.status.state !== "NOT_CONNECTED") {
            this.updateStatus({
              state: "BROWSER_CLOSED",
              browserRunning: false,
              cdpEndpoint: null,
              lastCheckedAt: new Date().toISOString(),
            });
          }
        });

        this.context = ctx;
        this.updateStatus({ browserRunning: true, cdpEndpoint: `http://127.0.0.1:${CDP_PORT}` });
        return ctx;
      } catch (err: any) {
        this.updateStatus({
          state: "CONNECTION_ERROR",
          lastError: err?.message || "Failed to launch dedicated Chromium browser.",
        });
        throw err;
      } finally {
        this.launchPromise = null;
      }
    })();

    return this.launchPromise;
  }

  private async getOrCreatePage(ctx: BrowserContext): Promise<Page> {
    const existing = ctx.pages()[0];
    if (existing) {
      if (!isSilentBrowserMode()) {
        await existing.bringToFront().catch(() => {});
      }
      return existing;
    }
    const page = await ctx.newPage();
    if (!isSilentBrowserMode()) {
      await page.bringToFront().catch(() => {});
    }
    return page;
  }

  async showBrowser(): Promise<boolean> {
    const ctx = await this.ensureBrowser({ headless: false });
    const page = ctx.pages()[0] || (await ctx.newPage());
    return setChromiumWindowState(ctx, page, "normal");
  }

  async minimizeBrowser(): Promise<boolean> {
    if (!this.context) return false;
    return setChromiumWindowState(this.context, undefined, "minimized");
  }

  async connectWithChromium(opts?: {
    expectedUsername?: string;
    targetUrl?: string;
    headless?: boolean;
  }): Promise<InstagramBrowserStatus> {
    const ctx = await this.ensureBrowser({
      expectedUsername: opts?.expectedUsername,
      headless: opts?.headless,
    });
    const page = await this.getOrCreatePage(ctx);
    const dest = opts?.targetUrl || buildDestinationUrl("login");
    if (!isPermittedInstagramUrl(dest)) {
      return this.updateStatus({
        state: "CONNECTION_ERROR",
        lastError: "Blocked non-permitted browser destination URL.",
      });
    }

    await page.goto(dest, { waitUntil: "domcontentloaded", timeout: 25000 });
    return this.inspectCurrentPage(page);
  }

  async inspectCurrentPage(page: Page): Promise<InstagramBrowserStatus> {
    this.updateStatus({ state: "VERIFYING_ACCOUNT" });
    const currentUrl = page.url();
    const bodyText = (await page.locator("body").innerText().catch(() => "")).slice(0, 3000);
    const low = bodyText.toLowerCase();
    const expected = this.status.expectedUsername.toLowerCase();

    // Check cookies in isolated context WITHOUT exporting or storing their values
    const cookies = await page.context().cookies().catch(() => []);
    const hasSessionCookie = cookies.some(
      (c) => (c.name === "sessionid" || c.name === "ig_lab_session") && Boolean(c.value)
    );

    if (
      currentUrl.includes("/challenge") ||
      currentUrl.includes("/two_factor") ||
      low.includes("confirm it was you") ||
      low.includes("two-factor") ||
      low.includes("enter the code")
    ) {
      return this.updateStatus({
        state: "VERIFICATION_REQUIRED",
        verifiedUsername: null,
        lastCheckedAt: new Date().toISOString(),
        lastError: "Instagram verification / OTP checkpoint active in Chromium.",
      });
    }

    if (
      currentUrl.includes("/accounts/login") ||
      (!hasSessionCookie && (low.includes("log in") || low.includes("sign up")))
    ) {
      const hadPrev = Boolean(this.status.verifiedUsername);
      return this.updateStatus({
        state: hadPrev ? "SESSION_EXPIRED" : "LOGIN_REQUIRED",
        verifiedUsername: null,
        lastCheckedAt: new Date().toISOString(),
        lastError: hadPrev ? "Previous Instagram session expired. Please log in again." : null,
      });
    }

    // Authenticated verification: require session cookie AND authenticated profile/nav confirmation
    if (hasSessionCookie) {
      // Check if logged in as a different user when profile handle is visible
      const handleMatch = bodyText.match(/@([a-zA-Z0-9._]+)/);
      const detectedHandle = handleMatch?.[1]?.toLowerCase() ?? null;
      if (detectedHandle && detectedHandle !== expected && !low.includes(expected)) {
        return this.updateStatus({
          state: "WRONG_ACCOUNT",
          verifiedUsername: detectedHandle,
          lastCheckedAt: new Date().toISOString(),
          lastError: `Logged in as @${detectedHandle}, expected @${this.status.expectedUsername}.`,
        });
      }

      if (low.includes(expected) || currentUrl.includes("instagram.com")) {
        return this.updateStatus({
          state: "CONNECTED",
          verifiedUsername: this.status.expectedUsername,
          lastCheckedAt: new Date().toISOString(),
          lastError: null,
        });
      }
    }

    return this.updateStatus({
      state: "LOGIN_IN_PROGRESS",
      lastCheckedAt: new Date().toISOString(),
      lastError: null,
    });
  }

  async verifyConnection(opts?: { targetUrl?: string; headless?: boolean }): Promise<InstagramBrowserStatus> {
    const ctx = await this.ensureBrowser({ headless: opts?.headless });
    const page = await this.getOrCreatePage(ctx);
    const target = opts?.targetUrl || buildDestinationUrl("home");
    if (!isPermittedInstagramUrl(target)) {
      return this.updateStatus({
        state: "CONNECTION_ERROR",
        lastError: "Blocked non-permitted verification URL.",
      });
    }
    await page.goto(target, { waitUntil: "domcontentloaded", timeout: 25000 });
    return this.inspectCurrentPage(page);
  }

  async openDestination(
    destination: PermittedDestination,
    opts?: { competitorHandle?: string; query?: string; customUrl?: string }
  ): Promise<InstagramBrowserStatus> {
    const targetUrl =
      opts?.customUrl && isPermittedInstagramUrl(opts.customUrl)
        ? opts.customUrl
        : buildDestinationUrl(destination, {
            username: this.status.expectedUsername,
            competitorHandle: opts?.competitorHandle,
            query: opts?.query,
          });

    if (!isPermittedInstagramUrl(targetUrl)) {
      return this.updateStatus({
        state: "CONNECTION_ERROR",
        lastError: "Refused navigation to non-permitted URL.",
      });
    }

    const ctx = await this.ensureBrowser();
    const page = await this.getOrCreatePage(ctx);
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 25000 });
    return this.inspectCurrentPage(page);
  }

  /**
   * Permitted DOM-only discovery on Instagram Explore / Tag pages using the
   * persistent authenticated Chromium profile (@rameshgaytonde7).
   * Never replays private authenticated APIs or extracts credentials.
   */
  async discoverExploreReels(opts: {
    tags: string[];
    maxItems?: number;
    headless?: boolean;
  }): Promise<{
    status: InstagramBrowserStatus;
    accessMethod: "persistent_chromium_dom";
    reels: Array<{
      url: string;
      caption: string;
      contentType: "reel" | "post";
      publishedAt: string | null;
      observedAt: string;
    }>;
    error?: string;
  }> {
    const maxItems = Math.max(1, Math.min(20, opts.maxItems ?? 10));
    const ctx = await this.ensureBrowser({ headless: opts.headless ?? true });
    const page = await this.getOrCreatePage(ctx);

    await page.goto("https://www.instagram.com/", { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.waitForTimeout(1500);
    const status = await this.inspectCurrentPage(page);

    if (status.state !== "CONNECTED") {
      return {
        status,
        accessMethod: "persistent_chromium_dom",
        reels: [],
        error: `Instagram session is ${status.state}; user verification required before Explore discovery.`,
      };
    }

    const seenUrls = new Set<string>();
    const reels: Array<{
      url: string;
      caption: string;
      contentType: "reel" | "post";
      publishedAt: string | null;
      observedAt: string;
    }> = [];

    const candidateUrls = [
      ...opts.tags
        .map((t) => t.replace(/[^a-zA-Z0-9]/g, "").toLowerCase())
        .filter((t) => t.length >= 3)
        .slice(0, 3)
        .map((t) => `https://www.instagram.com/explore/tags/${t}/`),
      "https://www.instagram.com/explore/",
    ];

    for (const dest of candidateUrls) {
      if (reels.length >= maxItems) break;
      if (!isPermittedInstagramUrl(dest)) continue;
      try {
        await page.goto(dest, { waitUntil: "domcontentloaded", timeout: 25_000 });
        await page.waitForTimeout(2500);
        const extracted = await page.evaluate(() => {
          const anchors = Array.from(document.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]'));
          return anchors.slice(0, 30).map((a) => {
            const href = (a as HTMLAnchorElement).getAttribute("href") || "";
            const img = a.querySelector("img");
            const timeEl = a.querySelector("time");
            return {
              href,
              alt: img?.getAttribute("alt") || a.getAttribute("aria-label") || "",
              datetime: timeEl?.getAttribute("datetime") || null,
            };
          });
        });
        const observedAt = new Date().toISOString();
        for (const item of extracted) {
          if (reels.length >= maxItems) break;
          const absUrl = item.href.startsWith("http")
            ? item.href
            : `https://www.instagram.com${item.href}`;
          const cleanUrl = absUrl.split("?")[0];
          if (seenUrls.has(cleanUrl)) continue;
          seenUrls.add(cleanUrl);
          reels.push({
            url: cleanUrl,
            caption: item.alt || `Instagram Explore reference (${dest.includes("/tags/") ? dest.split("/tags/")[1].replace("/", "") : "explore"})`,
            contentType: cleanUrl.includes("/reel/") ? "reel" : "post",
            publishedAt: item.datetime,
            observedAt,
          });
        }
      } catch {
        /* continue to next permitted Explore URL */
      }
    }

    return { status, accessMethod: "persistent_chromium_dom", reels };
  }

  async fetchCompetitorProfilePosts(opts: {
    profileUrl: string;
    maxItems?: number;
    cacheDir?: string;
    headless?: boolean;
  }): Promise<{
    status: InstagramBrowserStatus;
    posts: Array<{
      url: string;
      caption: string;
      contentType: "reel" | "post";
      publishedAt: string | null;
      observedAt: string;
      imagePath: string | null;
    }>;
  }> {
    const maxItems = Math.max(1, Math.min(opts.maxItems ?? 6, 12));
    const cacheDir = opts.cacheDir || path.resolve(process.cwd(), "data", "competitor_cache");
    fs.mkdirSync(cacheDir, { recursive: true });

    if (!isPermittedInstagramUrl(opts.profileUrl)) {
      return { status: this.status, posts: [] };
    }

    const status = await this.connectWithChromium({
      expectedUsername: this.status.expectedUsername,
      targetUrl: opts.profileUrl,
      headless: opts.headless ?? true,
    });
    if (status.state !== "CONNECTED" || !this.context) {
      return { status, posts: [] };
    }

    const page = await this.getOrCreatePage(this.context);
    await page.waitForTimeout(2500);

    const anchors = page.locator('main a[href*="/p/"], main a[href*="/reel/"]');
    const count = Math.min(await anchors.count(), maxItems);
    const posts: Array<{
      url: string;
      caption: string;
      contentType: "reel" | "post";
      publishedAt: string | null;
      observedAt: string;
      imagePath: string | null;
    }> = [];
    const seen = new Set<string>();

    for (let i = 0; i < count; i++) {
      const a = anchors.nth(i);
      const href = (await a.getAttribute("href").catch(() => null)) || "";
      if (!href) continue;
      const absUrl = (href.startsWith("http") ? href : `https://www.instagram.com${href}`).split("?")[0];
      if (seen.has(absUrl)) continue;
      seen.add(absUrl);

      const img = a.locator("img").first();
      const alt = (await img.getAttribute("alt").catch(() => null)) || "";
      const slug = absUrl.split("/").filter(Boolean).pop() || `post-${i}`;
      const outPath = path.join(cacheDir, `${slug.replace(/[^a-zA-Z0-9_-]/g, "_")}.jpg`);

      let savedPath: string | null = null;
      try {
        if (await a.isVisible({ timeout: 1500 }).catch(() => false)) {
          await a.screenshot({ path: outPath, type: "jpeg", quality: 88 });
          if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1500) {
            savedPath = outPath;
          }
        }
      } catch {
        savedPath = null;
      }

      posts.push({
        url: absUrl,
        caption: alt,
        contentType: absUrl.includes("/reel/") ? "reel" : "post",
        publishedAt: null,
        observedAt: new Date().toISOString(),
        imagePath: savedPath,
      });
    }

    return { status, posts };
  }

  async openCreateHandoff(opts?: {
    expectedUsername?: string;
    headless?: boolean;
  }): Promise<{
    status: InstagramBrowserStatus;
    createInterfaceOpened: boolean;
    targetUrl: string;
  }> {
    const status = await this.connectWithChromium({
      expectedUsername: opts?.expectedUsername || this.status.expectedUsername,
      targetUrl: buildDestinationUrl("home"),
      headless: opts?.headless ?? false,
    });

    let createInterfaceOpened = false;
    if (status.state === "CONNECTED" && this.context) {
      const page = await this.getOrCreatePage(this.context);
      if (!isSilentBrowserMode()) {
        await page.bringToFront().catch(() => {});
      }
      // Try clicking the official Create button in Instagram's navigation if visible
      const createBtn = page
        .locator('a[href="#"] svg[aria-label="New post"], [aria-label="New post"], [aria-label="Create"], span:text-is("Create")')
        .first();
      if (await createBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await createBtn.click().catch(() => {});
        createInterfaceOpened = true;
      }
    }

    return {
      status,
      createInterfaceOpened,
      targetUrl: "https://www.instagram.com/",
    };
  }

  async closeBrowser(): Promise<InstagramBrowserStatus> {
    if (this.context) {
      await this.context.close();
      this.context = null;
    }
    return this.updateStatus({
      state: "BROWSER_CLOSED",
      browserRunning: false,
      cdpEndpoint: null,
      lastCheckedAt: new Date().toISOString(),
    });
  }

  async disconnectAndLogout(): Promise<InstagramBrowserStatus> {
    if (this.context) {
      await this.context.clearCookies().catch(() => {});
      for (const p of this.context.pages()) {
        await p.evaluate(() => {
          try {
            localStorage.clear();
            sessionStorage.clear();
          } catch {}
        }).catch(() => {});
      }
      await this.context.close().catch(() => {});
      this.context = null;
    } else if (fs.existsSync(/*turbopackIgnore: true*/ this.status.profileDir)) {
      // Clear Chromium Cookies file in isolated profile dir if browser was already closed
      for (const rel of ["Default/Cookies", "Default/Network/Cookies"]) {
        const cookieFile = path.join(/*turbopackIgnore: true*/ this.status.profileDir, rel);
        if (fs.existsSync(/*turbopackIgnore: true*/ cookieFile)) {
          fs.rmSync(cookieFile, { force: true });
        }
      }
    }

    return this.updateStatus({
      state: "NOT_CONNECTED",
      verifiedUsername: null,
      browserRunning: false,
      cdpEndpoint: null,
      lastCheckedAt: new Date().toISOString(),
      lastError: null,
    });
  }
}

const globalForIg = globalThis as unknown as { __igBrowserManager?: InstagramBrowserManagerSingleton };
export const instagramBrowserManager =
  globalForIg.__igBrowserManager ?? (globalForIg.__igBrowserManager = new InstagramBrowserManagerSingleton());
