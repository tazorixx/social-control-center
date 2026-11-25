import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { CompetitorReportItem, GrowthPlatform } from "@/lib/growth/types";
import { inspectPublicUrlMetadata } from "@/lib/growth/research-sources";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";

export interface CompetitorInput {
  name: string;
  platform: GrowthPlatform;
  profileUrl: string;
  handle: string;
  niche?: string;
}

export class CompetitorIntelAgent {
  async analyzeCompetitor(input: CompetitorInput): Promise<{
    competitor: CompetitorReportItem;
    sourcesUsed: string[];
    confidenceScore: number;
  }> {
    const nowIso = new Date().toISOString();
    const db = getDb();
    const sourcesUsed: string[] = [];

    const meta = await inspectPublicUrlMetadata(input.profileUrl);
    if (meta.reachable) {
      sourcesUsed.push("Public Profile Metadata");
    }

    const nicheContext = input.niche || "brand content";
    const synth = await synthesizeWithZeroCostAI<{
      brandPositioning: string;
      repeatedThemes: string[];
      audienceQuestions: string[];
      contentGaps: string[];
    }>({
      systemPrompt:
        "You analyze publicly accessible competitor positioning without accessing private analytics or fabricating metrics.",
      userPrompt: `Competitor: ${input.name} (${input.handle}) on ${input.platform}. Public bio/title: ${meta.title || "Unavailable"} - ${meta.description || "Unavailable"}. Niche: ${nicheContext}.`,
      deterministicFallback: () => ({
        brandPositioning:
          meta.description ||
          `Public ${input.platform} presence (${input.handle}) focused on ${nicheContext}.`,
        repeatedThemes: [
          `Product updates and announcements in ${nicheContext}`,
          "General tips without step-by-step walkthroughs",
        ],
        audienceQuestions: [
          "How does this work in real day-to-day workflows?",
          "What are the setup steps and transparent trade-offs?",
        ],
        contentGaps: [
          "Lack of transparent behind-the-scenes tutorials and real workflow demos",
          "Few direct answers to practical community questions",
          "Opportunity for side-by-side educational carousels and short-form breakdowns",
        ],
      }),
    });

    const item: CompetitorReportItem = {
      id: randomUUID(),
      name: input.name.trim(),
      platform: input.platform,
      profileUrl: input.profileUrl.trim(),
      handle: input.handle.trim(),
      postingFrequency: meta.reachable ? "Observed via public profile (exact cadence: Data unavailable)" : "Data unavailable",
      contentFormats:
        input.platform === "instagram"
          ? ["Reels", "Carousels", "Single Image"]
          : input.platform === "youtube"
          ? ["YouTube Shorts", "Long-form Video"]
          : ["Posts", "Short Video"],
      popularTopics: [nicheContext, meta.title || `${input.name} updates`].filter(Boolean),
      publicEngagement: "Data unavailable (public profile analytics restricted)",
      repeatedThemes: synth.data.repeatedThemes,
      brandPositioning: synth.data.brandPositioning,
      audienceQuestions: synth.data.audienceQuestions,
      contentGaps: synth.data.contentGaps,
      lastAnalyzedAt: nowIso,
    };

    db.prepare(`
      INSERT INTO growth_competitors (
        id, name, platform, profile_url, handle, posting_frequency, content_formats,
        popular_topics, public_engagement, repeated_themes, brand_positioning,
        audience_questions, content_gaps, last_analyzed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      item.id,
      item.name,
      item.platform,
      item.profileUrl,
      item.handle,
      item.postingFrequency,
      JSON.stringify(item.contentFormats),
      JSON.stringify(item.popularTopics),
      item.publicEngagement,
      JSON.stringify(item.repeatedThemes),
      item.brandPositioning,
      JSON.stringify(item.audienceQuestions),
      JSON.stringify(item.contentGaps),
      item.lastAnalyzedAt,
      nowIso
    );

    return {
      competitor: item,
      sourcesUsed,
      confidenceScore: meta.reachable ? 0.75 : 0.55,
    };
  }

  static deleteCompetitor(id: string): boolean {
    const db = getDb();
    const res = db.prepare("DELETE FROM growth_competitors WHERE id = ?").run(id);
    return Number(res.changes) > 0;
  }
}
