import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ANALYTICS_PLATFORMS = ["instagram", "facebook", "youtube", "linkedin"] as const;

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const url = new URL(req.url);
    const platformFilter = url.searchParams.get("platform") || "ALL";
    const daysParam = url.searchParams.get("days") || "30";

    const daysNum = daysParam === "all" ? null : Math.max(1, Number.parseInt(daysParam, 10) || 30);
    const sinceIso = daysNum ? new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000).toISOString() : null;

    // 1. Posts & Variants in range
    const postRows = db
      .prepare(
        sinceIso
          ? `SELECT id, title, status, scheduled_at, published_at, created_at FROM posts WHERE created_at >= ? ORDER BY created_at DESC`
          : `SELECT id, title, status, scheduled_at, published_at, created_at FROM posts ORDER BY created_at DESC`
      )
      .all(...(sinceIso ? [sinceIso] : [])) as Array<{
      id: string;
      title: string;
      status: string;
      scheduled_at: string | null;
      published_at: string | null;
      created_at: string;
    }>;

    const variantRows = db
      .prepare(
        `SELECT pv.id, pv.post_id, pv.platform, pv.external_post_id, p.title, p.status, p.published_at, p.created_at
         FROM post_variants pv
         JOIN posts p ON p.id = pv.post_id`
      )
      .all() as Array<{
      id: string;
      post_id: string;
      platform: string;
      external_post_id: string | null;
      title: string;
      status: string;
      published_at: string | null;
      created_at: string;
    }>;

    // 2. Analytics snapshots (real persisted metrics only)
    const snapshotRows = db
      .prepare(
        sinceIso
          ? `SELECT a.*, pv.post_id, pv.platform
             FROM analytics_snapshots a
             JOIN post_variants pv ON pv.id = a.post_variant_id
             WHERE a.recorded_at >= ?
             ORDER BY a.recorded_at ASC`
          : `SELECT a.*, pv.post_id, pv.platform
             FROM analytics_snapshots a
             JOIN post_variants pv ON pv.id = a.post_variant_id
             ORDER BY a.recorded_at ASC`
      )
      .all(...(sinceIso ? [sinceIso] : [])) as Array<{
      id: string;
      post_variant_id: string;
      post_id: string;
      platform: string;
      impressions: number;
      reach: number;
      engagements: number;
      likes: number;
      comments: number;
      shares: number;
      clicks: number;
      recorded_at: string;
    }>;

    // 3. Connected accounts
    const accountRows = db
      .prepare(`SELECT platform, account_name, status FROM social_accounts WHERE status != 'DISCONNECTED'`)
      .all() as Array<{ platform: string; account_name: string; status: string }>;

    const filteredVariants = variantRows.filter((v) => {
      if (sinceIso && v.created_at < sinceIso) return false;
      if (platformFilter !== "ALL" && v.platform !== platformFilter) return false;
      return true;
    });

    const filteredSnapshots = snapshotRows.filter(
      (s) => platformFilter === "ALL" || s.platform === platformFilter
    );

    const matchingPostIds = new Set(
      platformFilter === "ALL" ? postRows.map((p) => p.id) : filteredVariants.map((v) => v.post_id)
    );
    const scopedPosts = postRows.filter((p) => matchingPostIds.has(p.id));

    const totalImpressions = filteredSnapshots.reduce((sum, s) => sum + (s.impressions || 0), 0);
    const totalReach = filteredSnapshots.reduce((sum, s) => sum + (s.reach || 0), 0);
    const totalEngagements = filteredSnapshots.reduce((sum, s) => sum + (s.engagements || 0), 0);
    const hasMetrics = filteredSnapshots.length > 0;
    const engagementRate =
      hasMetrics && totalReach > 0
        ? Number(((totalEngagements / totalReach) * 100).toFixed(2))
        : hasMetrics && totalImpressions > 0
        ? Number(((totalEngagements / totalImpressions) * 100).toFixed(2))
        : null;

    // Platform comparison
    const platformComparison = ANALYTICS_PLATFORMS.map((platform) => {
      const pVariants = variantRows.filter(
        (v) => v.platform === platform && (!sinceIso || v.created_at >= sinceIso)
      );
      const pSnaps = snapshotRows.filter((s) => s.platform === platform);
      const impressions = pSnaps.reduce((sum, s) => sum + (s.impressions || 0), 0);
      const reach = pSnaps.reduce((sum, s) => sum + (s.reach || 0), 0);
      const engagements = pSnaps.reduce((sum, s) => sum + (s.engagements || 0), 0);
      const acct = accountRows.find((a) => a.platform === platform);

      return {
        platform,
        connectedAccountName: acct?.account_name ?? null,
        connectionStatus: acct?.status ?? "DISCONNECTED",
        totalPosts: pVariants.length,
        publishedPosts: pVariants.filter((v) => v.status === "PUBLISHED").length,
        scheduledPosts: pVariants.filter((v) => v.status === "SCHEDULED").length,
        impressions: pSnaps.length > 0 ? impressions : null,
        reach: pSnaps.length > 0 ? reach : null,
        engagements: pSnaps.length > 0 ? engagements : null,
        engagementRate:
          pSnaps.length > 0 && reach > 0 ? Number(((engagements / reach) * 100).toFixed(2)) : null,
        metricsAvailable: pSnaps.length > 0,
      };
    });

    // Time series by day
    const dayMap = new Map<
      string,
      { date: string; publishedCount: number; createdCount: number; impressions: number; reach: number; engagements: number }
    >();

    for (const p of scopedPosts) {
      const day = (p.published_at || p.created_at).slice(0, 10);
      const entry = dayMap.get(day) ?? {
        date: day,
        publishedCount: 0,
        createdCount: 0,
        impressions: 0,
        reach: 0,
        engagements: 0,
      };
      entry.createdCount += 1;
      if (p.status === "PUBLISHED") entry.publishedCount += 1;
      dayMap.set(day, entry);
    }

    for (const s of filteredSnapshots) {
      const day = s.recorded_at.slice(0, 10);
      const entry = dayMap.get(day) ?? {
        date: day,
        publishedCount: 0,
        createdCount: 0,
        impressions: 0,
        reach: 0,
        engagements: 0,
      };
      entry.impressions += s.impressions || 0;
      entry.reach += s.reach || 0;
      entry.engagements += s.engagements || 0;
      dayMap.set(day, entry);
    }

    const timeSeries = Array.from(dayMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    // Content performance
    const snapByPost = new Map<string, { impressions: number; reach: number; engagements: number; likes: number; comments: number; shares: number }>();
    for (const s of filteredSnapshots) {
      const curr = snapByPost.get(s.post_id) ?? { impressions: 0, reach: 0, engagements: 0, likes: 0, comments: 0, shares: 0 };
      curr.impressions += s.impressions || 0;
      curr.reach += s.reach || 0;
      curr.engagements += s.engagements || 0;
      curr.likes += s.likes || 0;
      curr.comments += s.comments || 0;
      curr.shares += s.shares || 0;
      snapByPost.set(s.post_id, curr);
    }

    const contentPerformance = scopedPosts
      .map((p) => {
        const platforms = Array.from(new Set(filteredVariants.filter((v) => v.post_id === p.id).map((v) => v.platform)));
        const metrics = snapByPost.get(p.id) ?? null;
        return {
          id: p.id,
          title: p.title,
          status: p.status,
          platforms,
          publishedAt: p.published_at,
          createdAt: p.created_at,
          impressions: metrics ? metrics.impressions : null,
          reach: metrics ? metrics.reach : null,
          engagements: metrics ? metrics.engagements : null,
          likes: metrics ? metrics.likes : null,
          comments: metrics ? metrics.comments : null,
          shares: metrics ? metrics.shares : null,
        };
      })
      .sort((a, b) => (b.engagements ?? -1) - (a.engagements ?? -1))
      .slice(0, 12);

    return NextResponse.json({
      ok: true,
      filters: { platform: platformFilter, days: daysParam },
      summary: {
        totalPosts: scopedPosts.length,
        publishedPosts: scopedPosts.filter((p) => p.status === "PUBLISHED").length,
        scheduledPosts: scopedPosts.filter((p) => p.status === "SCHEDULED").length,
        draftPosts: scopedPosts.filter((p) => p.status === "DRAFT").length,
        totalImpressions: hasMetrics ? totalImpressions : null,
        totalReach: hasMetrics ? totalReach : null,
        totalEngagements: hasMetrics ? totalEngagements : null,
        engagementRate,
        followerGrowth: null,
        snapshotsCount: filteredSnapshots.length,
      },
      platformComparison,
      timeSeries,
      contentPerformance,
      availabilityNote: hasMetrics
        ? "Showing real persisted metrics from SQLite analytics_snapshots."
        : "No external platform Insights snapshots have been synced yet. Post counts and publishing activity reflect real SQLite records; reach, impressions, engagement, and follower growth are marked Unavailable until live platform Insights are synced.",
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error.message || "Failed to load analytics overview." },
      { status: 500 }
    );
  }
}
