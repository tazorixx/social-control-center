import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "playwright";
import { getDb } from "@/lib/db";
import { isSilentBrowserMode, setChromiumWindowState } from "@/lib/browser/silent-mode";
import { chromiumExecutable, ensureDir, geminiDownloadDir, geminiProfileDir, geminiProfilesRoot } from "@/lib/config/paths";

export interface GeminiAccountRecord {
  id: string;
  label: string;
  emailOrHandle: string | null;
  profileDir: string;
  subscriptionTier: string;
  state: string;
  isActive: boolean;
  lastCheckedAt: string | null;
}

export interface GoogleAiPlusCapabilities {
  subscriptionTier: "UNKNOWN" | "FREE" | "GOOGLE_AI_PLUS";
  reasoningModels: string[];
  imageModels: string[];
  videoModels: string[];
  supportedDurationsSec: number[];
  imageToVideoSupported: boolean;
  videoExtensionSupported: boolean;
  videoUpscaleSupported: boolean;
  geminiAppUsageLimitNote: string | null;
  flowDailyCredits: number | null;
  flowMonthlyCredits: number | null;
}

export type GeminiConnectionState =
  | "NOT_CONNECTED"
  | "STARTING_BROWSER"
  | "LOGIN_REQUIRED"
  | "VERIFICATION_REQUIRED"
  | "CONNECTED"
  | "SESSION_EXPIRED"
  | "BROWSER_CLOSED"
  | "CONNECTION_ERROR";

export interface GeminiBrowserStatus {
  state: GeminiConnectionState;
  profileDir: string;
  downloadDir: string;
  browserRunning: boolean;
  cdpEndpoint: string | null;
  accountLabel: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  quotaNote: string | null;
  capabilities: {
    imageGeneration: boolean;
    videoGeneration: boolean;
    promptAssistance: boolean;
    downloadImport: boolean;
  };
  plusCapabilities?: GoogleAiPlusCapabilities;
}

const DEFAULT_GEMINI_PROFILE_DIR = geminiProfileDir();
const DEFAULT_GEMINI_DOWNLOAD_DIR = geminiDownloadDir();
const DEFAULT_EXECUTABLE = chromiumExecutable() ?? "";
const GEMINI_CDP_PORT = 9230;

function getStateFilePath(profileDir: string): string {
  return path.join(profileDir, "gemini_session_state.json");
}

export function isPermittedGeminiUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname === "gemini.google.com" ||
        parsed.hostname === "accounts.google.com" ||
        parsed.hostname === "labs.google")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

class GeminiBrowserManagerSingleton {
  private context: BrowserContext | null = null;
  private launchPromise: Promise<BrowserContext> | null = null;
  private status: GeminiBrowserStatus;

  constructor() {
    this.status = this.loadInitialStatus();
  }

  private loadInitialStatus(): GeminiBrowserStatus {
    const profileDir = DEFAULT_GEMINI_PROFILE_DIR;
    const downloadDir = DEFAULT_GEMINI_DOWNLOAD_DIR;
    ensureDir(downloadDir);
    const stateFile = getStateFilePath(profileDir);
    let saved: Partial<GeminiBrowserStatus> = {};
    if (fs.existsSync(stateFile)) {
      try {
        saved = JSON.parse(fs.readFileSync(stateFile, "utf-8"));
      } catch {
        saved = {};
      }
    }
    const prevState = saved.state;
    const initialState: GeminiConnectionState =
      prevState === "CONNECTED" || prevState === "BROWSER_CLOSED"
        ? "BROWSER_CLOSED"
        : prevState || "NOT_CONNECTED";

    return {
      state: initialState,
      profileDir,
      downloadDir,
      browserRunning: false,
      cdpEndpoint: null,
      accountLabel: saved.accountLabel ?? null,
      lastCheckedAt: saved.lastCheckedAt ?? null,
      lastError: saved.lastError ?? null,
      quotaNote: saved.quotaNote ?? null,
      capabilities: {
        imageGeneration: prevState === "CONNECTED",
        videoGeneration: prevState === "CONNECTED",
        promptAssistance: true,
        downloadImport: true,
      },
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
            downloadDir: this.status.downloadDir,
            accountLabel: this.status.accountLabel,
            lastCheckedAt: this.status.lastCheckedAt,
            lastError: this.status.lastError,
            quotaNote: this.status.quotaNote,
          },
          null,
          2
        ),
        "utf-8"
      );
    } catch (err) {
      // A missing or read-only profile folder must not break the dashboard.
      console.warn(`[gemini-browser] Could not save browser status: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private updateStatus(patch: Partial<GeminiBrowserStatus>): GeminiBrowserStatus {
    const nextState = patch.state ?? this.status.state;
    this.status = {
      ...this.status,
      ...patch,
      capabilities: patch.capabilities ?? {
        imageGeneration: nextState === "CONNECTED",
        videoGeneration: nextState === "CONNECTED",
        promptAssistance: true,
        downloadImport: true,
      },
    };
    this.persistStatus();
    try {
      const db = getDb();
      db.prepare(`
        UPDATE gemini_accounts
        SET state = ?, last_checked_at = ?, updated_at = ?
        WHERE profile_dir = ?
      `).run(
        this.status.state,
        this.status.lastCheckedAt || new Date().toISOString(),
        new Date().toISOString(),
        this.status.profileDir
      );
    } catch {
      /* ignore if DB not ready */
    }
    return this.getStatus();
  }

  listAccounts(): GeminiAccountRecord[] {
    try {
      const db = getDb();
      const rows = db
        .prepare("SELECT * FROM gemini_accounts ORDER BY is_active DESC, created_at ASC")
        .all() as any[];
      return rows.map((r) => ({
        id: r.id,
        label: r.label,
        emailOrHandle: r.email_or_handle ?? null,
        profileDir: r.profile_dir,
        subscriptionTier: r.subscription_tier || "UNKNOWN",
        state: r.state || "NOT_CONNECTED",
        isActive: Boolean(r.is_active),
        lastCheckedAt: r.last_checked_at ?? null,
      }));
    } catch {
      return [];
    }
  }

  addAccount(label: string, emailOrHandle?: string | null): GeminiAccountRecord {
    const db = getDb();
    const id = randomUUID();
    const slug = label
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 24);
    const profileDir = path.join(geminiProfilesRoot(), `${slug}-${id.slice(0, 6)}`);
    fs.mkdirSync(profileDir, { recursive: true });
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO gemini_accounts (
        id, label, email_or_handle, profile_dir, subscription_tier, state, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'UNKNOWN', 'NOT_CONNECTED', 0, ?, ?)
    `).run(id, label.trim(), emailOrHandle?.trim() || null, profileDir, now, now);

    return this.listAccounts().find((a) => a.id === id)!;
  }

  async switchAccount(accountId: string, openAfterSwitch = true): Promise<GeminiBrowserStatus> {
    const db = getDb();
    const target = db.prepare("SELECT * FROM gemini_accounts WHERE id = ?").get(accountId) as any;
    if (!target) throw new Error(`Gemini account "${accountId}" not found.`);

    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }

    db.prepare("UPDATE gemini_accounts SET is_active = 0").run();
    db.prepare("UPDATE gemini_accounts SET is_active = 1, updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      accountId
    );

    this.status = {
      ...this.status,
      profileDir: target.profile_dir,
      accountLabel: target.email_or_handle || target.label,
      state: (target.state as GeminiConnectionState) || "NOT_CONNECTED",
      browserRunning: false,
      cdpEndpoint: null,
      lastError: null,
    };
    this.persistStatus();

    if (openAfterSwitch) {
      return this.connectGemini({ headless: false });
    }
    return this.getStatus();
  }

  async removeAccount(accountId: string): Promise<void> {
    if (accountId === "default-gemini") {
      throw new Error("Default Gemini profile cannot be removed.");
    }
    const db = getDb();
    const row = db.prepare("SELECT * FROM gemini_accounts WHERE id = ?").get(accountId) as any;
    if (!row) return;
    if (row.is_active) {
      await this.switchAccount("default-gemini", false);
    }
    db.prepare("DELETE FROM gemini_accounts WHERE id = ?").run(accountId);
  }

  getPlusCapabilities(): GoogleAiPlusCapabilities {
    try {
      const db = getDb();
      const row = db.prepare("SELECT * FROM gemini_plus_account_state WHERE id = 'default'").get() as any;
      if (!row) throw new Error("missing");
      const parse = <T>(raw: string | null | undefined, fb: T): T => {
        if (!raw) return fb;
        try {
          return JSON.parse(raw) as T;
        } catch {
          return fb;
        }
      };
      return {
        subscriptionTier: row.subscription_tier || "UNKNOWN",
        reasoningModels: parse<string[]>(row.reasoning_models_json, []),
        imageModels: parse<string[]>(row.image_models_json, []),
        videoModels: parse<string[]>(row.video_models_json, []),
        supportedDurationsSec: parse<number[]>(row.supported_durations_json, [8]),
        imageToVideoSupported: Boolean(row.image_to_video_supported),
        videoExtensionSupported: Boolean(row.video_extension_supported),
        videoUpscaleSupported: Boolean(row.video_upscale_supported),
        geminiAppUsageLimitNote: row.gemini_usage_limit_note ?? null,
        flowDailyCredits: row.flow_daily_credits ?? null,
        flowMonthlyCredits: row.flow_monthly_credits ?? null,
      };
    } catch {
      return {
        subscriptionTier: "UNKNOWN",
        reasoningModels: [],
        imageModels: [],
        videoModels: [],
        supportedDurationsSec: [8],
        imageToVideoSupported: false,
        videoExtensionSupported: false,
        videoUpscaleSupported: false,
        geminiAppUsageLimitNote: null,
        flowDailyCredits: null,
        flowMonthlyCredits: null,
      };
    }
  }

  confirmPlusCapabilities(patch: Partial<GoogleAiPlusCapabilities>): GoogleAiPlusCapabilities {
    const db = getDb();
    const cur = this.getPlusCapabilities();
    const next: GoogleAiPlusCapabilities = { ...cur, ...patch };
    db.prepare(`
      UPDATE gemini_plus_account_state
      SET subscription_tier = ?, reasoning_models_json = ?, image_models_json = ?,
          video_models_json = ?, supported_durations_json = ?, image_to_video_supported = ?,
          video_extension_supported = ?, video_upscale_supported = ?, gemini_usage_limit_note = ?,
          flow_daily_credits = ?, flow_monthly_credits = ?, updated_at = ?
      WHERE id = 'default'
    `).run(
      next.subscriptionTier,
      JSON.stringify(next.reasoningModels),
      JSON.stringify(next.imageModels),
      JSON.stringify(next.videoModels),
      JSON.stringify(next.supportedDurationsSec),
      next.imageToVideoSupported ? 1 : 0,
      next.videoExtensionSupported ? 1 : 0,
      next.videoUpscaleSupported ? 1 : 0,
      next.geminiAppUsageLimitNote,
      next.flowDailyCredits,
      next.flowMonthlyCredits,
      new Date().toISOString()
    );
    return this.getPlusCapabilities();
  }

  getStatus(): GeminiBrowserStatus {
    return {
      ...this.status,
      browserRunning: Boolean(this.context),
      capabilities: { ...this.status.capabilities },
      plusCapabilities: this.getPlusCapabilities(),
    };
  }

  private wireDownloadHandler(page: Page) {
    page.on("download", async (download) => {
      try {
        fs.mkdirSync(this.status.downloadDir, { recursive: true });
        const suggested = download.suggestedFilename() || `gemini-${Date.now()}.png`;
        const safeName = `${Date.now()}-${path.basename(suggested).replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const dest = path.join(this.status.downloadDir, safeName);
        await download.saveAs(dest);
      } catch {
        /* ignore failed partial download */
      }
    });
  }

  async ensureBrowser(opts?: { headless?: boolean }): Promise<BrowserContext> {
    if (this.context) return this.context;
    if (this.launchPromise) return this.launchPromise;

    this.updateStatus({ state: "STARTING_BROWSER", lastError: null });
    this.launchPromise = (async () => {
      try {
        fs.mkdirSync(this.status.profileDir, { recursive: true });
        fs.mkdirSync(this.status.downloadDir, { recursive: true });
        const { chromium } = await import("playwright");
        const executablePath = fs.existsSync(/*turbopackIgnore: true*/ DEFAULT_EXECUTABLE) ? DEFAULT_EXECUTABLE : undefined;

        const silent = isSilentBrowserMode();
        const ctx = await chromium.launchPersistentContext(this.status.profileDir, {
          headless: opts?.headless ?? false,
          executablePath,
          acceptDownloads: true,
          downloadsPath: this.status.downloadDir,
          viewport: { width: 1360, height: 860 },
          args: [
            "--disable-blink-features=AutomationControlled",
            `--remote-debugging-port=${GEMINI_CDP_PORT}`,
            "--remote-debugging-address=127.0.0.1",
            ...(silent ? ["--start-minimized"] : []),
          ],
        });

        for (const p of ctx.pages()) {
          this.wireDownloadHandler(p);
        }
        ctx.on("page", (p) => this.wireDownloadHandler(p));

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
        this.updateStatus({
          browserRunning: true,
          cdpEndpoint: `http://127.0.0.1:${GEMINI_CDP_PORT}`,
        });
        return ctx;
      } catch (err: any) {
        this.updateStatus({
          state: "CONNECTION_ERROR",
          lastError: err?.message || "Failed to launch Gemini Chromium browser.",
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

  async inspectCurrentPage(page: Page): Promise<GeminiBrowserStatus> {
    const currentUrl = page.url();
    const bodyText = (await page.locator("body").innerText().catch(() => "")).slice(0, 3500);
    const low = bodyText.toLowerCase();

    if (
      currentUrl.includes("accounts.google.com") ||
      low.includes("sign in") && !low.includes("ask gemini") && !low.includes("enter a prompt")
    ) {
      const hadPrev = this.status.state === "CONNECTED";
      return this.updateStatus({
        state: hadPrev ? "SESSION_EXPIRED" : "LOGIN_REQUIRED",
        lastCheckedAt: new Date().toISOString(),
        lastError: "Please sign in to your Google account in the Gemini Chromium window.",
      });
    }

    if (low.includes("verify it's you") || low.includes("unusual traffic")) {
      return this.updateStatus({
        state: "VERIFICATION_REQUIRED",
        lastCheckedAt: new Date().toISOString(),
        lastError: "Google verification challenge active. Complete it manually in Chromium.",
      });
    }

    // Check if Gemini composer or authenticated Flow interface is present
    const hasComposer =
      (await page.locator('rich-textarea, div[contenteditable="true"], textarea').count().catch(() => 0)) > 0 ||
      low.includes("ask gemini") ||
      low.includes("enter a prompt");
    const isAuthenticatedFlow =
      (currentUrl.includes("flow.google.com") || currentUrl.includes("labs.google/fx/tools/flow")) &&
      (low.includes("new project") || low.includes("all media") || low.includes("start generation"));

    if ((currentUrl.includes("gemini.google.com") && hasComposer) || isAuthenticatedFlow) {
      const quotaNote = low.includes("limit") || low.includes("reached your")
        ? "Usage limit notice visible in Gemini UI."
        : "Gemini web interface ready (verify displayed account limits before bulk runs).";
      const hasVideoUi = low.includes("video") || low.includes("veo") || low.includes("omni") || low.includes("flow");
      const isPlusDetected =
        low.includes("ai plus") ||
        low.includes("google ai plus") ||
        low.includes("2.5 pro") ||
        low.includes("nano banana pro") ||
        low.includes("plus");

      const detectedModels: string[] = [];
      if (low.includes("flash")) detectedModels.push("Gemini Flash");
      if (low.includes("pro")) detectedModels.push("Gemini Pro");
      const detectedImage: string[] = [];
      if (low.includes("nano banana pro")) detectedImage.push("Nano Banana Pro");
      if (low.includes("nano banana") || low.includes("create image")) detectedImage.push("Nano Banana");
      const detectedVideo: string[] = [];
      if (low.includes("omni")) detectedVideo.push("Gemini Omni Flash");
      if (low.includes("flow")) detectedVideo.push("Google Flow");

      try {
        const db = getDb();
        const cur = db.prepare("SELECT * FROM gemini_plus_account_state WHERE id = 'default'").get() as any;
        const nextTier =
          isPlusDetected
            ? "GOOGLE_AI_PLUS"
            : cur?.subscription_tier && cur.subscription_tier !== "UNKNOWN"
            ? cur.subscription_tier
            : "UNKNOWN";
        db.prepare(`
          UPDATE gemini_plus_account_state
          SET subscription_tier = ?,
              reasoning_models_json = CASE WHEN ? != '[]' THEN ? ELSE reasoning_models_json END,
              image_models_json = CASE WHEN ? != '[]' THEN ? ELSE image_models_json END,
              video_models_json = CASE WHEN ? != '[]' THEN ? ELSE video_models_json END,
              gemini_usage_limit_note = ?,
              updated_at = ?
          WHERE id = 'default'
        `).run(
          nextTier,
          JSON.stringify(detectedModels),
          JSON.stringify(detectedModels),
          JSON.stringify(detectedImage),
          JSON.stringify(detectedImage),
          JSON.stringify(detectedVideo),
          JSON.stringify(detectedVideo),
          quotaNote,
          new Date().toISOString()
        );
      } catch {
        /* ignore if DB not ready */
      }

      return this.updateStatus({
        state: "CONNECTED",
        lastCheckedAt: new Date().toISOString(),
        lastError: null,
        quotaNote,
        capabilities: {
          imageGeneration: true,
          videoGeneration: hasVideoUi,
          promptAssistance: true,
          downloadImport: true,
        },
      });
    }

    return this.updateStatus({
      state: "LOGIN_REQUIRED",
      lastCheckedAt: new Date().toISOString(),
      lastError: "Gemini composer not detected yet. Sign in to Google in the opened Chromium window.",
    });
  }

  async connectGemini(opts?: { headless?: boolean }): Promise<GeminiBrowserStatus> {
    const ctx = await this.ensureBrowser({ headless: opts?.headless ?? false });
    const page = await this.getOrCreatePage(ctx);
    await page.goto("https://gemini.google.com/app", { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.waitForTimeout(1500);
    return this.inspectCurrentPage(page);
  }

  async openBrowser(opts?: { headless?: boolean }): Promise<GeminiBrowserStatus> {
    return this.connectGemini(opts);
  }

  async openFlow(opts?: { headless?: boolean }): Promise<GeminiBrowserStatus> {
    const ctx = await this.ensureBrowser({ headless: opts?.headless ?? false });
    const page = await this.getOrCreatePage(ctx);
    await page.goto("https://labs.google/fx/tools/flow", { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.waitForTimeout(1500);
    return this.inspectCurrentPage(page);
  }

  async verifyConnection(): Promise<GeminiBrowserStatus> {
    if (!this.context) {
      return this.connectGemini({ headless: false });
    }
    const page = await this.getOrCreatePage(this.context);
    if (!page.url().includes("gemini.google.com")) {
      await page.goto("https://gemini.google.com/app", { waitUntil: "domcontentloaded", timeout: 25_000 });
      await page.waitForTimeout(1500);
    }
    return this.inspectCurrentPage(page);
  }

  async reopenBrowser(): Promise<GeminiBrowserStatus> {
    await this.closeBrowser();
    return this.connectGemini({ headless: false });
  }

  async openPromptInGemini(promptText: string): Promise<{
    status: GeminiBrowserStatus;
    promptPrefilled: boolean;
  }> {
    const status = await this.connectGemini({ headless: false });
    let promptPrefilled = false;

    if (status.state === "CONNECTED" && this.context) {
      const page = await this.getOrCreatePage(this.context);
      if (!isSilentBrowserMode()) {
        await page.bringToFront().catch(() => {});
      }
      const composer = page.locator('rich-textarea div[contenteditable="true"], div[contenteditable="true"], textarea').first();
      if (await composer.isVisible({ timeout: 3000 }).catch(() => false)) {
        await composer.click().catch(() => {});
        await composer.fill(promptText).catch(async () => {
          await page.keyboard.insertText(promptText).catch(() => {});
        });
        promptPrefilled = true;
      }
    }

    return { status, promptPrefilled };
  }

  /**
   * Permanent worker-callable Gemini web image generation & download.
   * Respects Silent Browser Mode (minimized), never bypasses login/quota/confirmations,
   * and saves the original downloaded PNG into `D:\Hermes\gemini-downloads`.
   */
  async generateAndDownloadImage(params: {
    promptText: string;
    destFileName: string;
    referenceImagePath?: string;
    timeoutMs?: number;
  }): Promise<{ ok: boolean; filePath?: string; referenceAttached?: boolean; error?: string; actionRequired?: boolean }> {
    const status = await this.connectGemini({ headless: false });
    if (status.state !== "CONNECTED" || !this.context) {
      return {
        ok: false,
        actionRequired: true,
        error: `Gemini browser not ready (${status.state}). Complete login or resolve prompt in Gemini.`,
      };
    }

    const page = await this.getOrCreatePage(this.context);
    try {
      await page.goto("https://gemini.google.com/app", { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.waitForTimeout(2000);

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
        .locator('rich-textarea div[contenteditable="true"], div[contenteditable="true"][role="textbox"], textarea')
        .first();
      await composer.waitFor({ state: "visible", timeout: 15_000 });
      await composer.click();
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Backspace");
      await page.waitForTimeout(250);

      const createImgChip = page.locator('button:has-text("Create image"), [role="button"]:has-text("Create image")').first();
      if (await createImgChip.isVisible({ timeout: 2000 }).catch(() => false)) {
        await createImgChip.click();
        await page.waitForTimeout(400);
        await composer.click();
      }

      await page.keyboard.insertText(params.promptText.replace(/\r?\n/g, " ").trim());
      await page.waitForTimeout(400);
      await page.keyboard.press("Enter");

      const maxSteps = Math.max(10, Math.floor((params.timeoutMs ?? 90_000) / 3000));
      let box: { x: number; y: number } | null = null;
      for (let i = 0; i < maxSteps; i++) {
        await page.waitForTimeout(3000);
        const bodyText = (await page.locator("body").innerText().catch(() => "")).slice(-1200);
        if (/high demand|try again later|reached your limit|daily limit/i.test(bodyText)) {
          return { ok: false, actionRequired: true, error: "Gemini reported temporary capacity or limit message." };
        }
        box = await page.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll("img"))
            .map((img) => ({ el: img, w: img.naturalWidth, h: img.naturalHeight, src: img.currentSrc || img.src || "" }))
            .filter((x) => x.w >= 400 && x.h >= 400 && !x.src.includes("googleusercontent.com/a/"));
          const target = imgs[imgs.length - 1];
          if (!target) return null;
          target.el.scrollIntoView({ block: "center" });
          const r = target.el.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
        if (box) break;
      }

      if (!box) {
        return { ok: false, error: "Timed out waiting for Gemini image rendering." };
      }

      await page.mouse.move(box.x, box.y);
      await page.waitForTimeout(700);
      const dlBtn = page
        .locator('button[aria-label*="Download" i], button[mattooltip*="Download" i], button:has-text("Download")')
        .last();
      await dlBtn.waitFor({ state: "visible", timeout: 5000 });

      const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 25_000 }), dlBtn.click()]);
      fs.mkdirSync(this.status.downloadDir, { recursive: true });
      const destPath = path.join(this.status.downloadDir, params.destFileName);
      await dl.saveAs(destPath);
      return { ok: true, filePath: destPath, referenceAttached };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Gemini image generation failed." };
    }
  }

  async generateAndDownloadFlowScene(params: {
    promptText: string;
    destFileName: string;
    projectUrl?: string;
    referenceImagePath?: string;
    autoApproveWithinBudget?: boolean;
    maxCreditsPerScene?: number;
    timeoutMs?: number;
  }): Promise<{
    ok: boolean;
    filePath?: string;
    projectUrl?: string;
    modelUsed?: string;
    creditsUsed?: number;
    referenceAttached?: boolean;
    actionRequired?: boolean;
    error?: string;
  }> {
    try {
      const ctx = await this.ensureBrowser({ headless: false });
      const page = await this.getOrCreatePage(ctx);
      const targetUrl = params.projectUrl || "https://labs.google/fx/tools/flow";
      const onFlow = page.url().includes("flow.google.com") || page.url().includes("labs.google/fx/tools/flow");
      if (!onFlow || (params.projectUrl && !page.url().includes(params.projectUrl))) {
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForTimeout(2500);
      }

      const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 1500)).catch(() => "");
      if (
        page.url().includes("accounts.google.com") ||
        (/sign in/i.test(bodyText) && !/new project|start generation|all media/i.test(bodyText))
      ) {
        this.updateStatus({
          state: "LOGIN_REQUIRED",
          lastError: "Google Flow login required. Click Resolve Required Action to sign in.",
        });
        return {
          ok: false,
          actionRequired: true,
          error: "Google Flow login required. Click Resolve Required Action to sign in.",
        };
      }

      if (!page.url().includes("/project/")) {
        const newProjBtn = page.locator('button:has-text("New project"), a:has-text("New project")').first();
        if (await newProjBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await newProjBtn.click();
          await page.waitForTimeout(3000);
        }
      }

      // Dismiss Flow Agent side panel and switch off Flow Agent toggle so direct Video/9:16 controls appear
      const closePanelBtn = page.locator('button[aria-label="Close"]:has-text("right_panel_close"), button[aria-label="Close"]').first();
      if (await closePanelBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
        await closePanelBtn.click().catch(() => {});
        await page.waitForTimeout(600);
      }

      const settingsBtn = page.locator('button[aria-label="Settings trigger"]').first();
      if (!(await settingsBtn.isVisible().catch(() => false))) {
        const agentToggle = page.locator('button[aria-label="Flow agent"]').first();
        if (await agentToggle.isVisible({ timeout: 1500 }).catch(() => false)) {
          await agentToggle.click().catch(() => {});
          await page.waitForTimeout(800);
        }
      }

      if (await settingsBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
        await settingsBtn.click();
        await page.waitForTimeout(600);
        const videoOpt = page.locator('button:has-text("Video")').last();
        if (await videoOpt.isVisible({ timeout: 1500 }).catch(() => false)) {
          await videoOpt.click().catch(() => {});
          await page.waitForTimeout(400);
        }
        const ratioOpt = page.locator('button:has-text("9:16")').last();
        if (await ratioOpt.isVisible({ timeout: 1500 }).catch(() => false)) {
          await ratioOpt.click().catch(() => {});
          await page.waitForTimeout(300);
        }
        const x1Opt = page.locator('button:has-text("x1")').last();
        if (await x1Opt.isVisible({ timeout: 1500 }).catch(() => false)) {
          await x1Opt.click().catch(() => {});
          await page.waitForTimeout(300);
        }
        await page.keyboard.press("Escape").catch(() => {});
        await page.waitForTimeout(400);
      }

      const textbox = page.locator('div[role="textbox"][contenteditable="true"]').first();
      await textbox.waitFor({ state: "visible", timeout: 15_000 });

      const modelUsed = await page
        .evaluate(() => {
          const text = document.body.innerText;
          const m = text.match(/(Veo\s*3\.1[^\n]*|Omni\s*1\.2[^\n]*)/i);
          return m ? m[1].trim() : "Flow Default";
        })
        .catch(() => "Flow Default");

      let referenceAttached = false;
      if (params.referenceImagePath && fs.existsSync(params.referenceImagePath)) {
        const fileInput = page.locator('input[type="file"]').first();
        if ((await fileInput.count()) > 0) {
          await fileInput.setInputFiles(params.referenceImagePath).catch(() => {});
          await page.waitForTimeout(1500);
          referenceAttached = true;
        }
      }

      await textbox.click();
      await page.keyboard.press("Control+A").catch(() => {});
      await page.keyboard.press("Backspace").catch(() => {});
      await page.keyboard.insertText(params.promptText);
      await page.waitForTimeout(600);

      const beforeTileCount = await page.locator("flow-grid-tile-container").count();

      const startBtn = page.locator('button[aria-label="Start generation"]').first();
      await startBtn.waitFor({ state: "visible", timeout: 10_000 });
      await startBtn.click();
      await page.waitForTimeout(1500);

      let creditsUsed: number | undefined;
      const approveBtn = page
        .locator('button:has-text("Always approve in project"), button:has-text("Approve")')
        .first();
      if (await approveBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
        const dialogText = await page.evaluate(() => document.body.innerText).catch(() => "");
        const creditMatch = dialogText.match(/(\d+)\s*credits?/i);
        if (creditMatch) {
          creditsUsed = Number(creditMatch[1]);
          if (
            params.maxCreditsPerScene !== undefined &&
            creditsUsed > params.maxCreditsPerScene
          ) {
            return {
              ok: false,
              actionRequired: true,
              creditsUsed,
              modelUsed,
              projectUrl: page.url(),
              error: `Flow generation requires ${creditsUsed} credits, exceeding per-scene budget (${params.maxCreditsPerScene}).`,
            };
          }
        }
        if (params.autoApproveWithinBudget === false) {
          return {
            ok: false,
            actionRequired: true,
            creditsUsed,
            modelUsed,
            projectUrl: page.url(),
            error: "Flow credit confirmation requires manual approval.",
          };
        }
        await approveBtn.click();
        await page.waitForTimeout(1200);
      }

      const deadline = Date.now() + (params.timeoutMs ?? 240_000);
      let completedTile: { index: number; box: { x: number; y: number; width: number; height: number } } | null = null;

      while (Date.now() < deadline) {
        const check = await page.evaluate((prevCount) => {
          const text = document.body.innerText;
          if (/out of credits|insufficient credits|monthly limit|quota exceeded/i.test(text)) {
            return { status: "QUOTA", error: "Google Flow credit/quota limit reached." };
          }
          const cards = Array.from(document.querySelectorAll("flow-grid-tile-container")) as HTMLElement[];
          if (cards.length <= prevCount) {
            return { status: "PENDING" };
          }
          // Flow prepends newly created tiles at index 0
          const card = cards[0];
          const cardText = (card.textContent || "").replace(/\s+/g, " ").trim();
          if (/failed|couldn't generate|policy/i.test(cardText)) {
            return { status: "FAILED", error: "Google Flow scene generation failed." };
          }
          if (/\d+%/.test(cardText) || /generating|queued/i.test(cardText)) {
            return { status: "PENDING" };
          }
          const hasMediaReady =
            Boolean(card.querySelector('button[aria-label="More options"]')) &&
            (cardText.includes("play_circle") || Boolean(card.querySelector("video")));
          const rect = card.getBoundingClientRect();
          if (hasMediaReady && rect.width > 40 && rect.height > 40) {
            return {
              status: "READY",
              index: 0,
              box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            };
          }
          return { status: "PENDING" };
        }, beforeTileCount);

        if (check.status === "QUOTA") {
          return {
            ok: false,
            actionRequired: true,
            modelUsed,
            creditsUsed,
            projectUrl: page.url(),
            error: check.error,
          };
        }
        if (check.status === "FAILED") {
          return {
            ok: false,
            modelUsed,
            creditsUsed,
            projectUrl: page.url(),
            error: check.error,
          };
        }
        if (check.status === "READY" && check.box) {
          completedTile = { index: check.index ?? 0, box: check.box };
          break;
        }
        await page.waitForTimeout(3000);
      }

      if (!completedTile) {
        return {
          ok: false,
          modelUsed,
          creditsUsed,
          projectUrl: page.url(),
          error: "Timed out waiting for Google Flow video scene generation.",
        };
      }

      const tileLocator = page.locator("flow-grid-tile-container").nth(completedTile.index);
      await tileLocator.hover().catch(() => {});
      await page.mouse.move(
        completedTile.box.x + completedTile.box.width / 2,
        completedTile.box.y + completedTile.box.height / 2
      );
      await page.waitForTimeout(700);

      const targetMore = tileLocator.locator('button[aria-label="More options"]').first();
      if ((await targetMore.count()) === 0) {
        return {
          ok: false,
          modelUsed,
          creditsUsed,
          projectUrl: page.url(),
          error: "Could not locate More options button on generated Flow tile.",
        };
      }
      await targetMore.click({ force: true });
      await page.waitForTimeout(500);

      const dlMenuItem = page.locator('[role="menuitem"]:has-text("Download")').first();
      await dlMenuItem.waitFor({ state: "visible", timeout: 5000 });
      await dlMenuItem.click();
      await page.waitForTimeout(500);

      const resBtn = page
        .locator('[role="menuitem"]:has-text("720p"), [role="menuitem"]:has-text("Original")')
        .last();
      await resBtn.waitFor({ state: "visible", timeout: 5000 });

      const [dl] = await Promise.all([
        page.waitForEvent("download", { timeout: 60_000 }),
        resBtn.click(),
      ]);
      fs.mkdirSync(this.status.downloadDir, { recursive: true });
      const destPath = path.join(this.status.downloadDir, params.destFileName);
      await dl.saveAs(destPath);

      return {
        ok: true,
        filePath: destPath,
        projectUrl: page.url(),
        modelUsed,
        creditsUsed,
        referenceAttached,
      };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || "Google Flow scene generation failed.",
      };
    }
  }

  /**
   * Generates ONE continuous video in Google Flow using Gemini Omni 1.2 Flash
   * and native timeline Extend (`Add clip -> Extend`), persisting checkpoints
   * per step and downloading the single final extended video.
   */
  async generateOrExtendOmniContinuousVideo(params: {
    steps: Array<{ stepIndex: number; mode: "INITIAL" | "EXTEND"; prompt: string }>;
    completedStepIndices?: number[];
    existingProjectUrl?: string | null;
    referenceImagePath?: string | null;
    destFileName: string;
    autoApproveWithinBudget?: boolean;
    maxCreditsPerStep?: number;
    timeoutMsPerStep?: number;
    onStepComplete?: (stepIndex: number, info: { projectUrl: string; modelUsed: string }) => void | Promise<void>;
  }): Promise<{
    ok: boolean;
    filePath?: string;
    projectUrl?: string;
    modelUsed?: string;
    referenceAttached?: boolean;
    extensionsCompleted: number;
    waitingForCredits?: boolean;
    actionRequired?: boolean;
    error?: string;
  }> {
    let projectUrl = params.existingProjectUrl || "";
    let extensionsCompleted = (params.completedStepIndices || []).filter((idx) => idx > 0).length;
    const completedSet = new Set(params.completedStepIndices || []);
    let referenceAttached = false;

    try {
      const ctx = await this.ensureBrowser({ headless: false });
      const page = await this.getOrCreatePage(ctx);
      const targetUrl = projectUrl || "https://labs.google/fx/tools/flow";

      if (!page.url().includes(targetUrl)) {
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForTimeout(2500);
      }

      const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 1500)).catch(() => "");
      if (
        page.url().includes("accounts.google.com") ||
        (/sign in/i.test(bodyText) && !/new project|start generation|all media|done/i.test(bodyText))
      ) {
        this.updateStatus({
          state: "LOGIN_REQUIRED",
          lastError: "Google Flow login required. Click Resolve Required Action to sign in.",
        });
        return {
          ok: false,
          extensionsCompleted,
          actionRequired: true,
          error: "Google Flow login required. Click Resolve Required Action to sign in.",
        };
      }

      if (!page.url().includes("/project/")) {
        const newProjBtn = page.locator('button:has-text("New project"), a:has-text("New project")').first();
        if (await newProjBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          await newProjBtn.click();
          await page.waitForTimeout(3000);
        }
      }
      projectUrl = page.url();

      // Step 0: Initial Omni 1.2 Flash 8s 9:16 720p generation (unless already completed)
      const initialStep = params.steps.find((s) => s.stepIndex === 0);
      if (initialStep && !completedSet.has(0)) {
        const closePanelBtn = page.locator('button[aria-label="Close"]').first();
        if (await closePanelBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
          await closePanelBtn.click().catch(() => {});
          await page.waitForTimeout(500);
        }

        const settingsBtn = page.locator('button[aria-label="Settings trigger"]').first();
        if (!(await settingsBtn.isVisible().catch(() => false))) {
          const agentToggle = page.locator('button[aria-label="Flow agent"]').first();
          if (await agentToggle.isVisible({ timeout: 1500 }).catch(() => false)) {
            await agentToggle.click().catch(() => {});
            await page.waitForTimeout(700);
          }
        }

        if (await settingsBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
          await settingsBtn.click();
          await page.waitForTimeout(500);
          await page.locator('button:has-text("Video")').last().click().catch(() => {});
          await page.waitForTimeout(300);
          await page.locator('button:has-text("9:16")').last().click().catch(() => {});
          await page.waitForTimeout(300);
          await page.locator('button:has-text("x1")').last().click().catch(() => {});
          await page.waitForTimeout(300);

          // Explicitly ensure Omni 1.2 Flash is selected
          const modelDropdown = page.locator('button:has-text("Veo"), button:has-text("Omni")').last();
          if (await modelDropdown.isVisible({ timeout: 1500 }).catch(() => false)) {
            const label = (await modelDropdown.innerText().catch(() => "")).trim();
            if (!/Omni\s*1\.2/i.test(label)) {
              await modelDropdown.click().catch(() => {});
              await page.waitForTimeout(400);
              const omniOpt = page.locator('text=/Omni\\s*1\\.2\\s*Flash/i').last();
              if (await omniOpt.isVisible({ timeout: 1500 }).catch(() => false)) {
                await omniOpt.click().catch(() => {});
              }
            }
          }
          await page.keyboard.press("Escape").catch(() => {});
          await page.waitForTimeout(400);
        }

        if (params.referenceImagePath && fs.existsSync(params.referenceImagePath)) {
          const fileInput = page.locator('input[type="file"]').first();
          if ((await fileInput.count()) > 0) {
            await fileInput.setInputFiles(params.referenceImagePath).catch(() => {});
            await page.waitForTimeout(1200);
            referenceAttached = true;
          }
        }

        const textbox = page.locator('div[role="textbox"][contenteditable="true"]').first();
        await textbox.waitFor({ state: "visible", timeout: 15_000 });
        await textbox.click();
        await page.keyboard.press("Control+A").catch(() => {});
        await page.keyboard.press("Backspace").catch(() => {});
        await page.keyboard.insertText(initialStep.prompt);
        await page.waitForTimeout(500);

        const beforeTileCount = await page.locator("flow-grid-tile-container").count();
        await page.locator('button[aria-label="Start generation"]').first().click();
        await page.waitForTimeout(1500);

        const approveBtn = page
          .locator('button:has-text("Always approve in project"), button:has-text("Approve")')
          .first();
        if (await approveBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
          if (params.autoApproveWithinBudget === false) {
            return {
              ok: false,
              projectUrl,
              extensionsCompleted,
              actionRequired: true,
              error: "Flow credit confirmation requires manual approval.",
            };
          }
          await approveBtn.click().catch(() => {});
          await page.waitForTimeout(1000);
        }

        const deadline = Date.now() + (params.timeoutMsPerStep ?? 240_000);
        let ready = false;
        while (Date.now() < deadline) {
          const check = await page.evaluate((prevCount) => {
            const text = document.body.innerText;
            if (/out of credits|insufficient credits|monthly limit|quota exceeded/i.test(text)) {
              return { status: "QUOTA" };
            }
            const cards = Array.from(document.querySelectorAll("flow-grid-tile-container")) as HTMLElement[];
            if (cards.length <= prevCount) return { status: "PENDING" };
            const cardText = (cards[0].textContent || "").replace(/\s+/g, " ").trim();
            if (/failed|couldn't generate|policy/i.test(cardText)) return { status: "FAILED" };
            if (/\d+%/.test(cardText) || /generating|queued/i.test(cardText)) return { status: "PENDING" };
            if (
              Boolean(cards[0].querySelector('button[aria-label="More options"]')) &&
              (cardText.includes("play_circle") || Boolean(cards[0].querySelector("video")))
            ) {
              return { status: "READY" };
            }
            return { status: "PENDING" };
          }, beforeTileCount);

          if (check.status === "QUOTA") {
            return {
              ok: false,
              projectUrl,
              extensionsCompleted,
              waitingForCredits: true,
              actionRequired: true,
              error: "Google Flow credits exhausted during initial Omni generation.",
            };
          }
          if (check.status === "FAILED") {
            return {
              ok: false,
              projectUrl,
              extensionsCompleted,
              error: "Google Flow initial Omni generation failed.",
            };
          }
          if (check.status === "READY") {
            ready = true;
            break;
          }
          await page.waitForTimeout(3000);
        }

        if (!ready) {
          return {
            ok: false,
            projectUrl,
            extensionsCompleted,
            error: "Timed out waiting for initial Omni 1.2 Flash video generation.",
          };
        }

        completedSet.add(0);
        await params.onStepComplete?.(0, { projectUrl, modelUsed: "Omni 1.2 Flash" });
      }

      // Steps 1..N: Native Flow Extend on the SAME continuous video
      const extendSteps = params.steps.filter((s) => s.stepIndex > 0).sort((a, b) => a.stepIndex - b.stepIndex);
      for (const step of extendSteps) {
        if (completedSet.has(step.stepIndex)) continue;

        // Ensure we are inside the Scene/Timeline Editor for the video
        const addClipBtn = page.locator('button[aria-label="Add clip"]').first();
        if (!(await addClipBtn.isVisible({ timeout: 2500 }).catch(() => false))) {
          const tile = page.locator("flow-grid-tile-container").first();
          await tile.waitFor({ state: "visible", timeout: 10_000 });
          await tile.click();
          await addClipBtn.waitFor({ state: "visible", timeout: 10_000 });
        }

        await addClipBtn.click();
        await page.waitForTimeout(600);
        const extendMenuItem = page
          .locator('[role="menuitem"]:has-text("Extend"), button:has-text("Extend")')
          .last();
        if (!(await extendMenuItem.isVisible({ timeout: 4000 }).catch(() => false))) {
          return {
            ok: false,
            projectUrl,
            extensionsCompleted,
            actionRequired: true,
            error: "Google Flow native Extend option is unavailable in this timeline editor.",
          };
        }
        await extendMenuItem.click();
        await page.waitForTimeout(800);

        const exitExtendBtn = page.locator('button[aria-label="Exit extend mode"]').first();
        await exitExtendBtn.waitFor({ state: "visible", timeout: 8000 });

        if (params.referenceImagePath && fs.existsSync(params.referenceImagePath)) {
          const fileInput = page.locator('input[type="file"]').first();
          if ((await fileInput.count()) > 0) {
            await fileInput.setInputFiles(params.referenceImagePath).catch(() => {});
            await page.waitForTimeout(1200);
            referenceAttached = true;
          }
        }

        const textbox = page.locator('div[role="textbox"][contenteditable="true"]').first();
        await textbox.waitFor({ state: "visible", timeout: 8000 });
        await textbox.click();
        await page.keyboard.press("Control+A").catch(() => {});
        await page.keyboard.press("Backspace").catch(() => {});
        await page.keyboard.insertText(step.prompt);
        await page.waitForTimeout(500);

        await page.locator('button[aria-label="Start generation"]').first().click();
        await page.waitForTimeout(1500);

        const approveBtn = page
          .locator('button:has-text("Always approve in project"), button:has-text("Approve")')
          .first();
        if (await approveBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
          await approveBtn.click().catch(() => {});
          await page.waitForTimeout(1000);
        }

        const extDeadline = Date.now() + (params.timeoutMsPerStep ?? 240_000);
        let extReady = false;
        while (Date.now() < extDeadline) {
          const extCheck = await page.evaluate(() => {
            const text = document.body.innerText;
            if (/out of credits|insufficient credits|monthly limit|quota exceeded/i.test(text)) {
              return { status: "QUOTA" };
            }
            if (/failed|couldn't generate|policy/i.test(text)) {
              return { status: "FAILED" };
            }
            if (/\d+%/.test(text) || /extending|generating|queued/i.test(text)) {
              return { status: "PENDING" };
            }
            const dlBtn = document.querySelector('button[aria-label="Download media"]') as HTMLButtonElement | null;
            if (dlBtn && !dlBtn.disabled) {
              return { status: "READY" };
            }
            return { status: "PENDING" };
          });

          if (extCheck.status === "QUOTA") {
            return {
              ok: false,
              projectUrl,
              extensionsCompleted,
              waitingForCredits: true,
              actionRequired: true,
              error: `Google Flow credits exhausted before completing extension ${step.stepIndex}.`,
            };
          }
          if (extCheck.status === "FAILED") {
            return {
              ok: false,
              projectUrl,
              extensionsCompleted,
              error: `Google Flow native Extend step ${step.stepIndex} failed.`,
            };
          }
          if (extCheck.status === "READY") {
            extReady = true;
            break;
          }
          await page.waitForTimeout(3000);
        }

        if (!extReady) {
          return {
            ok: false,
            projectUrl,
            extensionsCompleted,
            error: `Timed out waiting for Omni Extend step ${step.stepIndex}.`,
          };
        }

        completedSet.add(step.stepIndex);
        extensionsCompleted++;
        await params.onStepComplete?.(step.stepIndex, { projectUrl, modelUsed: "Omni 1.2 Flash" });
      }

      // Download the single final extended continuous video from the Scene Editor
      const downloadMediaBtn = page.locator('button[aria-label="Download media"]').first();
      await downloadMediaBtn.waitFor({ state: "visible", timeout: 10_000 });
      const dlMenuPromise = page.waitForEvent("download", { timeout: 60_000 }).catch(() => null);
      await downloadMediaBtn.click();
      await page.waitForTimeout(600);

      let dl = await dlMenuPromise;
      if (!dl) {
        const resBtn = page
          .locator('[role="menuitem"]:has-text("720p"), [role="menuitem"]:has-text("Original")')
          .last();
        if (await resBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
          const [resDl] = await Promise.all([
            page.waitForEvent("download", { timeout: 60_000 }),
            resBtn.click(),
          ]);
          dl = resDl;
        }
      }

      if (!dl) {
        return {
          ok: false,
          projectUrl,
          extensionsCompleted,
          error: "Could not download the final extended Omni video from Flow.",
        };
      }

      fs.mkdirSync(this.status.downloadDir, { recursive: true });
      const destPath = path.join(this.status.downloadDir, params.destFileName);
      await dl.saveAs(destPath);

      return {
        ok: true,
        filePath: destPath,
        projectUrl,
        modelUsed: "Omni 1.2 Flash",
        referenceAttached,
        extensionsCompleted,
      };
    } catch (err: any) {
      return {
        ok: false,
        projectUrl,
        extensionsCompleted,
        error: err?.message || "Omni continuous video generation failed.",
      };
    }
  }

  async closeBrowser(): Promise<GeminiBrowserStatus> {
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
    return this.updateStatus({
      state: "BROWSER_CLOSED",
      browserRunning: false,
      cdpEndpoint: null,
      lastCheckedAt: new Date().toISOString(),
    });
  }

  async disconnect(): Promise<GeminiBrowserStatus> {
    if (this.context) {
      await this.context.clearCookies().catch(() => {});
      await this.context.close().catch(() => {});
      this.context = null;
    }
    return this.updateStatus({
      state: "NOT_CONNECTED",
      accountLabel: null,
      browserRunning: false,
      cdpEndpoint: null,
      lastCheckedAt: new Date().toISOString(),
      lastError: null,
    });
  }
}

const globalForGemini = globalThis as unknown as {
  __geminiBrowserManager?: GeminiBrowserManagerSingleton;
};

export const geminiBrowserManager =
  globalForGemini.__geminiBrowserManager ??
  (globalForGemini.__geminiBrowserManager = new GeminiBrowserManagerSingleton());
