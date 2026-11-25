import crypto, { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { PostService, SocialPlatform } from "@/lib/services/post";
import {
  CommunityReportItem,
  CompetitorReportItem,
  GrowthAgentName,
  GrowthPlatform,
  GrowthStrategyReport,
  HookConceptItem,
  ResearchQueryInput,
  ResearchRunRecord,
  TrendReportItem,
  ViralContentAnalysis,
} from "@/lib/growth/types";
import { TrendDiscoveryAgent } from "@/lib/growth/agents/trend-discovery";
import { ViralContentAgent } from "@/lib/growth/agents/viral-content";
import { CommunityResearchAgent } from "@/lib/growth/agents/community-research";
import { HookStrategistAgent } from "@/lib/growth/agents/hook-strategist";
import { CompetitorIntelAgent, CompetitorInput } from "@/lib/growth/agents/competitor-intel";
import { GrowthStrategistAgent } from "@/lib/growth/agents/growth-strategist";

const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes deduplication window

function computeCacheHash(agentName: string, payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(`${agentName}:${JSON.stringify(payload)}`)
    .digest("hex")
    .slice(0, 24);
}

function recordRun(run: ResearchRunRecord): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO growth_research_runs (
      id, agent_name, query_key, cache_hash, status, sources_used,
      cost_usd, duration_ms, confidence_score, error_message, result_summary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    run.id,
    run.agentName,
    run.queryKey,
    run.cacheHash,
    run.status,
    JSON.stringify(run.sourcesUsed),
    run.costUsd,
    run.durationMs,
    run.confidenceScore,
    run.errorMessage,
    run.resultSummary,
    run.createdAt
  );
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class GrowthOrchestrator {
  static getOverview(filters?: {
    platform?: string;
    niche?: string;
    saturationStatus?: string;
  }) {
    const db = getDb();

    const trendsRaw = db
      .prepare("SELECT * FROM growth_trends ORDER BY created_at DESC LIMIT 50")
      .all() as any[];
    const viralRaw = db
      .prepare("SELECT * FROM growth_viral_examples ORDER BY created_at DESC LIMIT 30")
      .all() as any[];
    const communitiesRaw = db
      .prepare("SELECT * FROM growth_communities ORDER BY created_at DESC LIMIT 30")
      .all() as any[];
    const competitorsRaw = db
      .prepare("SELECT * FROM growth_competitors ORDER BY created_at DESC LIMIT 30")
      .all() as any[];
    const hooksRaw = db
      .prepare("SELECT * FROM growth_hooks_library ORDER BY created_at DESC LIMIT 60")
      .all() as any[];
    const reportsRaw = db
      .prepare("SELECT * FROM growth_weekly_reports ORDER BY created_at DESC LIMIT 15")
      .all() as any[];
    const runsRaw = db
      .prepare("SELECT * FROM growth_research_runs ORDER BY created_at DESC LIMIT 30")
      .all() as any[];

    let trends: TrendReportItem[] = trendsRaw.map((r) => ({
      id: r.id,
      trendName: r.trend_name,
      platform: r.platform,
      industry: r.industry,
      niche: r.niche,
      contentFormat: r.content_format,
      evidenceUrl: r.evidence_url,
      sourceName: r.source_name,
      discoveredAt: r.discovered_at,
      publishedOrPeriod: r.published_or_period,
      growthEvidence: r.growth_evidence,
      competitionLevel: r.competition_level,
      saturationStatus: r.saturation_status,
      brandRelevance: r.brand_relevance,
      suggestedOpportunity: r.suggested_opportunity,
      confidenceScore: Number(r.confidence_score),
      verifiedObservations: safeJsonParse<string[]>(r.verified_observations, []),
      aiInterpretation: r.ai_interpretation,
    }));

    if (filters?.platform && filters.platform !== "ALL") {
      trends = trends.filter((t) => t.platform === filters.platform);
    }
    if (filters?.saturationStatus && filters.saturationStatus !== "ALL") {
      trends = trends.filter((t) => t.saturationStatus === filters.saturationStatus);
    }
    if (filters?.niche) {
      const q = filters.niche.toLowerCase();
      trends = trends.filter(
        (t) =>
          t.niche.toLowerCase().includes(q) ||
          t.trendName.toLowerCase().includes(q) ||
          t.industry.toLowerCase().includes(q)
      );
    }

    const viralExamples: ViralContentAnalysis[] = viralRaw.map((r) => ({
      id: r.id,
      sourceUrl: r.source_url,
      platform: r.platform,
      contentFormat: r.content_format,
      topic: r.topic,
      openingHook: r.opening_hook,
      videoStructure: r.video_structure,
      storytellingPattern: r.storytelling_pattern,
      durationSeconds: r.duration_seconds,
      editingStyle: r.editing_style,
      thumbnailDesign: r.thumbnail_design,
      captionStructure: r.caption_structure,
      ctaStrategy: r.cta_strategy,
      observedMetrics:
        r.observed_metrics === "Data unavailable"
          ? "Data unavailable"
          : safeJsonParse<Record<string, string | number>>(r.observed_metrics, {}),
      postedAt: r.posted_at,
      audienceRelevance: r.audience_relevance,
      whyItWorked: r.why_it_worked,
      reusableTechniques: safeJsonParse<string[]>(r.reusable_techniques, []),
      originalOpportunity: r.original_opportunity,
      confidenceScore: Number(r.confidence_score),
    }));

    const communities: CommunityReportItem[] = communitiesRaw.map((r) => ({
      id: r.id,
      name: r.name,
      platform: r.platform,
      officialUrl: r.official_url,
      topicNiche: r.topic_niche,
      targetAudience: r.target_audience,
      memberCountEstimate: r.member_count_estimate,
      activityIndicator: r.activity_indicator,
      communityRules: r.community_rules,
      promoRestrictions: r.promo_restrictions,
      businessRelevance: r.business_relevance,
      participationStrategy: r.participation_strategy,
      opportunities: safeJsonParse<string[]>(r.opportunities, []),
    }));

    const competitors: CompetitorReportItem[] = competitorsRaw.map((r) => ({
      id: r.id,
      name: r.name,
      platform: r.platform,
      profileUrl: r.profile_url,
      handle: r.handle,
      postingFrequency: r.posting_frequency,
      contentFormats: safeJsonParse<string[]>(r.content_formats, []),
      popularTopics: safeJsonParse<string[]>(r.popular_topics, []),
      publicEngagement: r.public_engagement,
      repeatedThemes: safeJsonParse<string[]>(r.repeated_themes, []),
      brandPositioning: r.brand_positioning,
      audienceQuestions: safeJsonParse<string[]>(r.audience_questions, []),
      contentGaps: safeJsonParse<string[]>(r.content_gaps, []),
      lastAnalyzedAt: r.last_analyzed_at,
    }));

    const hooks: HookConceptItem[] = hooksRaw.map((r) => ({
      id: r.id,
      category: r.category,
      hookText: r.hook_text,
      alternativeHooks: [],
      headlineOptions: safeJsonParse<string[]>(r.headline_options, []),
      structureTemplate: r.structure_template,
      visualDirection: r.visual_direction,
      captionTemplate: r.caption_template,
      ctaTemplate: r.cta_template,
      hashtags: safeJsonParse<string[]>(r.hashtags, []),
      recommendedPlatform: r.recommended_platform,
      recommendedFormat: r.recommended_format,
      sourceAttribution: r.source_attribution,
      isSaved: Boolean(r.is_saved),
    }));

    const reports: GrowthStrategyReport[] = reportsRaw.map((r) => ({
      id: r.id,
      title: r.title,
      periodType: r.period_type,
      niche: r.niche,
      targetAudience: r.target_audience,
      executiveSummary: r.executive_summary,
      contentPillars: safeJsonParse<string[]>(r.content_pillars, []),
      platformPlans: safeJsonParse<GrowthStrategyReport["platformPlans"]>(r.platform_plans, []),
      publishingFrequency: safeJsonParse<Record<string, string>>(r.publishing_frequency, {}),
      campaignIdeas: safeJsonParse<string[]>(r.campaign_ideas, []),
      communityPlan: safeJsonParse<string[]>(r.community_plan, []),
      shortVideoConcepts: safeJsonParse<string[]>(r.short_video_concepts, []),
      prioritizedIdeas: safeJsonParse<GrowthStrategyReport["prioritizedIdeas"]>(r.prioritized_ideas, []),
      createdAt: r.created_at,
    }));

    const runs: ResearchRunRecord[] = runsRaw.map((r) => ({
      id: r.id,
      agentName: r.agent_name,
      queryKey: r.query_key,
      cacheHash: r.cache_hash,
      status: r.status,
      sourcesUsed: safeJsonParse<string[]>(r.sources_used, []),
      costUsd: Number(r.cost_usd),
      durationMs: Number(r.duration_ms),
      confidenceScore: Number(r.confidence_score),
      errorMessage: r.error_message,
      resultSummary: r.result_summary,
      createdAt: r.created_at,
    }));

    const totalCostUsd = runs.reduce((sum, r) => sum + r.costUsd, 0);

    return {
      trends,
      viralExamples,
      communities,
      competitors,
      hooks,
      reports,
      runs,
      costSummary: {
        totalCostUsd,
        totalRuns: runs.length,
        cachedRuns: runs.filter((r) => r.status === "CACHED").length,
      },
    };
  }

  static async runSingleAgent(
    agentName: GrowthAgentName,
    input: ResearchQueryInput & {
      periodType?: "WEEKLY" | "MONTHLY";
      competitor?: CompetitorInput;
    }
  ) {
    const startMs = Date.now();
    const cacheHash = computeCacheHash(agentName, {
      niche: input.niche,
      platforms: input.platforms,
      periodType: input.periodType,
    });
    const db = getDb();

    // Check recent cache unless forceRefresh=true
    if (!input.forceRefresh && agentName !== "competitor-intelligence") {
      const cutoffIso = new Date(Date.now() - CACHE_TTL_MS).toISOString();
      const cached = db
        .prepare(
          "SELECT * FROM growth_research_runs WHERE cache_hash = ? AND status = 'SUCCEEDED' AND created_at > ? ORDER BY created_at DESC LIMIT 1"
        )
        .get(cacheHash, cutoffIso) as any;

      if (cached) {
        recordRun({
          id: randomUUID(),
          agentName,
          queryKey: input.niche,
          cacheHash,
          status: "CACHED",
          sourcesUsed: safeJsonParse<string[]>(cached.sources_used, []),
          costUsd: 0,
          durationMs: Date.now() - startMs,
          confidenceScore: Number(cached.confidence_score),
          errorMessage: null,
          resultSummary: `Served from 15-min cache (${cached.result_summary})`,
          createdAt: new Date().toISOString(),
        });
        return { cached: true, agentName, overview: this.getOverview() };
      }
    }

    try {
      let sourcesUsed: string[] = [];
      let confidenceScore = 0.7;
      let summary = "";

      if (agentName === "trend-discovery") {
        const res = await new TrendDiscoveryAgent().run(input);
        sourcesUsed = res.sourcesUsed;
        confidenceScore = res.confidenceScore;
        summary = `Discovered ${res.trends.length} trend items`;
      } else if (agentName === "viral-content") {
        const res = await new ViralContentAgent().run(input);
        sourcesUsed = res.sourcesUsed;
        confidenceScore = res.confidenceScore;
        summary = `Analyzed ${res.examples.length} public examples`;
      } else if (agentName === "community-research") {
        const res = await new CommunityResearchAgent().run(input);
        sourcesUsed = res.sourcesUsed;
        confidenceScore = res.confidenceScore;
        summary = `Discovered ${res.communities.length} public communities`;
      } else if (agentName === "hook-strategist") {
        const res = await new HookStrategistAgent().run(input);
        sourcesUsed = res.sourcesUsed;
        confidenceScore = res.confidenceScore;
        summary = `Generated ${res.hooks.length} hook concepts across styles`;
      } else if (agentName === "competitor-intelligence") {
        if (!input.competitor) {
          throw new Error("Competitor details (name, platform, profileUrl, handle) are required.");
        }
        const res = await new CompetitorIntelAgent().analyzeCompetitor(input.competitor);
        sourcesUsed = res.sourcesUsed;
        confidenceScore = res.confidenceScore;
        summary = `Analyzed competitor ${res.competitor.name}`;
      } else if (agentName === "growth-strategist") {
        const current = this.getOverview();
        const res = await new GrowthStrategistAgent().run({
          ...input,
          trends: current.trends,
          viralExamples: current.viralExamples,
          communities: current.communities,
          competitors: current.competitors,
          hooks: current.hooks,
        });
        sourcesUsed = res.sourcesUsed;
        confidenceScore = res.confidenceScore;
        summary = `Generated ${res.report.periodType} growth strategy report`;
      }

      recordRun({
        id: randomUUID(),
        agentName,
        queryKey: input.niche,
        cacheHash,
        status: "SUCCEEDED",
        sourcesUsed,
        costUsd: 0,
        durationMs: Date.now() - startMs,
        confidenceScore,
        errorMessage: null,
        resultSummary: summary,
        createdAt: new Date().toISOString(),
      });

      return { cached: false, agentName, summary, overview: this.getOverview() };
    } catch (err: any) {
      recordRun({
        id: randomUUID(),
        agentName,
        queryKey: input.niche,
        cacheHash,
        status: "FAILED",
        sourcesUsed: [],
        costUsd: 0,
        durationMs: Date.now() - startMs,
        confidenceScore: 0,
        errorMessage: err?.message || "Agent execution failed",
        resultSummary: "Failed safely without crashing",
        createdAt: new Date().toISOString(),
      });
      throw err;
    }
  }

  /**
   * Executes the full modular Growth Intelligence pipeline:
   * Parallel research (Trends + Viral + Communities) -> Hook Strategist -> Social Growth Strategist
   */
  static async runFullPipeline(
    input: ResearchQueryInput & { periodType?: "WEEKLY" | "MONTHLY" }
  ) {
    const startMs = Date.now();
    const cacheHash = computeCacheHash("orchestrator", {
      niche: input.niche,
      platforms: input.platforms,
      periodType: input.periodType,
    });

    // Stage 1: Independent research agents in parallel
    const [trendRes, viralRes, commRes] = await Promise.all([
      new TrendDiscoveryAgent().run(input),
      new ViralContentAgent().run(input),
      new CommunityResearchAgent().run(input),
    ]);

    // Stage 2: Hook & Creative Strategist using top discovered trend
    const topTrend = trendRes.trends[0];
    const hookRes = await new HookStrategistAgent().run({
      ...input,
      topicContext: topTrend ? topTrend.trendName : input.niche,
      sourceAttribution: topTrend ? `${topTrend.sourceName} (${topTrend.evidenceUrl})` : undefined,
    });

    // Stage 3: Social Growth Strategist synthesizing all findings + existing competitors
    const existingCompetitors = this.getOverview().competitors;
    const strategyRes = await new GrowthStrategistAgent().run({
      ...input,
      trends: trendRes.trends,
      viralExamples: viralRes.examples,
      communities: commRes.communities,
      competitors: existingCompetitors,
      hooks: hookRes.hooks,
    });

    const allSources = Array.from(
      new Set([
        ...trendRes.sourcesUsed,
        ...viralRes.sourcesUsed,
        ...commRes.sourcesUsed,
        ...hookRes.sourcesUsed,
        ...strategyRes.sourcesUsed,
      ])
    );

    const summary = `Pipeline complete: ${trendRes.trends.length} trends, ${viralRes.examples.length} viral analyses, ${commRes.communities.length} communities, ${hookRes.hooks.length} hooks, 1 ${strategyRes.report.periodType} report.`;

    recordRun({
      id: randomUUID(),
      agentName: "orchestrator",
      queryKey: input.niche,
      cacheHash,
      status: "SUCCEEDED",
      sourcesUsed: allSources,
      costUsd: 0,
      durationMs: Date.now() - startMs,
      confidenceScore: strategyRes.confidenceScore,
      errorMessage: null,
      resultSummary: summary,
      createdAt: new Date().toISOString(),
    });

    return {
      summary,
      report: strategyRes.report,
      overview: this.getOverview(),
    };
  }

  /**
   * Trend-to-Content Conversion:
   * Transforms a trend, viral analysis, or hook into an editable DRAFT post in Content Studio.
   * Strictly NEVER auto-publishes.
   */
  static convertResearchToDraft(params: {
    sourceType: "trend" | "viral" | "hook" | "opportunity";
    title: string;
    context: string;
    recommendedPlatform?: GrowthPlatform;
    cta?: string;
    hashtags?: string[];
    sourceUrl?: string;
  }) {
    const targetPlatform: SocialPlatform =
      params.recommendedPlatform === "facebook" ||
      params.recommendedPlatform === "instagram" ||
      params.recommendedPlatform === "youtube" ||
      params.recommendedPlatform === "linkedin"
        ? params.recommendedPlatform
        : "instagram";

    const hashtagLine =
      params.hashtags && params.hashtags.length > 0
        ? params.hashtags.join(" ")
        : "#ContentStrategy #GrowthIntelligence";
    const ctaLine =
      params.cta || "Save this post and share your biggest takeaway in the comments.";

    const masterContent = [
      params.title,
      "",
      params.context,
      "",
      `Recommended Format: ${targetPlatform === "instagram" ? "Reel or 5-Slide Carousel" : targetPlatform === "youtube" ? "YouTube Short" : "Insight Post + Visual"}`,
      `CTA: ${ctaLine}`,
      "",
      hashtagLine,
    ].join("\n");

    const xContent = `${params.title.slice(0, 180)}\n\n${ctaLine.slice(0, 60)}`.slice(0, 275);

    const createdDraft = PostService.createPost({
      title: `[Research Draft] ${params.title.slice(0, 80)}`,
      masterContent,
      platforms: Array.from(new Set<SocialPlatform>([targetPlatform, "linkedin", "x"])),
      tags: ["growth-intelligence", params.sourceType],
      platformVariants: [
        {
          platform: targetPlatform,
          customizedContent: masterContent,
          platformMetadata: {
            sourceType: params.sourceType,
            sourceUrl: params.sourceUrl ?? null,
          },
        },
        {
          platform: "linkedin",
          customizedContent: `${params.title}\n\n${params.context}\n\nKey question for your team: ${ctaLine}\n\n${hashtagLine}`,
        },
        {
          platform: "x",
          customizedContent: xContent,
        },
      ],
    });

    return createdDraft;
  }
}
