"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { HermesStatus } from "@/lib/hermes";
import type { SocialPlatform } from "@/lib/services/post";

type Message = { role: "user" | "assistant"; content: string; time: string };
type Section = "Overview" | "AI Assistant" | "Content Studio" | "Publishing Calendar" | "Social Accounts" | "Media Library" | "Settings";

interface HealthData {
  status: string;
  database: string;
  engine: string;
  metrics: {
    accountsCount: number;
    postsCount: number;
    scheduledCount: number;
    draftsCount: number;
    publishedCount: number;
    mediaCount: number;
    jobsCount: number;
    pendingJobsCount: number;
  };
  uptimeSeconds: number;
  timestamp: string;
  version: string;
}

interface PostItem {
  id: string;
  title: string;
  master_content: string;
  status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "SCHEDULED" | "PUBLISHED" | "FAILED";
  scheduled_at: string | null;
  published_at: string | null;
  created_at: string;
  tags: string;
  variants?: { id: string; platform: SocialPlatform; customized_content: string }[];
}

const nav: { section: Section; icon: string; group: string }[] = [
  { section: "Overview", icon: "⌂", group: "Workspace" },
  { section: "AI Assistant", icon: "✳", group: "Workspace" },
  { section: "Content Studio", icon: "▤", group: "Publishing" },
  { section: "Publishing Calendar", icon: "▦", group: "Publishing" },
  { section: "Social Accounts", icon: "◎", group: "Publishing" },
  { section: "Media Library", icon: "▧", group: "Assets" },
  { section: "Settings", icon: "⚙", group: "System" },
];

const availablePlatforms: { id: SocialPlatform; label: string; limit: number; iconClass: string }[] = [
  { id: "x", label: "X (Twitter)", limit: 280, iconClass: "icon-x" },
  { id: "linkedin", label: "LinkedIn", limit: 3000, iconClass: "icon-linkedin" },
  { id: "instagram", label: "Instagram", limit: 2200, iconClass: "icon-instagram" },
  { id: "facebook", label: "Facebook", limit: 63206, iconClass: "icon-facebook" },
  { id: "youtube", label: "YouTube", limit: 5000, iconClass: "icon-youtube" },
];

const starterPrompts = [
  "Give me a safe overview of your available tools and skills. Do not modify files or publish anything.",
  "Help me plan a 7-day social media campaign for our upcoming feature launch.",
  "Suggest 5 short-form video ideas for a tech product, with hooks and captions.",
];

function timeLabel(value: string) {
  try { return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  catch { return ""; }
}

function dateLabel(value: string | null) {
  if (!value) return "—";
  try { return new Date(value).toLocaleDateString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
  catch { return value; }
}

export default function Home() {
  const [active, setActive] = useState<Section>("Overview");
  const [mobileNav, setMobileNav] = useState(false);

  // System & Health State
  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  // Hermes Gateway State
  const [status, setStatus] = useState<HermesStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  // Posts State
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [postsLoading, setPostsLoading] = useState(true);
  const [postFilter, setPostFilter] = useState<string>("ALL");

  // Post Creator State (Content Studio)
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(["x", "linkedin"]);
  const [newSchedule, setNewSchedule] = useState("");
  const [savingPost, setSavingPost] = useState(false);
  const [postNotice, setPostNotice] = useState("");

  // AI Chat State
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  // Refresh Health & Database Metrics
  const refreshHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setHealth(data);
      }
    } catch {
      // Degraded health fallback
    } finally {
      setHealthLoading(false);
    }
  }, []);

  // Refresh Hermes Agent Status
  const refreshHermes = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch("/api/hermes/status", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch {
      // Hermes offline fallback
    } finally {
      setStatusLoading(false);
    }
  }, []);

  // Refresh Posts List
  const refreshPosts = useCallback(async () => {
    setPostsLoading(true);
    try {
      const res = await fetch(`/api/posts${postFilter !== "ALL" ? `?status=${postFilter}` : ""}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setPosts(data.posts || []);
      }
    } catch {
      // Ignore
    } finally {
      setPostsLoading(false);
    }
  }, [postFilter]);

  useEffect(() => {
    void refreshHealth();
    void refreshHermes();
    void refreshPosts();
  }, [refreshHealth, refreshHermes, refreshPosts]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  // Handle Post Creation
  async function handleCreatePost(event: FormEvent, isScheduled: boolean = false) {
    event.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) {
      setPostNotice("Please provide both a post title and caption content.");
      return;
    }
    if (isScheduled && !newSchedule) {
      setPostNotice("Please select a date and time to schedule this post.");
      return;
    }
    if (savingPost) return;

    setSavingPost(true);
    setPostNotice("");
    try {
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          masterContent: newContent.trim(),
          platforms: selectedPlatforms,
          scheduledAt: isScheduled && newSchedule ? newSchedule : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create post.");

      setPostNotice(`✓ Post "${newTitle}" saved successfully as ${data.post.status}!`);
      setNewTitle("");
      setNewContent("");
      setNewSchedule("");
      void refreshPosts();
      void refreshHealth();
    } catch (err) {
      setPostNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to save post.");
    } finally {
      setSavingPost(false);
    }
  }

  // Handle Platform Toggle
  function togglePlatform(platform: SocialPlatform) {
    if (selectedPlatforms.includes(platform)) {
      if (selectedPlatforms.length > 1) {
        setSelectedPlatforms(selectedPlatforms.filter((p) => p !== platform));
      }
    } else {
      setSelectedPlatforms([...selectedPlatforms, platform]);
    }
  }

  // Send AI Message
  async function sendMessage(event?: FormEvent, preset?: string) {
    event?.preventDefault();
    const text = (preset ?? input).trim();
    if (!text || sending) return;

    const nextMessages: Message[] = [...messages, { role: "user", content: text, time: new Date().toISOString() }];
    setMessages(nextMessages);
    setInput("");
    setSending(true);
    setChatError("");

    try {
      const response = await fetch("/api/hermes/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages.map(({ role, content }) => ({ role, content })) }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || `Chat failed (${response.status}).`);
      setMessages((current) => [...current, { role: "assistant", content: payload.content, time: new Date().toISOString() }]);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Hermes Gateway is currently offline. Start with 'hermes gateway ensure' or use local tools.");
    } finally {
      setSending(false);
    }
  }

  const hermesConnected = Boolean(status?.connected);
  const dbConnected = health?.database === "connected";
  const metrics = health?.metrics;

  // Smallest character limit among selected platforms
  const activeLimit = Math.min(
    ...selectedPlatforms.map((p) => availablePlatforms.find((ap) => ap.id === p)?.limit ?? 280)
  );

  return (
    <main className="app-shell">
      {/* Sidebar Navigation */}
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-mark">H</div>
          <div>
            <div className="brand-name">hermes<span>social</span></div>
            <div className="brand-caption">CONTROL CENTER</div>
          </div>
          <button className="mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu">×</button>
        </div>

        <div className="workspace-switch">
          <div className="workspace-avatar">R</div>
          <div className="workspace-copy">
            <strong>Production Workspace</strong>
            <span>Local SQLite · WAL Mode</span>
          </div>
          <span className="chevron">⌄</span>
        </div>

        {(["Workspace", "Publishing", "Assets", "System"] as const).map((group) => (
          <div className="nav-group" key={group}>
            <div className="nav-label">{group}</div>
            {nav.filter((item) => item.group === group).map((item) => (
              <button
                key={item.section}
                className={`nav-item ${active === item.section ? "active" : ""}`}
                onClick={() => { setActive(item.section); setMobileNav(false); }}
              >
                <span className="nav-icon">{item.icon}</span>
                <span>{item.section}</span>
                {item.section === "AI Assistant" && <span className="nav-live-dot" />}
              </button>
            ))}
          </div>
        ))}

        <div className="sidebar-bottom">
          <div className="connection-mini">
            <span className={`status-dot ${dbConnected ? "online" : "offline"}`} />
            <div>
              <strong>{dbConnected ? "Database Online" : "Database Offline"}</strong>
              <span>SQLite · Node 24 Native</span>
            </div>
          </div>
          <div className="sidebar-foot">STAGE 3 · COMMERCIAL SAAS BUILD</div>
        </div>
      </aside>

      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}

      {/* Main Content Area */}
      <section className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu">☰</button>
            <div className="breadcrumb">Workspace <span>/</span> <strong>{active}</strong></div>
          </div>
          <div className="topbar-right">
            <div className="local-pill">
              <span className="lock-icon">⌑</span> 127.0.0.1:3000
            </div>
            <button className="icon-button" onClick={() => { void refreshHealth(); void refreshPosts(); }} title="Refresh database state">↻</button>
            <div className="profile-avatar">A</div>
          </div>
        </header>

        {/* SECTION: OVERVIEW */}
        {active === "Overview" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">STAGE 3 SOCIAL CONTROL CENTER</div>
                <h1>Workspace Overview<span>.</span></h1>
                <p>Unified publishing operations across X, LinkedIn, Instagram, Facebook, and YouTube.</p>
              </div>
              <button className="primary-button" onClick={() => setActive("Content Studio")}>
                + Create New Post <span>↗</span>
              </button>
            </div>

            {/* Hermes Status Banner */}
            <div className={`connection-banner ${hermesConnected ? "connected" : "disconnected"}`}>
              <div className="connection-icon">{hermesConnected ? "✓" : "!"}</div>
              <div className="connection-text">
                <strong>{hermesConnected ? "Hermes AI Gateway is reachable" : "Hermes Gateway Offline (Autonomous Local Mode)"}</strong>
                <span>
                  {hermesConnected
                    ? `AI Assistant is online with model: ${status?.defaultModel || "Hermes Agent"}.`
                    : "The Social Control Center database and publishing engine operate 100% locally. Start Hermes with 'hermes gateway ensure' for AI chat."}
                </span>
              </div>
              <button onClick={() => void refreshHermes()}>
                {statusLoading ? "Checking…" : "Check Gateway ↻"}
              </button>
            </div>

            {/* Live Telemetry Metric Cards */}
            <div className="section-title-row">
              <div>
                <h2>System Telemetry</h2>
                <p>Real-time database records and publishing queue status.</p>
              </div>
              <span className="live-label"><i /> PERSISTED METRICS</span>
            </div>

            <div className="stat-grid">
              <StatCard
                label="Database Status"
                value={dbConnected ? "Connected" : "Offline"}
                detail="SQLite (WAL Mode) · Embedded"
                icon="🗄"
                tone="green"
                loading={healthLoading}
              />
              <StatCard
                label="Connected Accounts"
                value={metrics ? `${metrics.accountsCount}` : "0"}
                detail="Social Platform Profiles"
                icon="◎"
                tone="blue"
                loading={healthLoading}
              />
              <StatCard
                label="Scheduled Posts"
                value={metrics ? `${metrics.scheduledCount}` : "0"}
                detail={`${metrics?.draftsCount ?? 0} drafts in progress`}
                icon="▦"
                tone="violet"
                loading={healthLoading}
              />
              <StatCard
                label="Media Library Assets"
                value={metrics ? `${metrics.mediaCount}` : "0"}
                detail="Local Asset Store"
                icon="▧"
                tone="orange"
                loading={healthLoading}
              />
            </div>

            {/* Recent Publishing Activity */}
            <div className="section-title-row" style={{ marginTop: "32px" }}>
              <div>
                <h2>Recent Publishing Activity</h2>
                <p>Live post records stored in the SQLite database.</p>
              </div>
              <button className="btn-secondary" onClick={() => void refreshPosts()}>Refresh Activity ↻</button>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Platforms</th>
                    <th>Scheduled For</th>
                    <th>Created</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {postsLoading ? (
                    <tr><td colSpan={6} style={{ textAlign: "center", padding: "24px" }}>Loading records from SQLite…</td></tr>
                  ) : posts.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", padding: "32px", color: "#64748b" }}>
                        No posts created yet. Open <strong>Content Studio</strong> to author your first post.
                      </td>
                    </tr>
                  ) : (
                    posts.map((post) => (
                      <tr key={post.id}>
                        <td><strong>{post.title}</strong></td>
                        <td>
                          <span className={`badge ${post.status.toLowerCase()}`}>
                            {post.status}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "6px" }}>
                            {post.variants?.map((v) => (
                              <span key={v.id} className="badge draft">{v.platform.toUpperCase()}</span>
                            )) || <span className="badge draft">ALL</span>}
                          </div>
                        </td>
                        <td>{dateLabel(post.scheduled_at)}</td>
                        <td>{dateLabel(post.created_at)}</td>
                        <td>
                          <button
                            className="btn-secondary"
                            style={{ padding: "4px 8px", fontSize: "10px" }}
                            onClick={() => setActive("Content Studio")}
                          >
                            Edit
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

        {/* SECTION: CONTENT STUDIO */}
        {active === "Content Studio" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">CONTENT COMPOSER</div>
                <h1>Content Studio<span>.</span></h1>
                <p>Compose once, tailor per platform, and schedule across X, LinkedIn, Instagram, Facebook, and YouTube.</p>
              </div>
            </div>

            {postNotice && (
              <div
                style={{
                  background: postNotice.startsWith("✓") ? "#ecfdf5" : "#fef2f2",
                  border: `1px solid ${postNotice.startsWith("✓") ? "#a7f3d0" : "#fecaca"}`,
                  padding: "12px 16px",
                  borderRadius: "8px",
                  marginBottom: "20px",
                  color: postNotice.startsWith("✓") ? "#065f46" : "#991b1b",
                  fontSize: "12px",
                  fontWeight: 500,
                }}
              >
                {postNotice}
              </div>
            )}

            <div className="overview-grid" style={{ gridTemplateColumns: "1.2fr 0.8fr" }}>
              {/* Post Composer Form */}
              <div className="form-card">
                <form onSubmit={(e) => void handleCreatePost(e, false)} noValidate>
                  <div className="form-group">
                    <label className="form-label">Post Title (Internal Reference)</label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Q4 Feature Launch Announcement"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label className="form-label">Target Social Platforms</label>
                    <div className="platform-selector">
                      {availablePlatforms.map((p) => (
                        <div
                          key={p.id}
                          className={`platform-pill ${selectedPlatforms.includes(p.id) ? "selected" : ""}`}
                          onClick={() => togglePlatform(p.id)}
                        >
                          <span>{selectedPlatforms.includes(p.id) ? "✓" : "+"}</span>
                          {p.label}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Master Post Caption</label>
                    <textarea
                      className="form-textarea"
                      rows={5}
                      placeholder="Write your announcement or update here..."
                      value={newContent}
                      onChange={(e) => setNewContent(e.target.value)}
                      required
                    />
                    <div className={`char-counter ${newContent.length > activeLimit ? "danger" : newContent.length > activeLimit * 0.8 ? "warning" : ""}`}>
                      {newContent.length} / {activeLimit} characters (Strict limit for {selectedPlatforms.join(", ").toUpperCase()})
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Schedule Date & Time (Optional)</label>
                    <input
                      type="datetime-local"
                      className="form-input"
                      value={newSchedule}
                      onChange={(e) => setNewSchedule(e.target.value)}
                    />
                  </div>

                  <div className="button-row">
                    <button
                      type="submit"
                      className="btn-secondary"
                      disabled={savingPost}
                    >
                      {savingPost ? "Saving…" : "Save as Draft"}
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={savingPost}
                      onClick={(e) => void handleCreatePost(e, true)}
                    >
                      Schedule for Publishing ↗
                    </button>
                  </div>
                </form>
              </div>

              {/* Real-Time Live Feed Preview */}
              <div className="surface-card">
                <div className="card-heading">
                  <div>
                    <h3>Live Mobile Feed Preview</h3>
                    <p>How your post renders on target platforms.</p>
                  </div>
                  <span className="card-icon">◎</span>
                </div>

                <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "16px", marginTop: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
                    <div style={{ width: "36px", height: "36px", borderRadius: "50%", background: "#4f46e5", color: "#fff", display: "grid", placeItems: "center", fontWeight: "700" }}>
                      H
                    </div>
                    <div>
                      <strong style={{ fontSize: "12px", display: "block" }}>Social Control Center</strong>
                      <span style={{ fontSize: "10px", color: "#64748b" }}>@socialcontrol · Just now</span>
                    </div>
                  </div>
                  <div style={{ fontSize: "12px", lineHeight: "1.6", color: "#1e293b", whiteSpace: "pre-wrap" }}>
                    {newContent.trim() || "Your drafted text will preview here in real-time as you type..."}
                  </div>
                  <div style={{ display: "flex", gap: "16px", marginTop: "14px", paddingTop: "10px", borderTop: "1px solid #e2e8f0", fontSize: "11px", color: "#94a3b8" }}>
                    <span>💬 Reply</span>
                    <span>🔁 Repost</span>
                    <span>❤️ Like</span>
                    <span>📊 Analytics</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION: PUBLISHING CALENDAR */}
        {active === "Publishing Calendar" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">PUBLISHING TIMELINE</div>
                <h1>Publishing Calendar<span>.</span></h1>
                <p>Schedule visibility and temporal planning across all connected channels.</p>
              </div>
              <button className="primary-button" onClick={() => setActive("Content Studio")}>
                + Schedule Post
              </button>
            </div>

            <div className="calendar-wrap">
              <div className="calendar-top">
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <h2 style={{ margin: 0, fontSize: "16px" }}>November 2026</h2>
                  <span className="badge active">Timezone: UTC+05:30</span>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  {(["ALL", "SCHEDULED", "DRAFT", "PUBLISHED"] as const).map((filter) => (
                    <button
                      key={filter}
                      className={`btn-secondary ${postFilter === filter ? "active" : ""}`}
                      style={{ padding: "6px 12px", fontSize: "10px" }}
                      onClick={() => setPostFilter(filter)}
                    >
                      {filter}
                    </button>
                  ))}
                </div>
              </div>

              {/* Days Header */}
              <div className="calendar-days-header">
                <div>SUN</div><div>MON</div><div>TUE</div><div>WED</div><div>THU</div><div>FRI</div><div>SAT</div>
              </div>

              {/* Calendar Cells Sample View */}
              <div className="calendar-grid-cells">
                {Array.from({ length: 28 }).map((_, i) => {
                  const dayNum = i + 1;
                  const matchingPosts = posts.filter((p) => {
                    if (!p.scheduled_at) return false;
                    const d = new Date(p.scheduled_at);
                    return d.getDate() === dayNum;
                  });

                  return (
                    <div key={i} className={`calendar-day-cell current-month ${dayNum === 24 ? "today" : ""}`}>
                      <span className="calendar-day-num">{dayNum}</span>
                      {matchingPosts.map((mp) => (
                        <div key={mp.id} className={`calendar-event-pill ${mp.status === "PUBLISHED" ? "published" : ""}`}>
                          {mp.title}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* SECTION: SOCIAL ACCOUNTS */}
        {active === "Social Accounts" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">ACCOUNT CONNECTIONS</div>
                <h1>Social Accounts<span>.</span></h1>
                <p>Manage official OAuth 2.0 connections across all target networks.</p>
              </div>
            </div>

            <div className="cards-grid">
              {availablePlatforms.map((p) => (
                <div key={p.id} className="account-card-full">
                  <div>
                    <div className="account-card-header">
                      <div className="account-platform-title">
                        <div className={`account-platform-icon ${p.iconClass}`}>{p.id.toUpperCase().charAt(0)}</div>
                        <div>
                          <strong>{p.label}</strong>
                          <span style={{ display: "block", fontSize: "10px", color: "#94a3b8" }}>Official API</span>
                        </div>
                      </div>
                      <span className="badge disconnected">Disconnected</span>
                    </div>

                    <div className="account-meta-list">
                      <div className="account-meta-item"><span>Max Character Limit</span><strong>{p.limit.toLocaleString()}</strong></div>
                      <div className="account-meta-item"><span>OAuth Flow</span><strong>OAuth 2.0 PKCE</strong></div>
                      <div className="account-meta-item"><span>Token Storage</span><strong>AES-256-GCM</strong></div>
                      <div className="account-meta-item"><span>Adapter Status</span><strong>Ready</strong></div>
                    </div>
                  </div>

                  <button className="btn-primary" style={{ width: "100%", marginTop: "12px" }}>
                    Connect {p.label} Account ↗
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SECTION: MEDIA LIBRARY */}
        {active === "Media Library" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">ASSET REPOSITORY</div>
                <h1>Media Library<span>.</span></h1>
                <p>Upload, organize, and inspect images and videos for multi-platform broadcasting.</p>
              </div>
            </div>

            <div className="form-card" style={{ textAlign: "center", padding: "48px 24px", border: "2px dashed #cbd5e1" }}>
              <div style={{ fontSize: "36px", marginBottom: "12px" }}>📁</div>
              <h3 style={{ margin: "0 0 8px" }}>Drag and drop media files here</h3>
              <p style={{ fontSize: "12px", color: "#64748b", margin: "0 auto 18px", maxWidth: "420px" }}>
                Supports JPG, PNG, WebP, GIF, and MP4 up to 512MB. Extracted metadata and SHA-256 digests are stored in SQLite.
              </p>
              <button className="btn-primary">Browse Local Files ↗</button>
            </div>
          </div>
        )}

        {/* SECTION: AI ASSISTANT */}
        {active === "AI Assistant" && (
          <div className="content-wrap chat-wrap">
            <div className="page-heading chat-heading">
              <div>
                <div className="eyebrow">YOUR AGENT WORKSPACE</div>
                <h1>AI Assistant</h1>
                <p>Draft copy, repurpose content, and plan campaigns using your local agent model.</p>
              </div>
              <div className="model-chip">
                <span className="spark">✳</span>
                <span>
                  <strong>Hermes Agent</strong>
                  <small>{hermesConnected ? "Connected · Server-side proxy" : "Gateway offline (127.0.0.1:8642)"}</small>
                </span>
              </div>
            </div>

            <div className="chat-panel">
              <div className="chat-panel-head">
                <div className="chat-agent-avatar">✳</div>
                <div>
                  <strong>Hermes Assistant</strong>
                  <span>
                    <i className={`status-dot ${hermesConnected ? "online" : "offline"}`} />
                    {hermesConnected ? "Ready for instructions" : "Connection unavailable"}
                  </span>
                </div>
                <div className="chat-model-label">Model: {status?.defaultModel || "hermes-agent"}</div>
              </div>

              <div className="chat-body">
                {messages.length === 0 ? (
                  <div className="chat-empty">
                    <div className="empty-orbit"><span>✳</span></div>
                    <h2>What should we work on?</h2>
                    <p>Start with a research, planning, or social content drafting task.</p>
                    <div className="prompt-grid">
                      {starterPrompts.map((prompt, index) => (
                        <button
                          key={index}
                          onClick={() => void sendMessage(undefined, prompt)}
                          disabled={!hermesConnected || sending}
                        >
                          <span>{["◷", "▤", "✧"][index]}</span>
                          {prompt}
                          <b>↗</b>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="message-list">
                    {messages.map((message, index) => (
                      <div key={index} className={`message-row ${message.role}`}>
                        <div className={`message-avatar ${message.role}`}>{message.role === "user" ? "R" : "✳"}</div>
                        <div className="message-content">
                          <div className="message-meta">
                            <strong>{message.role === "user" ? "You" : "Hermes"}</strong>
                            <span>{timeLabel(message.time)}</span>
                          </div>
                          <div className="message-bubble">{message.content}</div>
                        </div>
                      </div>
                    ))}
                    {sending && (
                      <div className="message-row assistant">
                        <div className="message-avatar assistant">✳</div>
                        <div className="message-content">
                          <div className="message-meta"><strong>Hermes</strong><span>Working</span></div>
                          <div className="thinking"><span /><span /><span /> Connecting to model…</div>
                        </div>
                      </div>
                    )}
                    <div ref={bottomRef} />
                  </div>
                )}
                {chatError && (
                  <div className="chat-error">
                    <strong>Request status</strong>
                    <span>{chatError}</span>
                  </div>
                )}
              </div>

              <form className="chat-composer" onSubmit={(event) => void sendMessage(event)}>
                <textarea
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }}
                  placeholder="Ask Hermes to research, plan or draft social copy…"
                  rows={2}
                  disabled={!hermesConnected || sending}
                />
                <div className="composer-foot">
                  <span>Enter to send · Shift + Enter for a new line</span>
                  <button type="submit" disabled={!hermesConnected || sending || !input.trim()}>
                    {sending ? "Working…" : "Send instruction ↗"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* SECTION: SETTINGS */}
        {active === "Settings" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">SYSTEM & SECURITY</div>
                <h1>System Settings<span>.</span></h1>
                <p>Local database storage, encryption keys, and environment diagnostics.</p>
              </div>
            </div>

            <div className="surface-card">
              <div className="card-heading">
                <div>
                  <h3>Local Environment Diagnostics</h3>
                  <p>Runtime engine configuration.</p>
                </div>
                <span className="card-icon">⚙</span>
              </div>

              <div className="capability-list">
                <div className="capability-row">
                  <span>Database Engine</span>
                  <strong className="feature-on">SQLite 3 (WAL Mode) · Node 24 Native</strong>
                </div>
                <div className="capability-row">
                  <span>Database Storage File</span>
                  <strong>data/social_control.db</strong>
                </div>
                <div className="capability-row">
                  <span>Token Encryption</span>
                  <strong className="feature-on">AES-256-GCM Hardware Accelerated</strong>
                </div>
                <div className="capability-row">
                  <span>App Router Runtime</span>
                  <strong className="feature-on">Next.js 16.4.6 · React 19.2.0</strong>
                </div>
                <div className="capability-row">
                  <span>Local Server Binding</span>
                  <strong className="feature-on">127.0.0.1:3000 (Private Loopback)</strong>
                </div>
              </div>
            </div>
          </div>
        )}

        <footer className="app-footer">
          <span>HERMES SOCIAL CONTROL CENTER <b>·</b> PRODUCTION LOCAL BUILD</span>
          <span>Commercial SaaS Architecture · Real SQLite Persistence</span>
        </footer>
      </section>
    </main>
  );
}

function StatCard({
  label,
  value,
  detail,
  icon,
  tone,
  loading,
}: {
  label: string;
  value: string;
  detail: string;
  icon: string;
  tone: string;
  loading: boolean;
}) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span>{label}</span>
        <span className={`stat-icon ${tone}`}>{icon}</span>
      </div>
      <div className="stat-value">{loading ? <span className="skeleton" /> : value}</div>
      <div className="stat-detail">{detail}</div>
    </div>
  );
}
