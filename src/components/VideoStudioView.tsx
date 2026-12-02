"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import type {
  BrandProfileRecord,
  StoryboardScene,
  VideoExportPreset,
  VideoFingerprint,
  VideoJobRecord,
  VideoLanguage,
  VideoProjectRecord,
} from "@/lib/video/types";
import type { TrendReportItem } from "@/lib/growth/types";
import { AutoVideoCreatorSection } from "./AutoVideoCreatorSection";

type VideoTab =
  | "Create New Video"
  | "AI Video Producer"
  | "Trend-to-Video"
  | "Video Templates"
  | "Storyboards"
  | "Media Assets"
  | "Voice-over Studio"
  | "Subtitle Studio"
  | "Render Queue"
  | "Video Projects"
  | "Brand Presets"
  | "Production History";

const VIDEO_TABS: VideoTab[] = [
  "Create New Video",
  "AI Video Producer",
  "Trend-to-Video",
  "Video Templates",
  "Storyboards",
  "Media Assets",
  "Voice-over Studio",
  "Subtitle Studio",
  "Render Queue",
  "Video Projects",
  "Brand Presets",
  "Production History",
];

export function VideoStudioView({
  onDraftSentToStudio,
}: {
  onDraftSentToStudio: (post: any) => void;
}) {
  const [activeTab, setActiveTab] = useState<VideoTab>("Create New Video");
  const [brandProfiles, setBrandProfiles] = useState<BrandProfileRecord[]>([]);
  const [projects, setProjects] = useState<VideoProjectRecord[]>([]);
  const [jobs, setJobs] = useState<VideoJobRecord[]>([]);
  const [presets, setPresets] = useState<VideoExportPreset[]>([]);
  const [aiLedger, setAiLedger] = useState<any[]>([]);
  const [usageSummary, setUsageSummary] = useState({ totalCostUsd: 0, totalRequests: 0, localOperations: 0 });
  const [trends, setTrends] = useState<TrendReportItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  // Create Video Form
  const [selectedBrandId, setSelectedBrandId] = useState("");
  const [topic, setTopic] = useState("");
  const [objective, setObjective] = useState("Educate and drive profile visits");
  const [presetId, setPresetId] = useState("instagram-reels");
  const [language, setLanguage] = useState<VideoLanguage>("en");
  const [durationSeconds, setDurationSeconds] = useState(8);
  const [fingerprint, setFingerprint] = useState<VideoFingerprint>("kinetic-camera-world");

  // Brand Profile Form
  const [brandName, setBrandName] = useState("");
  const [brandDesc, setBrandDesc] = useState("");
  const [brandIndustry, setBrandIndustry] = useState("");
  const [brandAudience, setBrandAudience] = useState("");
  const [brandVoice, setBrandVoice] = useState("Clear, practical, authoritative");
  const [primaryColor, setPrimaryColor] = useState("#0f172a");
  const [secondaryColor, setSecondaryColor] = useState("#38bdf8");
  const [accentColor, setAccentColor] = useState("#f59e0b");
  const [forbiddenClaims, setForbiddenClaims] = useState("guaranteed viral, #1 overnight");
  const [ctaPrefs, setCtaPrefs] = useState("Try the workflow today — link in bio.");

  const refreshOverview = useCallback(async () => {
    try {
      const [vidRes, growthRes] = await Promise.all([
        fetch("/api/video/overview", { cache: "no-store" }),
        fetch("/api/growth/overview", { cache: "no-store" }),
      ]);
      if (vidRes.ok) {
        const d = await vidRes.json();
        setBrandProfiles(d.brandProfiles || []);
        setProjects(d.projects || []);
        setJobs(d.jobs || []);
        setPresets(d.presets || []);
        setAiLedger(d.aiLedger || []);
        if (d.usageSummary) setUsageSummary(d.usageSummary);
        if (!selectedBrandId && d.brandProfiles?.length > 0) {
          setSelectedBrandId(d.brandProfiles[0].id);
        }
        if (!selectedProjectId && d.projects?.length > 0) {
          setSelectedProjectId(d.projects[0].id);
        }
      }
      if (growthRes.ok) {
        const g = await growthRes.json();
        setTrends(g.trends || []);
      }
    } catch {
      /* ignore */
    }
  }, [selectedBrandId, selectedProjectId]);

  useEffect(() => {
    void refreshOverview();
  }, [refreshOverview]);

  const activeProject = projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null;

  async function handleSaveBrand(e: FormEvent) {
    e.preventDefault();
    if (!brandName.trim() || !brandDesc.trim() || !brandIndustry.trim()) {
      setNotice("Please fill in Brand Name, Description, and Industry.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/video/brand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: brandName.trim(),
          description: brandDesc.trim(),
          industry: brandIndustry.trim(),
          targetAudience: brandAudience.trim() || "Target customers",
          brandVoice: brandVoice.trim(),
          primaryColor,
          secondaryColor,
          accentColor,
          preferredDirection: fingerprint,
          forbiddenClaims,
          ctaPreferences: ctaPrefs,
          isDefault: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save brand profile.");
      setSelectedBrandId(data.profile.id);
      setNotice(`✓ Brand Profile "${data.profile.name}" saved.`);
      void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateVideo(customTrendId?: string, customTopic?: string) {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/video/produce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandProfileId: selectedBrandId || undefined,
          trendId: customTrendId || undefined,
          topic: customTopic || topic.trim() || undefined,
          objective,
          presetId,
          language,
          durationSeconds,
          fingerprint,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to produce video brief.");
      setSelectedProjectId(data.project.id);
      setActiveTab("Video Projects");
      setNotice(`✓ Created Bang Motion video project "${data.project.title}". Review style & render locally.`);
      void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Production failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveStyle(projectId: string) {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/video/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, action: "APPROVE_STYLE" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Style approval failed.");
      setNotice("✓ Creative style approved. Ready for local MP4 rendering.");
      void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRenderMp4(projectId: string) {
    setBusy(true);
    setNotice("Rendering Bang Motion frames locally via Playwright Chromium + FFmpeg…");
    try {
      const res = await fetch("/api/video/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Local render failed.");
      setNotice(
        `✓ Rendered MP4 locally (${data.project.width}x${data.project.height} @ ${data.project.fps}fps). QA: ${data.project.qualityReport?.passed ? "PASSED" : "CHECK REPORT"}.`
      );
      void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Render failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSendToStudio(projectId: string) {
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/video/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, action: "SEND_TO_STUDIO" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send to Content Studio.");
      setNotice(`✓ Saved video as Content Studio DRAFT (never auto-published).`);
      onDraftSentToStudio(data.post);
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateScene(sceneIdx: number, narration: string, headline: string) {
    if (!activeProject) return;
    setBusy(true);
    setNotice("");
    try {
      const nextScenes: StoryboardScene[] = activeProject.storyboard.map((s, idx) =>
        idx === sceneIdx ? { ...s, narration, onScreenHeadline: headline } : s
      );
      const res = await fetch("/api/video/produce", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: activeProject.id, storyboard: nextScenes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to rebuild scene.");
      setNotice("✓ Scene updated and Bang Motion HTML rebuilt locally (0 AI calls).");
      void refreshOverview();
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Scene update failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="content-wrap">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">BANG MOTION + LOCAL PLAYWRIGHT & FFMPEG</div>
          <h1>Video Studio<span>.</span></h1>
          <p>
            Automated cinematic motion graphics, multilingual local TTS, frame-exact MP4 export, and QA inspection (₹0.00 spend).
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <span style={{ fontSize: "11px", color: "#059669", fontWeight: 600 }}>
            AI Spend: ₹0.00 · AI Calls: {usageSummary.totalRequests} · Local Ops: {usageSummary.localOperations}
          </span>
          <button className="btn-secondary" onClick={() => void refreshOverview()}>
            ↻ Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div
          style={{
            background: notice.startsWith("✓") ? "#ecfdf5" : notice.startsWith("Error") ? "#fef2f2" : "#eff6ff",
            border: `1px solid ${notice.startsWith("✓") ? "#a7f3d0" : notice.startsWith("Error") ? "#fecaca" : "#bfdbfe"}`,
            padding: "12px 16px",
            borderRadius: "8px",
            marginBottom: "16px",
            color: notice.startsWith("✓") ? "#065f46" : notice.startsWith("Error") ? "#991b1b" : "#1e40af",
            fontSize: "12px",
            fontWeight: 500,
          }}
        >
          {notice}
        </div>
      )}

      {/* 12 Video Studio Navigation Tabs */}
      <div className="tab-bar" style={{ marginBottom: "18px" }}>
        {VIDEO_TABS.map((tab) => (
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

      {activeTab === "Create New Video" && (
        <AutoVideoCreatorSection
          brandProfiles={brandProfiles}
          trends={trends}
          onDraftSentToStudio={onDraftSentToStudio}
          onVideoCompleted={() => void refreshOverview()}
        />
      )}

      {/* TAB: CREATE NEW VIDEO / AI VIDEO PRODUCER */}
      {(activeTab === "Create New Video" || activeTab === "AI Video Producer") && (
        <div className="surface-card">
          <h3 style={{ fontSize: "15px", marginBottom: "12px" }}>SOCIAL VIDEO PRODUCER — Brief & Direction</h3>
          {brandProfiles.length === 0 && (
            <div style={{ padding: "10px", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: "6px", fontSize: "12px", marginBottom: "12px" }}>
              No Brand Profile configured yet. Go to <strong>Brand Presets</strong> tab to configure your brand first.
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
            <div>
              <label className="form-label">Brand Profile</label>
              <select className="form-input" value={selectedBrandId} onChange={(e) => setSelectedBrandId(e.target.value)}>
                {brandProfiles.map((b) => (
                  <option key={b.id} value={b.id}>{b.name} ({b.industry})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label">Topic / Angle</label>
              <input className="form-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="e.g. How teams schedule 5 networks in 2 minutes" />
            </div>
            <div>
              <label className="form-label">Platform Export Preset</label>
              <select className="form-input" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>{p.label} — {p.width}×{p.height}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="form-label">Structure Fingerprint (Bang Motion)</label>
              <select className="form-input" value={fingerprint} onChange={(e) => setFingerprint(e.target.value as VideoFingerprint)}>
                <option value="kinetic-camera-world">Kinetic Camera World</option>
                <option value="editorial-split-journey">Editorial Split Journey</option>
                <option value="metric-spotlight-continuous">Metric Spotlight Continuous</option>
              </select>
            </div>
            <div>
              <label className="form-label">Voice-over Language</label>
              <select className="form-input" value={language} onChange={(e) => setLanguage(e.target.value as VideoLanguage)}>
                <option value="en">English (en-US / en-IN)</option>
                <option value="hi">Hindi (hi-IN)</option>
                <option value="mr">Marathi (mr-IN)</option>
                <option value="hi-en">Mixed Hindi-English</option>
              </select>
            </div>
            <div>
              <label className="form-label">Duration (seconds)</label>
              <input type="number" min={4} max={90} className="form-input" value={durationSeconds} onChange={(e) => setDurationSeconds(Number(e.target.value))} />
            </div>
          </div>
          <div style={{ marginTop: "14px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button className="primary-button" disabled={busy || brandProfiles.length === 0} onClick={() => void handleCreateVideo()}>
              {busy ? "Producing…" : "✦ Produce Video Brief & Bang Motion Composition"}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || brandProfiles.length === 0}
              onClick={async () => {
                const brandId = brandProfiles[0]?.id;
                if (!brandId) return;
                setBusy(true);
                try {
                  const res = await fetch("/api/gemini/jobs", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      businessProfileId: brandId,
                      jobType: "VIDEO",
                      topicOverride: undefined,
                      durationSeconds: Math.min(8, durationSeconds || 8),
                      openBrowser: true,
                    }),
                  });
                  const data = await res.json();
                  setNotice(
                    data.ok
                      ? `Gemini video job queued (${data.job.status}). Generate & download in Gemini Chromium, then import in Daily Content -> Gemini Queue.`
                      : `Gemini video error: ${data.error}`
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              ✦ Generate Video with Gemini (Browser)
            </button>
          </div>
        </div>
      )}

      {/* TAB: TREND-TO-VIDEO */}
      {activeTab === "Trend-to-Video" && (
        <div className="cards-grid">
          {trends.length === 0 ? (
            <div className="surface-card"><p style={{ fontSize: "13px", color: "#64748b" }}>Run Growth Intelligence first to discover trends.</p></div>
          ) : (
            trends.map((t) => (
              <div key={t.id} className="surface-card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "10px" }}>
                <div>
                  <span className="badge scheduled">{t.platform.toUpperCase()} · {t.saturationStatus}</span>
                  <h3 style={{ fontSize: "15px", marginTop: "8px" }}>{t.trendName}</h3>
                  <p style={{ fontSize: "12px", color: "#475569", marginTop: "6px" }}>{t.suggestedOpportunity}</p>
                </div>
                <button
                  className="btn-primary"
                  disabled={busy || brandProfiles.length === 0}
                  onClick={() => void handleCreateVideo(t.id, t.trendName)}
                >
                  Convert Trend to Video →
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB: BRAND PRESETS */}
      {activeTab === "Brand Presets" && (
        <div className="surface-card">
          <h3 style={{ fontSize: "15px", marginBottom: "12px" }}>Configure Brand Profile</h3>
          <form onSubmit={(e) => void handleSaveBrand(e)} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
            <input className="form-input" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Brand Name" />
            <input className="form-input" value={brandIndustry} onChange={(e) => setBrandIndustry(e.target.value)} placeholder="Industry (e.g. SaaS, Retail)" />
            <input className="form-input" value={brandAudience} onChange={(e) => setBrandAudience(e.target.value)} placeholder="Target Audience" />
            <input className="form-input" value={brandVoice} onChange={(e) => setBrandVoice(e.target.value)} placeholder="Brand Voice" />
            <input className="form-input" value={brandDesc} onChange={(e) => setBrandDesc(e.target.value)} placeholder="Business Description" />
            <input className="form-input" value={ctaPrefs} onChange={(e) => setCtaPrefs(e.target.value)} placeholder="CTA Preference" />
            <input className="form-input" value={forbiddenClaims} onChange={(e) => setForbiddenClaims(e.target.value)} placeholder="Forbidden claims (comma-separated)" />
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <label style={{ fontSize: "11px" }}>Primary <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} /></label>
              <label style={{ fontSize: "11px" }}>Secondary <input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} /></label>
              <label style={{ fontSize: "11px" }}>Accent <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} /></label>
            </div>
            <button type="submit" className="btn-primary" disabled={busy}>Save Brand Profile</button>
          </form>

          {brandProfiles.length > 0 && (
            <div style={{ marginTop: "20px" }}>
              <h4 style={{ fontSize: "13px", marginBottom: "8px" }}>Saved Brand Profiles</h4>
              <div className="cards-grid">
                {brandProfiles.map((b) => (
                  <div key={b.id} className="surface-card">
                    <strong>{b.name}</strong> · <span style={{ fontSize: "11px", color: "#64748b" }}>{b.industry}</span>
                    <p style={{ fontSize: "12px", color: "#475569", marginTop: "4px" }}>{b.description}</p>
                    <div style={{ display: "flex", gap: "6px", marginTop: "8px" }}>
                      <span style={{ width: 16, height: 16, borderRadius: 4, background: b.primaryColor, display: "inline-block" }} />
                      <span style={{ width: 16, height: 16, borderRadius: 4, background: b.secondaryColor, display: "inline-block" }} />
                      <span style={{ width: 16, height: 16, borderRadius: 4, background: b.accentColor, display: "inline-block" }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: VIDEO PROJECTS (PREVIEW, STYLE APPROVAL, RENDER MP4, QA, SEND TO STUDIO) */}
      {(activeTab === "Video Projects" ||
        activeTab === "Storyboards" ||
        activeTab === "Subtitle Studio" ||
        activeTab === "Voice-over Studio" ||
        activeTab === "Video Templates" ||
        activeTab === "Media Assets") && (
        <div>
          {!activeProject ? (
            <div className="surface-card"><p style={{ fontSize: "13px", color: "#64748b" }}>No video projects yet. Create one in <strong>Create New Video</strong> or <strong>Trend-to-Video</strong>.</p></div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
              <div className="surface-card">
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                  <span className="badge scheduled">{activeProject.status} · {activeProject.aspectRatio}</span>
                  <span style={{ fontSize: "11px", color: "#64748b" }}>{activeProject.width}×{activeProject.height} @ {activeProject.fps}fps</span>
                </div>
                <h3 style={{ fontSize: "16px", marginBottom: "8px" }}>{activeProject.title}</h3>
                <p style={{ fontSize: "12px", color: "#475569", marginBottom: "8px" }}>
                  <strong>Style Direction:</strong> {activeProject.styleDirection} · <strong>Approved:</strong> {activeProject.styleApproved ? "Yes" : "Pending"}
                </p>

                {activeProject.mp4Path ? (
                  <video
                    controls
                    src={`/api/video/serve/${activeProject.id}/output.mp4`}
                    style={{ width: "100%", maxHeight: "360px", borderRadius: "8px", background: "#000", marginBottom: "10px" }}
                  />
                ) : (
                  <iframe
                    src={`/api/video/serve/${activeProject.id}/preview.html`}
                    sandbox="allow-scripts"
                    title="Bang Motion Live Preview"
                    style={{ width: "100%", height: "320px", border: "1px solid #e2e8f0", borderRadius: "8px", marginBottom: "10px" }}
                  />
                )}

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {!activeProject.styleApproved && (
                    <button className="btn-secondary" disabled={busy} onClick={() => void handleApproveStyle(activeProject.id)}>
                      ✓ Approve Style
                    </button>
                  )}
                  <button className="btn-primary" disabled={busy} onClick={() => void handleRenderMp4(activeProject.id)}>
                    {busy ? "Rendering…" : "▶ Render Local MP4"}
                  </button>
                  <button className="btn-secondary" disabled={busy} onClick={() => void handleSendToStudio(activeProject.id)}>
                    Send to Content Studio (Draft) →
                  </button>
                </div>
              </div>

              <div className="surface-card">
                <h4 style={{ fontSize: "14px", marginBottom: "8px" }}>Storyboard & Quality Report</h4>
                {activeProject.storyboard.map((sc, idx) => (
                  <div key={sc.id} style={{ padding: "8px", border: "1px solid #e2e8f0", borderRadius: "6px", marginBottom: "8px", fontSize: "12px" }}>
                    <strong>{sc.label}</strong> ({sc.startSec}s – {sc.endSec}s)
                    <div>Headline: <strong>{sc.onScreenHeadline}</strong></div>
                    <div style={{ color: "#475569" }}>Narration: {sc.narration}</div>
                    <button
                      className="btn-secondary"
                      style={{ marginTop: "4px", fontSize: "10px", padding: "2px 8px" }}
                      onClick={() => void handleUpdateScene(idx, sc.narration, sc.onScreenHeadline)}
                    >
                      Rebuild Scene HTML
                    </button>
                  </div>
                ))}

                {activeProject.qualityReport?.checks?.length > 0 && (
                  <div style={{ marginTop: "12px", padding: "10px", background: "#f8fafc", borderRadius: "6px" }}>
                    <strong style={{ fontSize: "12px" }}>QA Report: {activeProject.qualityReport.passed ? "PASSED" : "ISSUES FOUND"}</strong>
                    {activeProject.qualityReport.checks.map((c, i) => (
                      <div key={i} style={{ fontSize: "11px", color: c.passed ? "#065f46" : "#991b1b", marginTop: "4px" }}>
                        {c.passed ? "✓" : "✗"} <strong>{c.name}:</strong> {c.detail}
                      </div>
                    ))}
                  </div>
                )}

                {activeProject.subtitleSrt && (
                  <pre style={{ marginTop: "10px", fontSize: "10px", background: "#0f172a", color: "#e2e8f0", padding: "8px", borderRadius: "6px", maxHeight: "120px", overflow: "auto" }}>
                    {activeProject.subtitleSrt}
                  </pre>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: RENDER QUEUE */}
      {activeTab === "Render Queue" && (
        <div className="surface-card">
          <table className="posts-table" style={{ width: "100%" }}>
            <thead>
              <tr><th>Job ID</th><th>Project</th><th>Status</th><th>Progress</th><th>Created</th></tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id}>
                  <td>{j.id.slice(0, 8)}</td>
                  <td>{j.videoProjectId.slice(0, 8)}</td>
                  <td><span className={`badge ${j.status === "FAILED" ? "failed" : "scheduled"}`}>{j.status}</span></td>
                  <td>{j.progressPct}%</td>
                  <td>{new Date(j.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB: PRODUCTION HISTORY (AI USAGE LEDGER) */}
      {activeTab === "Production History" && (
        <div className="surface-card">
          <table className="posts-table" style={{ width: "100%" }}>
            <thead>
              <tr><th>Workflow</th><th>Provider</th><th>Model</th><th>AI Calls</th><th>Local Ops</th><th>Cost</th><th>Time</th></tr>
            </thead>
            <tbody>
              {aiLedger.map((r) => (
                <tr key={r.id}>
                  <td>{r.workflow}</td>
                  <td>{r.provider}</td>
                  <td>{r.model}</td>
                  <td>{r.requests_count}</td>
                  <td>{r.local_ops}</td>
                  <td>₹0.00 (${Number(r.estimated_cost_usd).toFixed(2)})</td>
                  <td>{new Date(r.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
