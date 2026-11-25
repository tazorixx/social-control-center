import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { CommunityReportItem, ResearchQueryInput } from "@/lib/growth/types";
import { RedditPublicSource } from "@/lib/growth/research-sources";

export class CommunityResearchAgent {
  private redditSource: RedditPublicSource;

  constructor(redditSource?: RedditPublicSource) {
    this.redditSource = redditSource ?? new RedditPublicSource();
  }

  async run(input: ResearchQueryInput): Promise<{
    communities: CommunityReportItem[];
    sourcesUsed: string[];
    confidenceScore: number;
  }> {
    const nowIso = new Date().toISOString();
    const db = getDb();
    const sourcesUsed: string[] = [];
    const communities: CommunityReportItem[] = [];

    try {
      const subs = await this.redditSource.fetchCommunities(input.niche);
      if (subs.length > 0) {
        sourcesUsed.push("Reddit Public Subreddit Directory");
      }

      for (const sub of subs.slice(0, 5)) {
        const item: CommunityReportItem = {
          id: randomUUID(),
          name: sub.name,
          platform: "reddit",
          officialUrl: sub.url,
          topicNiche: input.niche,
          targetAudience: input.targetAudience,
          memberCountEstimate:
            sub.subscribers !== null
              ? `${sub.subscribers.toLocaleString()} subscribers (public)`
              : "Data unavailable",
          activityIndicator:
            sub.subscribers !== null && sub.subscribers > 10_000
              ? "Active public community"
              : "Niche public community",
          communityRules: sub.publicRulesSummary,
          promoRestrictions:
            "Strict anti-spam rules: contribute helpful answers and educational insights; avoid unsolicited promotional links or DMs.",
          businessRelevance: sub.description || `Discusses topics closely aligned with ${input.niche}.`,
          participationStrategy:
            "Monitor recurring audience questions, answer with transparent non-promotional expertise, and turn common pain points into educational posts.",
          opportunities: [
            "Answer unanswered community questions with actionable steps",
            "Collect real audience language and objections for Content Studio hooks",
            "Share original, non-promotional case studies when permitted by rules",
          ],
        };

        db.prepare(`
          INSERT INTO growth_communities (
            id, name, platform, official_url, topic_niche, target_audience, member_count_estimate,
            activity_indicator, community_rules, promo_restrictions, business_relevance,
            participation_strategy, opportunities, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          item.id,
          item.name,
          item.platform,
          item.officialUrl,
          item.topicNiche,
          item.targetAudience,
          item.memberCountEstimate,
          item.activityIndicator,
          item.communityRules,
          item.promoRestrictions,
          item.businessRelevance,
          item.participationStrategy,
          JSON.stringify(item.opportunities),
          nowIso
        );

        communities.push(item);
      }
    } catch {
      // Do not crash if public Reddit search is rate-limited or unreachable
    }

    return {
      communities,
      sourcesUsed,
      confidenceScore: communities.length > 0 ? 0.8 : 0.3,
    };
  }
}
