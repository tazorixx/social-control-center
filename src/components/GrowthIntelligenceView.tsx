"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { InstagramIntelligencePanel } from "./InstagramIntelligencePanel";
import type {
  CommunityReportItem,
  CompetitorReportItem,
  GrowthAgentName,
  GrowthPlatform,
  GrowthStrategyReport,
  HookConceptItem,
  ResearchRunRecord,
  TrendReportItem,
  ViralContentAnalysis,
} from "@/lib/growth/types";

type GrowthTab =
  | "Trending Now"
  | "Instagram Intelligence"
  | "Viral Content Research"
  | "Instagram Trends"
  | "Facebook Research"
  | "YouTube Trends"
  | "LinkedIn Trends"
  | "Community Discovery"
  | "Competitor Intelligence"
  | "Hook Library"
  | "Content Opportunities"
  | "Weekly Growth Report"
  | "Research History";

const GROWTH_TABS: GrowthTab[] = [
  "Trending Now",
  "Instagram Intelligence",
  "Viral Content Research",
  "Instagram Trends",
  "Facebook Research",
  "YouTube Trends",
  "LinkedIn Trends",
  "Community Discovery",
  "Competitor Intelligence",
  "Hook Library",
  "Content Opportunities",
  "Weekly Growth Report",
  "Research History",
];

interface GrowthOverviewData {
  trends: TrendReportItem[];
  viralExamples: ViralContentAnalysis[];
  communities: CommunityReportItem[];
  competitors: CompetitorReportItem[];
  hooks: HookConceptItem[];
  reports: GrowthStrategyReport[];
  runs: ResearchRunRecord[];
  costSummary: {
    totalCostUsd: number;
    totalRuns: number;
    cachedRuns: number;
  };
}

export function GrowthIntelligenceView({
  onDraftCreated,
}: {
  onDraftCreated: (post: any) => void;
}) {
  const [activeTab, setActiveTab] = useState<GrowthTab>("Trending Now");
  const [overview, setOverview] = useState<GrowthOverviewData>({
    trends: [],
    viralExamples: [],
    communities: [],
    competitors: [],
    hooks: [],
    reports: [],
    runs: [],
    costSummary: { totalCostUsd: 0, totalRuns: 0, cachedRuns: 0 },
  });
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");

  // Research Query Inputs
  const [niche, setNiche] = useState("AI Productivity & Creator Tools");
  const [targetAudience, setTargetAudience] = useState("Founders, marketers, and solo creators");
  const [selectedPlatform, setSelectedPlatform] = useState<GrowthPlatform | "ALL">("ALL");
  const [saturationFilter, setSaturationFilter] = useState<string>("ALL");
  const [formatFilter, setFormatFilter] = useState<string>("ALL");
  const [hookCategoryFilter, setHookCategoryFilter] = useState<string>("ALL");
  const [searchText, setSearchText] = useState("");
  const [referenceUrl, setReferenceUrl] = useState("");

  // Manual Competitor Form
  const [compName, setCompName] = useState("");
  const [compHandle, setCompHandle] = useState("");
  const [compPlatform, setCompPlatform] = useState<GrowthPlatform>("instagram");
  const [compUrl, setCompUrl] = useState("");

  const refreshOverview = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (selectedPlatform !== "ALL") params.set("platform", selectedPlatform);
      if (saturationFilter !== "ALL") params.set("saturationStatus", saturationFilter);
      const qs = params.toString();
      const res = await fetch(`/api/growth/overview${qs ? `?${qs}` : ""}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setOverview({
          trends: data.trends || [],
          viralExamples: data.viralExamples || [],
          communities: data.communities || [],
          competitors: data.competitors || [],
          hooks: data.hooks || [],
          reports: data.reports || [],
          runs: data.runs || [],
          costSummary: data.costSummary || { totalCostUsd: 0, totalRuns: 0, cachedRuns: 0 },
        });
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, [selectedPlatform, saturationFilter]);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  async function handleRunPipeline(forceRefresh: boolean = false) {
    if (!niche.trim()) {
      setNotice("Please enter a business niche or topic.");
      return;
    }
    setRunning(true);
    setNotice("");
    try {
      const res = await fetch("/api/growth/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "pipeline",
          niche: niche.trim(),
          targetAudience: targetAudience.trim(),
          platforms: selectedPlatform === "ALL" ? ["instagram", "facebook", "youtube", "linkedin"] : [selectedPlatform],
          referenceUrls: referenceUrl.trim() ? [referenceUrl.trim()] : undefined,
          forceRefresh,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Research pipeline failed.");
      setNotice(`✓ ${data.summary || "Growth research pipeline completed (₹0.00 cost)."}`);
      if (data.overview) setOverview(data.overview);
      else void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Research failed.");
    } finally {
      setRunning(false);
    }
  }

  async function handleRunSingleAgent(agentName: GrowthAgentName, periodType: "WEEKLY" | "MONTHLY" = "WEEKLY") {
    if (!niche.trim()) {
      setNotice("Please enter a business niche first.");
      return;
    }
    setRunning(true);
    setNotice("");
    try {
      const res = await fetch("/api/growth/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "single",
          agentName,
          niche: niche.trim(),
          targetAudience: targetAudience.trim(),
          platforms: selectedPlatform === "ALL" ? ["instagram", "facebook", "youtube", "linkedin"] : [selectedPlatform],
          referenceUrls: referenceUrl.trim() ? [referenceUrl.trim()] : undefined,
          periodType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Agent run failed.");
      setNotice(`✓ ${agentName}: ${data.summary || (data.cached ? "Served from cache" : "Completed")}`);
      if (data.overview) setOverview(data.overview);
      else void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Agent failed.");
    } finally {
      setRunning(false);
    }
  }

  async function handleAddCompetitor(e: FormEvent) {
    e.preventDefault();
    if (!compName.trim() || !compHandle.trim() || !compUrl.trim()) {
      setNotice("Please fill in competitor name, handle, and public profile URL.");
      return;
    }
    setRunning(true);
    setNotice("");
    try {
      const res = await fetch("/api/growth/competitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: compName.trim(),
          handle: compHandle.trim(),
          platform: compPlatform,
          profileUrl: compUrl.trim(),
          niche: niche.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add competitor.");
      setCompName("");
      setCompHandle("");
      setCompUrl("");
      setNotice(`✓ Competitor "${compName.trim()}" analyzed and saved.`);
      if (data.overview) setOverview(data.overview);
      else void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Competitor analysis failed.");
    } finally {
      setRunning(false);
    }
  }

  async function handleDeleteCompetitor(id: string) {
    try {
      const res = await fetch(`/api/growth/competitors?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        void refreshOverview();
      }
    } catch {
      /* ignore */
    }
  }

  async function handleConvertToContent(params: {
    sourceType: "trend" | "viral" | "hook" | "opportunity";
    title: string;
    context: string;
    recommendedPlatform?: GrowthPlatform;
    cta?: string;
    hashtags?: string[];
    sourceUrl?: string;
  }) {
    setNotice("");
    try {
      const res = await fetch("/api/growth/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create draft.");
      setNotice(`✓ Created Content Studio DRAFT from "${params.title.slice(0, 45)}". Never auto-published.`);
      onDraftCreated(data.post);
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Conversion failed.");
    }
  }

  const queryLower = searchText.trim().toLowerCase();
  const filteredTrends = overview.trends.filter((t) => {
    if (activeTab === "Instagram Trends" && t.platform !== "instagram") return false;
    if (activeTab === "Facebook Research" && t.platform !== "facebook") return false;
    if (activeTab === "YouTube Trends" && t.platform !== "youtube") return false;
    if (activeTab === "LinkedIn Trends" && t.platform !== "linkedin") return false;
    if (formatFilter !== "ALL" && !t.contentFormat.toLowerCase().includes(formatFilter.toLowerCase())) return false;
    if (queryLower && !t.trendName.toLowerCase().includes(queryLower) && !t.niche.toLowerCase().includes(queryLower)) return false;
    return true;
  });

  const filteredHooks = overview.hooks.filter((h) => {
    if (hookCategoryFilter !== "ALL" && h.category !== hookCategoryFilter) return false;
    if (queryLower && !h.hookText.toLowerCase().includes(queryLower) && !h.category.includes(queryLower)) return false;
    return true;
  });

  return (
    <div className="content-wrap">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">ZERO-COST RESEARCH & STRATEGY AGENTS</div>
          <h1>AI Growth Intelligence<span>.</span></h1>
          <p>
            Multi-agent trend discovery, viral pattern analysis, community discovery, competitor gaps, and Trend-to-Content drafts (₹0.00 spend).
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            className="btn-secondary"
            disabled={running}
            onClick={() => void refreshOverview()}
          >
            {loading ? "Loading…" : "↻ Refresh"}
          </button>
          <button
            className="primary-button"
            disabled={running}
            onClick={() => void handleRunPipeline(false)}
          >
            {running ? "Researching…" : "✦ Run Full Research Pipeline"}
          </button>
        </div>
      </div>

      {notice && (
        <div
          style={{
            background: notice.startsWith("✓") ? "#ecfdf5" : "#fef2f2",
            border: `1px solid ${notice.startsWith("✓") ? "#a7f3d0" : "#fecaca"}`,
            padding: "12px 16px",
            borderRadius: "8px",
            marginBottom: "16px",
            color: notice.startsWith("✓") ? "#065f46" : "#991b1b",
            fontSize: "12px",
            fontWeight: 500,
          }}
        >
          {notice}
        </div>
      )}

      {/* Control Bar: Niche, Audience, Filters */}
      <div className="surface-card" style={{ marginBottom: "18px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px" }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Business Niche / Topic</label>
            <input
              type="text"
              className="form-input"
              value={niche}
              onChange={(e) => setNiche(e.target.value)}
              placeholder="e.g. SaaS, Fitness, Local Bakery"
            />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Target Audience</label>
            <input
              type="text"
              className="form-input"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              placeholder="e.g. Small business owners"
            />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Search & Format</label>
            <input
              type="text"
              className="form-input"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Filter trends, topics, or hooks…"
            />
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", justifyContent: "space-between", marginTop: "14px", paddingTop: "14px", borderTop: "1px solid var(--line-subtle)" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
            <select
              className="filter-select"
              aria-label="Platform Filter"
              value={selectedPlatform}
              onChange={(e) => setSelectedPlatform(e.target.value as GrowthPlatform | "ALL")}
            >
              <option value="ALL">All Platforms</option>
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
              <option value="youtube">YouTube</option>
              <option value="linkedin">LinkedIn</option>
            </select>
            <select
              className="filter-select"
              aria-label="Trend Status"
              value={saturationFilter}
              onChange={(e) => setSaturationFilter(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="EMERGING">Emerging</option>
              <option value="RISING">Rising</option>
              <option value="PEAK">Peak</option>
              <option value="DECLINING">Declining</option>
            </select>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "12px", color: "var(--green)", fontWeight: 600 }}>
            <span>Spend: ₹0.00 (${overview.costSummary.totalCostUsd.toFixed(2)})</span>
            <span style={{ color: "var(--muted)" }}>·</span>
            <span style={{ color: "var(--ink-secondary)" }}>Cache Hits: {overview.costSummary.cachedRuns}</span>
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", marginTop: "12px", paddingTop: "12px", borderTop: "1px solid var(--line-subtle)", flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: "11px", color: "var(--muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.5px", marginRight: "4px" }}>
            Modular Agents:
          </span>
          <button className="btn-secondary" style={{ padding: "6px 11px", fontSize: "11px" }} disabled={running} onClick={() => void handleRunSingleAgent("trend-discovery")}>
            1. Trends
          </button>
          <button className="btn-secondary" style={{ padding: "6px 11px", fontSize: "11px" }} disabled={running} onClick={() => void handleRunSingleAgent("viral-content")}>
            2. Viral Patterns
          </button>
          <button className="btn-secondary" style={{ padding: "6px 11px", fontSize: "11px" }} disabled={running} onClick={() => void handleRunSingleAgent("community-research")}>
            3. Communities
          </button>
          <button className="btn-secondary" style={{ padding: "6px 11px", fontSize: "11px" }} disabled={running} onClick={() => void handleRunSingleAgent("hook-strategist")}>
            4. Hook Strategist
          </button>
          <button className="btn-secondary" style={{ padding: "6px 11px", fontSize: "11px" }} disabled={running} onClick={() => void handleRunSingleAgent("growth-strategist", "WEEKLY")}>
            6. Weekly Plan
          </button>
          <button className="btn-secondary" style={{ padding: "6px 11px", fontSize: "11px" }} disabled={running} onClick={() => void handleRunSingleAgent("growth-strategist", "MONTHLY")}>
            6b. Monthly Plan
          </button>
        </div>
      </div>

      {/* 12 Dashboard Navigation Pills */}
      <div className="tab-bar" style={{ marginBottom: "18px" }}>
        {GROWTH_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            className={`tab-btn ${activeTab === tab ? "active" : ""}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* TAB: TRENDS & PLATFORM-SPECIFIC TRENDS */}
      {(activeTab === "Trending Now" ||
        activeTab === "Instagram Trends" ||
        activeTab === "Facebook Research" ||
        activeTab === "YouTube Trends" ||
        activeTab === "LinkedIn Trends" ||
        activeTab === "Content Opportunities") && (
        filteredTrends.length === 0 ? (
          <div className="surface-card empty-state">
            <p style={{ margin: 0 }}>
              No trends found for this filter yet. Click <strong>Run Full Research Pipeline</strong> or <strong>1. Trends</strong> above to fetch live public trend signals.
            </p>
          </div>
        ) : (
        <div className="cards-grid">
            {filteredTrends.map((t) => (
              <div key={t.id} className="surface-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "12px" }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                    <span className="badge scheduled">{t.platform.toUpperCase()} · {t.saturationStatus}</span>
                    <span style={{ fontSize: "11px", color: "var(--muted)", fontFamily: "var(--font-mono)" }}>
                      {Math.round(t.confidenceScore * 100)}% · #{t.id.slice(0, 6)}
                    </span>
                  </div>
                  <h3 style={{ fontSize: "15px", margin: "0 0 6px", color: "var(--ink)" }}>{t.trendName}</h3>
                  <p style={{ fontSize: "12px", color: "var(--ink-secondary)", margin: "0 0 8px" }}>
                    <strong>Format:</strong> {t.contentFormat} · <strong>Competition:</strong> {t.competitionLevel}
                  </p>
                  <p style={{ fontSize: "12px", color: "var(--ink-secondary)", margin: "0 0 8px", lineHeight: 1.5 }}>
                    <strong>Verified Facts:</strong> {t.verifiedObservations.join(" | ")}
                  </p>
                  <p style={{ fontSize: "12px", color: "var(--muted)", margin: "0 0 8px", lineHeight: 1.5 }}>
                    <strong>Opportunity:</strong> {t.suggestedOpportunity}
                  </p>
                  <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                    Source: <a href={t.evidenceUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>{t.sourceName} ↗</a> · Checked: {new Date(t.discoveredAt).toLocaleString()}
                  </div>
                </div>
                <button
                  className="btn-primary"
                  style={{ width: "100%" }}
                  onClick={() =>
                    void handleConvertToContent({
                      sourceType: "trend",
                      title: t.trendName,
                      context: `${t.suggestedOpportunity}\n\n${t.aiInterpretation}`,
                      recommendedPlatform: t.platform,
                      sourceUrl: t.evidenceUrl,
                    })
                  }
                >
                  Create Content From This →
                </button>
              </div>
            ))}
        </div>
        )
      )}

      {/* TAB: INSTAGRAM INTELLIGENCE WORKSPACE */}
      {activeTab === "Instagram Intelligence" && (
        <InstagramIntelligencePanel onDraftCreated={onDraftCreated} />
      )}

      {/* TAB: VIRAL CONTENT RESEARCH */}
      {activeTab === "Viral Content Research" && (
        <div>
          <div className="surface-card" style={{ marginBottom: "16px", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <input
              type="url"
              className="form-input"
              style={{ flex: 1, minWidth: "240px" }}
              value={referenceUrl}
              onChange={(e) => setReferenceUrl(e.target.value)}
              placeholder="Optional public post/video URL to analyze (https://...)"
            />
            <button className="btn-primary" disabled={running} onClick={() => void handleRunSingleAgent("viral-content")}>
              Analyze Public Viral Patterns
            </button>
          </div>
          <div className="surface-card" style={{ marginBottom: "16px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--muted)" }}>Auto Video Engine:</span>
            {[
              { action: "start", label: "Generate Video Automatically" },
              { action: "generate_from_reels", label: "Generate From Selected Reels" },
              { action: "generate_from_trends", label: "Generate From Today's Trends" },
              { action: "generate_variations", label: "Generate Multiple Variations" },
              { action: "generate_promo", label: "Generate Business Promotion" },
              { action: "generate_educational", label: "Generate Educational Reel" },
            ].map((btn) => (
              <button
                key={btn.action}
                type="button"
                className="action-btn-small btn-history"
                disabled={running}
                onClick={async () => {
                  const res = await fetch("/api/video/auto", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: btn.action,
                      topic: overview.viralExamples[0]?.topic || "Website development for Indian local businesses",
                      durationSeconds: 15,
                      language: "en",
                    }),
                  });
                  const d = await res.json();
                  if (res.ok && d.ok) {
                    setNotice(`✓ ${btn.label} started (Job ${d.job?.id?.slice(0, 8) || "queued"}) — rendering MP4 in Video Studio.`);
                  }
                }}
              >
                {btn.label}
              </button>
            ))}
          </div>
          <div className="cards-grid">
            {overview.viralExamples.map((v) => (
              <div key={v.id} className="surface-card" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="badge scheduled">{v.platform.toUpperCase()} · {v.contentFormat}</span>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>Posted: {v.postedAt}</span>
                </div>
                <h3 style={{ fontSize: "15px" }}>{v.topic}</h3>
                <p style={{ fontSize: "12px", color: "#334155" }}><strong>3s Hook:</strong> {v.openingHook}</p>
                <p style={{ fontSize: "12px", color: "#475569" }}><strong>Structure:</strong> {v.videoStructure}</p>
                <p style={{ fontSize: "12px", color: "#475569" }}><strong>CTA Strategy:</strong> {v.ctaStrategy}</p>
                <p style={{ fontSize: "12px", color: "#475569" }}>
                  <strong>Observed Metrics:</strong>{" "}
                  {typeof v.observedMetrics === "string" ? v.observedMetrics : JSON.stringify(v.observedMetrics)}
                </p>
                <p style={{ fontSize: "12px", color: "#0f766e" }}><strong>Original Angle:</strong> {v.originalOpportunity}</p>
                <div style={{ fontSize: "11px", color: "#64748b" }}>
                  <a href={v.sourceUrl} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>Original Example ↗</a>
                </div>
                <button
                  className="btn-primary"
                  onClick={() =>
                    void handleConvertToContent({
                      sourceType: "viral",
                      title: v.topic,
                      context: `${v.originalOpportunity}\n\nHook Pattern: ${v.openingHook}`,
                      recommendedPlatform: v.platform,
                      sourceUrl: v.sourceUrl,
                    })
                  }
                >
                  Create Content From This →
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: COMMUNITY DISCOVERY */}
      {activeTab === "Community Discovery" && (
        <div className="cards-grid">
          {overview.communities.map((c) => (
            <div key={c.id} className="surface-card" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span className="badge scheduled">{c.platform.toUpperCase()}</span>
                <span style={{ fontSize: "11px", color: "#64748b" }}>{c.memberCountEstimate}</span>
              </div>
              <h3 style={{ fontSize: "15px" }}>{c.name}</h3>
              <p style={{ fontSize: "12px", color: "#475569" }}>{c.businessRelevance}</p>
              <p style={{ fontSize: "12px", color: "#334155" }}><strong>Rules & Promo Policy:</strong> {c.promoRestrictions}</p>
              <p style={{ fontSize: "12px", color: "#0f766e" }}><strong>Recommended Strategy:</strong> {c.participationStrategy}</p>
              <a href={c.officialUrl} target="_blank" rel="noreferrer" style={{ fontSize: "11px", color: "#2563eb" }}>
                Open Community ↗
              </a>
            </div>
          ))}
        </div>
      )}

      {/* TAB: COMPETITOR INTELLIGENCE */}
      {activeTab === "Competitor Intelligence" && (
        <div>
          <form onSubmit={(e) => void handleAddCompetitor(e)} className="surface-card" style={{ marginBottom: "16px" }}>
            <h3 style={{ fontSize: "14px", marginBottom: "10px" }}>Add Competitor (Public Profile Analysis Only)</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px" }}>
              <input className="form-input" value={compName} onChange={(e) => setCompName(e.target.value)} placeholder="Competitor Name" />
              <input className="form-input" value={compHandle} onChange={(e) => setCompHandle(e.target.value)} placeholder="@handle" />
              <select className="form-input" value={compPlatform} onChange={(e) => setCompPlatform(e.target.value as GrowthPlatform)}>
                <option value="instagram">Instagram</option>
                <option value="facebook">Facebook</option>
                <option value="youtube">YouTube</option>
                <option value="linkedin">LinkedIn</option>
              </select>
              <input className="form-input" value={compUrl} onChange={(e) => setCompUrl(e.target.value)} placeholder="https://..." />
              <button type="submit" className="btn-primary" disabled={running}>Analyze Competitor</button>
            </div>
          </form>

          <div className="cards-grid">
            {overview.competitors.map((comp) => (
              <div key={comp.id} className="surface-card" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span className="badge scheduled">{comp.platform.toUpperCase()} · {comp.handle}</span>
                  <button className="btn-secondary" style={{ fontSize: "11px", color: "#dc2626" }} onClick={() => void handleDeleteCompetitor(comp.id)}>Remove</button>
                </div>
                <h3 style={{ fontSize: "15px" }}>{comp.name}</h3>
                <p style={{ fontSize: "12px", color: "#475569" }}><strong>Positioning:</strong> {comp.brandPositioning}</p>
                <p style={{ fontSize: "12px", color: "#475569" }}><strong>Engagement:</strong> {comp.publicEngagement}</p>
                <p style={{ fontSize: "12px", color: "#0f766e" }}><strong>Content Gaps:</strong> {comp.contentGaps.join(" · ")}</p>
                <button
                  className="btn-primary"
                  onClick={() =>
                    void handleConvertToContent({
                      sourceType: "opportunity",
                      title: `Differentiate vs ${comp.name}: ${comp.contentGaps[0] || niche}`,
                      context: `Content gap identified: ${comp.contentGaps.join("; ")}`,
                      recommendedPlatform: comp.platform,
                      sourceUrl: comp.profileUrl,
                    })
                  }
                >
                  Create Content From Gap →
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: HOOK LIBRARY */}
      {activeTab === "Hook Library" && (
        <div>
          <div style={{ marginBottom: "14px", display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select className="form-input" style={{ maxWidth: "240px" }} value={hookCategoryFilter} onChange={(e) => setHookCategoryFilter(e.target.value)}>
              <option value="ALL">All Hook Styles</option>
              <option value="curiosity">Curiosity</option>
              <option value="problem_solution">Problem / Solution</option>
              <option value="educational">Educational</option>
              <option value="storytelling">Storytelling</option>
              <option value="contrarian">Contrarian</option>
              <option value="emotional">Emotional</option>
              <option value="question">Question</option>
              <option value="mistake">Mistake</option>
              <option value="before_after">Before & After</option>
              <option value="number">Number-based</option>
              <option value="urgency">Urgency</option>
            </select>
          </div>
          <div className="cards-grid">
            {filteredHooks.map((h) => (
              <div key={h.id} className="surface-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "8px" }}>
                <div>
                  <span className="badge scheduled">{h.category.toUpperCase()} · {h.recommendedPlatform.toUpperCase()}</span>
                  <h3 style={{ fontSize: "14px", marginTop: "8px", marginBottom: "6px" }}>{h.hookText}</h3>
                  <p style={{ fontSize: "12px", color: "#475569" }}><strong>Structure:</strong> {h.structureTemplate}</p>
                  <p style={{ fontSize: "12px", color: "#475569" }}><strong>Visual:</strong> {h.visualDirection}</p>
                  <p style={{ fontSize: "11px", color: "#64748b", marginTop: "4px" }}>Attribution: {h.sourceAttribution}</p>
                </div>
                <button
                  className="btn-primary"
                  onClick={() =>
                    void handleConvertToContent({
                      sourceType: "hook",
                      title: h.hookText,
                      context: h.captionTemplate,
                      recommendedPlatform: h.recommendedPlatform,
                      cta: h.ctaTemplate,
                      hashtags: h.hashtags,
                    })
                  }
                >
                  Create Content From This →
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: WEEKLY GROWTH REPORT */}
      {activeTab === "Weekly Growth Report" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {overview.reports.length === 0 ? (
            <div className="surface-card">
              <p style={{ fontSize: "13px", color: "#64748b" }}>No growth reports generated yet. Click <strong>6. Weekly Plan</strong> or <strong>Run Full Research Pipeline</strong>.</p>
            </div>
          ) : (
            overview.reports.map((rep) => (
              <div key={rep.id} className="surface-card">
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                  <span className="badge scheduled">{rep.periodType} STRATEGY</span>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>{new Date(rep.createdAt).toLocaleString()}</span>
                </div>
                <h3 style={{ fontSize: "16px", marginBottom: "8px" }}>{rep.title}</h3>
                <p style={{ fontSize: "13px", color: "#334155", marginBottom: "12px" }}>{rep.executiveSummary}</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
                  <div>
                    <strong style={{ fontSize: "12px" }}>Content Pillars</strong>
                    <ul style={{ fontSize: "12px", paddingLeft: "18px", marginTop: "4px" }}>
                      {rep.contentPillars.map((p, i) => <li key={i}>{p}</li>)}
                    </ul>
                  </div>
                  <div>
                    <strong style={{ fontSize: "12px" }}>Short-Video Concepts</strong>
                    <ul style={{ fontSize: "12px", paddingLeft: "18px", marginTop: "4px" }}>
                      {rep.shortVideoConcepts.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                  <div>
                    <strong style={{ fontSize: "12px" }}>Publishing Cadence</strong>
                    <ul style={{ fontSize: "12px", paddingLeft: "18px", marginTop: "4px" }}>
                      {Object.entries(rep.publishingFrequency).map(([plat, freq]) => (
                        <li key={plat}><strong>{plat.toUpperCase()}:</strong> {freq}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: RESEARCH HISTORY */}
      {activeTab === "Research History" && (
        <div className="surface-card">
          <table className="posts-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Query</th>
                <th>Status</th>
                <th>Sources</th>
                <th>Duration</th>
                <th>Cost</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {overview.runs.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.agentName}</strong></td>
                  <td>{r.queryKey}</td>
                  <td><span className={`badge ${r.status === "FAILED" ? "failed" : "scheduled"}`}>{r.status}</span></td>
                  <td style={{ fontSize: "11px" }}>{r.sourcesUsed.join(", ") || "Local"}</td>
                  <td>{r.durationMs}ms</td>
                  <td>₹0.00 (${r.costUsd.toFixed(2)})</td>
                  <td style={{ fontSize: "11px" }}>{new Date(r.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
