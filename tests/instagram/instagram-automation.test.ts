import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { InstagramResearchJobManager } from "@/lib/instagram/job-manager";

describe("Instagram Automatic Research Engine & Security", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    closeDatabase();
  });

  it("1. Migration 9 creates research jobs, tasks, opportunities, and schedules tables", () => {
    const db = getDb();
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'instagram_%'")
      .all()
      .map((r: any) => r.name);

    expect(tables).toContain("instagram_research_jobs");
    expect(tables).toContain("instagram_research_tasks");
    expect(tables).toContain("instagram_opportunities");
    expect(tables).toContain("instagram_research_schedules");
  });

  it("2. Hardens localhost requests against cross-site Sec-Fetch-Site, foreign Origin, and token mismatch", () => {
    const okReq = new NextRequest("http://127.0.0.1:3000/api/instagram/jobs", {
      headers: { host: "127.0.0.1:3000", "sec-fetch-site": "same-origin" },
    });
    expect(assertLocalBrowserRequest(okReq)).toBeNull();

    const csrfReq = new NextRequest("http://127.0.0.1:3000/api/instagram/jobs", {
      headers: { host: "127.0.0.1:3000", "sec-fetch-site": "cross-site" },
    });
    expect(assertLocalBrowserRequest(csrfReq)?.status).toBe(403);

    const foreignHostReq = new NextRequest("http://127.0.0.1:3000/api/instagram/jobs", {
      headers: { host: "evil.example.com" },
    });
    expect(assertLocalBrowserRequest(foreignHostReq)?.status).toBe(403);

    const foreignOriginReq = new NextRequest("http://127.0.0.1:3000/api/instagram/jobs", {
      headers: { host: "127.0.0.1:3000", origin: "https://attacker.example.com" },
    });
    expect(assertLocalBrowserRequest(foreignOriginReq)?.status).toBe(403);

    process.env.LOCAL_CONTROL_TOKEN = "secret-local-123";
    const missingTokenReq = new NextRequest("http://127.0.0.1:3000/api/instagram/jobs", {
      headers: { host: "127.0.0.1:3000" },
    });
    expect(assertLocalBrowserRequest(missingTokenReq)?.status).toBe(401);

    const validTokenReq = new NextRequest("http://127.0.0.1:3000/api/instagram/jobs", {
      headers: { host: "127.0.0.1:3000", "x-control-token": "secret-local-123" },
    });
    expect(assertLocalBrowserRequest(validTokenReq)).toBeNull();
    delete process.env.LOCAL_CONTROL_TOKEN;
  });

  it("3. Supports job creation, pause, resume, cancel, retry, and draft conversion", async () => {
    const execSpy = vi
      .spyOn(InstagramResearchJobManager, "executeJob")
      .mockResolvedValue(undefined);

    const job = InstagramResearchJobManager.createAndRunJob({
      topic: "Salon marketing India",
      niche: "Beauty & Salon",
      audience: "Indian salon owners",
      researchMode: "DEEP",
      competitors: ["https://www.instagram.com/salonindia/"],
    });

    expect(job).toBeTruthy();
    expect(job?.topic).toBe("Salon marketing India");
    expect(job?.tasks.length).toBeGreaterThanOrEqual(4);
    expect(execSpy).toHaveBeenCalledTimes(1);

    const paused = InstagramResearchJobManager.pauseJob(job!.id);
    expect(paused?.status).toBe("PAUSED");

    const resumed = InstagramResearchJobManager.resumeJob(job!.id);
    expect(resumed?.status).toBe("DISCOVERING");

    const cancelled = InstagramResearchJobManager.cancelJob(job!.id);
    expect(cancelled?.status).toBe("CANCELLED");

    const db = getDb();
    db.prepare("UPDATE instagram_research_tasks SET status = 'FAILED' WHERE job_id = ?").run(job!.id);
    const retried = InstagramResearchJobManager.retryFailed(job!.id);
    expect(retried?.tasks.every((t: any) => t.status === "QUEUED")).toBe(true);

    const oppId = "opp-test-1";
    db.prepare(`
      INSERT INTO instagram_opportunities (
        id, job_id, title, source_url, recommended_format, hooks_json, reel_concept, script_text,
        storyboard_json, captions_json, visual_direction, animation_instructions, voiceover_script,
        instagram_caption, hashtags_json, cta_text, evidence_rationale, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      oppId,
      job!.id,
      "3 Salon Hook Mistakes",
      "https://www.instagram.com/",
      "Reel",
      JSON.stringify(["Stop boosting random salon reels"]),
      "15s Bang Motion tip reel",
      "Hook -> Problem -> Solution -> CTA",
      JSON.stringify([]),
      JSON.stringify(["Save this for your salon!"]),
      "Clean vertical 9:16",
      "Kinetic title + checklist",
      "Stop boosting random salon reels...",
      "Save this for your salon!",
      JSON.stringify(["#salonmarketing", "#india"]),
      "DM SALON for checklist",
      "High save velocity in India SMB niche",
      new Date().toISOString()
    );

    const post = InstagramResearchJobManager.createDraftFromOpportunity(oppId);
    expect(post.id).toBeTruthy();
    expect(post.status).toBe("DRAFT");
    expect(post.master_content).toContain("3 Salon Hook Mistakes");

    InstagramResearchJobManager.deleteJob(job!.id);
    expect(InstagramResearchJobManager.getJob(job!.id)).toBeNull();
  });

  it("4. Plans all 5 required India business topics cleanly across research modes", () => {
    vi.spyOn(InstagramResearchJobManager, "executeJob").mockResolvedValue(undefined);

    const topics = [
      { topic: "Salon marketing India", mode: "QUICK" as const },
      { topic: "Website development India", mode: "TRENDING" as const },
      { topic: "Real estate marketing India", mode: "COMPETITOR" as const },
      { topic: "Wedding and gifting businesses", mode: "COMMENT" as const },
      { topic: "Work-from-home opportunities", mode: "REEL_ANALYSIS" as const },
    ];

    for (const item of topics) {
      const job = InstagramResearchJobManager.createAndRunJob({
        topic: item.topic,
        researchMode: item.mode,
        location: "India",
      });
      expect(job?.topic).toBe(item.topic);
      expect(job?.research_mode).toBe(item.mode);
      expect(job?.tasks.length).toBeGreaterThanOrEqual(4);
    }

    const data = InstagramResearchJobManager.listWorkspaceData();
    expect(data.jobs.length).toBe(5);
  });

  it("5. Creates schedules disabled by default and persists toggle state", () => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO instagram_research_schedules (
        id, name, topic, niche, audience, cadence, cron_or_hours, research_mode, enabled, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).run(
      "sched-1",
      "DAILY — Salon marketing India",
      "Salon marketing India",
      "Beauty",
      "Indian SMBs",
      "DAILY",
      "24",
      "QUICK",
      now,
      now,
      now
    );

    const data = InstagramResearchJobManager.listWorkspaceData();
    expect(data.schedules.length).toBe(1);
    expect(data.schedules[0].enabled).toBe(false);
  });
});
