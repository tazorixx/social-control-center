"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { HermesStatus } from "@/lib/hermes";
import type { SocialPlatform, PostStatus } from "@/lib/services/post";
import { PLATFORM_RULES } from "@/lib/validation/platform-rules";

type Message = { role: "user" | "assistant"; content: string; time: string };
type Section = "Overview" | "AI Assistant" | "Content Studio" | "Publishing Calendar" | "Social Accounts" | "Media Library" | "Settings";
type CalendarView = "MONTH" | "WEEK" | "DAY";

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
  status: PostStatus;
  scheduled_at: string | null;
  published_at: string | null;
  created_at: string;
  tags: string;
  rejection_reason?: string | null;
  variants?: { id: string; platform: SocialPlatform; customized_content: string; media_ids: string }[];
}

interface MediaItem {
  id: string;
  file_name: string;
  file_path: string;
  mime_type: string;
  file_size_bytes: number;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  tags: string;
  usage_count: number;
  created_at: string;
  url: string;
}

interface AuditEntry {
  id: string;
  action: string;
  actor_id: string;
  details: string;
  created_at: string;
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

function formatBytes(bytes: number) {
  if (!bytes || bytes === 0) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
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

  // Post Editor State (Content Studio)
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editingStatus, setEditingStatus] = useState<PostStatus>("DRAFT");
  const [editingRejectionReason, setEditingRejectionReason] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatform[]>(["x", "linkedin"]);
  const [activePlatformTab, setActivePlatformTab] = useState<"master" | SocialPlatform>("master");
  const [platformVariants, setPlatformVariants] = useState<Record<string, string>>({});
  const [attachedMediaIds, setAttachedMediaIds] = useState<string[]>([]);
  const [newSchedule, setNewSchedule] = useState("");
  const [savingPost, setSavingPost] = useState(false);
  const [postNotice, setPostNotice] = useState("");

  // Media Library State
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(true);
  const [mediaFilter, setMediaFilter] = useState<"ALL" | "image" | "video">("ALL");
  const [mediaSearch, setMediaSearch] = useState("");
  const [mediaNotice, setMediaNotice] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Modals
  const [showMediaPicker, setShowMediaPicker] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectReasonInput, setRejectReasonInput] = useState("");
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [auditHistory, setAuditHistory] = useState<AuditEntry[]>([]);
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<PostItem | null>(null);
  const [rescheduleDateInput, setRescheduleDateInput] = useState("");
  const [rescheduleNotice, setRescheduleNotice] = useState("");

  // Calendar State
  const [calendarView, setCalendarView] = useState<CalendarView>("MONTH");
  const [calendarPlatformFilter, setCalendarPlatformFilter] = useState<string>("ALL");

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

  // Refresh Media Library Assets
  const refreshMedia = useCallback(async () => {
    setMediaLoading(true);
    try {
      let url = "/api/media";
      const params = new URLSearchParams();
      if (mediaFilter !== "ALL") params.set("type", mediaFilter);
      if (mediaSearch.trim()) params.set("search", mediaSearch.trim());
      const qs = params.toString();
      if (qs) url += "?" + qs;

      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setMediaItems(data.media || []);
      }
    } catch {
      // Ignore
    } finally {
      setMediaLoading(false);
    }
  }, [mediaFilter, mediaSearch]);

  useEffect(() => {
    void refreshHealth();
    void refreshHermes();
    void refreshPosts();
    void refreshMedia();
  }, [refreshHealth, refreshHermes, refreshPosts, refreshMedia]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, sending]);

  // Reset Content Studio Editor to Clean Draft
  function resetEditor() {
    setEditingPostId(null);
    setEditingStatus("DRAFT");
    setEditingRejectionReason(null);
    setNewTitle("");
    setNewContent("");
    setSelectedPlatforms(["x", "linkedin"]);
    setActivePlatformTab("master");
    setPlatformVariants({});
    setAttachedMediaIds([]);
    setNewSchedule("");
    setPostNotice("");
  }

  // Load an existing post into Content Studio for editing
  function loadPostIntoEditor(post: PostItem) {
    setEditingPostId(post.id);
    setEditingStatus(post.status);
    setEditingRejectionReason(post.rejection_reason || null);
    setNewTitle(post.title);
    setNewContent(post.master_content);
    setNewSchedule(post.scheduled_at ? post.scheduled_at.substring(0, 16) : "");
    setPostNotice("");

    const platforms: SocialPlatform[] = [];
    const variantsMap: Record<string, string> = {};
    const mediaSet = new Set<string>();

    if (post.variants && post.variants.length > 0) {
      for (const v of post.variants) {
        platforms.push(v.platform);
        if (v.customized_content && v.customized_content !== post.master_content) {
          variantsMap[v.platform] = v.customized_content;
        }
        try {
          const ids: string[] = JSON.parse(v.media_ids);
          ids.forEach((id) => mediaSet.add(id));
        } catch {
          // ignore
        }
      }
    } else {
      platforms.push("x", "linkedin");
    }

    setSelectedPlatforms(platforms.length > 0 ? platforms : ["x", "linkedin"]);
    setPlatformVariants(variantsMap);
    setAttachedMediaIds(Array.from(mediaSet));
    setActivePlatformTab("master");
    setActive("Content Studio");
  }

  // Handle Post Creation or Update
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
    if (isScheduled && newSchedule && new Date(newSchedule).getTime() <= Date.now()) {
      setPostNotice("Scheduled date and time must be in the future.");
      return;
    }
    if (savingPost) return;

    setSavingPost(true);
    setPostNotice("");

    const payloadVariants = selectedPlatforms.map((p) => ({
      platform: p,
      customizedContent: platformVariants[p] || newContent.trim(),
      mediaIds: attachedMediaIds,
    }));

    try {
      if (editingPostId) {
        // Update existing post
        const res = await fetch(`/api/posts/${editingPostId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: newTitle.trim(),
            masterContent: newContent.trim(),
            scheduledAt: isScheduled && newSchedule ? newSchedule : null,
            status: isScheduled ? "SCHEDULED" : editingStatus === "REJECTED" ? "DRAFT" : editingStatus,
            platformVariants: payloadVariants,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to update post.");

        setPostNotice(`✓ Post "${newTitle}" updated successfully!`);
        setEditingStatus(data.post.status);
      } else {
        // Create new post
        const res = await fetch("/api/posts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: newTitle.trim(),
            masterContent: newContent.trim(),
            platforms: selectedPlatforms,
            scheduledAt: isScheduled && newSchedule ? newSchedule : null,
            platformVariants: payloadVariants,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to create post.");

        setPostNotice(`✓ Post "${newTitle}" saved successfully as ${data.post.status}!`);
        setEditingPostId(data.post.id);
        setEditingStatus(data.post.status);
      }
      void refreshPosts();
      void refreshHealth();
    } catch (err) {
      setPostNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to save post.");
    } finally {
      setSavingPost(false);
    }
  }

  // Handle Approval Actions
  async function handleApprovalAction(action: "submit" | "approve" | "reject" | "resubmit", reason?: string) {
    if (!editingPostId) return;
    setSavingPost(true);
    setPostNotice("");
    try {
      const res = await fetch(`/api/posts/${editingPostId}/approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${action} post.`);

      setEditingStatus(data.post.status);
      setEditingRejectionReason(data.post.rejection_reason || null);
      setPostNotice(`✓ Post status updated to ${data.post.status}!`);
      setShowRejectModal(false);
      setRejectReasonInput("");
      void refreshPosts();
      void refreshHealth();
    } catch (err) {
      setPostNotice(err instanceof Error ? `Error: ${err.message}` : `Failed to ${action} post.`);
    } finally {
      setSavingPost(false);
    }
  }

  // Duplicate Post
  async function handleDuplicatePost(id: string) {
    try {
      const res = await fetch(`/api/posts/${id}/duplicate`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to duplicate post.");

      loadPostIntoEditor(data.post);
      setPostNotice(`✓ Created duplicate draft copy: "${data.post.title}"`);
      void refreshPosts();
      void refreshHealth();
    } catch (err) {
      setPostNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to duplicate post.");
    }
  }

  // Delete Post
  async function handleDeletePost(id: string) {
    if (!confirm("Are you sure you want to delete this post?")) return;
    try {
      const res = await fetch(`/api/posts/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete post.");
      }
      resetEditor();
      setPostNotice("✓ Post deleted.");
      void refreshPosts();
      void refreshHealth();
    } catch (err) {
      setPostNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to delete post.");
    }
  }

  // View Approval History
  async function handleViewHistory(id: string) {
    try {
      const res = await fetch(`/api/posts/${id}/approval`);
      const data = await res.json();
      if (res.ok) {
        setAuditHistory(data.history || []);
        setShowHistoryModal(true);
      }
    } catch {
      // ignore
    }
  }

  // File Upload Handling
  async function handleFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploadingMedia(true);
    setMediaNotice("");

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const formData = new FormData();
      formData.append("file", file);
      formData.append("tags", JSON.stringify([file.type.startsWith("image/") ? "image" : "video"]));

      try {
        const res = await fetch("/api/media", {
          method: "POST",
          body: formData,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to upload media.");
        setMediaNotice(`✓ File "${file.name}" uploaded successfully!`);
      } catch (err) {
        setMediaNotice(err instanceof Error ? `Error: ${err.message}` : "Upload failed.");
        break;
      }
    }

    setUploadingMedia(false);
    void refreshMedia();
    void refreshHealth();
  }

  // Delete Media
  async function handleDeleteMedia(id: string, usageCount: number) {
    if (usageCount > 0) {
      alert(`Cannot delete media: It is currently attached to ${usageCount} post(s).`);
      return;
    }
    if (!confirm("Are you sure you want to delete this media asset?")) return;

    try {
      const res = await fetch(`/api/media/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to delete media.");
      setMediaNotice("✓ Media asset deleted successfully.");
      void refreshMedia();
      void refreshHealth();
    } catch (err) {
      setMediaNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to delete media.");
    }
  }

  // Handle Rescheduling from Calendar
  async function handleConfirmReschedule() {
    if (!rescheduleTarget || !rescheduleDateInput) {
      setRescheduleNotice("Please provide a new scheduled date and time.");
      return;
    }
    if (new Date(rescheduleDateInput).getTime() <= Date.now()) {
      setRescheduleNotice("Rescheduled date and time must be in the future.");
      return;
    }

    try {
      const res = await fetch(`/api/posts/${rescheduleTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduledAt: rescheduleDateInput,
          status: "SCHEDULED",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reschedule post.");

      setShowRescheduleModal(false);
      setRescheduleTarget(null);
      setRescheduleDateInput("");
      setRescheduleNotice("");
      void refreshPosts();
      void refreshHealth();
    } catch (err) {
      setRescheduleNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to reschedule.");
    }
  }

  // Handle Cancel Schedule
  async function handleCancelSchedule(id: string) {
    if (!confirm("Cancel scheduling for this post? This will revert it to draft and cancel pending jobs.")) return;
    try {
      const res = await fetch(`/api/posts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduledAt: null,
          status: "DRAFT",
        }),
      });
      if (res.ok) {
        setShowRescheduleModal(false);
        setRescheduleTarget(null);
        void refreshPosts();
        void refreshHealth();
      }
    } catch {
      // ignore
    }
  }

  // Handle Platform Toggle
  function togglePlatform(platform: SocialPlatform) {
    if (selectedPlatforms.includes(platform)) {
      if (selectedPlatforms.length > 1) {
        setSelectedPlatforms(selectedPlatforms.filter((p) => p !== platform));
        if (activePlatformTab === platform) setActivePlatformTab("master");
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

  // Active limit calculation for currently focused tab or master
  const activeLimit = activePlatformTab === "master"
    ? Math.min(...selectedPlatforms.map((p) => availablePlatforms.find((ap) => ap.id === p)?.limit ?? 280))
    : PLATFORM_RULES[activePlatformTab]?.maxCharacterCount ?? 280;

  const currentTabContent = activePlatformTab === "master"
    ? newContent
    : platformVariants[activePlatformTab] ?? newContent;

  // Real-time platform validation checks
  const attachedMediaObjects = mediaItems.filter((m) => attachedMediaIds.includes(m.id));
  const attachedMediaTypes: ("image" | "video")[] = attachedMediaObjects.map((m) =>
    m.mime_type.startsWith("video/") ? "video" : "image"
  );

  const platformValidationIssues: { platform: SocialPlatform; label: string; valid: boolean; errors: string[] }[] = selectedPlatforms.map((platform) => {
    const pRules = PLATFORM_RULES[platform];
    const content = platformVariants[platform] || newContent;
    const errors: string[] = [];

    if (content.length > pRules.maxCharacterCount) {
      errors.push(`Exceeds character limit (${content.length}/${pRules.maxCharacterCount})`);
    }
    if (pRules.mediaRequired && attachedMediaTypes.length === 0) {
      errors.push(`Requires at least one media attachment`);
    }
    if (platform === "youtube") {
      if (!newTitle.trim()) errors.push("YouTube requires a video title");
      const videoCount = attachedMediaTypes.filter((t) => t === "video").length;
      if (videoCount !== 1) errors.push("YouTube requires exactly one attached video");
    }

    return {
      platform,
      label: pRules.displayName,
      valid: errors.length === 0,
      errors,
    };
  });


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
            <button className="icon-button" onClick={() => { void refreshHealth(); void refreshPosts(); void refreshMedia(); }} title="Refresh database state">↻</button>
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
              <button className="primary-button" onClick={() => { resetEditor(); setActive("Content Studio"); }}>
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
                    <th>Actions</th>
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
                          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                            {post.variants && post.variants.length > 0 ? (
                              post.variants.map((v) => (
                                <span key={v.id} className="badge draft">{v.platform.toUpperCase()}</span>
                              ))
                            ) : (
                              <span className="badge draft">ALL</span>
                            )}
                          </div>
                        </td>
                        <td>{dateLabel(post.scheduled_at)}</td>
                        <td>{dateLabel(post.created_at)}</td>
                        <td>
                          <div style={{ display: "flex", gap: "6px" }}>
                            <button
                              className="btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "10px" }}
                              onClick={() => loadPostIntoEditor(post)}
                            >
                              Edit
                            </button>
                            <button
                              className="btn-secondary"
                              style={{ padding: "4px 8px", fontSize: "10px" }}
                              onClick={() => void handleDuplicatePost(post.id)}
                              title="Duplicate post"
                            >
                              ⎘
                            </button>
                          </div>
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
                <p>
                  {editingPostId
                    ? `Editing post "${newTitle || "Untitled"}" (${editingStatus})`
                    : "Compose once, tailor per platform, and schedule across X, LinkedIn, Instagram, Facebook, and YouTube."}
                </p>
              </div>
              <div style={{ display: "flex", gap: "10px" }}>
                {editingPostId && (
                  <>
                    <button className="btn-secondary" onClick={() => void handleViewHistory(editingPostId)}>
                      Audit Trail 📋
                    </button>
                    <button className="btn-secondary" onClick={() => void handleDuplicatePost(editingPostId)}>
                      Duplicate ⎘
                    </button>
                    <button className="primary-button" onClick={resetEditor}>
                      + New Post
                    </button>
                  </>
                )}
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

            {/* Rejection Alert Banner */}
            {editingStatus === "REJECTED" && editingRejectionReason && (
              <div
                style={{
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  borderRadius: "8px",
                  padding: "14px 18px",
                  marginBottom: "20px",
                  color: "#991b1b",
                  fontSize: "12px",
                }}
              >
                <strong>⚠️ Post Rejected by Reviewer:</strong>
                <p style={{ margin: "6px 0 0", fontStyle: "italic" }}>"{editingRejectionReason}"</p>
                <div style={{ marginTop: "10px" }}>
                  <button
                    className="btn-primary"
                    style={{ background: "#dc2626" }}
                    onClick={() => void handleApprovalAction("resubmit")}
                  >
                    Resubmit for Review ↻
                  </button>
                </div>
              </div>
            )}

            {/* Pending Approval Banner */}
            {editingStatus === "PENDING_APPROVAL" && (
              <div
                style={{
                  background: "#fef3c7",
                  border: "1px solid #fde68a",
                  borderRadius: "8px",
                  padding: "14px 18px",
                  marginBottom: "20px",
                  color: "#92400e",
                  fontSize: "12px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "12px",
                }}
              >
                <div>
                  <strong>⏳ Review Required:</strong> This post is submitted for approval.
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    className="btn-primary"
                    style={{ background: "#16a34a" }}
                    onClick={() => void handleApprovalAction("approve")}
                  >
                    Approve Post ✓
                  </button>
                  <button
                    className="btn-secondary"
                    style={{ color: "#dc2626", borderColor: "#fca5a5" }}
                    onClick={() => setShowRejectModal(true)}
                  >
                    Reject Post ✕
                  </button>
                </div>
              </div>
            )}

            <div className="overview-grid" style={{ gridTemplateColumns: "1.25fr 0.75fr" }}>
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

                  {/* Caption Tabs (Master vs Per-Platform Overrides) */}
                  <div className="form-group">
                    <label className="form-label">Caption & Platform Customization</label>
                    <div className="tab-bar">
                      <button
                        type="button"
                        className={`tab-btn ${activePlatformTab === "master" ? "active" : ""}`}
                        onClick={() => setActivePlatformTab("master")}
                      >
                        Master Caption
                      </button>
                      {selectedPlatforms.map((p) => (
                        <button
                          key={p}
                          type="button"
                          className={`tab-btn ${activePlatformTab === p ? "active" : ""}`}
                          onClick={() => setActivePlatformTab(p)}
                        >
                          {p.toUpperCase()} Override
                          {platformVariants[p] ? " •" : ""}
                        </button>
                      ))}
                    </div>

                    {activePlatformTab === "master" ? (
                      <div>
                        <textarea
                          className="form-textarea"
                          rows={6}
                          placeholder="Write your announcement or update here..."
                          value={newContent}
                          onChange={(e) => setNewContent(e.target.value)}
                          required
                        />
                        <div className={`char-counter ${newContent.length > activeLimit ? "danger" : newContent.length > activeLimit * 0.8 ? "warning" : ""}`}>
                          {newContent.length} / {activeLimit} characters (Strict limit for {selectedPlatforms.join(", ").toUpperCase()})
                        </div>
                      </div>
                    ) : (
                      <div>
                        <div style={{ fontSize: "11px", color: "#64748b", marginBottom: "6px" }}>
                          Customized caption for <strong>{activePlatformTab.toUpperCase()}</strong>. Leave blank to inherit master caption.
                        </div>
                        <textarea
                          className="form-textarea"
                          rows={6}
                          placeholder={newContent || `Enter specific caption for ${activePlatformTab.toUpperCase()}...`}
                          value={platformVariants[activePlatformTab] ?? ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPlatformVariants((prev) => ({ ...prev, [activePlatformTab]: val }));
                          }}
                        />
                        <div className={`char-counter ${(platformVariants[activePlatformTab] ?? newContent).length > activeLimit ? "danger" : ""}`}>
                          {(platformVariants[activePlatformTab] ?? newContent).length} / {activeLimit} characters limit
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Attached Media Section */}
                  <div className="form-group">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <label className="form-label">Attached Media Assets ({attachedMediaIds.length})</label>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: "4px 10px", fontSize: "11px" }}
                        onClick={() => setShowMediaPicker(true)}
                      >
                        + Attach Media Assets
                      </button>
                    </div>

                    {attachedMediaObjects.length > 0 ? (
                      <div className="media-chip-list">
                        {attachedMediaObjects.map((m) => (
                          <div key={m.id} className="media-chip">
                            {m.mime_type.startsWith("image/") ? (
                              <img src={`/api/media/serve/${m.file_name}`} alt="" className="media-chip-thumb" />
                            ) : (
                              <div className="media-chip-thumb" style={{ display: "grid", placeItems: "center", fontSize: "14px" }}>🎬</div>
                            )}
                            <span className="media-chip-name" title={m.file_name}>{m.file_name}</span>
                            <button
                              type="button"
                              className="media-chip-remove"
                              onClick={() => setAttachedMediaIds(attachedMediaIds.filter((id) => id !== m.id))}
                              aria-label="Remove asset"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "6px", fontStyle: "italic" }}>
                        No media attached. Click "Attach Media Assets" to select from library.
                      </div>
                    )}
                  </div>

                  {/* Schedule Date & Time */}
                  <div className="form-group">
                    <label className="form-label">Schedule Date & Time (Optional)</label>
                    <input
                      type="datetime-local"
                      className="form-input"
                      value={newSchedule}
                      onChange={(e) => setNewSchedule(e.target.value)}
                    />
                  </div>

                  {/* Action Buttons */}
                  <div className="button-row" style={{ flexWrap: "wrap", gap: "10px" }}>
                    {editingPostId && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ marginRight: "auto", color: "#dc2626" }}
                        onClick={() => void handleDeletePost(editingPostId)}
                      >
                        Delete Post 🗑
                      </button>
                    )}

                    <button
                      type="submit"
                      className="btn-secondary"
                      disabled={savingPost}
                    >
                      {savingPost ? "Saving…" : editingPostId ? "Save Changes" : "Save as Draft"}
                    </button>

                    {editingStatus !== "APPROVED" && (
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ color: "#b45309", borderColor: "#fcd34d" }}
                        disabled={savingPost}
                        onClick={async (e) => {
                          await handleCreatePost(e, false);
                          if (editingPostId) void handleApprovalAction("submit");
                        }}
                      >
                        Submit for Approval ↗
                      </button>
                    )}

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

              {/* Sidebar: Validation and Live Feed Preview */}
              <div>
                {/* Platform Validation Card */}
                <div className="validation-card">
                  <h4 style={{ margin: "0 0 10px", fontSize: "12px", fontWeight: 700 }}>
                    Platform Compliance Validation
                  </h4>
                  <div className="validation-badge-row">
                    {platformValidationIssues.map((item) => (
                      <span
                        key={item.platform}
                        className={`validation-badge ${item.valid ? "pass" : "fail"}`}
                      >
                        {item.valid ? "✓" : "✕"} {item.label}
                      </span>
                    ))}
                  </div>

                  {platformValidationIssues.some((item) => !item.valid) ? (
                    <div>
                      {platformValidationIssues
                        .filter((item) => !item.valid)
                        .map((item) => (
                          <div key={item.platform} style={{ marginTop: "8px" }}>
                            <strong style={{ fontSize: "11px", color: "#b91c1c" }}>{item.label}:</strong>
                            {item.errors.map((err, i) => (
                              <div key={i} className="validation-error-item">
                                <span>•</span> {err}
                              </div>
                            ))}
                          </div>
                        ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: "11px", color: "#047857" }}>
                      ✓ All platform-specific content & media validation checks pass.
                    </div>
                  )}
                </div>

                {/* Live Preview */}
                <div className="surface-card" style={{ marginTop: "16px" }}>
                  <div className="card-heading">
                    <div>
                      <h3>Live Mobile Feed Preview</h3>
                      <p>Renders for {activePlatformTab.toUpperCase()}</p>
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
                      {currentTabContent.trim() || "Your drafted text will preview here in real-time as you type..."}
                    </div>

                    {attachedMediaObjects.length > 0 && (
                      <div style={{ marginTop: "12px", borderRadius: "8px", overflow: "hidden", border: "1px solid #e2e8f0" }}>
                        {attachedMediaObjects[0].mime_type.startsWith("image/") ? (
                          <img
                            src={`/api/media/serve/${attachedMediaObjects[0].file_name}`}
                            alt=""
                            style={{ width: "100%", maxHeight: "180px", objectFit: "cover" }}
                          />
                        ) : (
                          <div style={{ height: "120px", background: "#0f172a", color: "#fff", display: "grid", placeItems: "center", fontSize: "12px" }}>
                            🎬 Video Attachment: {attachedMediaObjects[0].file_name}
                          </div>
                        )}
                      </div>
                    )}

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
              <div style={{ display: "flex", gap: "10px" }}>
                <div className="view-toggle">
                  {(["MONTH", "WEEK", "DAY"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`view-toggle-btn ${calendarView === v ? "active" : ""}`}
                      onClick={() => setCalendarView(v)}
                    >
                      {v.charAt(0) + v.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
                <button className="primary-button" onClick={() => { resetEditor(); setActive("Content Studio"); }}>
                  + Schedule Post
                </button>
              </div>
            </div>

            <div className="calendar-wrap">
              <div className="calendar-top" style={{ flexWrap: "wrap", gap: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                  <h2 style={{ margin: 0, fontSize: "16px" }}>November 2026</h2>
                  <span className="badge active">Timezone: UTC+05:30</span>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {/* Platform Filter */}
                  <select
                    className="form-select"
                    style={{ padding: "4px 8px", fontSize: "11px" }}
                    value={calendarPlatformFilter}
                    onChange={(e) => setCalendarPlatformFilter(e.target.value)}
                  >
                    <option value="ALL">All Platforms</option>
                    {availablePlatforms.map((p) => (
                      <option key={p.id} value={p.id}>{p.label}</option>
                    ))}
                  </select>

                  {/* Status Filter */}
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

              {/* View 1: Month View */}
              {calendarView === "MONTH" && (
                <>
                  <div className="calendar-days-header">
                    <div>SUN</div><div>MON</div><div>TUE</div><div>WED</div><div>THU</div><div>FRI</div><div>SAT</div>
                  </div>
                  <div className="calendar-grid-cells">
                    {Array.from({ length: 35 }).map((_, i) => {
                      const dayNum = i + 1;
                      if (dayNum > 30) {
                        return <div key={i} className="calendar-day-cell" style={{ opacity: 0.3 }} />;
                      }
                      const matchingPosts = posts.filter((p) => {
                        if (calendarPlatformFilter !== "ALL") {
                          const hasPlatform = p.variants?.some((v) => v.platform === calendarPlatformFilter);
                          if (!hasPlatform) return false;
                        }
                        if (!p.scheduled_at) return false;
                        const d = new Date(p.scheduled_at);
                        return d.getDate() === dayNum;
                      });

                      return (
                        <div key={i} className={`calendar-day-cell current-month ${dayNum === 24 ? "today" : ""}`}>
                          <span className="calendar-day-num">{dayNum}</span>
                          {matchingPosts.map((mp) => (
                            <div
                              key={mp.id}
                              className={`calendar-event-pill ${mp.status === "PUBLISHED" ? "published" : ""}`}
                              onClick={() => {
                                setRescheduleTarget(mp);
                                setRescheduleDateInput(mp.scheduled_at ? mp.scheduled_at.substring(0, 16) : "");
                                setShowRescheduleModal(true);
                              }}
                              title="Click to view / reschedule"
                            >
                              {mp.title}
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* View 2: Week View */}
              {calendarView === "WEEK" && (
                <div className="calendar-week-grid">
                  {Array.from({ length: 7 }).map((_, dayIdx) => {
                    const dayNum = 22 + dayIdx; // Week of Nov 22 - Nov 28, 2026
                    const dayNames = ["Sun 22", "Mon 23", "Tue 24 (Today)", "Wed 25", "Thu 26", "Fri 27", "Sat 28"];
                    const matchingPosts = posts.filter((p) => {
                      if (!p.scheduled_at) return false;
                      const d = new Date(p.scheduled_at);
                      return d.getDate() === dayNum;
                    });

                    return (
                      <div key={dayIdx} className="calendar-week-col">
                        <div className="calendar-week-col-header">{dayNames[dayIdx]}</div>
                        {matchingPosts.length === 0 ? (
                          <div style={{ fontSize: "10px", color: "#94a3b8", textAlign: "center", padding: "16px 0" }}>
                            No events
                          </div>
                        ) : (
                          matchingPosts.map((mp) => (
                            <div
                              key={mp.id}
                              className="calendar-event-pill"
                              onClick={() => {
                                setRescheduleTarget(mp);
                                setRescheduleDateInput(mp.scheduled_at ? mp.scheduled_at.substring(0, 16) : "");
                                setShowRescheduleModal(true);
                              }}
                            >
                              <strong>{timeLabel(mp.scheduled_at!)}</strong> · {mp.title}
                            </div>
                          ))
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* View 3: Day View */}
              {calendarView === "DAY" && (
                <div className="calendar-day-timeline">
                  {[9, 11, 13, 15, 17, 19, 21].map((hour) => {
                    const hourLabel = `${hour.toString().padStart(2, "0")}:00`;
                    const matchingPosts = posts.filter((p) => {
                      if (!p.scheduled_at) return false;
                      const d = new Date(p.scheduled_at);
                      return d.getHours() === hour;
                    });

                    return (
                      <div key={hour} className="calendar-day-hour-row">
                        <div className="calendar-hour-label">{hourLabel}</div>
                        <div className="calendar-hour-events">
                          {matchingPosts.length === 0 ? (
                            <div style={{ fontSize: "10px", color: "#cbd5e1" }}>Available slot</div>
                          ) : (
                            matchingPosts.map((mp) => (
                              <div
                                key={mp.id}
                                className="calendar-event-pill"
                                style={{ padding: "8px 12px", fontSize: "11px" }}
                                onClick={() => {
                                  setRescheduleTarget(mp);
                                  setRescheduleDateInput(mp.scheduled_at ? mp.scheduled_at.substring(0, 16) : "");
                                  setShowRescheduleModal(true);
                                }}
                              >
                                <strong>{mp.title}</strong> — Status: {mp.status}
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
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
                <p>Upload, organize, and inspect images and videos with automatic MIME verification and SHA-256 deduplication.</p>
              </div>
              <button
                className="primary-button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingMedia}
              >
                {uploadingMedia ? "Uploading…" : "+ Upload Media Assets ↗"}
              </button>
            </div>

            {mediaNotice && (
              <div
                style={{
                  background: mediaNotice.startsWith("✓") ? "#ecfdf5" : "#fef2f2",
                  border: `1px solid ${mediaNotice.startsWith("✓") ? "#a7f3d0" : "#fecaca"}`,
                  padding: "12px 16px",
                  borderRadius: "8px",
                  marginBottom: "20px",
                  color: mediaNotice.startsWith("✓") ? "#065f46" : "#991b1b",
                  fontSize: "12px",
                  fontWeight: 500,
                }}
              >
                {mediaNotice}
              </div>
            )}

            {/* Hidden File Input */}
            <input
              type="file"
              ref={fileInputRef}
              style={{ display: "none" }}
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"
              onChange={(e) => void handleFileUpload(e.target.files)}
            />

            {/* Drag & Drop Upload Zone */}
            <div
              className="dropzone-area"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer.files) void handleFileUpload(e.dataTransfer.files);
              }}
            >
              <div style={{ fontSize: "36px", marginBottom: "10px" }}>📁</div>
              <h3 style={{ margin: "0 0 6px", fontSize: "14px", fontWeight: 700 }}>
                Drag and drop media files here, or browse
              </h3>
              <p style={{ fontSize: "11px", color: "#64748b", margin: "0 auto 12px", maxWidth: "460px" }}>
                Supports JPG, PNG, WebP, GIF, and MP4 up to 512MB. Validated via magic byte verification.
              </p>
              <button
                type="button"
                className="btn-secondary"
                onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
              >
                Browse Local Files
              </button>
            </div>

            {/* Media Search & Filter Bar */}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "24px", flexWrap: "wrap", gap: "12px" }}>
              <div style={{ display: "flex", gap: "8px" }}>
                {(["ALL", "image", "video"] as const).map((filter) => (
                  <button
                    key={filter}
                    className={`btn-secondary ${mediaFilter === filter ? "active" : ""}`}
                    style={{ padding: "6px 14px", fontSize: "11px" }}
                    onClick={() => setMediaFilter(filter)}
                  >
                    {filter === "ALL" ? "All Files" : filter === "image" ? "Images" : "Videos"}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Search assets by name or tag…"
                  style={{ width: "240px", padding: "6px 12px" }}
                  value={mediaSearch}
                  onChange={(e) => setMediaSearch(e.target.value)}
                />
                <button className="btn-secondary" onClick={() => void refreshMedia()}>Filter ↻</button>
              </div>
            </div>

            {/* Media Grid */}
            <div className="media-grid">
              {mediaLoading ? (
                <div style={{ gridColumn: "1 / -1", textAlign: "center", padding: "40px", color: "#64748b" }}>
                  Loading media assets…
                </div>
              ) : mediaItems.length === 0 ? (
                <div style={{ gridColumn: "1 / -1", textAlign: "center", padding: "40px", color: "#64748b" }}>
                  No media assets uploaded yet. Drag and drop files above to start.
                </div>
              ) : (
                mediaItems.map((item) => (
                  <div key={item.id} className="media-card">
                    <div className="media-thumb-wrap">
                      {item.mime_type.startsWith("image/") ? (
                        <img src={`/api/media/serve/${item.file_name}`} alt="" className="media-thumb" />
                      ) : (
                        <div style={{ fontSize: "36px", color: "#6366f1" }}>🎬</div>
                      )}
                    </div>
                    <div className="media-info">
                      <div className="media-title" title={item.file_name}>{item.file_name}</div>
                      <div className="media-meta-row">
                        <span>{formatBytes(item.file_size_bytes)}</span>
                        <span className="badge draft">{item.mime_type.split("/")[1].toUpperCase()}</span>
                      </div>
                      <div className="media-meta-row" style={{ marginTop: "4px" }}>
                        <span className={`badge ${item.usage_count > 0 ? "scheduled" : "draft"}`}>
                          {item.usage_count} in use
                        </span>
                        <button
                          className="btn-secondary"
                          style={{ padding: "3px 8px", fontSize: "10px", color: "#dc2626" }}
                          onClick={() => void handleDeleteMedia(item.id, item.usage_count)}
                          title="Delete media"
                        >
                          🗑
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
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

      {/* MODAL 1: MEDIA PICKER */}
      {showMediaPicker && (
        <div className="modal-backdrop" onClick={() => setShowMediaPicker(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Select Media Assets</h3>
              <button className="modal-close-btn" onClick={() => setShowMediaPicker(false)}>×</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: "12px", color: "#64748b", margin: "0 0 16px" }}>
                Click to attach or detach assets from this post.
              </p>
              {mediaItems.length === 0 ? (
                <div style={{ textAlign: "center", padding: "32px", color: "#94a3b8", fontSize: "12px" }}>
                  No media in library. Visit Media Library to upload assets.
                </div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: "12px" }}>
                  {mediaItems.map((m) => {
                    const isSelected = attachedMediaIds.includes(m.id);
                    return (
                      <div
                        key={m.id}
                        onClick={() => {
                          if (isSelected) {
                            setAttachedMediaIds(attachedMediaIds.filter((id) => id !== m.id));
                          } else {
                            setAttachedMediaIds([...attachedMediaIds, m.id]);
                          }
                        }}
                        style={{
                          border: isSelected ? "2px solid #5a72dc" : "1px solid #e2e8f0",
                          background: isSelected ? "#eef2ff" : "#fff",
                          borderRadius: "8px",
                          overflow: "hidden",
                          cursor: "pointer",
                          padding: "6px",
                        }}
                      >
                        <div style={{ height: "80px", background: "#f1f5f9", display: "grid", placeItems: "center", overflow: "hidden", borderRadius: "4px" }}>
                          {m.mime_type.startsWith("image/") ? (
                            <img src={`/api/media/serve/${m.file_name}`} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                          ) : (
                            <div style={{ fontSize: "24px" }}>🎬</div>
                          )}
                        </div>
                        <div style={{ fontSize: "10px", fontWeight: 600, marginTop: "6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {isSelected ? "✓ " : ""}{m.file_name}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn-primary" onClick={() => setShowMediaPicker(false)}>
                Done ({attachedMediaIds.length} Attached)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: REJECT REASON */}
      {showRejectModal && (
        <div className="modal-backdrop" onClick={() => setShowRejectModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Reject Post with Feedback</h3>
              <button className="modal-close-btn" onClick={() => setShowRejectModal(false)}>×</button>
            </div>
            <div className="modal-body">
              <label className="form-label" style={{ display: "block", marginBottom: "8px" }}>
                Rejection Reason (Required)
              </label>
              <textarea
                className="form-textarea"
                rows={4}
                placeholder="Explain why this post cannot be approved, what needs to be changed..."
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
              />
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowRejectModal(false)}>
                Cancel
              </button>
              <button
                className="btn-primary"
                style={{ background: "#dc2626" }}
                disabled={!rejectReasonInput.trim() || savingPost}
                onClick={() => void handleApprovalAction("reject", rejectReasonInput.trim())}
              >
                Confirm Rejection ✕
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: AUDIT HISTORY */}
      {showHistoryModal && (
        <div className="modal-backdrop" onClick={() => setShowHistoryModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Approval & Workflow Audit Trail</h3>
              <button className="modal-close-btn" onClick={() => setShowHistoryModal(false)}>×</button>
            </div>
            <div className="modal-body">
              {auditHistory.length === 0 ? (
                <div style={{ textAlign: "center", padding: "24px", color: "#94a3b8", fontSize: "12px" }}>
                  No audit history recorded for this post.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {auditHistory.map((item) => (
                    <div key={item.id} style={{ borderBottom: "1px solid #f1f5f9", paddingBottom: "10px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", marginBottom: "4px" }}>
                        <strong>Action: {item.action}</strong>
                        <span style={{ color: "#94a3b8" }}>{dateLabel(item.created_at)}</span>
                      </div>
                      <div style={{ fontSize: "11px", color: "#64748b" }}>
                        Actor: <strong>{item.actor_id}</strong>
                      </div>
                      {item.details && (
                        <div style={{ fontSize: "11px", color: "#334155", marginTop: "4px", background: "#f8fafc", padding: "6px 8px", borderRadius: "6px" }}>
                          {item.details}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setShowHistoryModal(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: RESCHEDULE / POST DETAILS FROM CALENDAR */}
      {showRescheduleModal && rescheduleTarget && (
        <div className="modal-backdrop" onClick={() => setShowRescheduleModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Post Details & Scheduling</h3>
              <button className="modal-close-btn" onClick={() => setShowRescheduleModal(false)}>×</button>
            </div>
            <div className="modal-body">
              <div style={{ marginBottom: "14px" }}>
                <strong style={{ fontSize: "14px", display: "block" }}>{rescheduleTarget.title}</strong>
                <span className={`badge ${rescheduleTarget.status.toLowerCase()}`} style={{ marginTop: "6px" }}>
                  {rescheduleTarget.status}
                </span>
              </div>

              <div style={{ background: "#f8fafc", padding: "12px", borderRadius: "8px", fontSize: "11px", marginBottom: "16px" }}>
                {rescheduleTarget.master_content}
              </div>

              {rescheduleNotice && (
                <div style={{ background: "#fef2f2", border: "1px solid #fecaca", color: "#991b1b", padding: "8px 12px", borderRadius: "6px", fontSize: "11px", marginBottom: "12px" }}>
                  {rescheduleNotice}
                </div>
              )}

              <div className="form-group">
                <label className="form-label">Change Scheduled Date & Time</label>
                <input
                  type="datetime-local"
                  className="form-input"
                  value={rescheduleDateInput}
                  onChange={(e) => setRescheduleDateInput(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                className="btn-secondary"
                style={{ color: "#dc2626", marginRight: "auto" }}
                onClick={() => void handleCancelSchedule(rescheduleTarget.id)}
              >
                Cancel Schedule
              </button>
              <button
                className="btn-secondary"
                onClick={() => {
                  setShowRescheduleModal(false);
                  loadPostIntoEditor(rescheduleTarget);
                }}
              >
                Open in Studio ↗
              </button>
              <button className="btn-primary" onClick={() => void handleConfirmReschedule()}>
                Update Schedule
              </button>
            </div>
          </div>
        </div>
      )}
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
