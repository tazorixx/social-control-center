import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { InstagramResearchJobManager } from "@/lib/instagram/job-manager";
import { InstagramResearchProvider } from "@/lib/instagram/research-provider";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { DailyProductionScheduler } from "@/lib/video/daily-scheduler";
import { BrandProfileService } from "@/lib/video/brand-profile";

describe("TAZORIXX Live Research-Only Acceptance & Unattended Scheduler Verification", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(async () => {
    DailyProductionScheduler.stop();
    await instagramBrowserManager.closeBrowser().catch(() => undefined);
    closeDatabase();
  });

  it("1. Executes live research-only acceptance test for TAZORIXX (Instagram DOM + YouTube + Trends + Hermes)", async () => {
    const job = InstagramResearchJobManager.createAndRunJob({
      topic: "Website development and digital marketing for Indian local businesses",
      niche: "Website development & local business marketing",
      audience: "Indian local business owners",
      location: "India",
      language: "hi-en",
      researchMode: "TRENDING",
      dateRangeDays: 1,
      targetResultCount: 10,
    });
    expect(job).toBeTruthy();

    await InstagramResearchJobManager.executeJob(job!.id);
    const completed = InstagramResearchJobManager.getJob(job!.id)!;
    const overview = InstagramResearchProvider.getOverview();
    const workspace = InstagramResearchJobManager.listWorkspaceData();
    const browserStatus = instagramBrowserManager.getStatus();

    const igUrls = overview.content
      .filter((c) => String(c.canonical_url || "").includes("instagram.com"))
      .map((c) => ({
        url: c.canonical_url,
        type: c.content_type,
        publishedAt: c.published_at,
        observedAt: c.fetched_at,
        caption: (c.caption || "").slice(0, 100),
        scores: c.scores,
      }));

    const externalUrls = overview.content
      .filter((c) => !String(c.canonical_url || "").includes("instagram.com"))
      .map((c) => ({
        url: c.canonical_url,
        type: c.content_type,
        publishedAt: c.published_at,
        observedAt: c.fetched_at,
        caption: (c.caption || "").slice(0, 100),
      }));

    console.log(
      "RESEARCH_ONLY_ACCEPTANCE",
      JSON.stringify({
        researchJobId: completed.id,
        status: completed.status,
        browserStatus: {
          state: browserStatus.state,
          verifiedUsername: browserStatus.verifiedUsername,
          cdpEndpoint: browserStatus.cdpEndpoint,
        },
        tasks: completed.tasks.map((t: any) => ({
          source: t.source_name,
          status: t.status,
          itemsFound: t.items_found,
          durationMs: t.duration_ms,
          error: t.error_message,
        })),
        instagramUrlsCount: igUrls.length,
        instagramUrls: igUrls,
        externalUrlsCount: externalUrls.length,
        externalUrls,
        opportunities: workspace.opportunities.map((o: any) => ({
          title: o.title,
          hooks: o.hooks,
          rationale: o.evidence_rationale,
        })),
      })
    );

    expect(["COMPLETED", "PARTIALLY_COMPLETED"]).toContain(completed.status);
    expect(completed.tasks.some((t: any) => t.source_name === "instagram_browser_discovery")).toBe(true);
    expect(completed.tasks.some((t: any) => t.source_name === "hermes_agent_cli")).toBe(true);
  }, 120_000);

  it("2. Verifies unattended background interval scheduler fires automatically without calling runDueSchedules", async () => {
    const brand = BrandProfileService.upsertProfile({
      name: "TAZORIXX",
      description: "Websites for Indian local businesses",
      industry: "Website Development",
      targetAudience: "Indian local business owners",
      brandVoice: "Practical Hinglish",
      ctaPreferences: "DM TAZORIXX for a free website audit",
    });

    const db = getDb();
    const pastIso = new Date(Date.now() - 120_000).toISOString();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO instagram_research_schedules (
        id, name, topic, niche, audience, cadence, cron_or_hours, research_mode, enabled,
        auto_generate_video, video_mode, video_duration, video_language, business_profile_id,
        create_draft, video_count, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'DAILY', '24', 'QUICK', 1, 1, 'ORIGINAL_MOTION', 15, 'hi-en', ?, 1, 1, ?, ?, ?)
    `).run(
      "sched-unattended-1",
      "Unattended Loop Test",
      "Website development for Indian local businesses",
      "Website Development",
      "Indian local business owners",
      brand.id,
      pastIso,
      now,
      now
    );

    // Start background interval loop WITHOUT calling runDueSchedules directly
    DailyProductionScheduler.ensureStarted(500);

    // Poll DB up to 35s until background loop completes the schedule
    let row: any = null;
    for (let i = 0; i < 70; i++) {
      await new Promise((r) => setTimeout(r, 500));
      row = db.prepare("SELECT * FROM instagram_research_schedules WHERE id = ?").get("sched-unattended-1");
      if (row?.last_execution_status === "SUCCEEDED") break;
    }

    expect(row?.last_execution_status).toBe("SUCCEEDED");
    expect(row?.last_job_id).toBeTruthy();
    expect(new Date(row.next_run_at).getTime()).toBeGreaterThan(Date.now());
  }, 60_000);
});
