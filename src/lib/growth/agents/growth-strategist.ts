import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import {
  CommunityReportItem,
  CompetitorReportItem,
  GrowthPlatform,
  GrowthStrategyReport,
  HookConceptItem,
  ResearchQueryInput,
  TrendReportItem,
  ViralContentAnalysis,
} from "@/lib/growth/types";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";

export class GrowthStrategistAgent {
  async run(
    input: ResearchQueryInput & {
      periodType?: "WEEKLY" | "MONTHLY";
      trends: TrendReportItem[];
      viralExamples: ViralContentAnalysis[];
      communities: CommunityReportItem[];
      competitors: CompetitorReportItem[];
      hooks: HookConceptItem[];
    }
  ): Promise<{
    report: GrowthStrategyReport;
    sourcesUsed: string[];
    confidenceScore: number;
  }> {
    const nowIso = new Date().toISOString();
    const db = getDb();
    const periodType = input.periodType ?? "WEEKLY";
    const targetPlatforms: GrowthPlatform[] =
      input.platforms && input.platforms.length > 0
        ? input.platforms
        : ["instagram", "facebook", "youtube", "linkedin"];

    const topTrendNames = input.trends.slice(0, 3).map((t) => t.trendName);
    const topCommunityNames = input.communities.slice(0, 3).map((c) => c.name);
    const topGaps = input.competitors.flatMap((c) => c.contentGaps).slice(0, 3);

    const synth = await synthesizeWithZeroCostAI<{
      executiveSummary: string;
      contentPillars: string[];
      campaignIdeas: string[];
      shortVideoConcepts: string[];
    }>({
      systemPrompt: "You are a Social Growth Strategist synthesizing verified research into an actionable plan.",
      userPrompt: `Niche: ${input.niche}. Audience: ${input.targetAudience}. Period: ${periodType}. Trends: ${topTrendNames.join("; ")}. Communities: ${topCommunityNames.join(", ")}. Gaps: ${topGaps.join("; ")}.`,
      deterministicFallback: () => ({
        executiveSummary: `${periodType === "WEEKLY" ? "Weekly" : "Monthly"} growth strategy for ${input.niche} targeting ${input.targetAudience}, grounded in ${input.trends.length} live trend signals, ${input.viralExamples.length} content analyses, and ${input.communities.length} public communities.`,
        contentPillars: [
          `Practical ${input.niche} Workflows & Tutorials`,
          `Audience Questions & Community Pain Points`,
          `Emerging Trend Breakdowns (${topTrendNames[0] || input.niche})`,
          `Transparent Proof & Behind-the-Scenes Case Studies`,
        ],
        campaignIdeas: [
          `"Ask & Solve" Series answering real questions from ${topCommunityNames[0] || "public communities"}`,
          `${periodType === "WEEKLY" ? "7-Day" : "30-Day"} ${input.niche} Breakdown Challenge`,
          topGaps[0]
            ? `Differentiation Series: ${topGaps[0]}`
            : `Original Data & Tutorial Series for ${input.targetAudience}`,
        ],
        shortVideoConcepts: [
          `30s Hook-First Reel/Short: "${input.hooks[0]?.hookText || `How to simplify ${input.niche}`}"`,
          `45s Mistake Breakdown: "${input.hooks.find((h) => h.category === "mistake")?.hookText || `3 common mistakes in ${input.niche}`}"`,
          `60s Before/After Walkthrough demonstrating real workflow results`,
        ],
      }),
    });

    const platformPlans = targetPlatforms.map((p) => {
      const freq =
        p === "instagram"
          ? "4-5x / week (3 Reels, 1-2 Carousels)"
          : p === "facebook"
          ? "3x / week (1 Video, 2 Community/Photo Posts)"
          : p === "youtube"
          ? "2-3x / week (Shorts + 1 Deep Dive)"
          : "3x / week (Insight Posts & Carousels)";
      const formats =
        p === "instagram"
          ? ["Reels", "Carousels"]
          : p === "facebook"
          ? ["Page Video", "Photo + Story"]
          : p === "youtube"
          ? ["YouTube Shorts", "Long-form"]
          : ["Document Carousel", "Text + Visual"];
      return {
        platform: p,
        frequency: freq,
        primaryFormats: formats,
        focus: `Convert ${input.niche} trends into original ${formats[0]} assets for ${input.targetAudience}.`,
      };
    });

    const publishingFrequency: Record<string, string> = {};
    for (const plan of platformPlans) {
      publishingFrequency[plan.platform] = plan.frequency;
    }

    const communityPlan =
      input.communities.length > 0
        ? input.communities.slice(0, 3).map(
            (c) => `Participate thoughtfully in ${c.name} (${c.officialUrl}): ${c.participationStrategy}`
          )
        : [
            `Monitor public discussions in ${input.niche} forums and turn recurring questions into educational posts without spamming.`,
          ];

    const prioritizedIdeas = input.trends.slice(0, 4).map((t, idx) => ({
      title: t.trendName,
      platform: t.platform,
      effort: (idx === 0 ? "LOW" : idx % 2 === 0 ? "MEDIUM" : "HIGH") as "LOW" | "MEDIUM" | "HIGH",
      relevanceScore: Math.round(t.confidenceScore * 100),
      rationale: t.suggestedOpportunity,
    }));

    const report: GrowthStrategyReport = {
      id: randomUUID(),
      title: `${periodType === "WEEKLY" ? "Weekly" : "Monthly"} Growth Strategy — ${input.niche}`,
      periodType,
      niche: input.niche,
      targetAudience: input.targetAudience,
      executiveSummary: synth.data.executiveSummary,
      contentPillars: synth.data.contentPillars,
      platformPlans,
      publishingFrequency,
      campaignIdeas: synth.data.campaignIdeas,
      communityPlan,
      shortVideoConcepts: synth.data.shortVideoConcepts,
      prioritizedIdeas,
      createdAt: nowIso,
    };

    db.prepare(`
      INSERT INTO growth_weekly_reports (
        id, title, period_type, niche, target_audience, executive_summary,
        content_pillars, platform_plans, publishing_frequency, campaign_ideas,
        community_plan, short_video_concepts, prioritized_ideas, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      report.id,
      report.title,
      report.periodType,
      report.niche,
      report.targetAudience,
      report.executiveSummary,
      JSON.stringify(report.contentPillars),
      JSON.stringify(report.platformPlans),
      JSON.stringify(report.publishingFrequency),
      JSON.stringify(report.campaignIdeas),
      JSON.stringify(report.communityPlan),
      JSON.stringify(report.shortVideoConcepts),
      JSON.stringify(report.prioritizedIdeas),
      report.createdAt
    );

    return {
      report,
      sourcesUsed: [synth.engine],
      confidenceScore: 0.85,
    };
  }
}
