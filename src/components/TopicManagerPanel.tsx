"use client";

import { useCallback, useEffect, useState } from "react";

interface TopicItem {
  id: string;
  originalDay: number | null;
  topicId: string;
  campaignKey: string;
  phase: string;
  topic: string;
  objective: string;
  language: string;
  contentType: string;
  imageRatio: string;
  queuePosition: number;
  priority: number;
  scheduledDate: string | null;
  status: string;
  imageStatus: string;
  sceneStatuses: string[];
  reelWorkflowMode?: "OMNI_CONTINUOUS" | "FOUR_PART_FALLBACK";
  flowProjectUrl?: string | null;
  extensionStatuses?: string[];
  imagePrompt: string;
  masterScript: string;
  scene1Prompt: string;
  scene2Prompt: string;
  scene3Prompt: string;
  scene4Prompt: string;
  caption: string;
  hashtags: string;
  actionRequiredReason: string | null;
}

interface TopicSummary {
  topicModeEnabled: boolean;
  autoImageEnabled?: boolean;
  autoReelEnabled?: boolean;
  dailyCreditBudget?: number;
  todayIst: string;
  tomorrowIst: string;
  totalTopics: number;
  completedTopics: number;
  remainingTopics: number;
  completedImageCount: number;
  completedReelCount: number;
  todaysTopic: TopicItem | null;
  tomorrowsTopic: TopicItem | null;
  upcomingTopics: TopicItem[];
  blockedTopics: TopicItem[];
  topics: TopicItem[];
}

export function TopicManagerPanel({
  businessProfileId,
  onFeedRefresh,
}: {
  businessProfileId: string;
  onFeedRefresh?: () => void;
}) {
  const [data, setData] = useState<TopicSummary | null>(null);
  const [viewMode, setViewMode] = useState<"LIST" | "CALENDAR">("LIST");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [showAdd, setShowAdd] = useState(false);
  const [newTopic, setNewTopic] = useState({
    topic: "",
    visualConcept: "",
    contentType: "BOTH",
    language: "hi-en",
    objective: "Brand Awareness",
    scheduledDate: "",
    imagePrompt: "",
    masterScript: "",
    scene1Prompt: "",
    scene2Prompt: "",
    scene3Prompt: "",
    scene4Prompt: "",
  });
  const [importPreview, setImportPreview] = useState<any>(null);
  const [previewPromptTopic, setPreviewPromptTopic] = useState<TopicItem | null>(null);
  const [editingTopic, setEditingTopic] = useState<TopicItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editImagePrompt, setEditImagePrompt] = useState("");
  const [customDateId, setCustomDateId] = useState<string | null>(null);
  const [customDateVal, setCustomDateVal] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!businessProfileId) return;
    const res = await fetch(`/api/daily-content/topics?businessProfileId=${encodeURIComponent(businessProfileId)}`);
    const json = await res.json();
    if (json.ok) setData(json);
  }, [businessProfileId]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (payload: Record<string, unknown>) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/daily-content/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessProfileId, ...payload }),
      });
      const json = await res.json();
      if (!json.ok) {
        setNotice(`Error: ${json.error || "Action failed"}`);
        return null;
      }
      await load();
      onFeedRefresh?.();
      return json;
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (file: File | null) => {
    if (!file || !businessProfileId) return;
    setBusy(true);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("action", "preview_import");
      form.append("businessProfileId", businessProfileId);
      form.append("file", file);
      const res = await fetch("/api/daily-content/topics", { method: "POST", body: form });
      const json = await res.json();
      if (json.ok) {
        setImportPreview(json.preview);
        setNotice(`Preview ready: ${json.preview.validCount} valid, ${json.preview.duplicateCount} duplicates, ${json.preview.invalidCount} invalid.`);
      } else {
        setNotice(`Import preview error: ${json.error}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSchedule = async (id: string, dateStr: string) => {
    const res = await act({ action: "schedule_topic", id, scheduledDate: dateStr });
    if (res?.conflictTopic) {
      const move = window.confirm(
        `Date ${dateStr} already has "${res.conflictTopic.topic}". Move existing pending topic to the next available date?`
      );
      if (move) {
        const moved = await act({
          action: "schedule_topic",
          id,
          scheduledDate: dateStr,
          moveConflictingPendingToNextAvailable: true,
        });
        if (moved?.movedTopicTo) {
          setNotice(`Scheduled for ${dateStr}; moved "${res.conflictTopic.topic}" to ${moved.movedTopicTo}.`);
        }
      }
    } else if (res?.ok) {
      setNotice(`Scheduled topic for ${dateStr}.`);
    }
  };

  const filtered = (data?.topics || []).filter((t) => {
    if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return t.topic.toLowerCase().includes(q) || t.topicId.toLowerCase().includes(q) || t.phase.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="card" style={{ padding: "18px", marginBottom: "18px", border: "1px solid #334155" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "12px" }}>
        <div>
          <div className="eyebrow">PERMANENT TOPIC QUEUE · CSV / EXCEL · ASIA/KOLKATA</div>
          <h2 style={{ margin: "2px 0", fontSize: "18px" }}>Topic Manager &amp; Automatic Topic Mode</h2>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={data?.topicModeEnabled ? "primary-button" : "btn-secondary"}
            disabled={busy}
            onClick={() => void act({ action: "toggle_topic_mode", enabled: !data?.topicModeEnabled })}
          >
            Topic Mode: {data?.topicModeEnabled ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className={data?.autoImageEnabled !== false ? "primary-button" : "btn-secondary"}
            disabled={busy}
            onClick={() => void act({ action: "update_auto_settings", autoImageEnabled: data?.autoImageEnabled === false })}
          >
            Auto Image: {data?.autoImageEnabled !== false ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className={data?.autoReelEnabled !== false ? "primary-button" : "btn-secondary"}
            disabled={busy}
            onClick={() => void act({ action: "update_auto_settings", autoReelEnabled: data?.autoReelEnabled === false })}
          >
            Auto Reel: {data?.autoReelEnabled !== false ? "ON" : "OFF"}
          </button>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "12px" }}>
            Video Budget:
            <input
              type="number"
              min={0}
              step={10}
              value={data?.dailyCreditBudget ?? 100}
              disabled={busy}
              onChange={(e) =>
                void act({ action: "update_auto_settings", dailyCreditBudget: Number(e.target.value) || 0 })
              }
              style={{ width: "68px", padding: "4px 6px" }}
            />
          </label>
          <label className="btn-secondary" style={{ cursor: "pointer" }}>
            Import Topics (CSV/XLSX)
            <input
              type="file"
              accept=".csv,.xlsx"
              style={{ display: "none" }}
              onChange={(e) => void handleFileUpload(e.target.files?.[0] || null)}
            />
          </label>
          <button type="button" className="btn-secondary" onClick={() => setShowAdd((v) => !v)}>
            + Add Topic
          </button>
          <a
            className="btn-secondary"
            href={`/api/daily-content/topics?businessProfileId=${encodeURIComponent(businessProfileId)}&format=csv`}
          >
            Export Topics
          </a>
        </div>
      </div>

      {notice && <div className="post-notice" style={{ marginBottom: "10px" }}>{notice}</div>}

      {/* Compact Stats */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: "8px", marginBottom: "12px", fontSize: "12px" }}>
        <div style={{ padding: "8px", borderRadius: "6px", background: "#0f172a88" }}><strong>Total:</strong> {data?.totalTopics ?? 0}</div>
        <div style={{ padding: "8px", borderRadius: "6px", background: "#0f172a88" }}><strong>Completed:</strong> {data?.completedTopics ?? 0}</div>
        <div style={{ padding: "8px", borderRadius: "6px", background: "#0f172a88" }}><strong>Remaining:</strong> {data?.remainingTopics ?? 0}</div>
        <div style={{ padding: "8px", borderRadius: "6px", background: "#0f172a88" }}><strong>Images Done:</strong> {data?.completedImageCount ?? 0}</div>
        <div style={{ padding: "8px", borderRadius: "6px", background: "#0f172a88" }}><strong>Reels Done:</strong> {data?.completedReelCount ?? 0}</div>
        <div style={{ padding: "8px", borderRadius: "6px", background: "#0f172a88" }}><strong>Blocked:</strong> {data?.blockedTopics?.length ?? 0}</div>
      </div>

      {/* Today & Tomorrow Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "10px", marginBottom: "12px", fontSize: "12px" }}>
        <div style={{ padding: "10px", borderRadius: "8px", background: "#0f172a99", border: "1px solid #334155" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
            <strong>Today&apos;s Topic ({data?.todayIst})</strong>
            <span className="badge">{data?.todaysTopic?.status || "NONE"}</span>
          </div>
          {data?.todaysTopic ? (
            <>
              <div>{data.todaysTopic.topic}</div>
              <div style={{ color: "#94a3b8", marginTop: "4px" }}>
                {data.todaysTopic.topicId} · Day {data.todaysTopic.originalDay ?? "—"} · Img: {data.todaysTopic.imageStatus}
              </div>
              <div style={{ color: "#cbd5e1", marginTop: "4px" }}>
                <strong>
                  {data.todaysTopic.reelWorkflowMode === "FOUR_PART_FALLBACK"
                    ? "Current Scene Progress (4-Part Fallback):"
                    : "Omni Continuous Progress:"}
                </strong>{" "}
                {data.todaysTopic.reelWorkflowMode === "FOUR_PART_FALLBACK"
                  ? (data.todaysTopic.sceneStatuses || ["PENDING", "PENDING", "PENDING", "PENDING"])
                      .map((s, idx) => `S${idx + 1}: ${s}`)
                      .join(" · ")
                  : (data.todaysTopic.extensionStatuses && data.todaysTopic.extensionStatuses.length > 0
                      ? data.todaysTopic.extensionStatuses
                          .map((s, idx) => (idx === 0 ? `Init(8s): ${s}` : `Ext${idx}(4s): ${s}`))
                          .join(" · ")
                      : "Init(8s) + Native Extensions Ready")}
              </div>
              {data.todaysTopic.flowProjectUrl && (
                <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px", wordBreak: "break-all" }}>
                  Flow Project: <code>{data.todaysTopic.flowProjectUrl}</code>
                </div>
              )}
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "6px" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() => void act({ action: "run_reel_for_topic", topicRowId: data.todaysTopic?.id })}
                >
                  Resume Missing Scenes
                </button>
                {(data.todaysTopic.status === "ACTION_REQUIRED" || (data.blockedTopics?.length ?? 0) > 0) && (
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy}
                    onClick={() => void act({ action: "resolve_browser_action" })}
                  >
                    Resolve Required Action
                  </button>
                )}
              </div>
              {data.todaysTopic.actionRequiredReason && (
                <div style={{ color: "#f87171", marginTop: "4px" }}>{data.todaysTopic.actionRequiredReason}</div>
              )}
            </>
          ) : (
            <div style={{ color: "#64748b" }}>No topic queued for today.</div>
          )}
        </div>
        <div style={{ padding: "10px", borderRadius: "8px", background: "#0f172a99", border: "1px solid #334155" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "4px" }}>
            <strong>Tomorrow&apos;s Topic ({data?.tomorrowIst})</strong>
            <span className="badge">{data?.tomorrowsTopic?.status || "NONE"}</span>
          </div>
          {data?.tomorrowsTopic ? (
            <>
              <div>{data.tomorrowsTopic.topic}</div>
              <div style={{ color: "#94a3b8", marginTop: "4px" }}>
                {data.tomorrowsTopic.topicId} · Day {data.tomorrowsTopic.originalDay ?? "—"} · Sched: {data.tomorrowsTopic.scheduledDate || "Auto"}
              </div>
            </>
          ) : (
            <div style={{ color: "#64748b" }}>No topic queued for tomorrow.</div>
          )}
        </div>
      </div>

      {/* Import Preview Confirmation */}
      {importPreview && (
        <div style={{ padding: "12px", borderRadius: "8px", background: "#1e293b", border: "1px solid #475569", marginBottom: "12px", fontSize: "12px" }}>
          <strong>Import Preview:</strong> Total {importPreview.totalRows} · Valid {importPreview.validCount} · Duplicates {importPreview.duplicateCount} · Invalid {importPreview.invalidCount} · Overlaps {importPreview.overlapCount}
          <div style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
            <button
              type="button"
              className="primary-button"
              disabled={busy || importPreview.validCount === 0}
              onClick={async () => {
                const res = await act({ action: "confirm_import", rows: importPreview.validRows });
                if (res?.ok) {
                  setImportPreview(null);
                  setNotice(`Imported ${res.importedCount} topics (skipped ${res.skippedDuplicates} duplicates). Topic Mode: ${res.topicModeEnabled ? "ON" : "OFF"}.`);
                }
              }}
            >
              Confirm Import ({importPreview.validCount} topics)
            </button>
            <button type="button" className="btn-secondary" onClick={() => setImportPreview(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Add Individual Topic Form */}
      {showAdd && (
        <div style={{ padding: "12px", borderRadius: "8px", background: "#0f172a88", border: "1px solid #334155", marginBottom: "12px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "8px", fontSize: "12px" }}>
          <input className="text-input" placeholder="Topic Name *" value={newTopic.topic} onChange={(e) => setNewTopic((p) => ({ ...p, topic: e.target.value }))} />
          <input className="text-input" placeholder="Idea / Visual Concept" value={newTopic.visualConcept} onChange={(e) => setNewTopic((p) => ({ ...p, visualConcept: e.target.value }))} />
          <select className="filter-select" value={newTopic.contentType} onChange={(e) => setNewTopic((p) => ({ ...p, contentType: e.target.value }))}>
            <option value="BOTH">Image + Reel</option>
            <option value="IMAGE">Image Only</option>
            <option value="REEL">Reel Only</option>
          </select>
          <select className="filter-select" value={newTopic.language} onChange={(e) => setNewTopic((p) => ({ ...p, language: e.target.value }))}>
            <option value="hi-en">Hinglish</option>
            <option value="en">English</option>
            <option value="hi">Hindi</option>
            <option value="mr">Marathi</option>
          </select>
          <input type="date" className="text-input" value={newTopic.scheduledDate} onChange={(e) => setNewTopic((p) => ({ ...p, scheduledDate: e.target.value }))} />
          <input className="text-input" placeholder="Optional Image Prompt" value={newTopic.imagePrompt} onChange={(e) => setNewTopic((p) => ({ ...p, imagePrompt: e.target.value }))} />
          <div style={{ gridColumn: "1 / -1", display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="primary-button"
              disabled={busy || !newTopic.topic.trim()}
              onClick={async () => {
                const res = await act({ action: "add_topic", ...newTopic });
                if (res?.ok) {
                  setShowAdd(false);
                  setNewTopic({ topic: "", visualConcept: "", contentType: "BOTH", language: "hi-en", objective: "Brand Awareness", scheduledDate: "", imagePrompt: "", masterScript: "", scene1Prompt: "", scene2Prompt: "", scene3Prompt: "", scene4Prompt: "" });
                  setNotice(`Added topic ${res.topic.topicId} (${res.topic.status}).`);
                }
              }}
            >
              Save Topic
            </button>
            <button type="button" className="btn-secondary" onClick={() => setShowAdd(false)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Search, Filter & View Switch */}
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "10px", alignItems: "center" }}>
        <input className="text-input" style={{ flex: "1 1 200px" }} placeholder="Search topic, ID, phase..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="ALL">All Statuses</option>
          {["READY", "SCHEDULED", "IN_PROGRESS", "PARTIALLY_COMPLETED", "COMPLETED", "NEEDS_PLANNING", "WAITING_FOR_CREDITS", "ACTION_REQUIRED", "PAUSED", "SKIPPED"].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button type="button" className={viewMode === "LIST" ? "primary-button" : "btn-secondary"} onClick={() => setViewMode("LIST")}>List</button>
        <button type="button" className={viewMode === "CALENDAR" ? "primary-button" : "btn-secondary"} onClick={() => setViewMode("CALENDAR")}>Calendar</button>
      </div>

      {/* Queue List / Calendar */}
      {viewMode === "LIST" ? (
        <div style={{ maxHeight: "320px", overflowY: "auto", display: "grid", gap: "6px", fontSize: "12px" }}>
          {filtered.slice(0, 80).map((t) => (
            <div key={t.id} style={{ padding: "8px 10px", borderRadius: "6px", background: "#0f172a88", border: "1px solid #1e293b", display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <div style={{ flex: "1 1 280px" }}>
                <strong>#{t.queuePosition} {t.topic}</strong>{" "}
                <span style={{ color: "#94a3b8" }}>({t.topicId}{t.originalDay ? ` · Day ${t.originalDay}` : ""})</span>
                <div style={{ color: "#94a3b8", fontSize: "11px" }}>
                  Status: <strong>{t.status}</strong> · Sched: {t.scheduledDate || "Auto"} · Img: {t.imageStatus} · Scenes: {t.sceneStatuses.join("/")}
                </div>
              </div>
              <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                <button type="button" className="btn-secondary" onClick={() => setPreviewPromptTopic(t)}>Prompts</button>
                <button type="button" className="btn-secondary" onClick={() => { setEditingTopic(t); setEditTitle(t.topic); setEditImagePrompt(t.imagePrompt); }}>Edit</button>
                <button type="button" className="btn-secondary" onClick={() => data && void handleSchedule(t.id, data.todayIst)}>Today</button>
                <button type="button" className="btn-secondary" onClick={() => data && void handleSchedule(t.id, data.tomorrowIst)}>Tomorrow</button>
                <button type="button" className="btn-secondary" onClick={() => { setCustomDateId(t.id); setCustomDateVal(t.scheduledDate || data?.tomorrowIst || ""); }}>Date</button>
                <button type="button" className="btn-secondary" onClick={() => void act({ action: "move_topic", id: t.id, direction: "UP" })}>↑</button>
                <button type="button" className="btn-secondary" onClick={() => void act({ action: "move_topic", id: t.id, direction: "DOWN" })}>↓</button>
                <button type="button" className="btn-secondary" onClick={() => void act({ action: "set_status", id: t.id, status: t.status === "PAUSED" ? "READY" : "PAUSED" })}>
                  {t.status === "PAUSED" ? "Resume" : "Pause"}
                </button>
                <button type="button" className="btn-secondary" onClick={() => void act({ action: "set_status", id: t.id, status: "SKIPPED" })}>Skip</button>
                {t.status !== "COMPLETED" && t.status !== "IN_PROGRESS" && (
                  <button type="button" className="btn-secondary" onClick={() => void act({ action: "delete_topic", id: t.id })}>Archive</button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))", gap: "8px", maxHeight: "320px", overflowY: "auto", fontSize: "12px" }}>
          {filtered.filter((t) => t.scheduledDate).map((t) => (
            <div key={t.id} style={{ padding: "8px", borderRadius: "6px", background: "#0f172a88", border: "1px solid #334155" }}>
              <div style={{ color: "#38bdf8", fontWeight: 600 }}>{t.scheduledDate}</div>
              <div>{t.topic}</div>
              <div style={{ color: "#94a3b8", fontSize: "11px" }}>{t.topicId} · {t.status}</div>
            </div>
          ))}
        </div>
      )}

      {/* Custom Date Inline Bar */}
      {customDateId && (
        <div style={{ marginTop: "8px", display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
          <input type="date" className="text-input" value={customDateVal} onChange={(e) => setCustomDateVal(e.target.value)} />
          <button type="button" className="primary-button" onClick={() => { if (customDateVal) void handleSchedule(customDateId, customDateVal); setCustomDateId(null); }}>Apply Date</button>
          <button type="button" className="btn-secondary" onClick={() => setCustomDateId(null)}>Cancel</button>
        </div>
      )}

      {/* Edit Topic Inline Modal */}
      {editingTopic && (
        <div style={{ marginTop: "10px", padding: "12px", borderRadius: "8px", background: "#1e293b", border: "1px solid #475569", fontSize: "12px" }}>
          <strong>Edit Topic ({editingTopic.topicId})</strong>
          <input className="text-input" style={{ width: "100%", marginTop: "6px" }} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          <textarea className="text-input" rows={3} style={{ width: "100%", marginTop: "6px" }} value={editImagePrompt} onChange={(e) => setEditImagePrompt(e.target.value)} />
          <div style={{ display: "flex", gap: "8px", marginTop: "6px" }}>
            <button type="button" className="primary-button" onClick={async () => { await act({ action: "update_topic", id: editingTopic.id, patch: { topic: editTitle, imagePrompt: editImagePrompt } }); setEditingTopic(null); }}>Save Changes</button>
            <button type="button" className="btn-secondary" onClick={() => setEditingTopic(null)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Prompt Preview Box */}
      {previewPromptTopic && (
        <div style={{ marginTop: "10px", padding: "12px", borderRadius: "8px", background: "#0f172a", border: "1px solid #475569", fontSize: "11px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
            <strong>Prompts: {previewPromptTopic.topic} ({previewPromptTopic.topicId})</strong>
            <button type="button" className="btn-secondary" onClick={() => setPreviewPromptTopic(null)}>Close</button>
          </div>
          <div><strong>Image Prompt:</strong> {previewPromptTopic.imagePrompt || "—"}</div>
          <div style={{ marginTop: "4px" }}><strong>Master Script:</strong> {previewPromptTopic.masterScript || "—"}</div>
          <div style={{ marginTop: "4px" }}><strong>Scene 1:</strong> {previewPromptTopic.scene1Prompt || "—"}</div>
          <div style={{ marginTop: "4px" }}><strong>Scene 2:</strong> {previewPromptTopic.scene2Prompt || "—"}</div>
          <div style={{ marginTop: "4px" }}><strong>Scene 3:</strong> {previewPromptTopic.scene3Prompt || "—"}</div>
          <div style={{ marginTop: "4px" }}><strong>Scene 4:</strong> {previewPromptTopic.scene4Prompt || "—"}</div>
        </div>
      )}
    </div>
  );
}
