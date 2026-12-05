import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { ResearchCollectorService } from "@/lib/studio/research-collector";
import {
  createResearchPromptPackage,
  importChatGPTProductionPackage,
  validateProductionPackage,
} from "@/lib/studio/production-package";
import { GeminiDownloadWatcher, probeImageMedia, probeVideoMedia, isValidEightSecondSceneDuration } from "@/lib/gemini/download-watcher";
import { GeminiVideoAssembler } from "@/lib/gemini/video-assembler";
import { hermesConfig } from "@/lib/hermes";
import { geminiDownloadDir } from "@/lib/config/paths";

export type ProductionRunState =
  | "RESEARCHING"
  | "PLANNING"
  | "PROMPTS_READY"
  | "GENERATING"
  | "ACTION_REQUIRED"
  | "WAITING_FOR_CREDITS"
  | "WAITING_FOR_DOWNLOAD"
  | "VALIDATING"
  | "ASSEMBLING"
  | "READY_FOR_REVIEW"
  | "FAILED";

export interface DailyProductionRunRecord {
  id: string;
  businessProfileId: string;
  targetDate: string;
  packageId: string | null;
  state: ProductionRunState;
  ideaSource: "AUTO" | "MANUAL";
  selectedIdea: string;
  objective: string;
  creditBudget: number;
  creditsReserved: number;
  creditsSpent: number;
  actionRequiredReason: string | null;
  errorMessage: string | null;
  timings: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toRunRecord(row: any): DailyProductionRunRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    targetDate: row.target_date,
    packageId: row.package_id ?? null,
    state: row.state,
    ideaSource: row.idea_source || "AUTO",
    selectedIdea: row.selected_idea || "",
    objective: row.objective || "",
    creditBudget: Number(row.credit_budget ?? 50),
    creditsReserved: Number(row.credits_reserved ?? 0),
    creditsSpent: Number(row.credits_spent ?? 0),
    actionRequiredReason: row.action_required_reason ?? null,
    errorMessage: row.error_message ?? null,
    timings: safeJson<Record<string, number>>(row.timings_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getIstDateAndTime(now = new Date()): { dateStr: string; timeHm: string } {
  const istMs = now.getTime() + 330 * 60_000;
  const ist = new Date(istMs);
  const dateStr = ist.toISOString().slice(0, 10);
  const timeHm = ist.toISOString().slice(11, 16);
  return { dateStr, timeHm };
}

export class AutomaticProductionService {
  /**
   * Automatically selects an original, non-repetitive daily idea and balanced objective
   * using business services, approved offers, cached 3-bucket research, and content history.
   */
  static selectAutomaticDailyIdea(businessProfileId: string): {
    idea: string;
    objective: string;
  } {
    const db = getDb();
    const bp = db.prepare("SELECT * FROM brand_profiles WHERE id = ?").get(businessProfileId) as any;
    if (!bp) throw new Error(`Business profile "${businessProfileId}" not found.`);

    const services = safeJson<string[]>(bp.products_services_json, []);
    const offers = safeJson<string[]>(bp.approved_offers_json, []);
    const recentItems = db
      .prepare(
        "SELECT category, headline, topic FROM daily_content_items WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 12"
      )
      .all(businessProfileId) as Array<{ category: string; headline: string; topic: string }>;

    const objectives = [
      "Educational",
      "Promotional",
      "Entertaining / Business Situation",
      "Brand Awareness",
    ];
    const lastCat = recentItems[0]?.category || "";
    const nextObjective =
      objectives.find((o) => !lastCat.toLowerCase().includes(o.split(" ")[0].toLowerCase())) ||
      objectives[recentItems.length % objectives.length];

    const research = ResearchCollectorService.getThreeBucketResearch(businessProfileId, 5);
    const principles = [
      ...research.highPerformingRefs.map((r) => r.interpretation.creativePrinciple),
      ...research.aiCreativeRefs.map((r) => r.interpretation.creativePrinciple),
      ...research.competitorRefs.map((r) => r.interpretation.creativePrinciple),
    ].filter(Boolean);

    const usedText = recentItems.map((i) => `${i.headline} ${i.topic}`.toLowerCase()).join(" | ");
    const candidateService =
      services.find((s) => !usedText.includes(s.toLowerCase())) || services[0] || bp.industry || "Core service";
    const candidateOffer = offers[0] ? ` (${offers[0]})` : "";
    const principleHint = principles[recentItems.length % Math.max(1, principles.length)] || "Lead with a concrete customer friction point";

    return {
      idea: `${nextObjective} spotlight on "${candidateService}"${candidateOffer} for ${bp.target_audience || "customers"} — applying principle: ${principleHint}`,
      objective: nextObjective,
    };
  }

  static getRunForDate(businessProfileId: string, targetDate: string): DailyProductionRunRecord | null {
    const row = getDb()
      .prepare("SELECT * FROM daily_production_runs WHERE business_profile_id = ? AND target_date = ?")
      .get(businessProfileId, targetDate) as any;
    return row ? toRunRecord(row) : null;
  }

  static listRecentRuns(businessProfileId?: string, limit = 20): DailyProductionRunRecord[] {
    const db = getDb();
    const rows = businessProfileId
      ? (db
          .prepare("SELECT * FROM daily_production_runs WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT ?")
          .all(businessProfileId, limit) as any[])
      : (db.prepare("SELECT * FROM daily_production_runs ORDER BY created_at DESC LIMIT ?").all(limit) as any[]);
    return rows.map(toRunRecord);
  }

  private static updateRun(
    runId: string,
    patch: Partial<{
      packageId: string | null;
      state: ProductionRunState;
      creditBudget: number;
      creditsReserved: number;
      creditsSpent: number;
      actionRequiredReason: string | null;
      errorMessage: string | null;
      timings: Record<string, number>;
    }>
  ): DailyProductionRunRecord {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM daily_production_runs WHERE id = ?").get(runId) as any;
    if (!cur) throw new Error(`Run "${runId}" not found.`);
    const now = new Date().toISOString();
    const mergedTimings = {
      ...safeJson<Record<string, number>>(cur.timings_json, {}),
      ...(patch.timings || {}),
    };
    db.prepare(
      `UPDATE daily_production_runs
       SET package_id = ?, state = ?, credit_budget = ?, credits_reserved = ?, credits_spent = ?,
           action_required_reason = ?, error_message = ?, timings_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      patch.packageId !== undefined ? patch.packageId : cur.package_id,
      patch.state ?? cur.state,
      patch.creditBudget ?? cur.credit_budget,
      patch.creditsReserved ?? cur.credits_reserved,
      patch.creditsSpent ?? cur.credits_spent,
      patch.actionRequiredReason !== undefined ? patch.actionRequiredReason : cur.action_required_reason,
      patch.errorMessage !== undefined ? patch.errorMessage : cur.error_message,
      JSON.stringify(mergedTimings),
      now,
      runId
    );
    return toRunRecord(db.prepare("SELECT * FROM daily_production_runs WHERE id = ?").get(runId));
  }

  /**
   * Starts or resumes a single daily production run for (businessProfileId, targetDate).
   * Prevents duplicate daily campaigns via UNIQUE(business_profile_id, target_date).
   */
  static async startOrResumeDailyRun(params: {
    businessProfileId: string;
    targetDate?: string;
    manualIdea?: string;
    costPerScene?: number;
    availableAccountCredits?: number;
    importedPackageJson?: string | unknown;
  }): Promise<{ run: DailyProductionRunRecord; deduplicated: boolean }> {
    const db = getDb();
    const targetDate = params.targetDate || getIstDateAndTime().dateStr;
    const existing = this.getRunForDate(params.businessProfileId, targetDate);
    if (existing && ["READY_FOR_REVIEW", "RESEARCHING", "PLANNING", "GENERATING", "ASSEMBLING"].includes(existing.state)) {
      return { run: existing, deduplicated: true };
    }

    const cfg = db
      .prepare("SELECT * FROM daily_content_configs WHERE business_profile_id = ?")
      .get(params.businessProfileId) as any;
    const creditBudget = Number(cfg?.daily_credit_budget ?? 50);
    const now = new Date().toISOString();

    let runId = existing?.id;
    if (!runId) {
      const auto = params.manualIdea?.trim()
        ? { idea: params.manualIdea.trim(), objective: "Manual Creative Brief" }
        : this.selectAutomaticDailyIdea(params.businessProfileId);
      runId = randomUUID();
      db.prepare(
        `INSERT INTO daily_production_runs (
          id, business_profile_id, target_date, state, idea_source, selected_idea,
          objective, credit_budget, created_at, updated_at
        ) VALUES (?, ?, ?, 'RESEARCHING', ?, ?, ?, ?, ?, ?)`
      ).run(
        runId,
        params.businessProfileId,
        targetDate,
        params.manualIdea?.trim() ? "MANUAL" : "AUTO",
        auto.idea,
        auto.objective,
        creditBudget,
        now,
        now
      );
    }

    let run = toRunRecord(db.prepare("SELECT * FROM daily_production_runs WHERE id = ?").get(runId));

    // Step 1: Research
    if (run.state === "RESEARCHING") {
      const t0 = Date.now();
      ResearchCollectorService.refreshThreeBucketResearch(params.businessProfileId);
      run = this.updateRun(runId, {
        state: "PLANNING",
        timings: { researchMs: Date.now() - t0 },
      });
    }

    // Step 2: Creative Planning
    if (run.state === "PLANNING" || run.state === "ACTION_REQUIRED") {
      const t0 = Date.now();
      const imageCount = Number(cfg?.daily_image_count ?? 2) >= 2 ? 2 : 1;
      const reelCount = Number(cfg?.daily_reel_count ?? 1);
      const contentType = reelCount > 0 && Number(cfg?.daily_image_count ?? 2) > 0 ? "BOTH" : reelCount > 0 ? "VIDEO" : "IMAGE";

      let pkgId = run.packageId;
      if (!pkgId) {
        const prepared = createResearchPromptPackage(params.businessProfileId, {
          contentType,
          imageAspectRatio: "4:5",
          imageCount,
          smallIdea: run.selectedIdea,
          language: cfg?.preferred_language || "hi-en",
          creativeStyle: cfg?.creative_style || "AUTO",
          marketingObjective: run.objective,
          targetDurationSec: 32,
        });
        pkgId = prepared.packageId;
      }

      if (params.importedPackageJson) {
        const imp = importChatGPTProductionPackage({
          businessProfileId: params.businessProfileId,
          packageId: pkgId,
          rawInput: params.importedPackageJson,
        });
        if (!imp.ok) {
          run = this.updateRun(runId, {
            packageId: pkgId,
            state: "ACTION_REQUIRED",
            actionRequiredReason: `Package validation failed: ${imp.errors.join("; ")}`,
            timings: { planningMs: Date.now() - t0 },
          });
          return { run, deduplicated: false };
        }
        run = this.updateRun(runId, {
          packageId: pkgId,
          state: "PROMPTS_READY",
          actionRequiredReason: null,
          timings: { planningMs: Date.now() - t0 },
        });
      } else {
        // Check if Hermes local planner is configured & reachable; never substitute low-quality hardcoded scripts
        const { baseUrl, apiKey } = hermesConfig();
        let hermesAvailable = false;
        if (apiKey) {
          try {
            const hRes = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(2000) });
            hermesAvailable = hRes.ok;
          } catch {
            hermesAvailable = false;
          }
        }
        if (!hermesAvailable) {
          run = this.updateRun(runId, {
            packageId: pkgId,
            state: "ACTION_REQUIRED",
            actionRequiredReason:
              "ChatGPT manual planning required (or configure Hermes local LLM). Copy Master Prompt in Creative Studio Step 2 and import ChatGPT JSON.",
            timings: { planningMs: Date.now() - t0 },
          });
          return { run, deduplicated: false };
        }
      }
    }

    // Step 3: Credit-Budget Protection before production
    if (run.state === "PROMPTS_READY" || run.state === "WAITING_FOR_CREDITS") {
      const costPerScene = Number(params.costPerScene ?? 12);
      const sceneCount = run.packageId
        ? (db
            .prepare("SELECT count(*) as cnt FROM gemini_generation_jobs WHERE job_type = 'VIDEO' AND provenance_json LIKE ?")
            .get(`%${run.packageId}%`) as any)?.cnt ?? 4
        : 4;
      const neededCredits = Math.max(0, Number(sceneCount)) * costPerScene;
      const effectiveBudget =
        params.availableAccountCredits !== undefined
          ? Math.min(run.creditBudget, params.availableAccountCredits)
          : run.creditBudget;

      if (neededCredits > effectiveBudget) {
        run = this.updateRun(runId, {
          state: "WAITING_FOR_CREDITS",
          actionRequiredReason: `Estimated ${neededCredits} credits exceeds available/budgeted ${effectiveBudget} credits. Preserving plan until allowance refreshes.`,
        });
        return { run, deduplicated: false };
      }

      run = this.updateRun(runId, {
        state: "WAITING_FOR_DOWNLOAD",
        creditsReserved: neededCredits,
        actionRequiredReason:
          `Prompts validated & credits reserved. Submit prompts in Gemini/Flow; downloads in ${geminiDownloadDir()} will auto-import.`,
      });
    }

    // Step 4: Download Import + Technical Validation + Assembly Recovery
    if (run.state === "WAITING_FOR_DOWNLOAD" || run.state === "VALIDATING" || run.state === "ASSEMBLING") {
      const tImp = Date.now();
      await GeminiDownloadWatcher.scanAndImport({});
      run = this.updateRun(runId, { timings: { downloadImportMs: Date.now() - tImp } });

      if (run.packageId) {
        const jobs = db
          .prepare("SELECT * FROM gemini_generation_jobs WHERE provenance_json LIKE ? ORDER BY created_at ASC")
          .all(`%${run.packageId}%`) as any[];
        const videoJobs = jobs.filter((j) => j.job_type === "VIDEO");
        const completedVideos = videoJobs.filter((j) => j.status === "COMPLETED" && j.final_media_id);

        if (videoJobs.length === 4 && completedVideos.length === 4) {
          const tVal = Date.now();
          const clipPaths: string[] = [];
          for (const vj of videoJobs) {
            const media = db.prepare("SELECT file_path FROM media_assets WHERE id = ?").get(vj.final_media_id) as any;
            if (!media?.file_path) continue;
            const probe = await probeVideoMedia(media.file_path);
            if (!probe.hasVideo || !isValidEightSecondSceneDuration(probe.durationSeconds)) {
              run = this.updateRun(runId, {
                state: "ACTION_REQUIRED",
                actionRequiredReason: `Video scene validation flagged duration ${probe.durationSeconds}s (expected 7s-9s). Review or replace scene.`,
                timings: { validationMs: Date.now() - tVal },
              });
              return { run, deduplicated: false };
            }
            clipPaths.push(media.file_path);
          }

          run = this.updateRun(runId, {
            state: "ASSEMBLING",
            timings: { validationMs: Date.now() - tVal },
          });
          const tAsm = Date.now();
          await GeminiVideoAssembler.assembleFourPartReel({
            packageId: run.packageId!,
            sceneClipPaths: clipPaths,
            title: `${run.objective} 32s Reel`,
          });
          run = this.updateRun(runId, {
            state: "READY_FOR_REVIEW",
            creditsSpent: run.creditsReserved,
            actionRequiredReason: null,
            timings: { assemblyMs: Date.now() - tAsm },
          });
        }
      }
    }

    return { run, deduplicated: false };
  }

  /**
   * Checks enabled businesses at their configured IST daily time and recovers non-terminal runs.
   */
  static async runDueDailyProductions(now = new Date()): Promise<DailyProductionRunRecord[]> {
    const db = getDb();
    const { dateStr, timeHm } = getIstDateAndTime(now);
    const out: DailyProductionRunRecord[] = [];

    // Recover non-terminal runs for today
    const activeRuns = db
      .prepare(
        "SELECT business_profile_id FROM daily_production_runs WHERE target_date = ? AND state IN ('RESEARCHING', 'WAITING_FOR_DOWNLOAD', 'VALIDATING', 'ASSEMBLING')"
      )
      .all(dateStr) as Array<{ business_profile_id: string }>;

    for (const r of activeRuns) {
      const res = await this.startOrResumeDailyRun({ businessProfileId: r.business_profile_id, targetDate: dateStr });
      out.push(res.run);
    }

    // Start due enabled businesses (skip businesses in Topic Mode so no duplicate research campaign starts)
    const configs = db
      .prepare("SELECT * FROM daily_content_configs WHERE enabled = 1 AND paused = 0 AND COALESCE(topic_mode_enabled, 0) = 0")
      .all() as any[];

    for (const cfg of configs) {
      const targetHm = String(cfg.generation_time || "09:00");
      if (timeHm < targetHm) continue;
      const existing = this.getRunForDate(cfg.business_profile_id, dateStr);
      if (existing) continue;
      const res = await this.startOrResumeDailyRun({ businessProfileId: cfg.business_profile_id, targetDate: dateStr });
      out.push(res.run);
    }

    return out;
  }
}

export { probeImageMedia };
