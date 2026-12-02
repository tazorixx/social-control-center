"use client";

import { useCallback, useEffect, useState } from "react";
import { PlatformLogo, RefreshIcon } from "./Icons";

interface AnalyticsOverviewResponse {
  ok: boolean;
  summary: {
    totalPosts: number;
    publishedPosts: number;
    scheduledPosts: number;
    draftPosts: number;
    totalImpressions: number | null;
    totalReach: number | null;
    totalEngagements: number | null;
    engagementRate: number | null;
    followerGrowth: number | null;
    snapshotsCount: number;
  };
  platformComparison: Array<{
    platform: string;
    connectedAccountName: string | null;
    connectionStatus: string;
    totalPosts: number;
    publishedPosts: number;
    scheduledPosts: number;
    impressions: number | null;
    reach: number | null;
    engagements: number | null;
    engagementRate: number | null;
    metricsAvailable: boolean;
  }>;
  timeSeries: Array<{
    date: string;
    publishedCount: number;
    createdCount: number;
    impressions: number;
    reach: number;
    engagements: number;
  }>;
  contentPerformance: Array<{
    id: string;
    title: string;
    status: string;
    platforms: string[];
    publishedAt: string | null;
    createdAt: string;
    impressions: number | null;
    reach: number | null;
    engagements: number | null;
    likes: number | null;
    comments: number | null;
    shares: number | null;
  }>;
  availabilityNote: string;
}

function formatMetric(value: number | null, suffix = ""): string {
  if (value === null || value === undefined) return "Unavailable";
  return `${value.toLocaleString()}${suffix}`;
}

export function AnalyticsView() {
  const [platform, setPlatform] = useState<string>("ALL");
  const [days, setDays] = useState<string>("30");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AnalyticsOverviewResponse | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/analytics/overview?platform=${encodeURIComponent(platform)}&days=${encodeURIComponent(days)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as AnalyticsOverviewResponse & { error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to load analytics");
      }
      setData(json);
    } catch (err: any) {
      setError(err.message || "Unable to load analytics data");
    } finally {
      setLoading(false);
    }
  }, [platform, days]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const maxActivity = Math.max(
    1,
    ...(data?.timeSeries.map((d) => Math.max(d.createdCount, d.publishedCount)) ?? [1])
  );
  const maxPlatformPosts = Math.max(
    1,
    ...(data?.platformComparison.map((p) => p.totalPosts) ?? [1])
  );

  return (
    <div className="content-wrap">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">PERFORMANCE & INSIGHTS</div>
          <h1>Analytics<span>.</span></h1>
          <p>Real publishing telemetry, platform comparison, and content performance from persisted records.</p>
        </div>
        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="filter-select"
            aria-label="Filter analytics by date range"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
          </select>
          <select
            className="filter-select"
            aria-label="Filter analytics by platform"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            <option value="ALL">All Platforms</option>
            <option value="instagram">Instagram</option>
            <option value="facebook">Facebook</option>
            <option value="youtube">YouTube</option>
            <option value="linkedin">LinkedIn</option>
          </select>
          <button className="btn-secondary" onClick={() => void loadAnalytics()} disabled={loading}>
            <RefreshIcon size={14} /> {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {error && (
        <div className="post-notice" style={{ background: "var(--red-soft)", borderColor: "#fecaca", color: "#991b1b", marginBottom: "18px" }}>
          {error}
        </div>
      )}

      {data && (
        <div className="mock-provider-banner" style={{ marginBottom: "20px" }}>
          <span className="mock-badge" style={{ background: data.summary.snapshotsCount > 0 ? "#059669" : "#475569" }}>
            {data.summary.snapshotsCount > 0 ? "LIVE INSIGHTS" : "HONEST TELEMETRY"}
          </span>
          <span>{data.availabilityNote}</span>
        </div>
      )}

      {/* Overview KPI Cards */}
      <div className="overview-stats-grid five-col" style={{ marginBottom: "22px" }}>
        <div className="stat-card">
          <div className="stat-label">Published Posts</div>
          <div className="stat-value">{loading ? <span className="skeleton" /> : data?.summary.publishedPosts ?? 0}</div>
          <div className="stat-caption">{data?.summary.totalPosts ?? 0} total · {data?.summary.scheduledPosts ?? 0} scheduled</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Reach</div>
          <div className="stat-value" style={{ fontSize: data?.summary.totalReach === null ? "18px" : "24px", color: data?.summary.totalReach === null ? "var(--muted)" : "var(--ink)" }}>
            {loading ? <span className="skeleton" /> : formatMetric(data?.summary.totalReach ?? null)}
          </div>
          <div className="stat-caption">Unique accounts reached</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Impressions</div>
          <div className="stat-value" style={{ fontSize: data?.summary.totalImpressions === null ? "18px" : "24px", color: data?.summary.totalImpressions === null ? "var(--muted)" : "var(--ink)" }}>
            {loading ? <span className="skeleton" /> : formatMetric(data?.summary.totalImpressions ?? null)}
          </div>
          <div className="stat-caption">Total content views</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Engagement Rate</div>
          <div className="stat-value" style={{ fontSize: data?.summary.engagementRate === null ? "18px" : "24px", color: data?.summary.engagementRate === null ? "var(--muted)" : "var(--green)" }}>
            {loading ? <span className="skeleton" /> : formatMetric(data?.summary.engagementRate ?? null, "%")}
          </div>
          <div className="stat-caption">{formatMetric(data?.summary.totalEngagements ?? null)} engagements</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Follower Growth</div>
          <div className="stat-value" style={{ fontSize: "18px", color: "var(--muted)" }}>
            {loading ? <span className="skeleton" /> : formatMetric(data?.summary.followerGrowth ?? null)}
          </div>
          <div className="stat-caption">Requires Insights API sync</div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="analytics-grid">
        {/* Publishing & Reach Trend Chart */}
        <div className="surface-card">
          <div className="card-head">
            <div>
              <h3>Publishing Activity Over Time</h3>
              <span>Daily authored & published posts ({days === "all" ? "All time" : `Last ${days} days`})</span>
            </div>
          </div>
          {!data || data.timeSeries.length === 0 ? (
            <div className="empty-state" style={{ padding: "28px 12px" }}>
              No publishing activity recorded in this date range yet.
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "flex-end", gap: "8px", height: "180px", paddingTop: "12px", borderBottom: "1px solid var(--line)" }}>
              {data.timeSeries.map((pt) => {
                const hCreated = Math.max(8, Math.round((pt.createdCount / maxActivity) * 140));
                const hPub = Math.round((pt.publishedCount / maxActivity) * 140);
                return (
                  <div key={pt.date} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "6px", minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "flex-end", gap: "3px", height: "145px" }} title={`${pt.date}: ${pt.createdCount} created, ${pt.publishedCount} published, ${pt.reach} reach`}>
                      <div style={{ width: "10px", height: `${hCreated}px`, background: "#c7d2fe", borderRadius: "4px 4px 0 0" }} />
                      {hPub > 0 && (
                        <div style={{ width: "10px", height: `${hPub}px`, background: "var(--accent)", borderRadius: "4px 4px 0 0" }} />
                      )}
                    </div>
                    <span style={{ fontSize: "9px", color: "var(--muted)", transform: "rotate(-25deg)", whiteSpace: "nowrap" }}>
                      {pt.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ display: "flex", gap: "16px", marginTop: "12px", fontSize: "11px", color: "var(--muted)" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <i style={{ width: "10px", height: "10px", borderRadius: "2px", background: "#c7d2fe", display: "inline-block" }} /> Authored
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <i style={{ width: "10px", height: "10px", borderRadius: "2px", background: "var(--accent)", display: "inline-block" }} /> Published
            </span>
          </div>
        </div>

        {/* Platform Comparison */}
        <div className="surface-card">
          <div className="card-head">
            <div>
              <h3>Platform Comparison</h3>
              <span>Instagram, Facebook, YouTube, and LinkedIn</span>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {(data?.platformComparison ?? []).map((p) => {
              const pct = Math.round((p.totalPosts / maxPlatformPosts) * 100);
              return (
                <div key={p.platform} style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontWeight: 600, textTransform: "capitalize" }}>
                      <span className={`account-platform-icon icon-${p.platform}`} style={{ width: "24px", height: "24px", borderRadius: "6px" }}>
                        <PlatformLogo platform={p.platform} size={13} />
                      </span>
                      {p.platform}
                      {p.connectedAccountName && (
                        <span style={{ fontSize: "11px", color: "var(--green)", fontWeight: 500 }}>({p.connectedAccountName})</span>
                      )}
                    </span>
                    <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                      {p.totalPosts} posts · {p.metricsAvailable ? `${p.reach} reach` : "Insights unavailable"}
                    </span>
                  </div>
                  <div className="chart-bar-track">
                    <div className="chart-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Content Performance Table */}
      <div className="recent-posts-card">
        <div className="card-head">
          <div>
            <h3>Content Performance</h3>
            <span>Top & recent posts with persisted delivery and engagement telemetry</span>
          </div>
        </div>
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Post Title</th>
                <th>Platforms</th>
                <th>Status</th>
                <th>Impressions</th>
                <th>Reach</th>
                <th>Engagements</th>
                <th>Likes / Comments</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="loading-state">Loading content performance…</td></tr>
              ) : !data || data.contentPerformance.length === 0 ? (
                <tr><td colSpan={7} className="empty-state">No posts found for the selected filters.</td></tr>
              ) : (
                data.contentPerformance.map((row) => (
                  <tr key={row.id}>
                    <td><strong style={{ color: "var(--ink)" }}>{row.title}</strong></td>
                    <td>
                      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                        {row.platforms.length > 0
                          ? row.platforms.map((pl) => <span key={pl} className="platform-tag">{pl.toUpperCase()}</span>)
                          : <span className="platform-tag">—</span>}
                      </div>
                    </td>
                    <td><span className={`badge ${row.status.toLowerCase()}`}>{row.status}</span></td>
                    <td>{row.impressions === null ? <span style={{ color: "var(--muted)" }}>Unavailable</span> : row.impressions.toLocaleString()}</td>
                    <td>{row.reach === null ? <span style={{ color: "var(--muted)" }}>Unavailable</span> : row.reach.toLocaleString()}</td>
                    <td>{row.engagements === null ? <span style={{ color: "var(--muted)" }}>Unavailable</span> : row.engagements.toLocaleString()}</td>
                    <td>
                      {row.likes === null
                        ? <span style={{ color: "var(--muted)" }}>Unavailable</span>
                        : `${row.likes} / ${row.comments ?? 0}`}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
