import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { initDatabase, closeDatabase } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { SocialVideoProducer } from "@/lib/video/producer";
import { VIDEO_EXPORT_PRESETS } from "@/lib/video/presets";

describe("Phase 15 — Automated Social Video Production Studio (Real Local MP4 Render)", () => {
  const createdProjectIds: string[] = [];

  beforeEach(() => {
    initDatabase(":memory:");
    delete process.env.HERMES_API_KEY; // Prove ₹0 zero-Gemini fallback works
  });

  afterEach(async () => {
    closeDatabase();
    for (const pid of createdProjectIds) {
      const dir = path.resolve(process.cwd(), "data", "video_renders", pid);
      if (fs.existsSync(dir)) {
        await fs.promises.rm(dir, { recursive: true, force: true });
      }
    }
    createdProjectIds.length = 0;
  });

  it("creates brand profile, converts Growth trend to Bang Motion project, renders real MP4 locally, passes QA, and saves Content Studio DRAFT", async () => {
    const db = initDatabase(":memory:");
    const now = new Date().toISOString();

    // 1. Seed a Growth Intelligence trend
    db.prepare(`
      INSERT INTO growth_trends (
        id, trend_name, platform, industry, niche, content_format, evidence_url, source_name,
        discovered_at, published_or_period, growth_evidence, competition_level, saturation_status,
        brand_relevance, suggested_opportunity, confidence_score, verified_observations, ai_interpretation, created_at
      ) VALUES ('trend-vid-1', 'Async Content Workflows', 'instagram', 'SaaS', 'Creator Tools', 'Reel / Carousel',
        'https://trends.google.com/trending/rss?geo=US', 'Google Trends', ?, ?, '{"approxSearchTraffic":"20K+"}',
        'LOW', 'EMERGING', 'High relevance', 'Show 3-step async workflow.', 0.9, '["Source: Google Trends"]', 'Rising signal', ?)
    `).run(now, now, now);

    // 2. Configure Brand Profile
    const brand = BrandProfileService.upsertProfile({
      name: "Hermes Studio",
      description: "Local-first social operations workspace for creators and small teams.",
      industry: "Creator SaaS",
      targetAudience: "Founders and social teams",
      brandVoice: "Clear, practical, authentic",
      primaryColor: "#0f172a",
      secondaryColor: "#38bdf8",
      accentColor: "#f59e0b",
      forbiddenClaims: ["guaranteed viral"],
      ctaPreferences: "Try the local workflow today.",
      isDefault: true,
    });
    expect(brand.isDefault).toBe(true);
    expect(VIDEO_EXPORT_PRESETS.length).toBeGreaterThanOrEqual(8);

    // 3. Produce Video Brief + Bang Motion HTML (0 Gemini calls)
    const project = await SocialVideoProducer.createProjectFromBrief({
      brandProfileId: brand.id,
      trendId: "trend-vid-1",
      presetId: "instagram-reels",
      durationSeconds: 4,
      language: "en",
      fingerprint: "kinetic-camera-world",
    });
    createdProjectIds.push(project.id);

    expect(project.conceptCandidates.length).toBe(3);
    expect(project.hooks.length).toBe(5);
    expect(project.storyboard.length).toBe(3);
    expect(project.htmlSource).toContain("window.OPENER");
    expect(project.htmlSource).not.toMatch(/<section[\s>]/i);
    expect(project.subtitleSrt).toContain("00:00:00,000 -->");
    expect(project.aiUsage.estimatedCostUsd).toBe(0);

    // 4. Approve Style & Update Scene (0 AI calls)
    const approved = SocialVideoProducer.updateProjectScenes(project.id, {
      styleApproved: true,
    });
    expect(approved.styleApproved).toBe(true);

    // 5. Render ACTUAL MP4 locally via Playwright Chromium + FFmpeg
    const rendered = await SocialVideoProducer.renderProjectLocally(project.id, {
      skipVoiceover: true,
    });

    expect(rendered.job.status).toBe("READY_FOR_REVIEW");
    expect(rendered.project.mp4Path).toBeTruthy();
    expect(fs.existsSync(rendered.project.mp4Path!)).toBe(true);
    expect(fs.statSync(rendered.project.mp4Path!).size).toBeGreaterThan(5000);
    expect(fs.existsSync(rendered.project.thumbnailPath!)).toBe(true);

    // 6. Verify QA report passed (Anti-PPT, Forbidden Claims, Keyframes, FFprobe H.264 1080x1920)
    expect(rendered.project.qualityReport.passed).toBe(true);
    expect(rendered.project.qualityReport.antiPptPassed).toBe(true);
    expect(rendered.project.qualityReport.forbiddenClaimsClean).toBe(true);
    expect(rendered.project.qualityReport.streamVerified).toBe(true);

    // 7. Send to Content Studio as DRAFT (never auto-publishes)
    const studioRes = await SocialVideoProducer.sendToContentStudio(project.id);
    expect(studioRes.post.status).toBe("DRAFT");
    expect(studioRes.post.title).toContain("[Video Draft]");
    expect(studioRes.project.contentStudioPostId).toBe(studioRes.post.id);
  }, 120_000);
});
