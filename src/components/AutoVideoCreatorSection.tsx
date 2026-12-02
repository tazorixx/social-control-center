"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { BrandProfileRecord, VideoFingerprint, VideoLanguage } from "@/lib/video/types";
import type { TrendReportItem } from "@/lib/growth/types";

const ACTIVE_AUTO_STATUSES = new Set([
  "QUEUED",
  "FINDING_REFERENCES",
  "ANALYZING_VIDEOS",
  "SELECTING_HOOKS",
  "GENERATING_SCRIPT",
  "CREATING_STORYBOARD",
  "PREPARING_ASSETS",
  "GENERATING_VOICEOVER",
  "RENDERING_SCENES",
  "ASSEMBLING_VIDEO",
  "VALIDATING_OUTPUT",
]);

export function AutoVideoCreatorSection({
  brandProfiles,
  trends,
  onDraftSentToStudio,
  onVideoCompleted,
}: {
  brandProfiles: BrandProfileRecord[];
  trends: TrendReportItem[];
  onDraftSentToStudio: (post: any) => void;
  onVideoCompleted?: () => void;
}) {
  const [jobs, setJobs] = useState<any[]>([]);
  const [igStatus, setIgStatus] = useState<any>(null);
  const [researchJobs, setResearchJobs] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [schedulerStatus, setSchedulerStatus] = useState<any>(null);
  const [selectedBrandId, setSelectedBrandId] = useState("");
  const [topic, setTopic] = useState("Website development for Indian local businesses");
  const [mode, setMode] = useState("ORIGINAL_MOTION");
  const [durationSeconds, setDurationSeconds] = useState(15);
  const [language, setLanguage] = useState<VideoLanguage>("en");
  const [voiceName, setVoiceName] = useState("Microsoft Zira");
  const [visualStyle, setVisualStyle] = useState<VideoFingerprint>("kinetic-camera-world");
  const [variationCount, setVariationCount] = useState(1);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [speakingSpeed, setSpeakingSpeed] = useState(1.0);
  const [authorizedVideoPath, setAuthorizedVideoPath] = useState("");
  const [inspectJobId, setInspectJobId] = useState<string | null>(null);
  const [inspectView, setInspectView] = useState<"script" | "storyboard" | "references" | "manifest" | "logs">("script");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!selectedBrandId && brandProfiles.length > 0) {
      setSelectedBrandId(brandProfiles[0].id);
    }
  }, [brandProfiles, selectedBrandId]);

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch("/api/video/auto", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setJobs(d.jobs || []);
        if (d.instagramStatus) setIgStatus(d.instagramStatus);
        if (d.latestResearchJobs) setResearchJobs(d.latestResearchJobs);
        if (d.schedules) setSchedules(d.schedules);
        if (d.scheduler) setSchedulerStatus(d.scheduler);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const hasActive = useMemo(
    () => jobs.some((j) => ACTIVE_AUTO_STATUSES.has(j.status)),
    [jobs]
  );

  useEffect(() => {
    if (!hasActive) return;
    const t = setInterval(() => {
      void loadJobs();
      onVideoCompleted?.();
    }, 2000);
    return () => clearInterval(t);
  }, [hasActive, loadJobs, onVideoCompleted]);

  async function handleGenerateVideo() {
    if (!topic.trim()) {
      setNotice("Please enter a research topic.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/video/auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          businessProfileId: selectedBrandId || null,
          topic: topic.trim(),
          mode,
          durationSeconds,
          language,
          voiceName,
          speakingSpeed,
          visualStyle,
          variationCount,
          authorizedVideoPaths: authorizedVideoPath.trim() ? [authorizedVideoPath.trim()] : [],
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Failed to start auto video generation");
      setJobs(d.jobs || []);
      if (d.job?.id) setInspectJobId(d.job.id);
      setNotice(`✓ Auto Video Generation started for "${topic.trim()}" (${durationSeconds}s, ${mode}).`);
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Failed to start generation"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleJobAction(
    action: "pause" | "resume" | "cancel" | "retry" | "delete" | "create_draft",
    jobId: string
  ) {
    setBusy(true);
    try {
      const res = await fetch("/api/video/auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, jobId }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || `Failed to ${action}`);
      if (action === "create_draft" && d.post) {
        onDraftSentToStudio(d.post);
        setNotice("✓ Publishing draft created in Content Studio (requires approval before publishing).");
      } else {
        setJobs(d.jobs || []);
        setNotice(`✓ Job ${action} completed.`);
      }
    } catch (err: any) {
      setNotice(`Error: ${err?.message || `Failed to ${action}`}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleResearchAndGenerate(variations = 1) {
    if (!topic.trim()) {
      setNotice("Please enter a research topic.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/video/auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "research_and_generate",
          businessProfileId: selectedBrandId || null,
          topic: topic.trim(),
          mode,
          durationSeconds,
          language,
          voiceName,
          speakingSpeed,
          variationCount: variations,
          authorizedVideoPaths: authorizedVideoPath.trim() ? [authorizedVideoPath.trim()] : [],
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Research & Generate failed");
      setJobs(d.jobs || []);
      if (d.job?.id) setInspectJobId(d.job.id);
      setNotice(
        `✓ Research (${d.researchJob?.id?.slice(0, 8) || "live"}) completed & started ${d.createdJobs?.length || variations} video job(s).`
      );
      void loadJobs();
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Research & Generate failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleResearchNow() {
    if (!topic.trim()) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/instagram/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start", topic: topic.trim(), language, researchMode: "QUICK" }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || "Research failed");
      setNotice(`✓ Live research started for "${topic.trim()}".`);
      void loadJobs();
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Research failed"}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleEnableDailyAutomation() {
    if (!topic.trim()) return;
    setBusy(true);
    try {
      const createRes = await fetch("/api/instagram/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          topic: topic.trim(),
          cadence: "DAILY",
          autoGenerateVideo: true,
          videoMode: mode,
          videoDuration: durationSeconds,
          videoLanguage: language,
          businessProfileId: selectedBrandId || null,
        }),
      });
      const created = await createRes.json();
      if (created?.id) {
        await fetch("/api/instagram/schedules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "toggle", id: created.id, enabled: true }),
        });
      }
      setNotice(`✓ Daily Automation enabled for "${topic.trim()}" (${durationSeconds}s, ${language}).`);
      void loadJobs();
    } catch (err: any) {
      setNotice(`Error: ${err?.message || "Daily automation setup failed"}`);
    } finally {
      setBusy(false);
    }
  }

  const latestJob = jobs[0] || null;
  const queuedCount = jobs.filter((j) => j.status === "QUEUED").length;
  const renderingCount = jobs.filter((j) => ACTIVE_AUTO_STATUSES.has(j.status) && j.status !== "QUEUED").length;
  const completedCount = jobs.filter((j) => j.status === "COMPLETED").length;
  const nextSchedule = schedules.find((s) => s.enabled);
  const inspectedJob = jobs.find((j) => j.id === inspectJobId) || latestJob;

  return (
    <div className="surface-card" data-testid="auto-video-creator-section" style={{ marginBottom: "18px" }}>
      <div className="card-head">
        <div>
          <h3>Auto Video Creator (Viral Reel → Original MP4)</h3>
          <span>
            End-to-end pipeline: References → Analysis → Original Hooks → Storyboard → Voiceover → Bang Motion / FFmpeg MP4 → QA → Media Library
          </span>
        </div>
        <span className="badge active">Zero-Cost Local Pipeline</span>
      </div>

      {notice && <div className="post-notice" style={{ marginBottom: "12px" }}>{notice}</div>}

      {/* Daily Content Production Compact Status Strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: "8px",
          marginBottom: "14px",
          padding: "10px 12px",
          borderRadius: "8px",
          border: "1px solid var(--border)",
          fontSize: "12px",
        }}
      >
        <div>
          <div style={{ color: "var(--muted)", fontSize: "11px" }}>Instagram</div>
          <strong>{igStatus?.expectedUsername ? `@${igStatus.expectedUsername}` : "Ready"} ({igStatus?.state || "Standby"})</strong>
        </div>
        <div>
          <div style={{ color: "var(--muted)", fontSize: "11px" }}>Latest Research</div>
          <strong>{researchJobs[0]?.status || "None yet"}</strong>
        </div>
        <div>
          <div style={{ color: "var(--muted)", fontSize: "11px" }}>Videos (Q / R / Done)</div>
          <strong>{queuedCount} / {renderingCount} / {completedCount}</strong>
        </div>
        <div>
          <div style={{ color: "var(--muted)", fontSize: "11px" }}>Daily Scheduler</div>
          <strong>{schedulerStatus?.running ? "Active" : "Standby"} · {nextSchedule ? new Date(nextSchedule.next_run_at).toLocaleTimeString() : "Manual"}</strong>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
        <div className="form-group">
          <label className="form-label">Business Profile</label>
          <select
            className="form-select"
            value={selectedBrandId}
            onChange={(e) => setSelectedBrandId(e.target.value)}
          >
            {brandProfiles.length === 0 ? (
              <option value="">Default Hermes Social Brand</option>
            ) : (
              brandProfiles.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.industry})
                </option>
              ))
            )}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Research Topic *</label>
          <input
            type="text"
            className="form-input"
            aria-label="Auto Video Topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. Salon marketing and customer growth"
          />
        </div>

        <div className="form-group">
          <label className="form-label">Pick From Today&apos;s Trends</label>
          <select
            className="form-select"
            value=""
            onChange={(e) => {
              if (e.target.value) setTopic(e.target.value);
            }}
          >
            <option value="">— Select a trend or saved topic —</option>
            {trends.map((t) => (
              <option key={t.id} value={t.trendName}>
                {t.trendName}
              </option>
            ))}
            <option value="Website development for Indian local businesses">
              Website development for Indian local businesses
            </option>
            <option value="Salon marketing and customer growth">
              Salon marketing and customer growth
            </option>
            <option value="Real estate marketing India">
              Real estate marketing India
            </option>
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Generation Mode</label>
          <select className="form-select" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="ORIGINAL_MOTION">Mode A — Original Motion Graphics</option>
            <option value="HYBRID_REEL">Mode B — Hybrid Reel (Authorized Clips + Motion)</option>
            <option value="BUSINESS_PROMO">Mode C — Business Promotional Reel</option>
            <option value="EDUCATIONAL">Mode D — Educational Reel</option>
            <option value="TREND_ADAPTATION">Mode E — Trend Adaptation</option>
            <option value="MULTI_VARIATION">Mode F — Multiple Variations</option>
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Duration</label>
          <select
            className="form-select"
            value={durationSeconds}
            onChange={(e) => setDurationSeconds(Number(e.target.value))}
          >
            <option value={15}>15 seconds (Reel)</option>
            <option value={30}>30 seconds (Reel)</option>
            <option value={45}>45 seconds</option>
            <option value={60}>60 seconds</option>
            <option value={90}>90 seconds</option>
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Language</label>
          <select
            className="form-select"
            value={language}
            onChange={(e) => setLanguage(e.target.value as VideoLanguage)}
          >
            <option value="en">English (Spoken SAPI5/TTS)</option>
            <option value="hi-en">Hinglish (Spoken SAPI5/TTS)</option>
            <option value="hi">Hindi (Text-led Devanagari fallback)</option>
            <option value="mr">Marathi (Text-led Devanagari fallback)</option>
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Voice</label>
          <select className="form-select" value={voiceName} onChange={(e) => setVoiceName(e.target.value)}>
            <option value="Microsoft Zira">Microsoft Zira (Female, Local)</option>
            <option value="Microsoft David">Microsoft David (Male, Local)</option>
            <option value="Microsoft Mark">Microsoft Mark (Male, Local)</option>
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Visual Style</label>
          <select
            className="form-select"
            value={visualStyle}
            onChange={(e) => setVisualStyle(e.target.value as VideoFingerprint)}
          >
            <option value="kinetic-camera-world">Kinetic Camera World</option>
            <option value="editorial-split-journey">Editorial Split Journey</option>
            <option value="metric-spotlight-continuous">Metric Spotlight</option>
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Variations</label>
          <select
            className="form-select"
            value={variationCount}
            onChange={(e) => setVariationCount(Number(e.target.value))}
          >
            <option value={1}>1 video</option>
            <option value={3}>3 variations</option>
          </select>
        </div>
      </div>

      {/* Collapsed Advanced Settings */}
      <div style={{ margin: "6px 0 12px" }}>
        <button
          type="button"
          className="btn-secondary"
          style={{ fontSize: "12px", padding: "5px 10px" }}
          onClick={() => setShowAdvanced((v) => !v)}
        >
          {showAdvanced ? "Hide Advanced Settings ▲" : "Advanced Settings ▼"}
        </button>
        {showAdvanced && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: "10px", marginTop: "10px" }}>
            <div className="form-group">
              <label className="form-label">Speaking Speed ({speakingSpeed}x)</label>
              <input
                type="range"
                min={0.8}
                max={1.3}
                step={0.1}
                value={speakingSpeed}
                onChange={(e) => setSpeakingSpeed(Number(e.target.value))}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Authorized Local MP4 Footage Path (Optional for Hybrid Reel)</label>
              <input
                type="text"
                className="form-input"
                value={authorizedVideoPath}
                onChange={(e) => setAuthorizedVideoPath(e.target.value)}
                placeholder="D:\Hermes\social-research-lab\video_bench\test_15s.mp4"
              />
            </div>
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn-primary"
          onClick={() => void handleResearchAndGenerate(1)}
          disabled={busy}
        >
          Research Today&apos;s Trends &amp; Generate Videos
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void handleGenerateVideo()}
          disabled={busy}
        >
          Generate Video
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void handleResearchNow()}
          disabled={busy}
        >
          Research Now
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void handleResearchAndGenerate(3)}
          disabled={busy}
        >
          Generate Three Variations
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void handleEnableDailyAutomation()}
          disabled={busy}
        >
          Enable Daily Automation
        </button>
        {latestJob && ACTIVE_AUTO_STATUSES.has(latestJob.status) && (
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleJobAction("pause", latestJob.id)}
              disabled={busy}
            >
              Pause
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => void handleJobAction("cancel", latestJob.id)}
              disabled={busy}
            >
              Cancel
            </button>
          </>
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
      </div>

      {/* Live Progress Bar & Recent Auto Video Jobs */}
      {jobs.length > 0 && (
        <div style={{ marginTop: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Topic</th>
                  <th>Mode / Duration</th>
                  <th>Stage &amp; Progress</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {jobs.slice(0, 6).map((j) => (
                  <tr key={j.id}>
                    <td><strong>{j.topic}</strong></td>
                    <td>
                      <span className="platform-tag">{j.mode}</span> · {j.durationSeconds}s · {j.language}
                    </td>
                    <td>
                      <span className="badge active">{j.status}</span> {j.progressPct}%
                      {j.totalFrames > 0 ? ` (${j.completedFrames}/${j.totalFrames} frames)` : ""}
                      <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                        {j.currentStageLabel}
                        {j.activeSubprocess ? ` · Subprocess: ${j.activeSubprocess}` : ""}
                      </div>
                      {j.errorMessage && (
                        <div style={{ fontSize: "11px", color: "#ef4444" }}>Error: {j.errorMessage}</div>
                      )}
                    </td>
                    <td style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="action-btn-small"
                        onClick={() => setInspectJobId(j.id)}
                      >
                        Inspect
                      </button>
                      {j.status === "COMPLETED" && (
                        <button
                          type="button"
                          className="action-btn-small btn-history"
                          onClick={() => void handleJobAction("create_draft", j.id)}
                          disabled={busy}
                        >
                          Create Draft →
                        </button>
                      )}
                      {j.status === "FAILED" && (
                        <button
                          type="button"
                          className="action-btn-small"
                          onClick={() => void handleJobAction("retry", j.id)}
                          disabled={busy}
                        >
                          Retry
                        </button>
                      )}
                      <button
                        type="button"
                        className="action-btn-small"
                        onClick={() => void handleJobAction("delete", j.id)}
                        disabled={busy}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {inspectedJob && (
            <div className="surface-card" style={{ padding: "14px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
                <div>
                  <strong>{inspectedJob.topic}</strong> — {inspectedJob.status} ({inspectedJob.progressPct}%)
                  {inspectedJob.voiceoverMeta?.method && (
                    <span style={{ marginLeft: "8px", fontSize: "11px", color: "var(--muted)" }}>
                      Audio: {inspectedJob.voiceoverMeta.method}
                    </span>
                  )}
                </div>
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {(["script", "storyboard", "references", "manifest", "logs"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={inspectView === v ? "btn-primary" : "btn-secondary"}
                      style={{ padding: "4px 10px", fontSize: "11px" }}
                      onClick={() => setInspectView(v)}
                    >
                      {v.toUpperCase()}
                    </button>
                  ))}
                  {inspectedJob.outputProjectId && (
                    <a
                      href={`/api/video/serve/${inspectedJob.outputProjectId}/output.mp4`}
                      download={`${inspectedJob.outputProjectId}.mp4`}
                      className="action-btn-small btn-history"
                    >
                      Download MP4
                    </a>
                  )}
                </div>
              </div>

              {inspectedJob.status === "COMPLETED" && inspectedJob.outputProjectId && (
                <div style={{ marginBottom: "12px" }}>
                  <video
                    controls
                    preload="metadata"
                    style={{ maxHeight: "340px", borderRadius: "8px", background: "#000" }}
                    src={`/api/video/serve/${inspectedJob.outputProjectId}/output.mp4`}
                  />
                </div>
              )}

              {inspectView === "script" && (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: "12px", margin: 0 }}>
                  {inspectedJob.scriptText || "Script will appear once generated."}
                </pre>
              )}
              {inspectView === "storyboard" && (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: "11px", margin: 0 }}>
                  {JSON.stringify(inspectedJob.storyboard || [], null, 2)}
                </pre>
              )}
              {inspectView === "references" && (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: "11px", margin: 0 }}>
                  {JSON.stringify(inspectedJob.selectedReferences || [], null, 2)}
                </pre>
              )}
              {inspectView === "manifest" && (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: "11px", margin: 0 }}>
                  {JSON.stringify(
                    {
                      assetManifest: inspectedJob.assetManifest,
                      originalityReport: inspectedJob.originalityReport,
                      qualityReport: inspectedJob.qualityReport,
                    },
                    null,
                    2
                  )}
                </pre>
              )}
              {inspectView === "logs" && (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: "11px", margin: 0 }}>
                  {JSON.stringify(
                    {
                      lastProgressAt: inspectedJob.lastProgressAt,
                      activeSubprocess: inspectedJob.activeSubprocess,
                      completedFrames: inspectedJob.completedFrames,
                      totalFrames: inspectedJob.totalFrames,
                      executionLogs: inspectedJob.executionLogs || [],
                    },
                    null,
                    2
                  )}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
