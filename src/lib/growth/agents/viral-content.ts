import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import {
  GrowthPlatform,
  ResearchQueryInput,
  ViralContentAnalysis,
} from "@/lib/growth/types";
import {
  HackerNewsPublicSource,
  RedditPublicSource,
  inspectPublicUrlMetadata,
} from "@/lib/growth/research-sources";
import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";

export class ViralContentAgent {
  async run(input: ResearchQueryInput): Promise<{
    examples: ViralContentAnalysis[];
    sourcesUsed: string[];
    confidenceScore: number;
  }> {
    const nowIso = new Date().toISOString();
    const db = getDb();
    const sourcesUsed: string[] = [];
    const candidates: Array<{
      url: string;
      title: string;
      platform: GrowthPlatform;
      postedAt: string;
      metrics: Record<string, string | number> | "Data unavailable";
      snippet: string;
    }> = [];

    // 1. Inspect user-supplied reference URLs if provided
    if (input.referenceUrls && input.referenceUrls.length > 0) {
      sourcesUsed.push("Public URL Metadata");
      for (const refUrl of input.referenceUrls.slice(0, 3)) {
        const meta = await inspectPublicUrlMetadata(refUrl);
        const lower = refUrl.toLowerCase();
        const platform: GrowthPlatform = lower.includes("instagram.com")
          ? "instagram"
          : lower.includes("facebook.com")
          ? "facebook"
          : lower.includes("youtube.com") || lower.includes("youtu.be")
          ? "youtube"
          : lower.includes("linkedin.com")
          ? "linkedin"
          : "web";

        candidates.push({
          url: refUrl,
          title: meta.title || `Public ${platform} reference`,
          platform,
          postedAt: meta.publishedTime || "Data unavailable",
          metrics: "Data unavailable", // Never fabricate engagement stats
          snippet: meta.description || (meta.reachable ? "Public metadata retrieved" : "Restricted or unavailable"),
        });
      }
    }

    // 2. Fetch real public high-performing examples from Reddit & HN
    const [redditRes, hnRes] = await Promise.allSettled([
      new RedditPublicSource().fetchTrends(input.niche),
      new HackerNewsPublicSource().fetchTrends(input.niche),
    ]);

    if (redditRes.status === "fulfilled" && redditRes.value.length > 0) {
      sourcesUsed.push("Reddit Public JSON");
      for (const r of redditRes.value.slice(0, 2)) {
        candidates.push({
          url: r.url,
          title: r.title,
          platform: input.platforms?.[0] ?? "instagram",
          postedAt: r.publishedAt,
          metrics: r.publicMetrics ?? "Data unavailable",
          snippet: r.snippet,
        });
      }
    }

    if (hnRes.status === "fulfilled" && hnRes.value.length > 0) {
      sourcesUsed.push("Hacker News Search API");
      for (const h of hnRes.value.slice(0, 2)) {
        candidates.push({
          url: h.url,
          title: h.title,
          platform: "linkedin",
          postedAt: h.publishedAt,
          metrics: h.publicMetrics ?? "Data unavailable",
          snippet: h.snippet,
        });
      }
    }

    const examples: ViralContentAnalysis[] = [];

    for (const c of candidates.slice(0, 4)) {
      const format =
        c.platform === "instagram"
          ? "Instagram Reel / Carousel"
          : c.platform === "youtube"
          ? "YouTube Short"
          : c.platform === "facebook"
          ? "Facebook Video / Post"
          : "LinkedIn Post";

      const synth = await synthesizeWithZeroCostAI<{
        openingHook: string;
        videoStructure: string;
        storytellingPattern: string;
        editingStyle: string;
        thumbnailDesign: string;
        captionStructure: string;
        ctaStrategy: string;
        whyItWorked: string;
        reusableTechniques: string[];
        originalOpportunity: string;
      }>({
        systemPrompt: "You analyze public content structures to extract reusable creative patterns without copying content.",
        userPrompt: `Topic: ${c.title}. Snippet: ${c.snippet}. Platform: ${c.platform}. Target audience: ${input.targetAudience}.`,
        deterministicFallback: () => ({
          openingHook: `Lead with the core tension in "${c.title}" within the first 3 seconds.`,
          videoStructure: "Hook (0-3s) -> Context & Problem (3-15s) -> Proof / Walkthrough (15-40s) -> Takeaway CTA (40-50s)",
          storytellingPattern: "Problem -> Real-world evidence -> Actionable framework",
          editingStyle: "Tight jump cuts every 2-3 seconds with high-contrast on-screen captions",
          thumbnailDesign: "Bold 3-5 word curiosity headline + clear focal subject",
          captionStructure: "1-line hook + 3 scannable bullet insights + discussion question",
          ctaStrategy: "Invite audience to comment a keyword or share their own experience",
          whyItWorked: `Addresses a specific pain point in ${input.niche} with concrete examples rather than vague advice.`,
          reusableTechniques: [
            "Open with a specific outcome or counter-intuitive observation",
            "Use numbered visual steps to retain watch time",
            "End with an open-ended community question",
          ],
          originalOpportunity: `Produce an original ${format} sharing our brand's own perspective and data on "${c.title}" for ${input.targetAudience}.`,
        }),
      });

      const analysis: ViralContentAnalysis = {
        id: randomUUID(),
        sourceUrl: c.url,
        platform: c.platform,
        contentFormat: format,
        topic: c.title,
        openingHook: synth.data.openingHook,
        videoStructure: synth.data.videoStructure,
        storytellingPattern: synth.data.storytellingPattern,
        durationSeconds: format.includes("Reel") || format.includes("Short") ? 45 : null,
        editingStyle: synth.data.editingStyle,
        thumbnailDesign: synth.data.thumbnailDesign,
        captionStructure: synth.data.captionStructure,
        ctaStrategy: synth.data.ctaStrategy,
        observedMetrics: c.metrics,
        postedAt: c.postedAt,
        audienceRelevance: `Directly relevant to ${input.targetAudience} in ${input.niche}.`,
        whyItWorked: synth.data.whyItWorked,
        reusableTechniques: synth.data.reusableTechniques,
        originalOpportunity: synth.data.originalOpportunity,
        confidenceScore: c.metrics !== "Data unavailable" ? 0.82 : 0.65,
      };

      db.prepare(`
        INSERT INTO growth_viral_examples (
          id, source_url, platform, content_format, topic, opening_hook, video_structure,
          storytelling_pattern, duration_seconds, editing_style, thumbnail_design, caption_structure,
          cta_strategy, observed_metrics, posted_at, audience_relevance, why_it_worked,
          reusable_techniques, original_opportunity, confidence_score, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        analysis.id,
        analysis.sourceUrl,
        analysis.platform,
        analysis.contentFormat,
        analysis.topic,
        analysis.openingHook,
        analysis.videoStructure,
        analysis.storytellingPattern,
        analysis.durationSeconds,
        analysis.editingStyle,
        analysis.thumbnailDesign,
        analysis.captionStructure,
        analysis.ctaStrategy,
        typeof analysis.observedMetrics === "string"
          ? analysis.observedMetrics
          : JSON.stringify(analysis.observedMetrics),
        analysis.postedAt,
        analysis.audienceRelevance,
        analysis.whyItWorked,
        JSON.stringify(analysis.reusableTechniques),
        analysis.originalOpportunity,
        analysis.confidenceScore,
        nowIso
      );

      examples.push(analysis);
    }

    const avgConfidence =
      examples.length > 0
        ? Number((examples.reduce((s, e) => s + e.confidenceScore, 0) / examples.length).toFixed(2))
        : 0;

    return { examples, sourcesUsed, confidenceScore: avgConfidence };
  }
}
