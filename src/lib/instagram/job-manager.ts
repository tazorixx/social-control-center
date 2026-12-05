import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import { getDb } from "@/lib/db";
import { GrowthOrchestrator } from "@/lib/growth/orchestrator";
import { HookStrategistAgent } from "@/lib/growth/agents/hook-strategist";
import { CompetitorIntelAgent } from "@/lib/growth/agents/competitor-intel";
import { HackerNewsPublicSource, GoogleTrendsRssSource } from "@/lib/growth/research-sources";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { InstagramResearchProvider } from "@/lib/instagram/research-provider";
import { ytDlpExecutable } from "@/lib/config/paths";

const execFileAsync = promisify(execFile);

export type ResearchJobStatus =
  | "QUEUED"
  | "PLANNING"
  | "DISCOVERING"
  | "AWAITING_USER_INPUT"
  | "VALIDATING"
  | "ANALYZING"
  | "SAVING"
  | "GENERATING_OPPORTUNITIES"
  | "COMPLETED"
  | "PARTIALLY_COMPLETED"
  | "PAUSED"
  | "CANCELLED"
  | "FAILED";

export type ResearchMode =
  | "QUICK"
  | "DEEP"
  | "TRENDING"
  | "COMPETITOR"
  | "COMMENT"
  | "REEL_ANALYSIS"
  | "DAILY";

export interface StartInstagramResearchInput {
  topic: string;
  niche?: string;
  audience?: string;
  location?: string;
  language?: string;
  researchMode?: ResearchMode;
  dateRangeDays?: number;
  targetResultCount?: number;
  competitors?: string[];
  capabilities?: string[];
  maxDurationSec?: number;
  sourceBudget?: number;
}

const activeControllers = new Map<string, { paused: boolean; cancelled: boolean }>();

function updateJobState(
  jobId: string,
  patch: Partial<{
    status: ResearchJobStatus;
    progressPct: number;
    aiProvider: string;
    aiModel: string;
    errorMessage: string | null;
    resultSummary: string | null;
  }>
) {
  const db = getDb();
  const now = new Date().toISOString();
  const current = db.prepare("SELECT * FROM instagram_research_jobs WHERE id = ?").get(jobId) as any;
  if (!current) return;
  db.prepare(`
    UPDATE instagram_research_jobs
    SET status = ?, progress_pct = ?, ai_provider = ?, ai_model = ?, error_message = ?, result_summary = ?, updated_at = ?
    WHERE id = ?
  `).run(
    patch.status ?? current.status,
    patch.progressPct ?? current.progress_pct,
    patch.aiProvider ?? current.ai_provider,
    patch.aiModel ?? current.ai_model,
    patch.errorMessage !== undefined ? patch.errorMessage : current.error_message,
    patch.resultSummary !== undefined ? patch.resultSummary : current.result_summary,
    now,
    jobId
  );
}

export class InstagramResearchJobManager {
  static createAndRunJob(input: StartInstagramResearchInput) {
    const db = getDb();
    const now = new Date().toISOString();
    const jobId = randomUUID();
    const topic = input.topic.trim();
    const niche = (input.niche || topic).trim();
    const audience = (input.audience || "Indian SMBs and creators").trim();
    const location = (input.location || "India").trim();
    const language = (input.language || "en").trim();
    const mode: ResearchMode = input.researchMode || "QUICK";
    const capabilities = input.capabilities?.length
      ? input.capabilities
      : ["keyword", "trends", "competitors", "hashtags", "opportunities"];

    db.prepare(`
      INSERT INTO instagram_research_jobs (
        id, topic, niche, audience, location, language, research_mode,
        date_range_days, target_result_count, competitors_json, capabilities_json,
        max_duration_sec, source_budget, status, progress_pct, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED', 0, ?, ?)
    `).run(
      jobId,
      topic,
      niche,
      audience,
      location,
      language,
      mode,
      input.dateRangeDays ?? 30,
      input.targetResultCount ?? 10,
      JSON.stringify(input.competitors ?? []),
      JSON.stringify(capabilities),
      input.maxDurationSec ?? 60,
      input.sourceBudget ?? 4,
      now,
      now
    );

    // Plan subtasks: Instagram persistent browser + YouTube + Google Trends IN + Hermes CLI (no HackerNews default substitute)
    updateJobState(jobId, { status: "PLANNING", progressPct: 10 });
    const plannedTasks: Array<{ taskType: string; sourceName: string; queryText: string }> = [
      { taskType: "instagram_explore", sourceName: "instagram_browser_discovery", queryText: `${topic} ${niche}` },
      { taskType: "keyword_discovery", sourceName: "youtube_ytdlp", queryText: `${topic} ${location}` },
      { taskType: "trend_validation", sourceName: "google_trends_rss", queryText: topic },
      { taskType: "hermes_research", sourceName: "hermes_agent_cli", queryText: `${topic} for ${audience} in ${location}` },
    ];
    if (capabilities.includes("competitors") && (input.competitors?.length ?? 0) > 0) {
      for (const comp of input.competitors!.slice(0, 3)) {
        plannedTasks.push({ taskType: "competitor_intel", sourceName: "public_profile_meta", queryText: comp });
      }
    }
    plannedTasks.push({ taskType: "opportunity_generation", sourceName: "hook_and_growth_agents", queryText: topic });

    for (const t of plannedTasks) {
      db.prepare(`
        INSERT INTO instagram_research_tasks (id, job_id, task_type, source_name, query_text, status, updated_at)
        VALUES (?, ?, ?, ?, ?, 'QUEUED', ?)
      `).run(randomUUID(), jobId, t.taskType, t.sourceName, t.queryText, now);
    }

    activeControllers.set(jobId, { paused: false, cancelled: false });
    void this.executeJob(jobId);

    return this.getJob(jobId);
  }

  static async executeJob(jobId: string): Promise<void> {
    const db = getDb();
    const job = db.prepare("SELECT * FROM instagram_research_jobs WHERE id = ?").get(jobId) as any;
    if (!job) return;
    const ctrl = activeControllers.get(jobId) ?? { paused: false, cancelled: false };
    activeControllers.set(jobId, ctrl);

    const tasks = db
      .prepare("SELECT * FROM instagram_research_tasks WHERE job_id = ? AND status IN ('QUEUED', 'FAILED') ORDER BY rowid ASC")
      .all(jobId) as any[];

    let succeeded = 0;
    let failed = 0;
    let totalItems = 0;
    const discoveredEvidence: Array<{ title: string; url: string; source: string }> = [];

    try {
      updateJobState(jobId, { status: "DISCOVERING", progressPct: 25 });

      for (let i = 0; i < tasks.length; i++) {
        if (ctrl.cancelled) {
          updateJobState(jobId, { status: "CANCELLED", resultSummary: "Cancelled by user." });
          return;
        }
        if (ctrl.paused) {
          updateJobState(jobId, { status: "PAUSED", resultSummary: "Paused by user; resume anytime." });
          return;
        }

        const task = tasks[i];
        const tStart = Date.now();
        db.prepare("UPDATE instagram_research_tasks SET status = 'RUNNING', attempts_count = attempts_count + 1, updated_at = ? WHERE id = ?")
          .run(new Date().toISOString(), task.id);

        try {
          let found = 0;

          if (task.source_name === "instagram_browser_discovery") {
            const tags = [
              ...job.topic.split(/\s+/).filter((w: string) => w.length > 3).slice(0, 2),
              "smallbusinessindia",
              "digitalmarketingindia",
            ];
            const igRes = await instagramBrowserManager.discoverExploreReels({
              tags,
              maxItems: job.target_result_count ?? 10,
              headless: true,
            });
            if (igRes.reels.length > 0) {
              const imp = InstagramResearchProvider.importRecords(
                igRes.reels.map((r) => ({
                  url: r.url,
                  caption: r.caption,
                  contentType: r.contentType,
                  sourceType: "personalized_explore",
                  publishedAt: r.publishedAt ?? undefined,
                })),
                "personalized_explore",
                job.topic
              );
              found = imp.importedNew;
              for (const r of igRes.reels) {
                discoveredEvidence.push({ title: r.caption.slice(0, 90), url: r.url, source: "instagram_explore_dom" });
              }
            } else if (igRes.error) {
              throw new Error(igRes.error);
            }
          } else if (task.source_name === "hermes_agent_cli") {
            const hermesStart = Date.now();
            try {
              const { stdout } = await execFileAsync(
                "hermes",
                [
                  "chat",
                  "-q",
                  `Give 3 concise Instagram Reel creative angles (no fabricated stats) for: ${task.query_text || job.topic}`,
                  "--oneshot",
                  "-Q",
                  "--run-budget",
                  "20",
                ],
                { timeout: 25_000 }
              );
              const trimmed = stdout.trim();
              if (trimmed) {
                found = 1;
                discoveredEvidence.push({
                  title: `Hermes CLI (${Date.now() - hermesStart}ms): ${trimmed.slice(0, 140)}`,
                  url: "hermes://local-cli",
                  source: "hermes_agent_cli",
                });
              }
            } catch (hErr: any) {
              throw new Error(`Hermes CLI unavailable or failed: ${hErr?.message || "timeout"}`);
            }
          } else if (task.source_name === "youtube_ytdlp") {
            const ytdlpExe = ytDlpExecutable();
            if (fs.existsSync(/*turbopackIgnore: true*/ ytdlpExe)) {
              const { stdout } = await execFileAsync(
                ytdlpExe,
                ["--dump-json", "--flat-playlist", "--no-warnings", `ytsearch3:${task.query_text}`],
                { timeout: 20_000 }
              );
              const records = stdout
                .split(/\r?\n/)
                .filter((l) => l.trim())
                .map((l) => JSON.parse(l))
                .map((d) => ({
                  url: String(d.url || d.webpage_url || ""),
                  title: String(d.title || "YouTube Reference"),
                  caption: `${d.title || ""} #${job.niche.replace(/[^a-zA-Z0-9]/g, "")}`,
                  creatorHandle: d.channel || d.uploader || undefined,
                  contentType: "reel" as const,
                  sourceType: "youtube_public_index",
                  metrics: { views: d.view_count ?? null, likes: null, comments: null, shares: null },
                }))
                .filter((r) => r.url);
              const imp = InstagramResearchProvider.importRecords(records, "youtube_public_index", job.topic);
              found = imp.importedNew;
              for (const r of records) {
                discoveredEvidence.push({ title: r.title, url: r.url, source: "youtube_ytdlp" });
              }
            } else {
              throw new Error("yt-dlp not present in lab venv");
            }
          } else if (task.source_name === "hackernews_algolia") {
            const items = await new HackerNewsPublicSource().fetchTrends(task.query_text);
            const records = items.map((it) => ({
              url: it.url,
              title: it.title,
              caption: `${it.title} — ${it.snippet}`,
              contentType: "post" as const,
              sourceType: "hackernews_algolia",
              publishedAt: it.publishedAt,
              metrics: null,
            }));
            const imp = InstagramResearchProvider.importRecords(records, "hackernews_algolia", job.topic);
            found = imp.importedNew;
            for (const r of records) {
              discoveredEvidence.push({ title: r.title, url: r.url, source: "hackernews_algolia" });
            }
          } else if (task.source_name === "google_trends_rss") {
            updateJobState(jobId, { status: "VALIDATING", progressPct: 55 });
            const items = await new GoogleTrendsRssSource().fetchTrends(task.query_text, "IN");
            const qTokens = job.topic.toLowerCase().split(/\s+/).filter((w: string) => w.length > 3);
            const matched = items.filter((it) =>
              qTokens.some((tok: string) => it.title.toLowerCase().includes(tok))
            );
            found = matched.length;
            for (const r of matched) {
              discoveredEvidence.push({ title: r.title, url: r.url, source: "google_trends_in" });
            }
          } else if (task.source_name === "public_profile_meta") {
            updateJobState(jobId, { status: "ANALYZING", progressPct: 68 });
            const handle = task.query_text.replace(/^@/, "").replace(/^https?:\/\/[^/]+\//, "").replace(/\/$/, "");
            const compRes = await new CompetitorIntelAgent().analyzeCompetitor({
              name: handle,
              platform: "instagram",
              profileUrl: task.query_text.startsWith("http") ? task.query_text : `https://www.instagram.com/${handle}/`,
              handle: `@${handle}`,
              niche: job.niche,
            });
            found = 1;
            discoveredEvidence.push({
              title: `Competitor: ${compRes.competitor.name}`,
              url: compRes.competitor.profileUrl,
              source: "competitor_intel",
            });
          } else if (task.source_name === "hook_and_growth_agents") {
            updateJobState(jobId, { status: "GENERATING_OPPORTUNITIES", progressPct: 85 });
            const hookRes = await new HookStrategistAgent().run({
              niche: job.niche,
              targetAudience: job.audience,
              platforms: ["instagram"],
              topicContext: job.topic,
              sourceAttribution: discoveredEvidence[0]?.url || "Instagram Research Workspace",
            });

            const topHooks = hookRes.hooks.slice(0, 5).map((h) => h.hookText);
            const synth = await synthesizeWithZeroCostAI<{
              reelConcept: string;
              scriptText: string;
              caption: string;
              cta: string;
            }>({
              systemPrompt: "Create an original, non-copied Instagram Reel concept from verified research.",
              userPrompt: `Topic: ${job.topic}. Niche: ${job.niche}. Audience: ${job.audience}. Evidence: ${discoveredEvidence.map((e) => e.title).slice(0, 3).join("; ")}`,
              deterministicFallback: () => ({
                reelConcept: `45s educational breakdown of "${job.topic}" tailored for ${job.audience} in ${job.location}.`,
                scriptText: `Hook (0-3s): ${topHooks[0] || job.topic}\n\nProblem (3-15s): Why most ${job.audience} lose attention in ${job.niche}.\n\nSolution (15-35s): 3 actionable steps backed by observed audience questions.\n\nCTA (35-45s): Save this Reel and comment "${job.niche.split(" ")[0].toUpperCase()}" for the checklist.`,
                caption: `${job.topic} — 3 practical takeaways for ${job.audience}.\n\nSave for your next campaign.`,
                cta: `Save & comment for the ${job.niche} checklist.`,
              }),
            });

            const storyboard = [
              { scene: 1, durationSec: 3, visual: "Bold kinetic hook text", caption: topHooks[0] || job.topic },
              { scene: 2, durationSec: 12, visual: "Problem framing & proof metric", caption: "The #1 friction point" },
              { scene: 3, durationSec: 20, visual: "3-step actionable framework", caption: "Step-by-step workflow" },
              { scene: 4, durationSec: 10, visual: "Clear CTA end card", caption: synth.data.cta },
            ];

            const hashtags = [
              `#${job.niche.replace(/[^a-zA-Z0-9]/g, "")}`,
              `#${job.location.replace(/[^a-zA-Z0-9]/g, "")}Business`,
              "#InstagramReels",
              "#ContentStrategy",
            ];

            db.prepare(`
              INSERT INTO instagram_opportunities (
                id, job_id, title, source_url, recommended_format, hooks_json,
                reel_concept, script_text, storyboard_json, captions_json,
                visual_direction, animation_instructions, voiceover_script,
                instagram_caption, hashtags_json, cta_text, evidence_rationale, created_at
              ) VALUES (?, ?, ?, ?, 'Instagram Reel (9:16)', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              randomUUID(),
              jobId,
              `${job.topic} — Original Reel Opportunity`,
              discoveredEvidence[0]?.url || null,
              JSON.stringify(topHooks),
              synth.data.reelConcept,
              synth.data.scriptText,
              JSON.stringify(storyboard),
              JSON.stringify(storyboard.map((s) => s.caption)),
              "Clean high-contrast typography, 9:16 vertical framing, 2-3s cut rhythm",
              "Bang Motion kinetic-camera-world with 3-beat word reveal",
              synth.data.scriptText,
              synth.data.caption,
              JSON.stringify(hashtags),
              synth.data.cta,
              `Grounded in ${discoveredEvidence.length} discovered public references.`,
              new Date().toISOString()
            );

            updateJobState(jobId, {
              aiProvider: synth.engine,
              aiModel: synth.engine === "hermes-local" ? (process.env.HERMES_DEFAULT_MODEL || "hermes-agent") : "deterministic-local-v1",
            });
            found = 1;
          }

          totalItems += found;
          succeeded++;
          db.prepare("UPDATE instagram_research_tasks SET status = 'SUCCEEDED', items_found = ?, duration_ms = ?, updated_at = ? WHERE id = ?")
            .run(found, Date.now() - tStart, new Date().toISOString(), task.id);
        } catch (err: any) {
          failed++;
          db.prepare("UPDATE instagram_research_tasks SET status = 'FAILED', duration_ms = ?, error_message = ?, updated_at = ? WHERE id = ?")
            .run(Date.now() - tStart, err?.message || "Task failed", new Date().toISOString(), task.id);
        }

        const pct = Math.min(95, 25 + Math.round(((i + 1) / tasks.length) * 70));
        updateJobState(jobId, { progressPct: pct });
      }

      const browserState = instagramBrowserManager.getStatus().state;
      const finalStatus: ResearchJobStatus =
        succeeded === 0 && failed > 0
          ? "FAILED"
          : failed > 0
          ? "PARTIALLY_COMPLETED"
          : "COMPLETED";

      updateJobState(jobId, {
        status: finalStatus,
        progressPct: 100,
        resultSummary: `Completed ${succeeded}/${tasks.length} tasks (${totalItems} items/outputs). Browser: ${browserState}.`,
      });
    } catch (err: any) {
      updateJobState(jobId, {
        status: "FAILED",
        errorMessage: err?.message || "Unexpected research job error.",
      });
    }
  }

  static pauseJob(jobId: string) {
    const ctrl = activeControllers.get(jobId);
    if (ctrl) ctrl.paused = true;
    updateJobState(jobId, { status: "PAUSED" });
    return this.getJob(jobId);
  }

  static resumeJob(jobId: string) {
    const ctrl = { paused: false, cancelled: false };
    activeControllers.set(jobId, ctrl);
    updateJobState(jobId, { status: "DISCOVERING" });
    void this.executeJob(jobId);
    return this.getJob(jobId);
  }

  static cancelJob(jobId: string) {
    const ctrl = activeControllers.get(jobId);
    if (ctrl) ctrl.cancelled = true;
    updateJobState(jobId, { status: "CANCELLED" });
    return this.getJob(jobId);
  }

  static retryFailed(jobId: string) {
    const db = getDb();
    db.prepare("UPDATE instagram_research_tasks SET status = 'QUEUED' WHERE job_id = ? AND status = 'FAILED'").run(jobId);
    return this.resumeJob(jobId);
  }

  static deleteJob(jobId: string) {
    const db = getDb();
    db.prepare("DELETE FROM instagram_research_jobs WHERE id = ?").run(jobId);
  }

  static getJob(jobId: string) {
    const db = getDb();
    const job = db.prepare("SELECT * FROM instagram_research_jobs WHERE id = ?").get(jobId) as any;
    if (!job) return null;
    const tasks = db.prepare("SELECT * FROM instagram_research_tasks WHERE job_id = ? ORDER BY rowid ASC").all(jobId);
    return { ...job, tasks };
  }

  static listWorkspaceData() {
    const db = getDb();
    const jobs = db.prepare("SELECT * FROM instagram_research_jobs ORDER BY created_at DESC LIMIT 20").all() as any[];
    const tasks = db.prepare("SELECT * FROM instagram_research_tasks ORDER BY rowid DESC LIMIT 50").all() as any[];
    const opportunities = db.prepare("SELECT * FROM instagram_opportunities ORDER BY created_at DESC LIMIT 20").all() as any[];
    const schedules = db.prepare("SELECT * FROM instagram_research_schedules ORDER BY created_at DESC").all() as any[];

    return {
      jobs,
      tasks,
      opportunities: opportunities.map((o) => ({
        ...o,
        hooks: JSON.parse(o.hooks_json || "[]"),
        storyboard: JSON.parse(o.storyboard_json || "[]"),
        captions: JSON.parse(o.captions_json || "[]"),
        hashtags: JSON.parse(o.hashtags_json || "[]"),
      })),
      schedules: schedules.map((s) => ({ ...s, enabled: Boolean(s.enabled) })),
    };
  }

  static createDraftFromOpportunity(opportunityId: string) {
    const db = getDb();
    const opp = db.prepare("SELECT * FROM instagram_opportunities WHERE id = ?").get(opportunityId) as any;
    if (!opp) throw new Error("Opportunity not found.");
    const hashtags = JSON.parse(opp.hashtags_json || "[]") as string[];
    return GrowthOrchestrator.convertResearchToDraft({
      sourceType: "opportunity",
      title: opp.title,
      context: `${opp.reel_concept}\n\n${opp.script_text}`,
      recommendedPlatform: "instagram",
      cta: opp.cta_text,
      hashtags,
      sourceUrl: opp.source_url || undefined,
    });
  }
}
