"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { InstagramBrowserCard } from "./InstagramBrowserCard";

type ResearchMode =
  | "QUICK"
  | "DEEP"
  | "TRENDING"
  | "COMPETITOR"
  | "COMMENT"
  | "REEL_ANALYSIS"
  | "DAILY";

type ResultTab =
  | "overview"
  | "reels"
  | "trends"
  | "competitors"
  | "comments"
  | "hashtags"
  | "audio"
  | "hooks"
  | "opportunities"
  | "video_analysis"
  | "saved"
  | "history";

const ACTIVE_STATUSES = new Set([
  "QUEUED",
  "PLANNING",
  "DISCOVERING",
  "AWAITING_USER_INPUT",
  "VALIDATING",
  "ANALYZING",
  "SAVING",
  "GENERATING_OPPORTUNITIES",
]);

const MODES: { id: ResearchMode; label: string; desc: string }[] = [
  { id: "QUICK", label: "Quick", desc: "Fast multi-source scan + hooks" },
  { id: "DEEP", label: "Deep", desc: "Full 6-agent + lab synthesis" },
  { id: "TRENDING", label: "Trending", desc: "Trends, Reels & rising audio" },
  { id: "COMPETITOR", label: "Competitor", desc: "Public profile & positioning" },
  { id: "COMMENT", label: "Comment", desc: "Multilingual audience Q&A" },
  { id: "REEL_ANALYSIS", label: "Reel Analysis", desc: "Local MP4 scenes & hooks" },
  { id: "DAILY", label: "Daily", desc: "Recurring pulse & briefs" },
];

const TABS: { id: ResultTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "reels", label: "Reels" },
  { id: "trends", label: "Trends" },
  { id: "competitors", label: "Competitors" },
  { id: "comments", label: "Comments" },
  { id: "hashtags", label: "Hashtags" },
  { id: "audio", label: "Audio" },
  { id: "hooks", label: "Hooks" },
  { id: "opportunities", label: "Content Opportunities" },
  { id: "video_analysis", label: "Video Analysis" },
  { id: "saved", label: "Saved Research" },
  { id: "history", label: "Research History" },
];

const CAPABILITY_OPTIONS = [
  { id: "reels", label: "Discover Reels & Video Signals" },
  { id: "trends", label: "Trends & Search Velocity" },
  { id: "competitors", label: "Public Competitor Profiles" },
  { id: "comments", label: "Multilingual Comment Intel" },
  { id: "hooks", label: "Hooks & Original Reel Briefs" },
];

export function InstagramIntelligencePanel({
  onDraftCreated,
}: {
  onDraftCreated: (post: any) => void;
}) {
  const [activeTab, setActiveTab] = useState<ResultTab>("overview");
  const [overview, setOverview] = useState<{ content: any[]; comments: any[]; runs: any[] }>({
    content: [],
    comments: [],
    runs: [],
  });
  const [workspace, setWorkspace] = useState<{
    jobs: any[];
    tasks: any[];
    opportunities: any[];
    schedules: any[];
  }>({ jobs: [], tasks: [], opportunities: [], schedules: [] });

  // Automatic Research Form state
  const [topic, setTopic] = useState("Salon marketing India");
  const [niche, setNiche] = useState("Beauty & Salon Growth");
  const [audience, setAudience] = useState("Indian salon owners & local SMBs");
  const [location, setLocation] = useState("India");
  const [language, setLanguage] = useState("English / Hinglish");
  const [researchMode, setResearchMode] = useState<ResearchMode>("QUICK");
  const [dateRangeDays, setDateRangeDays] = useState(30);
  const [targetResultCount, setTargetResultCount] = useState(20);
  const [competitorUrls, setCompetitorUrls] = useState("");
  const [capabilities, setCapabilities] = useState<string[]>([
    "reels",
    "trends",
    "competitors",
    "comments",
    "hooks",
  ]);

  // Manual / User-Assisted Import & Analysis state
  const [searchQ, setSearchQ] = useState("");
  const [reelUrl, setReelUrl] = useState("");
  const [reelCaption, setReelCaption] = useState("");
  const [creatorHandle, setCreatorHandle] = useState("");
  const [audioTitle, setAudioTitle] = useState("");
  const [isExplore, setIsExplore] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [commentFmt, setCommentFmt] = useState<"text" | "csv" | "json">("text");
  const [commentSummary, setCommentSummary] = useState<any>(null);

  // Local Video Analysis & Bang Motion generation state
  const [localVideoPath, setLocalVideoPath] = useState(
    "D:\\Hermes\\social-research-lab\\video_bench\\test_15s.mp4"
  );
  const [videoAnalysisResult, setVideoAnalysisResult] = useState<any>(null);
  const [generatedReelResult, setGeneratedReelResult] = useState<any>(null);

  // Schedule state
  const [schedCadence, setSchedCadence] = useState<"DAILY" | "WEEKLY" | "CUSTOM">("DAILY");
  const [schedCustomHours, setSchedCustomHours] = useState(12);

  // Saved items & feedback state
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const loadOverview = useCallback(async (q?: string) => {
    try {
      const qs = q ? `?q=${encodeURIComponent(q)}` : "";
      const res = await fetch(`/api/instagram/research${qs}`, { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setOverview({
          content: d.content || [],
          comments: d.comments || [],
          runs: d.runs || [],
        });
      }
    } catch {
      /* ignore */
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const res = await fetch("/api/instagram/jobs", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setWorkspace({
          jobs: d.jobs || [],
          tasks: d.tasks || [],
          opportunities: d.opportunities || [],
          schedules: d.schedules || [],
        });
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    void loadWorkspace();
  }, [loadOverview, loadWorkspace]);

  const latestJob = workspace.jobs[0] || null;
  const hasActiveJob = useMemo(
    () => workspace.jobs.some((j) => ACTIVE_STATUSES.has(j.status)),
    [workspace.jobs]
  );

  useEffect(() => {
    if (!hasActiveJob) return;
    const timer = setInterval(() => {
      void loadWorkspace();
      void loadOverview(searchQ);
    }, 2000);
    return () => clearInterval(timer);
  }, [hasActiveJob, loadWorkspace, loadOverview, searchQ]);

  function toggleCapability(capId: string) {
    setCapabilities((prev) =>
      prev.includes(capId) ? prev.filter((c) => c !== capId) : [...prev, capId]
    );
  }

  async function handleStartResearch() {
    if (!topic.trim()) {
      setNotice("Please enter a research topic first.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const competitors = competitorUrls
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/instagram/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          topic: topic.trim(),
          niche: niche.trim() || topic.trim(),
          audience: audience.trim() || "Indian SMBs",
          location: location.trim() || "India",
          language: language.trim() || "English",
          researchMode,
          dateRangeDays,
          targetResultCount,
          competitors,
          capabilities,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Failed to start research job");
      setWorkspace({
        jobs: d.jobs || [],
        tasks: d.tasks || [],
        opportunities: d.opportunities || [],
        schedules: d.schedules || [],
      });
      setNotice(`✓ Research job started for "${topic.trim()}" (${researchMode} mode).`);
      void loadOverview(searchQ);
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Failed to start research"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleJobAction(
    action: "pause" | "resume" | "cancel" | "retry" | "delete",
    jobId: string
  ) {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/instagram/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, jobId }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || `Failed to ${action} job`);
      setWorkspace({
        jobs: d.jobs || [],
        tasks: d.tasks || [],
        opportunities: d.opportunities || [],
        schedules: d.schedules || [],
      });
      setNotice(`✓ Job ${action} action completed.`);
    } catch (err: any) {
      setNotice(`Error: ${err?.message || `Failed to ${action} job`}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDraftFromOpp(opportunityId: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/instagram/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_draft", opportunityId }),
      });
      const d = await res.json();
      if (!res.ok || !d.post) throw new Error(d.error || "Draft creation failed");
      onDraftCreated(d.post);
      setNotice("✓ Original Instagram draft created from Content Opportunity.");
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Draft creation failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDraftFromContent(item: any) {
    setBusy(true);
    try {
      const res = await fetch("/api/instagram/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_draft",
          title: item.caption
            ? item.caption.slice(0, 70)
            : `Instagram Reel Brief (${item.shortcode || "Research"})`,
          context: `Source: ${item.canonical_url}\nHashtags: ${(item.hashtags || []).join(" ")}\nAudio: ${item.audio_title || "Unavailable"}`,
          sourceUrl: item.canonical_url,
        }),
      });
      const d = await res.json();
      if (res.ok && d.post) {
        onDraftCreated(d.post);
        setNotice("✓ Draft created in Content Studio.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleImportReel() {
    if (!reelUrl.trim()) {
      setNotice("Please provide a valid Instagram Reel or post URL.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/instagram/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import_content",
          sourceMethod: isExplore ? "personalized_explore" : "manual_import",
          queryContext: searchQ || reelCaption,
          records: [
            {
              url: reelUrl.trim(),
              creatorHandle: creatorHandle.trim() || undefined,
              caption: reelCaption.trim(),
              audioTitle: audioTitle.trim() || undefined,
              sourceType: isExplore ? "personalized_explore" : "manual_import",
              publishedAt: new Date().toISOString(),
            },
          ],
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Import failed");
      setNotice(
        `✓ Imported ${d.importedNew} new item(s), skipped ${d.skippedDuplicates} duplicate(s), rejected ${d.rejectedTelemetry} telemetry noise.`
      );
      setReelUrl("");
      setReelCaption("");
      if (d.overview) setOverview(d.overview);
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Import failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAnalyzeComments() {
    if (!commentText.trim()) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/instagram/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "analyze_comments",
          rawText: commentText,
          format: commentFmt,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Comment analysis failed");
      setCommentSummary(d.analysis);
      setNotice(`✓ Analyzed ${d.analysis.totalAnalyzed} comment(s) with PII anonymization.`);
      if (d.overview) setOverview(d.overview);
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Comment analysis failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAnalyzeLocalVideo() {
    if (!localVideoPath.trim()) {
      setNotice("Enter an authorized local MP4 path.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/instagram/video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "analyze_local_video",
          videoPath: localVideoPath.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Local video analysis failed");
      setVideoAnalysisResult(d.analysis);
      setActiveTab("video_analysis");
      setNotice("✓ Local MP4 analyzed (scenes, transcript & opening hook extracted).");
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Local video analysis failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateOriginalReel(opportunityId?: string) {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/instagram/video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_original_reel",
          opportunityId,
          topic: topic.trim() || "Instagram Growth Strategy",
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Bang Motion generation failed");
      setGeneratedReelResult(d);
      setActiveTab("video_analysis");
      setNotice(
        `✓ Original Bang Motion Reel rendered (${d.project?.title || "Video Project"}).`
      );
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Original Reel generation failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateSchedule() {
    if (!topic.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/instagram/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          topic: topic.trim(),
          niche: niche.trim() || topic.trim(),
          audience: audience.trim() || "Indian SMBs",
          cadence: schedCadence,
          customHours: schedCustomHours,
          researchMode,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Schedule creation failed");
      setNotice(`✓ Created ${schedCadence} schedule (disabled by default until enabled).`);
      void loadWorkspace();
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Schedule creation failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleScheduleAction(
    action: "toggle" | "run_now" | "delete",
    id: string,
    enabled?: boolean
  ) {
    setBusy(true);
    try {
      const res = await fetch("/api/instagram/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id, enabled }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Schedule update failed");
      setNotice(`✓ Schedule ${action} completed.`);
      void loadWorkspace();
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Schedule update failed"}`);
    } finally {
      setBusy(false);
    }
  }

  function handleSaveRecord(id: string) {
    setSavedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setNotice("✓ Research item pinned to Saved Research.");
  }

  function handleExportResearch() {
    const payload = {
      exportedAt: new Date().toISOString(),
      topic,
      jobs: workspace.jobs,
      opportunities: workspace.opportunities,
      indexedContent: overview.content,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `instagram-research-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice("✓ Research JSON exported.");
  }

  // Derived collections for specialized tabs
  const hashtagStats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of overview.content) {
      for (const tag of item.hashtags || []) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    for (const opp of workspace.opportunities) {
      for (const tag of opp.hashtags || []) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [overview.content, workspace.opportunities]);

  const audioStats = useMemo(() => {
    return overview.content.filter((c) => Boolean(c.audio_title));
  }, [overview.content]);

  const trendTasks = useMemo(() => {
    return workspace.tasks.filter(
      (t) => t.source_name === "google_trends_rss" || t.source_name === "hackernews_algolia"
    );
  }, [workspace.tasks]);

  const competitorTasks = useMemo(() => {
    return workspace.tasks.filter((t) => t.source_name === "public_profile_meta");
  }, [workspace.tasks]);

  const savedContent = useMemo(() => {
    if (savedIds.length === 0) return overview.content.slice(0, 10);
    return overview.content.filter((c) => savedIds.includes(c.id));
  }, [overview.content, savedIds]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      {notice && <div className="post-notice">{notice}</div>}

      {/* Browser Manager & Account Status */}
      <InstagramBrowserCard showControls={true} />

      {/* Automatic Research Orchestrator Form */}
      <div className="surface-card">
        <div className="card-head">
          <div>
            <h3>Automatic Instagram Research Engine</h3>
            <span>
              Divide-and-conquer orchestration across Hermes, Growth Agents, Trends &amp; Persistent Browser
            </span>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <span className="badge active">Automatic: Trends / YouTube / AI Hooks</span>
            <span className="badge">User-Assisted: IG Explore / Local MP4</span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
          <div className="form-group">
            <label className="form-label">Research Topic *</label>
            <input
              type="text"
              className="form-input"
              aria-label="Research Topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Salon marketing India"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Niche / Industry</label>
            <input
              type="text"
              className="form-input"
              value={niche}
              onChange={(e) => setNiche(e.target.value)}
              placeholder="e.g. Beauty & Salon Growth"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Target Audience</label>
            <input
              type="text"
              className="form-input"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              placeholder="e.g. Indian SMBs & creators"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Location</label>
            <input
              type="text"
              className="form-input"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">Language</label>
            <select
              className="form-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              <option value="English / Hinglish">English / Hinglish</option>
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Marathi">Marathi</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Research Mode</label>
            <select
              className="form-select"
              aria-label="Research Mode"
              value={researchMode}
              onChange={(e) => setResearchMode(e.target.value as ResearchMode)}
            >
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} — {m.desc}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Date Range (Days)</label>
            <select
              className="form-select"
              value={dateRangeDays}
              onChange={(e) => setDateRangeDays(Number(e.target.value))}
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Target Results</label>
            <select
              className="form-select"
              value={targetResultCount}
              onChange={(e) => setTargetResultCount(Number(e.target.value))}
            >
              <option value={10}>10 items</option>
              <option value={20}>20 items</option>
              <option value={40}>40 items</option>
            </select>
          </div>
        </div>

        <div className="form-group" style={{ marginTop: "4px" }}>
          <label className="form-label">Competitor Public Handles / URLs (optional, comma-separated)</label>
          <input
            type="text"
            className="form-input"
            value={competitorUrls}
            onChange={(e) => setCompetitorUrls(e.target.value)}
            placeholder="https://www.instagram.com/competitor1/, https://www.instagram.com/competitor2/"
          />
        </div>

        <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", marginBottom: "14px" }}>
          {CAPABILITY_OPTIONS.map((cap) => (
            <label
              key={cap.id}
              style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--ink-secondary)" }}
            >
              <input
                type="checkbox"
                checked={capabilities.includes(cap.id)}
                onChange={() => toggleCapability(cap.id)}
              />
              {cap.label}
            </label>
          ))}
        </div>

        {/* Job Execution Controls */}
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => void handleStartResearch()}
            disabled={busy}
          >
            Start Research
          </button>
          {latestJob && ACTIVE_STATUSES.has(latestJob.status) && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleJobAction("pause", latestJob.id)}
              disabled={busy}
            >
              Pause
            </button>
          )}
          {latestJob && latestJob.status === "PAUSED" && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleJobAction("resume", latestJob.id)}
              disabled={busy}
            >
              Resume
            </button>
          )}
          {latestJob && (ACTIVE_STATUSES.has(latestJob.status) || latestJob.status === "PAUSED") && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleJobAction("cancel", latestJob.id)}
              disabled={busy}
            >
              Stop
            </button>
          )}
          {latestJob && (latestJob.status === "FAILED" || latestJob.status === "PARTIALLY_COMPLETED") && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleJobAction("retry", latestJob.id)}
              disabled={busy}
            >
              Retry Failed
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              void loadWorkspace();
              void loadOverview(searchQ);
            }}
            disabled={busy}
          >
            Refresh
          </button>
          <button type="button" className="btn-secondary" onClick={handleExportResearch}>
            Export JSON
          </button>
        </div>

        {/* One-Click Automatic Video Generation Triggers */}
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px", paddingTop: "12px", borderTop: "1px solid var(--border)" }}>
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
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setNotice("");
                try {
                  const res = await fetch("/api/video/auto", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: btn.action,
                      topic: topic.trim() || "Salon marketing and customer growth",
                      durationSeconds: 15,
                      language: "en",
                    }),
                  });
                  const d = await res.json();
                  if (!res.ok || !d.ok) throw new Error(d.error || "Auto video start failed");
                  setNotice(`✓ ${btn.label} started (Job ${d.job?.id?.slice(0, 8) || "queued"}) — view live render in Video Studio.`);
                } catch (err: any) {
                  setNotice(`Error: ${err?.message || "Failed to start auto video"}`);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {latestJob && (
          <div
            style={{
              marginTop: "14px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "var(--surface-muted, rgba(255,255,255,0.03))",
              border: "1px solid var(--border)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px",
              fontSize: "12px",
            }}
          >
            <div>
              <strong>Active / Latest Job:</strong> {latestJob.topic} ·{" "}
              <span className="badge active">{latestJob.status}</span> · {latestJob.progress_pct}%
              {latestJob.result_summary ? ` — ${latestJob.result_summary}` : ""}
            </div>
            <div style={{ color: "var(--muted)" }}>
              AI: {latestJob.ai_provider} ({latestJob.ai_model})
            </div>
          </div>
        )}
      </div>

      {/* 12 Compact Results Tabs */}
      <div className="surface-card">
        <div
          data-testid="ig-result-tabs"
          style={{ display: "flex", gap: "6px", flexWrap: "wrap", borderBottom: "1px solid var(--border)", paddingBottom: "10px", marginBottom: "14px" }}
        >
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activeTab === tab.id ? "btn-primary" : "btn-secondary"}
              style={{ padding: "6px 12px", fontSize: "12px" }}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: Overview */}
        {activeTab === "overview" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px" }}>
              <div className="surface-card" style={{ padding: "12px" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>Research Jobs</div>
                <div style={{ fontSize: "22px", fontWeight: 700 }}>{workspace.jobs.length}</div>
              </div>
              <div className="surface-card" style={{ padding: "12px" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>Content Opportunities</div>
                <div style={{ fontSize: "22px", fontWeight: 700 }}>{workspace.opportunities.length}</div>
              </div>
              <div className="surface-card" style={{ padding: "12px" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>Indexed Records</div>
                <div style={{ fontSize: "22px", fontWeight: 700 }}>{overview.content.length}</div>
              </div>
              <div className="surface-card" style={{ padding: "12px" }}>
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>Comment Insights</div>
                <div style={{ fontSize: "22px", fontWeight: 700 }}>{overview.comments.length}</div>
              </div>
            </div>

            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Task Source</th>
                    <th>Status</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {workspace.tasks.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="empty-state">
                        No research tasks executed yet. Click Start Research above to run automatic discovery.
                      </td>
                    </tr>
                  ) : (
                    workspace.tasks.slice(0, 10).map((t) => (
                      <tr key={t.id}>
                        <td><span className="platform-tag">{t.source_name}</span></td>
                        <td><span className="badge active">{t.status}</span></td>
                        <td style={{ fontSize: "12px" }}>{t.error_message || t.task_type}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: Reels (Discovery + Manual Import) */}
        {activeTab === "reels" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div className="analytics-grid">
              <div className="surface-card">
                <div className="card-head">
                  <div>
                    <h3>Import Permitted Reel / Post / Explore Reference</h3>
                    <span>User-assisted capture with canonical URL deduplication &amp; scoring</span>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Instagram Reel / Post URL</label>
                  <input
                    type="url"
                    className="form-input"
                    value={reelUrl}
                    onChange={(e) => setReelUrl(e.target.value)}
                    placeholder="https://www.instagram.com/reel/..."
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <div className="form-group">
                    <label className="form-label">Creator Handle</label>
                    <input
                      type="text"
                      className="form-input"
                      value={creatorHandle}
                      onChange={(e) => setCreatorHandle(e.target.value)}
                      placeholder="@creator"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Audio Reference</label>
                    <input
                      type="text"
                      className="form-input"
                      value={audioTitle}
                      onChange={(e) => setAudioTitle(e.target.value)}
                      placeholder="Original Audio / Track"
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Caption &amp; Hashtags</label>
                  <textarea
                    className="form-textarea"
                    rows={2}
                    value={reelCaption}
                    onChange={(e) => setReelCaption(e.target.value)}
                    placeholder="Paste caption & #hashtags…"
                  />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: "var(--muted)", marginBottom: "12px" }}>
                  <input type="checkbox" checked={isExplore} onChange={(e) => setIsExplore(e.target.checked)} />
                  Sourced from personalized Explore (applies global virality caveat)
                </label>
                <button type="button" className="btn-primary" onClick={() => void handleImportReel()} disabled={busy}>
                  Import &amp; Score Record
                </button>
              </div>
            </div>

            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Caption / Reference</th>
                    <th>Score</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.content.length === 0 ? (
                    <tr><td colSpan={4} className="empty-state">No Reels imported yet.</td></tr>
                  ) : (
                    overview.content.map((item) => (
                      <tr key={item.id}>
                        <td><span className="platform-tag">{item.content_type}</span></td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{(item.caption || "Untitled").slice(0, 90)}</div>
                          <a href={item.canonical_url} target="_blank" rel="noreferrer" style={{ fontSize: "11px", color: "var(--accent)" }}>
                            Open Original →
                          </a>
                        </td>
                        <td>{item.scores ? `${Math.round((item.scores.opportunityStrength || 0) * 100)}%` : "—"}</td>
                        <td style={{ display: "flex", gap: "6px" }}>
                          <button type="button" className="action-btn-small" onClick={() => handleSaveRecord(item.id)}>
                            Save
                          </button>
                          <button type="button" className="action-btn-small btn-history" onClick={() => void handleCreateDraftFromContent(item)} disabled={busy}>
                            Create Draft →
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: Trends */}
        {activeTab === "trends" && (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Findings</th>
                </tr>
              </thead>
              <tbody>
                {trendTasks.length === 0 ? (
                  <tr><td colSpan={3} className="empty-state">Run a research job to populate Google Trends &amp; discussion signals.</td></tr>
                ) : (
                  trendTasks.map((t) => (
                    <tr key={t.id}>
                      <td><span className="platform-tag">{t.source_name}</span></td>
                      <td><span className="badge active">{t.status}</span></td>
                      <td style={{ fontSize: "12px" }}>{t.query_text} ({t.items_found} item(s)) {t.error_message || ""}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: Competitors */}
        {activeTab === "competitors" && (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Competitor / Source</th>
                  <th>Status</th>
                  <th>Public Positioning Summary</th>
                </tr>
              </thead>
              <tbody>
                {competitorTasks.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="empty-state">
                      Add public competitor URLs in the Research Form and run a job to inspect public positioning.
                    </td>
                  </tr>
                ) : (
                  competitorTasks.map((t) => (
                    <tr key={t.id}>
                      <td><span className="platform-tag">{t.source_name}</span></td>
                      <td><span className="badge active">{t.status}</span></td>
                      <td style={{ fontSize: "12px" }}>{t.query_text} ({t.items_found} item(s)) {t.error_message || ""}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 5: Comments */}
        {activeTab === "comments" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="surface-card">
              <div className="card-head">
                <div>
                  <h3>Multilingual Comment Intelligence</h3>
                  <span>Supports English, Hindi, Marathi &amp; Hinglish (CSV / JSON / Text, PII-hashed)</span>
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Import Format</label>
                <select className="form-select" value={commentFmt} onChange={(e) => setCommentFmt(e.target.value as any)}>
                  <option value="text">Plain Text (one comment per line)</option>
                  <option value="csv">CSV (author,text,timestamp)</option>
                  <option value="json">JSON Array</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Permitted Comments / Discussion Text</label>
                <textarea
                  className="form-textarea"
                  rows={4}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Paste permitted comments (e.g. Salon ke liye Reel hook kaise banaye?)…"
                />
              </div>
              <button type="button" className="btn-primary" onClick={() => void handleAnalyzeComments()} disabled={busy || !commentText.trim()}>
                Analyze Comments
              </button>
              {commentSummary && (
                <div style={{ marginTop: "12px", fontSize: "12px", color: "var(--ink-secondary)" }}>
                  <strong>Result:</strong> {commentSummary.totalAnalyzed} analyzed · Positive {commentSummary.sentiment.POSITIVE} / Negative {commentSummary.sentiment.NEGATIVE} · {commentSummary.questions.length} questions · {commentSummary.objections.length} objections
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: Hashtags */}
        {activeTab === "hashtags" && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {hashtagStats.length === 0 ? (
              <div className="empty-state">No hashtags collected yet.</div>
            ) : (
              hashtagStats.map(([tag, count]) => (
                <span key={tag} className="badge active" style={{ fontSize: "12px" }}>
                  {tag} ({count})
                </span>
              ))
            )}
          </div>
        )}

        {/* TAB 7: Audio */}
        {activeTab === "audio" && (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Audio Track</th>
                  <th>Caption</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {audioStats.length === 0 ? (
                  <tr><td colSpan={3} className="empty-state">No audio references indexed yet.</td></tr>
                ) : (
                  audioStats.map((a) => (
                    <tr key={a.id}>
                      <td><strong>{a.audio_title}</strong></td>
                      <td>{(a.caption || "").slice(0, 70)}</td>
                      <td>
                        <a href={a.canonical_url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)", fontSize: "12px" }}>
                          Open Original →
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 8: Hooks */}
        {activeTab === "hooks" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {workspace.opportunities.length === 0 ? (
              <div className="empty-state">Run an automatic research job to generate Reel hooks.</div>
            ) : (
              workspace.opportunities.map((opp) => (
                <div key={opp.id} className="surface-card" style={{ padding: "12px" }}>
                  <div style={{ fontWeight: 600, marginBottom: "6px" }}>{opp.title}</div>
                  <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "13px" }}>
                    {(opp.hooks || []).map((h: string, idx: number) => (
                      <li key={idx}>{h}</li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 9: Content Opportunities */}
        {activeTab === "opportunities" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {workspace.opportunities.length === 0 ? (
              <div className="empty-state">No Content Opportunities generated yet. Click Start Research above.</div>
            ) : (
              workspace.opportunities.map((opp) => (
                <div key={opp.id} className="surface-card" style={{ padding: "14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px", flexWrap: "wrap" }}>
                    <div>
                      <h4 style={{ margin: "0 0 4px" }}>{opp.title}</h4>
                      <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                        Why it works: {opp.evidence_rationale}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="action-btn-small btn-history"
                        onClick={() => void handleCreateDraftFromOpp(opp.id)}
                        disabled={busy}
                      >
                        Create Draft →
                      </button>
                      <button
                        type="button"
                        className="action-btn-small"
                        onClick={() => void handleGenerateOriginalReel(opp.id)}
                        disabled={busy}
                      >
                        Generate Original Reel
                      </button>
                    </div>
                  </div>
                  <p style={{ fontSize: "13px", margin: "8px 0" }}>{opp.reel_concept}</p>
                  <div style={{ fontSize: "12px", color: "var(--ink-secondary)" }}>
                    <strong>CTA:</strong> {opp.cta_text} · <strong>Tags:</strong> {(opp.hashtags || []).join(" ")}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 10: Video Analysis & Bang Motion */}
        {activeTab === "video_analysis" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="surface-card" style={{ padding: "14px" }}>
              <h4 style={{ marginTop: 0 }}>Analyze Authorized Local MP4 (Scenes + Whisper + Hook)</h4>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ flex: 1, minWidth: "240px" }}
                  value={localVideoPath}
                  onChange={(e) => setLocalVideoPath(e.target.value)}
                  placeholder="Absolute path to local .mp4"
                />
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void handleAnalyzeLocalVideo()}
                  disabled={busy}
                >
                  Analyze Local Video
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleGenerateOriginalReel()}
                  disabled={busy}
                >
                  Generate Original Reel (Bang Motion)
                </button>
              </div>
              {videoAnalysisResult && (
                <div style={{ marginTop: "12px", fontSize: "12px" }}>
                  <strong>Duration:</strong> {videoAnalysisResult.durationSec}s ·{" "}
                  <strong>Resolution:</strong> {videoAnalysisResult.resolution} ·{" "}
                  <strong>Opening Hook (0-3s):</strong> {videoAnalysisResult.openingHook_0_3s || "Visual/No speech"}
                </div>
              )}
              {generatedReelResult?.project && (
                <div style={{ marginTop: "12px", fontSize: "12px" }}>
                  <strong>Rendered Original Reel:</strong> {generatedReelResult.project.title} (Status:{" "}
                  {generatedReelResult.job?.status || "rendered"})
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 11: Saved Research (FTS5 Search) */}
        {activeTab === "saved" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                className="form-input"
                style={{ width: "260px", padding: "6px 10px", fontSize: "12px" }}
                placeholder="Search captions, #tags, audio…"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
              <button type="button" className="btn-secondary" onClick={() => void loadOverview(searchQ)}>
                Search
              </button>
            </div>
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Caption / Reference</th>
                    <th>Hashtags &amp; Audio</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {savedContent.length === 0 ? (
                    <tr><td colSpan={4} className="empty-state">No saved research items yet.</td></tr>
                  ) : (
                    savedContent.map((item) => (
                      <tr key={item.id}>
                        <td><span className="platform-tag">{item.content_type}</span></td>
                        <td>{(item.caption || "Untitled").slice(0, 90)}</td>
                        <td style={{ fontSize: "11px" }}>{(item.hashtags || []).slice(0, 4).join(" ")}</td>
                        <td>
                          <button type="button" className="action-btn-small btn-history" onClick={() => void handleCreateDraftFromContent(item)} disabled={busy}>
                            Create Draft →
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 12: Research History & Scheduled Research */}
        {activeTab === "history" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Topic</th>
                    <th>Mode</th>
                    <th>Status</th>
                    <th>Progress</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {workspace.jobs.length === 0 ? (
                    <tr><td colSpan={5} className="empty-state">No research history yet.</td></tr>
                  ) : (
                    workspace.jobs.map((job) => (
                      <tr key={job.id}>
                        <td><strong>{job.topic}</strong></td>
                        <td><span className="platform-tag">{job.research_mode}</span></td>
                        <td><span className="badge active">{job.status}</span></td>
                        <td>{job.progress_pct}%</td>
                        <td style={{ display: "flex", gap: "6px" }}>
                          <button type="button" className="action-btn-small" onClick={() => void handleJobAction("retry", job.id)} disabled={busy}>
                            Retry
                          </button>
                          <button type="button" className="action-btn-small" onClick={() => void handleJobAction("delete", job.id)} disabled={busy}>
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Scheduled Research Controls */}
            <div className="surface-card" style={{ padding: "14px" }}>
              <div className="card-head">
                <div>
                  <h4>Scheduled Research (Disabled by Default)</h4>
                  <span>Scheduled local research requires the local Next.js service and computer to remain running.</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "12px" }}>
                <select
                  className="form-select"
                  style={{ width: "160px" }}
                  value={schedCadence}
                  onChange={(e) => setSchedCadence(e.target.value as any)}
                >
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="CUSTOM">Custom Hours</option>
                </select>
                {schedCadence === "CUSTOM" && (
                  <input
                    type="number"
                    className="form-input"
                    style={{ width: "110px" }}
                    value={schedCustomHours}
                    min={1}
                    onChange={(e) => setSchedCustomHours(Number(e.target.value))}
                  />
                )}
                <button type="button" className="btn-secondary" onClick={() => void handleCreateSchedule()} disabled={busy}>
                  Create Schedule for Topic
                </button>
              </div>
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Schedule</th>
                      <th>Cadence</th>
                      <th>Enabled</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workspace.schedules.length === 0 ? (
                      <tr><td colSpan={4} className="empty-state">No schedules created.</td></tr>
                    ) : (
                      workspace.schedules.map((s) => (
                        <tr key={s.id}>
                          <td>{s.name}</td>
                          <td>{s.cadence}</td>
                          <td>{s.enabled ? "Enabled" : "Disabled"}</td>
                          <td style={{ display: "flex", gap: "6px" }}>
                            <button
                              type="button"
                              className="action-btn-small"
                              onClick={() => void handleScheduleAction("toggle", s.id, !s.enabled)}
                              disabled={busy}
                            >
                              {s.enabled ? "Disable" : "Enable"}
                            </button>
                            <button
                              type="button"
                              className="action-btn-small btn-history"
                              onClick={() => void handleScheduleAction("run_now", s.id)}
                              disabled={busy}
                            >
                              Run Now
                            </button>
                            <button
                              type="button"
                              className="action-btn-small"
                              onClick={() => void handleScheduleAction("delete", s.id)}
                              disabled={busy}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
