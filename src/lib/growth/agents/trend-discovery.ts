import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import {
  GrowthPlatform,
  PublicSourceObservation,
  ResearchQueryInput,
  TrendReportItem,
  TrendSaturationStatus,
} from "@/lib/growth/types";
import {
  GoogleTrendsRssSource,
  HackerNewsPublicSource,
  RedditPublicSource,
  ResearchSourceProvider,
} from "@/lib/growth/research-sources";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";

function classifySaturation(publishedAt: string): TrendSaturationStatus {
  const ageDays = Math.max(0, (Date.now() - new Date(publishedAt).getTime()) / (1000 * 60 * 60 * 24));
  if (ageDays <= 2) return "EMERGING";
  if (ageDays <= 7) return "RISING";
  if (ageDays <= 21) return "PEAK";
  return "DECLINING";
}

function mapTargetPlatform(obs: PublicSourceObservation, requested?: GrowthPlatform[]): GrowthPlatform {
  if (requested && requested.length > 0) {
    const first = requested.find((p) => p !== "web" && p !== "reddit");
    if (first) return first;
  }
  if (obs.platform === "reddit") return "linkedin";
  return "instagram";
}

export class TrendDiscoveryAgent {
  private sources: ResearchSourceProvider[];

  constructor(sources?: ResearchSourceProvider[]) {
    this.sources = sources ?? [
      new GoogleTrendsRssSource(),
      new HackerNewsPublicSource(),
      new RedditPublicSource(),
    ];
  }

  async run(input: ResearchQueryInput): Promise<{
    trends: TrendReportItem[];
    sourcesUsed: string[];
    confidenceScore: number;
  }> {
    const nowIso = new Date().toISOString();
    const industry = input.industry || input.niche;
    const sourcesUsed: string[] = [];
    const observations: PublicSourceObservation[] = [];

    // Fetch public sources in parallel; tolerate partial failures cleanly
    const settled = await Promise.allSettled(
      this.sources.map(async (src) => {
        const items = await src.fetchTrends(input.niche, input.geo);
        return { name: src.name, items };
      })
    );

    for (const res of settled) {
      if (res.status === "fulfilled" && res.value.items.length > 0) {
        sourcesUsed.push(res.value.name);
        observations.push(...res.value.items);
      }
    }

    const db = getDb();
    const trends: TrendReportItem[] = [];

    // Filter out stale trends (> 30 days old) so old trends are never labeled as current
    const freshObservations = observations.filter((obs) => {
      const ageDays = (Date.now() - new Date(obs.publishedAt).getTime()) / (1000 * 60 * 60 * 24);
      return Number.isFinite(ageDays) ? ageDays <= 30 : true;
    });

    const selected = freshObservations.slice(0, 6);

    for (const obs of selected) {
      const targetPlatform = mapTargetPlatform(obs, input.platforms);
      const saturation = classifySaturation(obs.publishedAt);
      const format =
        targetPlatform === "instagram"
          ? "Reel / Carousel"
          : targetPlatform === "youtube"
          ? "YouTube Shorts"
          : targetPlatform === "linkedin"
          ? "Document / Insight Post"
          : "Short Video / Post";

      const synth = await synthesizeWithZeroCostAI<{
        brandRelevance: string;
        suggestedOpportunity: string;
        aiInterpretation: string;
      }>({
        systemPrompt: "You are a Trend Discovery Analyst. Separate verified source facts from creative interpretation.",
        userPrompt: `Niche: ${input.niche}. Audience: ${input.targetAudience}. Observation: ${obs.title} (${obs.snippet}). Platform: ${targetPlatform}. Return JSON { brandRelevance, suggestedOpportunity, aiInterpretation }.`,
        deterministicFallback: () => ({
          brandRelevance: `High relevance to ${input.targetAudience} interested in ${input.niche}.`,
          suggestedOpportunity: `Create an original ${format} breaking down "${obs.title}" with practical takeaways for ${input.targetAudience}.`,
          aiInterpretation: `Early signal from ${obs.sourceName} indicates active audience curiosity around ${obs.title}; framing this through actionable education avoids generic commentary.`,
        }),
      });

      const verifiedObservations: string[] = [
        `Source: ${obs.sourceName}`,
        `Published/Observed: ${obs.publishedAt}`,
      ];
      if (obs.publicMetrics) {
        for (const [k, v] of Object.entries(obs.publicMetrics)) {
          verifiedObservations.push(`Observed ${k}: ${v}`);
        }
      } else {
        verifiedObservations.push("Public engagement metrics: Data unavailable");
      }

      const item: TrendReportItem = {
        id: randomUUID(),
        trendName: obs.title,
        platform: targetPlatform,
        industry,
        niche: input.niche,
        contentFormat: format,
        evidenceUrl: obs.url,
        sourceName: obs.sourceName,
        discoveredAt: nowIso,
        publishedOrPeriod: obs.publishedAt,
        growthEvidence: obs.publicMetrics
          ? JSON.stringify(obs.publicMetrics)
          : `Active public discussion on ${obs.sourceName}`,
        competitionLevel: saturation === "EMERGING" ? "LOW" : saturation === "RISING" ? "MEDIUM" : "HIGH",
        saturationStatus: saturation,
        brandRelevance: synth.data.brandRelevance,
        suggestedOpportunity: synth.data.suggestedOpportunity,
        confidenceScore: obs.publicMetrics ? 0.85 : 0.68,
        verifiedObservations,
        aiInterpretation: synth.data.aiInterpretation,
      };

      db.prepare(`
        INSERT INTO growth_trends (
          id, trend_name, platform, industry, niche, content_format, evidence_url, source_name,
          discovered_at, published_or_period, growth_evidence, competition_level, saturation_status,
          brand_relevance, suggested_opportunity, confidence_score, verified_observations, ai_interpretation, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        item.id,
        item.trendName,
        item.platform,
        item.industry,
        item.niche,
        item.contentFormat,
        item.evidenceUrl,
        item.sourceName,
        item.discoveredAt,
        item.publishedOrPeriod,
        item.growthEvidence,
        item.competitionLevel,
        item.saturationStatus,
        item.brandRelevance,
        item.suggestedOpportunity,
        item.confidenceScore,
        JSON.stringify(item.verifiedObservations),
        item.aiInterpretation,
        nowIso
      );

      trends.push(item);
    }

    const avgConfidence =
      trends.length > 0
        ? Number((trends.reduce((sum, t) => sum + t.confidenceScore, 0) / trends.length).toFixed(2))
        : 0;

    return { trends, sourcesUsed, confidenceScore: avgConfidence };
  }
}
