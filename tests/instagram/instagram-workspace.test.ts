import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { isPermittedInstagramUrl, buildDestinationUrl, instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { InstagramResearchProvider, isTelemetryPayload } from "@/lib/instagram/research-provider";

describe("Instagram Research Browser Manager & Provider", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("1. Enforces strict Instagram URL allowlist and destination builder", () => {
    expect(isPermittedInstagramUrl("https://www.instagram.com/rameshgaytonde7/")).toBe(true);
    expect(isPermittedInstagramUrl("https://instagram.com/explore/")).toBe(true);
    expect(isPermittedInstagramUrl("https://evil.example.com/phish")).toBe(false);
    expect(isPermittedInstagramUrl("file:///C:/Windows/System32")).toBe(false);
    expect(buildDestinationUrl("competitor", { competitorHandle: "@punerithaska" })).toBe(
      "https://www.instagram.com/punerithaska/"
    );
  });

  it("2. Rejects telemetry payloads, deduplicates URLs/shortcodes, and flags personalized Explore", () => {
    expect(isTelemetryPayload("https://www.instagram.com/api/v1/logging_client_events/")).toBe(true);

    const res1 = InstagramResearchProvider.importRecords(
      [
        { url: "https://www.instagram.com/api/v1/logging_client_events/", payloadName: "logging_client_events" },
        {
          url: "https://www.instagram.com/reel/C9Test123/?utm_source=ig_web_copy_link",
          caption: "Salon marketing India tips #salonindia",
          sourceType: "personalized_explore",
          metrics: { views: 5000, likes: null, comments: 12, shares: null },
        },
      ],
      "manual_import",
      "salon india"
    );

    expect(res1.rejectedTelemetry).toBe(1);
    expect(res1.importedNew).toBe(1);

    const res2 = InstagramResearchProvider.importRecords(
      [{ url: "https://www.instagram.com/reel/C9Test123/", caption: "Duplicate" }],
      "manual_import",
      "salon india"
    );
    expect(res2.importedNew).toBe(0);
    expect(res2.skippedDuplicates).toBe(1);

    const overview = InstagramResearchProvider.getOverview("salon");
    expect(overview.content.length).toBe(1);
    expect(overview.content[0].scores.personalizedExploreCaveat).toBe(true);
    expect(overview.content[0].scores.sourceReliability).toBeLessThanOrEqual(0.55);
  });

  it("3. Analyzes EN/HI/MR comments with SHA-256 PII anonymization", () => {
    const res = InstagramResearchProvider.analyzeComments(
      "author,text,timestamp\n@rohit_pune,Website banwane ka cost kitna hai?,2026-11-25T10:00:00Z\n@amit,Leads khup mahag aahet,2026-11-25T11:00:00Z",
      "csv"
    );
    expect(res.totalAnalyzed).toBe(2);
    expect(res.questions.length).toBe(1);
    expect(res.objections.length).toBe(1);

    const db = getDb();
    const rows = db.prepare("SELECT author_hash FROM instagram_comments").all() as Array<{ author_hash: string }>;
    expect(rows.every((r) => r.author_hash.startsWith("usr_"))).toBe(true);
  });

  it("4. Browser manager status never exposes cookies or passwords", () => {
    const status = instagramBrowserManager.getStatus();
    const json = JSON.stringify(status);
    expect(json).not.toContain("sessionid");
    expect(json).not.toContain("password");
    expect(status.profileDir).toContain("instagram-research-profile");
  });
});
