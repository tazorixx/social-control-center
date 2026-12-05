"use client";

import AlertsPanel from "@/components/AlertsPanel";
import PublishingRulesCard from "@/components/PublishingRulesCard";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { HermesStatus } from "@/lib/hermes";
import type { SocialPlatform, PostStatus } from "@/lib/services/post";
import { PLATFORM_RULES } from "@/lib/validation/platform-rules";
import { GrowthIntelligenceView } from "@/components/GrowthIntelligenceView";
import { VideoStudioView } from "@/components/VideoStudioView";
import { AnalyticsView } from "@/components/AnalyticsView";
import { InstagramBrowserCard } from "@/components/InstagramBrowserCard";
import { GeminiBrowserCard } from "@/components/GeminiBrowserCard";
import { ChatGPTBrowserCard } from "@/components/ChatGPTBrowserCard";
import { DailyContentManager } from "@/components/DailyContentManager";
import { CreationStudio } from "@/components/CreationStudio";
import { MediaLibraryView } from "@/components/MediaLibraryView";
import { NavIcon, PlatformLogo, RefreshIcon } from "@/components/Icons";

type Message = { role: "user" | "assistant"; content: string; time: string };
type Section =
  | "Overview"
  | "Create Content"
  | "Calendar & Publishing"
  | "Media Library"
  | "Research"
  | "Ideas & Opportunities"
  | "Analytics"
  | "Video Studio"
  | "Social Accounts"
  | "Settings"
  | "AI Assistant"
  | "Daily Content"
  | "Content Studio"
  | "Publishing Calendar"
  | "Publishing Queue"
  | "AI Growth Intelligence";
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

interface WorkerStatusData {
  ok: boolean;
  publishingMode?: "mock" | "live";
  overallStatus: "HEALTHY" | "STALE" | "STOPPED";
  activeWorkersCount: number;
  staleWorkersCount: number;
  workers: Array<{
    worker_id: string;
    hostname: string;
    pid: number;
    status: string;
    active_jobs_count: number;
    last_heartbeat_at: string;
  }>;
}

interface SocialAccountItem {
  id: string;
  platform: SocialPlatform;
  externalAccountId: string | null;
  accountName: string;
  accountHandle: string;
  accountType: string | null;
  avatarUrl: string | null;
  scopes: string[];
  status: "ACTIVE" | "EXPIRED" | "DISCONNECTED" | "ERROR";
  tokenHealth: "HEALTHY" | "EXPIRING_SOON" | "EXPIRED" | "DISCONNECTED" | "ERROR";
  tokenExpiresAt: string | null;
  lastVerifiedAt: string | null;
  lastError: string | null;
  metadata: Record<string, unknown>;
}

interface PublishingJobItem {
  id: string;
  post_id: string;
  post_variant_id: string;
  platform: SocialPlatform;
  account_id: string | null;
  status: string;
  idempotency_key: string;
  run_at: string;
  attempts_count: number;
  max_attempts: number;
  lease_owner: string | null;
  lease_token: number;
  next_retry_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  external_post_id: string | null;
  created_at: string;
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

const nav: { section: Section; icon: string; group: "WORKSPACE" | "INTELLIGENCE" | "MANAGEMENT" }[] = [
  { section: "Overview", icon: "⌂", group: "WORKSPACE" },
  { section: "Create Content", icon: "✦", group: "WORKSPACE" },
  { section: "Calendar & Publishing", icon: "▦", group: "WORKSPACE" },
  { section: "Media Library", icon: "▧", group: "WORKSPACE" },
  { section: "Research", icon: "◈", group: "INTELLIGENCE" },
  { section: "Ideas & Opportunities", icon: "✳", group: "INTELLIGENCE" },
  { section: "Analytics", icon: "▥", group: "INTELLIGENCE" },
  { section: "Video Studio", icon: "▶", group: "MANAGEMENT" },
  { section: "Social Accounts", icon: "◎", group: "MANAGEMENT" },
  { section: "Settings", icon: "⚙", group: "MANAGEMENT" },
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
  const [calendarCursor, setCalendarCursor] = useState<Date>(() => new Date(2026, 10, 1));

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

  // Publishing Queue & Worker State
  const [jobs, setJobs] = useState<PublishingJobItem[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobStatusFilter, setJobStatusFilter] = useState<string>("ALL");
  const [jobPlatformFilter, setJobPlatformFilter] = useState<string>("ALL");
  const [jobStats, setJobStats] = useState<Record<string, number>>({});
  const [queueNotice, setQueueNotice] = useState<string>("");
  const [emergencyStopActive, setEmergencyStopActive] = useState(false);
  const [workerHealth, setWorkerHealth] = useState<WorkerStatusData | null>(null);

  // Connected Social Accounts State
  const [accounts, setAccounts] = useState<SocialAccountItem[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [publishingMode, setPublishingMode] = useState<"mock" | "live">("mock");
  const [oauthConfigured, setOauthConfigured] = useState<{
    instagram: boolean;
    facebook: boolean;
    youtube: boolean;
    linkedin: boolean;
  }>({
    instagram: false,
    facebook: false,
    youtube: false,
    linkedin: false,
  });
  const [missingEnvVars, setMissingEnvVars] = useState<Record<string, string[]>>({});
  const [accountNotice, setAccountNotice] = useState<string>("");
  const [accountActionId, setAccountActionId] = useState<string | null>(null);

  // Selected Job for Attempts Modal
  const [selectedJobForAttempts, setSelectedJobForAttempts] = useState<PublishingJobItem | null>(null);
  const [jobAttempts, setJobAttempts] = useState<any[]>([]);
  const [attemptsLoading, setAttemptsLoading] = useState(false);

  // Selected Job for Reconcile Modal
  const [selectedJobForReconcile, setSelectedJobForReconcile] = useState<PublishingJobItem | null>(null);
  const [reconcileAction, setReconcileAction] = useState<"CONFIRM_SUCCEEDED" | "FORCE_RETRY">("CONFIRM_SUCCEEDED");
  const [reconcileExtId, setReconcileExtId] = useState("");

  // AI Chat State
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  // Refresh Worker Status
  const refreshWorkerStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/worker/status", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setWorkerHealth(data);
        if (data.publishingMode) setPublishingMode(data.publishingMode);
      }
    } catch {
      // Degraded worker status
    }
  }, []);

  // Refresh Connected Accounts
  const refreshAccounts = useCallback(async () => {
    setAccountsLoading(true);
    try {
      const res = await fetch("/api/accounts", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setAccounts(data.accounts || []);
        if (data.publishingMode) setPublishingMode(data.publishingMode);
        if (data.oauthConfigured) setOauthConfigured(data.oauthConfigured);
        if (data.missingEnvVars) setMissingEnvVars(data.missingEnvVars);
      }
    } catch {
      // Ignore
    } finally {
      setAccountsLoading(false);
    }
  }, []);

  // Refresh Jobs List
  const refreshJobs = useCallback(async () => {
    setJobsLoading(true);
    try {
      let url = "/api/jobs";
      const params = new URLSearchParams();
      if (jobStatusFilter !== "ALL") params.set("status", jobStatusFilter);
      if (jobPlatformFilter !== "ALL") params.set("platform", jobPlatformFilter);
      const qs = params.toString();
      if (qs) url += "?" + qs;

      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setJobs(data.jobs || []);
        if (data.stats) setJobStats(data.stats);
      }
    } catch {
      // Ignore
    } finally {
      setJobsLoading(false);
    }
  }, [jobStatusFilter, jobPlatformFilter]);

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
    void refreshJobs();
    void refreshWorkerStatus();
    void refreshAccounts();

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const section = params.get("section");
      const oauthConnected = params.get("oauth_connected");
      const accountHandle = params.get("account_handle");
      const oauthError = params.get("oauth_error");

      if (section === "accounts") {
        setActive("Social Accounts");
      }
      if (oauthConnected) {
        setAccountNotice(`✓ Connected ${oauthConnected.toUpperCase()} (${accountHandle || "account"}) successfully!`);
      } else if (oauthError) {
        setAccountNotice(`Error: ${oauthError}`);
      }
      if (section || oauthConnected || oauthError) {
        window.history.replaceState({}, "", window.location.pathname);
      }
    }

    const interval = setInterval(() => {
      void refreshWorkerStatus();
    }, 5000);
    return () => clearInterval(interval);
  }, [refreshHealth, refreshHermes, refreshPosts, refreshMedia, refreshJobs, refreshWorkerStatus, refreshAccounts]);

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

    const payloadVariants = selectedPlatforms.map((p) => {
      const activeAcc = accounts.find((a) => a.platform === p && a.status === "ACTIVE");
      return {
        platform: p,
        accountId: activeAcc?.id ?? null,
        customizedContent: platformVariants[p] || newContent.trim(),
        mediaIds: attachedMediaIds,
      };
    });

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

  // Handle Retry Job
  async function handleRetryJob(id: string) {
    try {
      const res = await fetch(`/api/jobs/${id}/retry`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to retry job");
      setQueueNotice(`✓ Job "${id.slice(0, 8)}" re-enqueued for publishing.`);
      void refreshJobs();
      void refreshHealth();
    } catch (err) {
      setQueueNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to retry job.");
    }
  }

  // Handle Cancel Job
  async function handleCancelJob(id: string) {
    if (!confirm("Are you sure you want to cancel this scheduled publishing job?")) return;
    try {
      const res = await fetch(`/api/jobs/${id}/cancel`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel job");
      setQueueNotice(`✓ Job "${id.slice(0, 8)}" cancelled.`);
      void refreshJobs();
      void refreshHealth();
    } catch (err) {
      setQueueNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to cancel job.");
    }
  }

  // Handle Verify / Refresh Account Token Health
  async function handleVerifyAccount(id: string) {
    setAccountActionId(id);
    setAccountNotice("");
    try {
      const res = await fetch(`/api/accounts/${id}/verify`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Account verification failed");
      setAccountNotice(
        data.refreshed
          ? "✓ Token refreshed and account verified successfully."
          : "✓ Account connection verified as ACTIVE."
      );
      void refreshAccounts();
    } catch (err) {
      setAccountNotice(err instanceof Error ? `Error: ${err.message}` : "Verification failed.");
      void refreshAccounts();
    } finally {
      setAccountActionId(null);
    }
  }

  // Handle Disconnect Account
  async function handleDisconnectAccount(id: string, handle: string) {
    if (!confirm(`Disconnect ${handle}? This will wipe its encrypted tokens from local storage.`)) return;
    setAccountActionId(id);
    setAccountNotice("");
    try {
      const res = await fetch(`/api/accounts/${id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to disconnect account");
      setAccountNotice(`✓ Disconnected ${handle} and wiped stored credentials.`);
      void refreshAccounts();
      void refreshHealth();
    } catch (err) {
      setAccountNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to disconnect.");
    } finally {
      setAccountActionId(null);
    }
  }

  // Handle View Attempts
  async function handleViewAttempts(job: PublishingJobItem) {
    setSelectedJobForAttempts(job);
    setAttemptsLoading(true);
    try {
      const res = await fetch(`/api/jobs/${job.id}/attempts`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setJobAttempts(data.attempts || []);
      }
    } catch {
      setJobAttempts([]);
    } finally {
      setAttemptsLoading(false);
    }
  }

  // Handle Confirm Reconcile
  async function handleConfirmReconcile() {
    if (!selectedJobForReconcile) return;
    try {
      const res = await fetch(`/api/jobs/${selectedJobForReconcile.id}/reconcile`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: reconcileAction,
          externalPostId: reconcileExtId.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reconcile job");
      setSelectedJobForReconcile(null);
      setReconcileExtId("");
      setQueueNotice(`✓ Job "${selectedJobForReconcile.id.slice(0, 8)}" reconciled successfully.`);
      void refreshJobs();
      void refreshHealth();
    } catch (err) {
      setQueueNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to reconcile job.");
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

        {(["WORKSPACE", "INTELLIGENCE", "MANAGEMENT"] as const).map((group) => (
          <div className="nav-group" key={group}>
            <div className="nav-label">{group}</div>
            {nav.filter((item) => item.group === group).map((item) => (
              <button
                key={item.section}
                type="button"
                aria-current={active === item.section ? "page" : undefined}
                className={`nav-item ${active === item.section ? "active" : ""}`}
                onClick={() => { setActive(item.section); setMobileNav(false); }}
              >
                <span className="nav-icon"><NavIcon name={item.section} size={16} /></span>
                <span>{item.section}</span>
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
          <div className="connection-mini" style={{ marginTop: "8px" }}>
            <span className={`status-dot ${workerHealth?.overallStatus === "HEALTHY" ? "online" : workerHealth?.overallStatus === "STALE" ? "stale" : "offline"}`} />
            <div>
              <strong>{workerHealth?.overallStatus === "HEALTHY" ? `Worker Running (${workerHealth.activeWorkersCount})` : workerHealth?.overallStatus === "STALE" ? "Worker Stale" : "Worker Stopped"}</strong>
              <span>Publishing Engine</span>
            </div>
          </div>
          <div className="sidebar-foot">HERMES CONTROL CENTER · PRODUCTION</div>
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
            <div className={`worker-pill ${workerHealth?.overallStatus || "STOPPED"}`} title="Background Publishing Worker Status">
              <span className="worker-dot" />
              <span>
                {workerHealth?.overallStatus === "HEALTHY"
                  ? `Worker Active (PID: ${workerHealth.workers[0]?.pid || "OK"})`
                  : workerHealth?.overallStatus === "STALE"
                  ? "Worker Stale"
                  : "Worker Offline"}
              </span>
            </div>
            <div className="local-pill">
              <span>127.0.0.1:3000</span>
            </div>
            <button className="icon-button" onClick={() => { void refreshHealth(); void refreshPosts(); void refreshMedia(); void refreshJobs(); void refreshWorkerStatus(); }} title="Refresh database state" aria-label="Refresh database state">
              <RefreshIcon size={14} />
            </button>
            <div className="profile-avatar">A</div>
          </div>
        </header>

        {/* SECTION: OVERVIEW */}
        {active === "Overview" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">SOCIAL CONTROL CENTER</div>
                <h1>Workspace Overview<span>.</span></h1>
                <p>Unified publishing operations across Instagram, Facebook, YouTube, and LinkedIn.</p>
              </div>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button className="btn-secondary" onClick={() => setActive("Analytics")}>
                  View Analytics
                </button>
                <button className="primary-button" onClick={() => setActive("Create Content")}>
                  + Create Content <span>↗</span>
                </button>
              </div>
            </div>

            {/* Operational Status Bar */}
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

            <AlertsPanel />

            {workerHealth?.overallStatus === "STALE" && (
              <div className="mock-provider-banner" style={{ borderLeftColor: "#d97706", background: "#fffbeb", borderColor: "#fde68a", color: "#92400e", marginBottom: "18px" }}>
                <span className="mock-badge" style={{ background: "#d97706" }}>WORKER STALE</span>
                <span>
                  Background publishing worker heartbeat is stale. Verify or restart <code>npm run worker</code> if scheduled jobs are pending.
                </span>
                <button className="btn-secondary" style={{ marginLeft: "auto", padding: "5px 10px", fontSize: "11px" }} onClick={() => setActive("Publishing Queue")}>
                  Inspect Queue →
                </button>
              </div>
            )}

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
                label="Posts Created Today"
                value={`${posts.filter((p) => p.created_at?.slice(0, 10) === new Date().toISOString().slice(0, 10)).length}`}
                detail={`${posts.length} total posts in workspace`}
                icon="✦"
                tone="green"
                loading={healthLoading}
              />
              <StatCard
                label="Pending Approvals"
                value={`${posts.filter((p) => p.status === "PENDING_APPROVAL").length}`}
                detail="Require review before publishing"
                icon="◷"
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
                label="Storage Usage"
                value={formatBytes(mediaItems.reduce((acc, m) => acc + (m.file_size_bytes || 0), 0))}
                detail={`${metrics?.mediaCount ?? mediaItems.length} active assets`}
                icon="▧"
                tone="orange"
                loading={healthLoading}
              />
            </div>

            {/* Recent Publishing Activity */}
            <div className="recent-posts-card" style={{ marginTop: "8px" }}>
              <div className="card-head">
                <div>
                  <h3>Recent Publishing Activity</h3>
                  <span>Showing {Math.min(posts.length, 10)} of {posts.length} persisted posts in SQLite</span>
                </div>
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <button className="btn-secondary" style={{ padding: "6px 12px", fontSize: "11px" }} onClick={() => void refreshPosts()}>
                    Refresh ↻
                  </button>
                </div>
              </div>

              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Status</th>
                      <th>Platforms</th>
                      <th>Scheduled For</th>
                      <th>Created</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {postsLoading ? (
                      <tr><td colSpan={6} className="loading-state">Loading records from SQLite…</td></tr>
                    ) : posts.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="empty-state">
                          No posts created yet. Open <strong>Content Studio</strong> to author your first post.
                        </td>
                      </tr>
                    ) : (
                      posts.slice(0, 10).map((post) => (
                        <tr key={post.id}>
                          <td>
                            <strong style={{ color: "var(--ink)" }}>{post.title}</strong>
                          </td>
                          <td>
                            <span className={`badge ${post.status.toLowerCase()}`}>
                              {post.status}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                              {post.variants && post.variants.length > 0 ? (
                                post.variants.map((v) => (
                                  <span key={v.id} className="platform-tag">{v.platform.toUpperCase()}</span>
                                ))
                              ) : (
                                <span className="platform-tag">ALL</span>
                              )}
                            </div>
                          </td>
                          <td style={{ whiteSpace: "nowrap" }}>{dateLabel(post.scheduled_at)}</td>
                          <td style={{ whiteSpace: "nowrap" }}>{dateLabel(post.created_at)}</td>
                          <td style={{ textAlign: "right" }}>
                            <div style={{ display: "inline-flex", gap: "6px" }}>
                              <button
                                className="action-btn-small btn-history"
                                onClick={() => loadPostIntoEditor(post)}
                              >
                                Edit
                              </button>
                              <button
                                className="action-btn-small btn-history"
                                onClick={() => void handleDuplicatePost(post.id)}
                                title="Duplicate post"
                              >
                                Duplicate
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
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={async () => {
                    try {
                      setPostNotice("Generating 1080×1350 graphic & platform metadata…");
                      const res = await fetch("/api/studio/generate", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          topic: newTitle.trim() || "Three essentials of a good business website",
                          createDraft: true,
                          platforms: selectedPlatforms.length > 0 ? selectedPlatforms : ["instagram"],
                        }),
                      });
                      const d = await res.json();
                      if (!res.ok || !d.ok) throw new Error(d.error || "Graphic generation failed");
                      if (d.post) loadPostIntoEditor(d.post);
                      await refreshMedia();
                      setPostNotice(`✓ Generated ${d.width}×${d.height} graphic & platform metadata (Saved to Media Library).`);
                    } catch (err: any) {
                      setPostNotice(`Error: ${err?.message || "Generation failed"}`);
                    }
                  }}
                >
                  ✦ Generate Graphic &amp; Metadata
                </button>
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
                              <img src={m.url || `/api/media/serve/${m.file_name}`} alt="" className="media-chip-thumb" />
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
                            src={attachedMediaObjects[0].url || `/api/media/serve/${attachedMediaObjects[0].file_name}`}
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

        {/* SECTION: CREATE CONTENT (UNIFIED CREATION STUDIO) */}
        {active === "Create Content" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">UNIFIED CREATION STUDIO · 3-STEP WORKFLOW</div>
                <h1>Create Content<span>.</span></h1>
                <p>Choose Research-based, Direct Prompt, or Visual Creation — with dynamic company brand logo support.</p>
              </div>
              <button type="button" className="btn-secondary" onClick={() => { resetEditor(); setActive("Content Studio"); }}>
                Classic Post Editor
              </button>
            </div>
            <CreationStudio
              businessProfileId=""
              onRefreshFeed={() => {
                void refreshPosts();
                void refreshMedia();
                void refreshHealth();
              }}
            />
          </div>
        )}

        {/* SECTION: DAILY CONTENT MANAGER */}
        {active === "Daily Content" && (
          <DailyContentManager
            onRefreshDashboard={() => {
              void refreshPosts();
              void refreshMedia();
              void refreshJobs();
            }}
          />
        )}

        {/* SECTION: PUBLISHING CALENDAR */}
        {(active === "Publishing Calendar" || active === "Calendar & Publishing") && (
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
                <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                  <div style={{ display: "inline-flex", gap: "4px" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                      onClick={() => setCalendarCursor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
                      aria-label="Previous month"
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "5px 10px", fontSize: "11px" }}
                      onClick={() => { setCalendarCursor(new Date()); setCalendarView("DAY"); }}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "5px 10px", fontSize: "11px" }}
                      onClick={() => { setCalendarCursor(new Date(Date.now() + 86400_000)); setCalendarView("DAY"); }}
                    >
                      Tomorrow
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: "5px 10px", fontSize: "12px" }}
                      onClick={() => setCalendarCursor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
                      aria-label="Next month"
                    >
                      →
                    </button>
                  </div>
                  <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>
                    {calendarCursor.toLocaleString("en-US", { month: "long", year: "numeric" })}
                  </h2>
                  <span className="badge active">Timezone: UTC+05:30</span>
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  {/* Platform Filter */}
                  <select
                    className="filter-select"
                    style={{ minWidth: "140px", padding: "6px 10px", fontSize: "12px" }}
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
                      type="button"
                      className={`filter-pill ${postFilter === filter ? "active" : ""}`}
                      onClick={() => setPostFilter(filter)}
                    >
                      {filter}
                    </button>
                  ))}
                </div>
              </div>

              {/* View 1: Month View */}
              {calendarView === "MONTH" && (() => {
                const year = calendarCursor.getFullYear();
                const month = calendarCursor.getMonth();
                const daysInMonth = new Date(year, month + 1, 0).getDate();
                const firstWeekday = new Date(year, month, 1).getDay();
                const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

                return (
                  <>
                    <div className="calendar-days-header">
                      <div>SUN</div><div>MON</div><div>TUE</div><div>WED</div><div>THU</div><div>FRI</div><div>SAT</div>
                    </div>
                    <div className="calendar-grid-cells">
                      {Array.from({ length: totalCells }).map((_, i) => {
                        const dayNum = i - firstWeekday + 1;
                        if (dayNum < 1 || dayNum > daysInMonth) {
                          return <div key={i} className="calendar-day-cell" style={{ opacity: 0.35 }} />;
                        }
                        const matchingPosts = posts.filter((p) => {
                          if (postFilter !== "ALL" && p.status !== postFilter) return false;
                          if (calendarPlatformFilter !== "ALL") {
                            const hasPlatform = p.variants?.some((v) => v.platform === calendarPlatformFilter);
                            if (!hasPlatform) return false;
                          }
                          if (!p.scheduled_at) return false;
                          const d = new Date(p.scheduled_at);
                          return d.getFullYear() === year && d.getMonth() === month && d.getDate() === dayNum;
                        });

                        const isToday = year === 2026 && month === 10 && dayNum === 25;

                        return (
                          <div key={i} className={`calendar-day-cell current-month ${isToday ? "today" : ""}`}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <span className="calendar-day-num">{dayNum}</span>
                              {matchingPosts.length > 0 && (
                                <span style={{ fontSize: "9px", fontWeight: 700, color: "var(--accent)" }}>
                                  {matchingPosts.length}
                                </span>
                              )}
                            </div>
                            {matchingPosts.map((mp) => (
                              <div
                                key={mp.id}
                                className={`calendar-event-pill ${mp.status === "PUBLISHED" ? "published" : ""}`}
                                onClick={() => {
                                  setRescheduleTarget(mp);
                                  setRescheduleDateInput(mp.scheduled_at ? mp.scheduled_at.substring(0, 16) : "");
                                  setShowRescheduleModal(true);
                                }}
                                title={`${mp.title} (${mp.status}) — Click to reschedule`}
                              >
                                {mp.title}
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  </>
                );
              })()}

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

        {/* SECTION: PUBLISHING QUEUE */}
        {(active === "Publishing Queue" || active === "Calendar & Publishing") && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">STAGE 3 BACKGROUND PUBLISHING ENGINE</div>
                <h1>Publishing Queue<span>.</span></h1>
                <p>Monitor real-time worker leases, scheduled release jobs, retry attempts, and provider deliveries.</p>
              </div>
              <div style={{ display: "flex", gap: "10px" }}>
                <button
                  type="button"
                  className={emergencyStopActive ? "primary-button" : "btn-secondary"}
                  onClick={async () => {
                    const next = !emergencyStopActive;
                    const res = await fetch("/api/publishing/emergency-stop", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ active: next, reason: next ? "User emergency stop" : "" }),
                    });
                    if (res.ok) {
                      setEmergencyStopActive(next);
                      setQueueNotice(next ? "⛔ Emergency Stop Publishing ACTIVE — unclaimed local jobs paused." : "✓ Publishing resumed.");
                    }
                  }}
                >
                  {emergencyStopActive ? "Resume Publishing" : "⛔ Stop Publishing"}
                </button>
                <button className="btn-secondary" onClick={() => { void refreshJobs(); void refreshWorkerStatus(); }}>
                  ↻ Refresh Queue
                </button>
              </div>
            </div>

            {/* Notification Banner */}
            {queueNotice && (
              <div className="post-notice" style={{ marginBottom: "16px" }}>
                {queueNotice}
              </div>
            )}

            {/* Publishing Mode Banner */}
            {publishingMode === "live" ? (
              <div className="mock-provider-banner live-banner">
                <span className="mock-badge" style={{ background: "#059669", color: "#fff" }}>LIVE MODE ACTIVE</span>
                <span>
                  Publishing Engine is running in <strong>LIVE MODE</strong>. Jobs dispatch exclusively through registered real social platform adapters. Mock fallback is disabled.
                </span>
              </div>
            ) : (
              <div className="mock-provider-banner">
                <span className="mock-badge">MOCK MODE ACTIVE</span>
                <span>
                  Running in isolated development mode. Scheduled jobs execute through deterministic <strong>MockPublishingProvider</strong> without calling external social APIs.
                </span>
              </div>
            )}

            {/* Queue Telemetry Cards */}
            <div className="overview-stats-grid five-col" style={{ marginBottom: "20px" }}>
              <div className="stat-card">
                <div className="stat-label">QUEUED JOBS</div>
                <div className="stat-value">{jobStats.QUEUED || 0}</div>
                <div className="stat-caption">Awaiting execution time</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">IN-FLIGHT LEASES</div>
                <div className="stat-value" style={{ color: "#38bdf8" }}>{jobStats.PROCESSING || 0}</div>
                <div className="stat-caption">Actively processing</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">SUCCEEDED</div>
                <div className="stat-value" style={{ color: "#34d399" }}>{jobStats.SUCCEEDED || 0}</div>
                <div className="stat-caption">Published successfully</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">RETRY WAIT</div>
                <div className="stat-value" style={{ color: "#fbbf24" }}>{jobStats.RETRY_WAIT || 0}</div>
                <div className="stat-caption">Backoff delay active</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">ATTENTION / FAILED</div>
                <div className="stat-value" style={{ color: "#f87171" }}>
                  {(jobStats.NEEDS_ATTENTION || 0) + (jobStats.PERMANENTLY_FAILED || 0) + (jobStats.OUTCOME_UNKNOWN || 0)}
                </div>
                <div className="stat-caption">Errors & ambiguous outcomes</div>
              </div>
            </div>

            {/* Filter Bar */}
            <div className="post-filter-row" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "12px" }}>
              <div className="status-filter-pills" style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {["ALL", "QUEUED", "PROCESSING", "SUCCEEDED", "RETRY_WAIT", "NEEDS_ATTENTION", "PERMANENTLY_FAILED", "CANCELLED", "OUTCOME_UNKNOWN"].map((s) => (
                  <button
                    key={s}
                    className={`filter-pill ${jobStatusFilter === s ? "active" : ""}`}
                    onClick={() => setJobStatusFilter(s)}
                  >
                    {s.replace("_", " ")}
                  </button>
                ))}
              </div>
              <select
                className="filter-select"
                aria-label="Filter jobs by platform"
                value={jobPlatformFilter}
                onChange={(e) => setJobPlatformFilter(e.target.value)}
              >
                <option value="ALL">All Platforms</option>
                <option value="x">X (Twitter)</option>
                <option value="linkedin">LinkedIn</option>
                <option value="instagram">Instagram</option>
                <option value="facebook">Facebook</option>
                <option value="youtube">YouTube</option>
              </select>
            </div>

            {/* Jobs Table */}
            <div className="recent-posts-card">
              <div className="card-head">
                <div>
                  <h3>Job Queue Registry</h3>
                  <span>{jobs.length} jobs matching current filter</span>
                </div>
              </div>

              {jobsLoading ? (
                <div className="loading-state">Loading publishing jobs...</div>
              ) : jobs.length === 0 ? (
                <div className="empty-state">
                  <p>No publishing jobs found for the selected filter.</p>
                </div>
              ) : (
                <div className="table-responsive">
                  <table className="posts-table">
                    <thead>
                      <tr>
                        <th>Status</th>
                        <th>Platform</th>
                        <th>Scheduled Run At</th>
                        <th>Attempts</th>
                        <th>Lease Owner</th>
                        <th>External ID / Error</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {jobs.map((job) => {
                        const isRetryable = job.status === "NEEDS_ATTENTION" || job.status === "PERMANENTLY_FAILED" || job.status === "RETRY_WAIT";
                        const isCancellable = job.status === "QUEUED" || job.status === "RETRY_WAIT";
                        const isReconcilable = job.status === "OUTCOME_UNKNOWN";

                        return (
                          <tr key={job.id}>
                            <td>
                              <span className={`status-pill pill-${job.status.toLowerCase().replace("_", "-")}`}>
                                {job.status}
                              </span>
                            </td>
                            <td>
                              <span className="platform-tag" style={{ textTransform: "uppercase" }}>{job.platform}</span>
                            </td>
                            <td>
                              <div style={{ fontSize: "13px" }}>{dateLabel(job.run_at)}</div>
                              {job.next_retry_at && (
                                <div style={{ fontSize: "11px", color: "#fbbf24" }}>
                                  Next Retry: {dateLabel(job.next_retry_at)}
                                </div>
                              )}
                            </td>
                            <td>
                              <span style={{ fontSize: "12px", fontFamily: "monospace" }}>
                                {job.attempts_count} / {job.max_attempts}
                              </span>
                            </td>
                            <td>
                              <span style={{ fontSize: "11px", color: "#94a3b8", fontFamily: "monospace" }}>
                                {job.lease_owner ? job.lease_owner.slice(0, 16) : "—"}
                                {job.lease_token > 0 ? ` (t:${job.lease_token})` : ""}
                              </span>
                            </td>
                            <td style={{ maxWidth: "200px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {job.external_post_id ? (
                                <span style={{ color: "#34d399", fontFamily: "monospace", fontSize: "12px" }}>
                                  {job.external_post_id}
                                </span>
                              ) : job.last_error_code ? (
                                <span style={{ color: "#f87171", fontSize: "12px" }} title={job.last_error_message || ""}>
                                  {job.last_error_code}
                                </span>
                              ) : (
                                <span style={{ color: "#64748b" }}>—</span>
                              )}
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "6px" }}>
                                {isRetryable && (
                                  <button
                                    className="action-btn-small btn-retry"
                                    onClick={() => void handleRetryJob(job.id)}
                                    title="Re-enqueue job immediately"
                                  >
                                    Retry
                                  </button>
                                )}
                                {isCancellable && (
                                  <button
                                    className="action-btn-small btn-cancel"
                                    onClick={() => void handleCancelJob(job.id)}
                                    title="Cancel scheduled release"
                                  >
                                    Cancel
                                  </button>
                                )}
                                {isReconcilable && (
                                  <button
                                    className="action-btn-small btn-reconcile"
                                    onClick={() => setSelectedJobForReconcile(job)}
                                    title="Reconcile ambiguous outcome"
                                  >
                                    Reconcile
                                  </button>
                                )}
                                <button
                                  className="action-btn-small btn-history"
                                  onClick={() => void handleViewAttempts(job)}
                                  title="Inspect attempt execution logs"
                                >
                                  Attempts
                                </button>
                                {job.platform === "instagram" && (
                                  <button
                                    className="action-btn-small"
                                    style={{ background: "#0284c7", color: "#fff" }}
                                    onClick={async () => {
                                      const res = await fetch("/api/daily-content/chromium-handoff", {
                                        method: "POST",
                                        headers: { "Content-Type": "application/json" },
                                        body: JSON.stringify({ postId: job.post_id }),
                                      });
                                      const data = await res.json();
                                      if (data.ok) {
                                        void navigator.clipboard?.writeText(data.captionWithHashtags || "");
                                        setQueueNotice(
                                          `Chromium handoff ready for @${data.browserStatus?.expectedUsername} (${data.browserStatus?.state}). Caption copied; upload ${data.localFilePaths?.[0] || "media"} in Instagram Create.`
                                        );
                                      } else {
                                        setQueueNotice(`Chromium handoff error: ${data.error}`);
                                      }
                                    }}
                                    title="Open persistent Chromium (@rameshgaytonde7) for manual Instagram upload"
                                  >
                                    Publish via Chromium
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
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
                <p>Manage official OAuth 2.0 connections, permissions, and encrypted token health across target networks.</p>
              </div>
              <button className="btn-secondary" onClick={() => void refreshAccounts()} disabled={accountsLoading}>
                {accountsLoading ? "Refreshing…" : "↻ Refresh Accounts"}
              </button>
            </div>

            {/* Environment Mode Banner */}
            {publishingMode === "live" ? (
              <div className="mock-provider-banner" style={{ borderColor: "#10b981", background: "rgba(16, 185, 129, 0.08)", marginBottom: "20px" }}>
                <span className="mock-badge" style={{ background: "#059669", color: "#fff" }}>LIVE MODE ACTIVE</span>
                <span>
                  Real platform publishing is enabled (<code>PUBLISHING_MODE=live</code>). Only verified, active OAuth accounts can publish.
                </span>
              </div>
            ) : (
              <div className="mock-provider-banner" style={{ marginBottom: "20px" }}>
                <span className="mock-badge">MOCK MODE ACTIVE</span>
                <span>
                  Environment is set to <code>PUBLISHING_MODE=mock</code>. You can still connect and verify real OAuth accounts here; set <code>PUBLISHING_MODE=live</code> when ready to publish live.
                </span>
              </div>
            )}

            {accountNotice && (
              <div
                style={{
                  background: accountNotice.startsWith("✓") ? "#ecfdf5" : "#fef2f2",
                  border: `1px solid ${accountNotice.startsWith("✓") ? "#a7f3d0" : "#fecaca"}`,
                  padding: "12px 16px",
                  borderRadius: "8px",
                  marginBottom: "20px",
                  color: accountNotice.startsWith("✓") ? "#065f46" : "#991b1b",
                  fontSize: "12px",
                  fontWeight: 500,
                }}
              >
                {accountNotice}
              </div>
            )}

            <div style={{ marginBottom: "20px" }}>
              <InstagramBrowserCard
                hermesConnected={hermesConnected}
                onOpenWorkspace={() => setActive("AI Growth Intelligence")}
                showControls={true}
              />
            </div>

            <div style={{ marginBottom: "20px" }}>
              <GeminiBrowserCard />
            </div>

            <div style={{ marginBottom: "20px" }}>
              <ChatGPTBrowserCard />
            </div>

            <div className="cards-grid">
              {availablePlatforms.map((p) => {
                const platformAccounts = accounts.filter((a) => a.platform === p.id && a.status !== "DISCONNECTED");
                const primaryAccount = platformAccounts[0] ?? null;
                const isXDisabled = p.id === "x";
                const isOAuthSupported = !isXDisabled;
                const isConfigured =
                  p.id === "instagram"
                    ? oauthConfigured.instagram
                    : p.id === "facebook"
                    ? oauthConfigured.facebook
                    : p.id === "youtube"
                    ? oauthConfigured.youtube
                    : p.id === "linkedin"
                    ? oauthConfigured.linkedin
                    : false;
                const missingKeys = missingEnvVars[p.id] ?? [];

                const statusBadgeClass = isXDisabled
                  ? "badge draft"
                  : primaryAccount
                  ? primaryAccount.status === "ACTIVE"
                    ? "badge scheduled"
                    : "badge failed"
                  : "badge disconnected";

                const publishingCapability = isXDisabled
                  ? "Disabled (X API disabled)"
                  : primaryAccount && primaryAccount.status === "ACTIVE"
                  ? p.id === "youtube"
                    ? "Video Upload Ready"
                    : "Post & Media Ready"
                  : isConfigured
                  ? "Ready after OAuth connect"
                  : "Credentials needed";

                return (
                  <div key={p.id} className="account-card-full" data-testid={`account-card-${p.id}`}>
                    <div>
                      <div className="account-card-header">
                        <div className="account-platform-title">
                          {primaryAccount?.avatarUrl ? (
                            <img
                              src={primaryAccount.avatarUrl}
                              alt={primaryAccount.accountName}
                              style={{ width: "36px", height: "36px", borderRadius: "8px", objectFit: "cover" }}
                            />
                          ) : (
                            <div className={`account-platform-icon ${p.iconClass}`}>
                              <PlatformLogo platform={p.id} size={18} />
                            </div>
                          )}
                          <div>
                            <strong>{primaryAccount ? primaryAccount.accountName : p.label}</strong>
                            <span style={{ display: "block", fontSize: "11px", color: "var(--muted)" }}>
                              {isXDisabled
                                ? "Disabled by workspace policy"
                                : primaryAccount
                                ? `${primaryAccount.accountHandle} · ${primaryAccount.accountType || "Account"}`
                                : p.id === "instagram" || p.id === "facebook"
                                ? "Official Meta Graph API"
                                : p.id === "youtube"
                                ? "Google OAuth 2.0 · YouTube Data API v3"
                                : "LinkedIn OAuth 2.0"}
                            </span>
                          </div>
                        </div>
                        <span className={statusBadgeClass}>
                          {isXDisabled ? "Disabled" : primaryAccount ? primaryAccount.status : "Disconnected"}
                        </span>
                      </div>

                      {primaryAccount ? (
                        <div className="account-meta-list">
                          <div className="account-meta-item">
                            <span>Account ID</span>
                            <strong>{primaryAccount.externalAccountId || "—"}</strong>
                          </div>
                          <div className="account-meta-item">
                            <span>Token Expiry / Health</span>
                            <strong
                              style={{
                                color:
                                  primaryAccount.tokenHealth === "HEALTHY"
                                    ? "#059669"
                                    : primaryAccount.tokenHealth === "EXPIRING_SOON"
                                    ? "#d97706"
                                    : "#dc2626",
                              }}
                            >
                              {primaryAccount.tokenHealth}
                              {primaryAccount.tokenExpiresAt
                                ? ` (${new Date(primaryAccount.tokenExpiresAt).toLocaleDateString()})`
                                : ""}
                            </strong>
                          </div>
                          <div className="account-meta-item">
                            <span>Last Sync</span>
                            <strong>
                              {primaryAccount.lastVerifiedAt
                                ? new Date(primaryAccount.lastVerifiedAt).toLocaleString()
                                : "Never"}
                            </strong>
                          </div>
                          <div className="account-meta-item">
                            <span>Publishing</span>
                            <strong style={{ color: "var(--green)" }}>{publishingCapability}</strong>
                          </div>
                          <div className="account-meta-item">
                            <span>Permissions</span>
                            <strong style={{ fontSize: "10px" }}>
                              {primaryAccount.scopes.length > 0 ? primaryAccount.scopes.join(", ") : "None"}
                            </strong>
                          </div>
                          {primaryAccount.lastError && (
                            <div style={{ fontSize: "11px", color: "#dc2626", marginTop: "6px" }}>
                              Error: {primaryAccount.lastError}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="account-meta-list">
                          <div className="account-meta-item"><span>Max Character Limit</span><strong>{p.limit.toLocaleString()}</strong></div>
                          <div className="account-meta-item">
                            <span>OAuth Flow</span>
                            <strong>
                              {isXDisabled
                                ? "Disabled"
                                : p.id === "instagram"
                                ? "Instagram Login"
                                : p.id === "facebook"
                                ? "Facebook Page OAuth"
                                : p.id === "youtube"
                                ? "Google OAuth 2.0 PKCE"
                                : "LinkedIn OAuth 2.0"}
                            </strong>
                          </div>
                          <div className="account-meta-item"><span>Token Storage</span><strong>AES-256-GCM (Server-Only)</strong></div>
                          <div className="account-meta-item"><span>Publishing</span><strong>{publishingCapability}</strong></div>
                          <div className="account-meta-item">
                            <span>OAuth Config</span>
                            <strong style={{ color: isXDisabled ? "var(--muted)" : isConfigured ? "var(--green)" : "var(--amber)" }}>
                              {isXDisabled ? "Disabled" : isConfigured ? "Configured" : "Env Keys Needed"}
                            </strong>
                          </div>
                          {!isXDisabled && !isConfigured && missingKeys.length > 0 && (
                            <div style={{ marginTop: "6px", padding: "8px 10px", background: "var(--amber-soft)", border: "1px solid #fde68a", borderRadius: "7px", fontSize: "10.5px", color: "#92400e" }}>
                              Set <code>{missingKeys.join(", ")}</code> in <code>.env.local</code> to enable OAuth.
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {isXDisabled ? (
                      <button
                        className="btn-secondary"
                        style={{ width: "100%", opacity: 0.65 }}
                        disabled
                      >
                        X API Disabled by Policy
                      </button>
                    ) : primaryAccount ? (
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        <button
                          className="btn-secondary"
                          style={{ flex: 1 }}
                          disabled={accountActionId === primaryAccount.id}
                          onClick={() => void handleVerifyAccount(primaryAccount.id)}
                        >
                          {accountActionId === primaryAccount.id ? "Checking…" : "Verify / Refresh"}
                        </button>
                        {isOAuthSupported && (
                          <a
                            href={`/api/auth/${p.id}/connect`}
                            className="btn-secondary"
                            style={{ textAlign: "center", textDecoration: "none" }}
                          >
                            Reconnect ↗
                          </a>
                        )}
                        <button
                          className="btn-secondary"
                          style={{ color: "#dc2626" }}
                          disabled={accountActionId === primaryAccount.id}
                          onClick={() => void handleDisconnectAccount(primaryAccount.id, primaryAccount.accountHandle)}
                        >
                          Disconnect
                        </button>
                      </div>
                    ) : (
                      <a
                        href={`/api/auth/${p.id}/connect`}
                        className="btn-primary"
                        style={{ display: "block", width: "100%", textAlign: "center", textDecoration: "none" }}
                      >
                        Connect {p.label} Account ↗
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SECTION: MEDIA LIBRARY */}
        {active === "Media Library" && (
          <div className="content-wrap">
            <div className="welcome-row">
              <div>
                <div className="eyebrow">ASSET REPOSITORY · TRASH &amp; RESTORE</div>
                <h1>Media Library<span>.</span></h1>
                <p>Search, filter, preview, rename, download, and safely manage media assets with dependency protection.</p>
              </div>
            </div>
            <MediaLibraryView
              onHealthRefresh={() => {
                void refreshMedia();
                void refreshHealth();
              }}
            />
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

        {/* SECTION: ANALYTICS */}
        {active === "Analytics" && <AnalyticsView />}

        {/* SECTION: AI GROWTH INTELLIGENCE / RESEARCH / IDEAS */}
        {(active === "AI Growth Intelligence" || active === "Research" || active === "Ideas & Opportunities") && (
          <GrowthIntelligenceView
            onDraftCreated={(createdPost) => {
              void refreshPosts();
              if (createdPost) {
                loadPostIntoEditor(createdPost);
              }
            }}
          />
        )}

        {/* SECTION: VIDEO STUDIO */}
        {active === "Video Studio" && (
          <VideoStudioView
            onDraftSentToStudio={(createdPost) => {
              void refreshPosts();
              void refreshMedia();
              if (createdPost) {
                loadPostIntoEditor(createdPost);
              }
            }}
          />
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

            <PublishingRulesCard />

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
                            <img src={m.url || `/api/media/serve/${m.file_name}`} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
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

      {/* MODAL 5: ATTEMPT HISTORY MODAL */}
      {selectedJobForAttempts && (
        <div className="modal-backdrop" onClick={() => setSelectedJobForAttempts(null)}>
          <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "700px" }}>
            <div className="modal-header">
              <div>
                <h3>Execution Attempts</h3>
                <span style={{ fontSize: "12px", color: "#64748b" }}>
                  Job ID: {selectedJobForAttempts.id} · Platform: {selectedJobForAttempts.platform.toUpperCase()}
                </span>
              </div>
              <button className="modal-close-btn" onClick={() => setSelectedJobForAttempts(null)}>×</button>
            </div>
            <div className="modal-body">
              {attemptsLoading ? (
                <div style={{ textAlign: "center", padding: "24px", color: "#64748b" }}>Loading attempt logs...</div>
              ) : jobAttempts.length === 0 ? (
                <div style={{ textAlign: "center", padding: "24px", color: "#64748b" }}>
                  No execution attempts recorded for this job yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                  {jobAttempts.map((att: any) => (
                    <div
                      key={att.id}
                      style={{
                        border: "1px solid #334155",
                        background: "#0f172a",
                        borderRadius: "8px",
                        padding: "12px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", alignItems: "center" }}>
                        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                          <span style={{ fontWeight: 600, color: "#f8fafc" }}>Attempt #{att.attempt_number}</span>
                          <span
                            className={`status-pill pill-${att.status === "SUCCESS" ? "succeeded" : att.status === "RETRY" ? "retry-wait" : "permanently-failed"}`}
                          >
                            {att.status}
                          </span>
                          <span style={{ fontSize: "12px", color: "#94a3b8" }}>HTTP {att.http_status || "—"}</span>
                        </div>
                        <span style={{ fontSize: "11px", color: "#64748b" }}>
                          {att.duration_ms}ms · {dateLabel(att.executed_at)}
                        </span>
                      </div>
                      {att.error_code && (
                        <div style={{ fontSize: "12px", color: "#f87171", marginBottom: "6px" }}>
                          <strong>{att.error_code}</strong>: {att.error_message}
                        </div>
                      )}
                      {att.response_payload && att.response_payload !== "{}" && (
                        <pre
                          style={{
                            background: "#020617",
                            padding: "8px",
                            borderRadius: "4px",
                            fontSize: "11px",
                            color: "#94a3b8",
                            overflowX: "auto",
                            margin: 0,
                          }}
                        >
                          {(() => {
                            try {
                              return JSON.stringify(JSON.parse(att.response_payload), null, 2);
                            } catch {
                              return att.response_payload;
                            }
                          })()}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setSelectedJobForAttempts(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: RECONCILE OUTCOME MODAL */}
      {selectedJobForReconcile && (
        <div className="modal-backdrop" onClick={() => setSelectedJobForReconcile(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Reconcile Ambiguous Outcome</h3>
              <button className="modal-close-btn" onClick={() => setSelectedJobForReconcile(null)}>×</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: "12px", color: "#94a3b8", marginBottom: "16px" }}>
                This job entered <strong>OUTCOME_UNKNOWN</strong> because the network connection was severed while the provider was executing. Verify whether the post was published on the platform before proceeding.
              </p>

              <div className="form-group" style={{ marginBottom: "16px" }}>
                <label className="form-label">Resolution Action</label>
                <div style={{ display: "flex", gap: "16px", marginTop: "6px", flexWrap: "wrap" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", color: "var(--ink)", cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="reconcileAction"
                      checked={reconcileAction === "CONFIRM_SUCCEEDED"}
                      onChange={() => setReconcileAction("CONFIRM_SUCCEEDED")}
                    />
                    Confirm Succeeded (Post Exists Remotely)
                  </label>
                  <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", color: "var(--ink)", cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="reconcileAction"
                      checked={reconcileAction === "FORCE_RETRY"}
                      onChange={() => setReconcileAction("FORCE_RETRY")}
                    />
                    Force Re-enqueue (Post Does Not Exist)
                  </label>
                </div>
              </div>

              {reconcileAction === "CONFIRM_SUCCEEDED" && (
                <div className="form-group">
                  <label className="form-label">Remote Post ID (Optional)</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. 182736458291..."
                    value={reconcileExtId}
                    onChange={(e) => setReconcileExtId(e.target.value)}
                  />
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setSelectedJobForReconcile(null)}>
                Cancel
              </button>
              <button className="btn-primary" onClick={() => void handleConfirmReconcile()}>
                Apply Reconciliation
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
