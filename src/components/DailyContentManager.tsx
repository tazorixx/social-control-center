"use client";

import { useCallback, useEffect, useState } from "react";
import { CreativeStudioWorkflow } from "@/components/CreativeStudioWorkflow";
import { TopicManagerPanel } from "@/components/TopicManagerPanel";

interface BrandProfile {
  id: string;
  name: string;
  description: string;
  website: string | null;
  industry: string;
  targetAudience: string;
  brandVoice: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  logoUrl: string | null;
  typography: string;
  forbiddenClaims: string[];
  ctaPreferences: string;
  location: string;
  preferredLanguage: "en" | "hi" | "mr" | "hi-en";
  competitors: string[];
  productsServices: string[];
  marketingObjectives: string[];
  contactInfo: Record<string, string>;
  approvedOffers: string[];
  approvedPricing: string[];
  approvedTestimonials: string[];
  contentPillars: string[];
  visualStyle: string;
}

interface DailyConfig {
  id: string;
  businessProfileId: string;
  enabled: boolean;
  paused: boolean;
  dailyImageCount: number;
  dailyReelCount: number;
  dailyCarouselCount: number;
  dailyStoryCount: number;
  carouselSlideCount: number;
  preferredLanguage: "en" | "hi" | "mr" | "hi-en";
  researchMode: string;
  generationTime: string;
  preferredSlots: string[];
  publishingMethod: "CHROMIUM" | "OFFICIAL_API";
  creativeEngine?: "LOCAL" | "GEMINI_BROWSER" | "GEMINI_HYBRID";
  strategyWeights: {
    educational: number;
    promotional: number;
    trending: number;
    customer_questions: number;
    case_studies: number;
    engaging_seasonal: number;
  };
  lastRunAt: string | null;
  lastRunStatus: string | null;
  lastRunError: string | null;
}

interface ContentIdea {
  id: string;
  topic: string;
  category: string;
  recommendedFormat: string;
  headline: string;
  contentAngle: string;
  freshness: string;
  suggestedLanguage: string;
  researchEvidence: string;
  status: string;
}

interface WhyThisContent {
  researchSourceRefs: Array<{ name: string; url: string; evidenceQuality: string }>;
  selectedOpportunity: string;
  observedPrinciples: string[];
  originalAdaptation: string;
  brandObjective: string;
  evidenceLimitations: string;
}

interface DailyItem {
  id: string;
  businessProfileId: string;
  businessName?: string;
  batchId?: string | null;
  postId: string | null;
  targetDate: string;
  format: "IMAGE_POST" | "CAROUSEL" | "REEL" | "STORY";
  category: string;
  topic: string;
  headline: string;
  caption: string;
  hashtags: string[];
  searchKeywords: string[];
  cta: string;
  mediaIds: string[];
  mediaUrls?: string[];
  mediaPaths?: string[];
  whyThisContent?: WhyThisContent | null;
  scheduledFor: string | null;
  generationStatus: "GENERATING" | "COMPLETED" | "FAILED";
  generationError: string | null;
  publishingMethod: "CHROMIUM" | "OFFICIAL_API";
  publishingStatus: string;
  publishedPermalink: string | null;
  createdAt: string;
}

interface CompetitorProfile {
  id: string;
  name: string;
  platform: string;
  handle: string;
  profileUrl: string;
  websiteUrl: string | null;
  category: string;
  services: string[];
  relevanceScore: number;
  verificationStatus: string;
  lastResearchedAt: string | null;
  researchStatus: string;
  postCount: number;
  notes: string;
}

interface CompetitorContentRef {
  id: string;
  competitorName?: string;
  platform: string;
  sourceUrl: string;
  contentType: string;
  captionExcerpt: string;
  evidenceQuality: string;
  observedAt: string;
  visualAnalysis?: {
    previewUrl?: string | null;
    dominantColors?: string[];
    backgroundTone?: string;
    layoutSignal?: string;
  };
}

interface CreativePattern {
  id: string;
  patternKey: string;
  category: string;
  title: string;
  description: string;
  layoutPrinciples: string[];
  sourceRefs: string[];
  evidenceQuality: string;
}

interface ChromiumHandoffData {
  itemId: string;
  headline: string;
  format: string;
  browserStatus: {
    state: string;
    expectedUsername: string;
    verifiedUsername: string | null;
    profileDir: string;
    browserRunning: boolean;
  };
  accountVerified: boolean;
  createInterfaceOpened: boolean;
  targetUrl: string;
  captionWithHashtags: string;
  localFilePaths: string[];
  downloadUrls: string[];
  carouselZipUrl: string | null;
  checklist: string[];
}

type FeedFilter =
  | "ALL"
  | "IMAGE_POST"
  | "REEL"
  | "CAROUSEL"
  | "STORY"
  | "TODAY"
  | "TOMORROW"
  | "PENDING_APPROVAL"
  | "READY_TO_PUBLISH"
  | "PUBLISHED";

export function DailyContentManager({
  onRefreshDashboard,
}: {
  onRefreshDashboard?: () => void;
}) {
  const [profiles, setProfiles] = useState<BrandProfile[]>([]);
  const [selectedBrandId, setSelectedBrandId] = useState<string>("");
  const [config, setConfig] = useState<DailyConfig | null>(null);
  const [items, setItems] = useState<DailyItem[]>([]);
  const [ideas, setIdeas] = useState<ContentIdea[]>([]);
  const [competitors, setCompetitors] = useState<CompetitorProfile[]>([]);
  const [compRefs, setCompRefs] = useState<CompetitorContentRef[]>([]);
  const [patterns, setPatterns] = useState<CreativePattern[]>([]);
  const [geminiJobs, setGeminiJobs] = useState<Array<{ id: string; jobType: string; creativeMode: string; status: string; promptText: string; aspectRatio: string; importedMediaIds: string[]; errorMessage: string | null; createdAt: string }>>([]);
  const [activeTab, setActiveTab] = useState<"FEED" | "COMPETITORS" | "IDEAS" | "GEMINI_QUEUE">("FEED");
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("ALL");
  const [topicOverride, setTopicOverride] = useState("");
  const [newCompUrl, setNewCompUrl] = useState("");
  const [selectedRefIds, setSelectedRefIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileDraft, setProfileDraft] = useState<Record<string, any>>({});
  const [editingItem, setEditingItem] = useState<DailyItem | null>(null);
  const [editForm, setEditForm] = useState({ headline: "", caption: "", hashtags: "", cta: "", scheduledFor: "" });
  const [previewItem, setPreviewItem] = useState<DailyItem | null>(null);
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  const [handoffData, setHandoffData] = useState<ChromiumHandoffData | null>(null);
  const [permalinkInput, setPermalinkInput] = useState("");

  const loadConfig = useCallback(async (brandId?: string) => {
    const q = brandId ? `?businessProfileId=${encodeURIComponent(brandId)}` : "";
    const res = await fetch(`/api/daily-content/config${q}`);
    const data = await res.json();
    if (data.ok) {
      setProfiles(data.profiles || []);
      const activeId = data.activeBrand?.id || brandId || "";
      setSelectedBrandId(activeId);
      setConfig(data.config || null);
      return activeId;
    }
    return "";
  }, []);

  const loadFeed = useCallback(async (brandId: string) => {
    if (!brandId) return;
    const [feedRes, compRes, gemRes] = await Promise.all([
      fetch(`/api/daily-content/generate?businessProfileId=${encodeURIComponent(brandId)}`),
      fetch(`/api/daily-content/competitors?businessProfileId=${encodeURIComponent(brandId)}`),
      fetch(`/api/gemini/jobs?businessProfileId=${encodeURIComponent(brandId)}`),
    ]);
    const feedData = await feedRes.json();
    if (feedData.ok) {
      setItems(feedData.items || []);
      setIdeas(feedData.ideas || []);
    }
    const compData = await compRes.json();
    if (compData.ok) {
      setCompetitors(compData.competitors || []);
      setCompRefs(compData.refs || []);
      setPatterns(compData.patterns || []);
    }
    const gemData = await gemRes.json();
    if (gemData.ok) {
      setGeminiJobs(gemData.jobs || []);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const id = await loadConfig();
      if (id) await loadFeed(id);
    })();
  }, [loadConfig, loadFeed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreviewItem(null);
        setEditingItem(null);
        setHandoffData(null);
        setShowProfileModal(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleSelectBrand = async (id: string) => {
    setSelectedBrandId(id);
    await loadConfig(id);
    await loadFeed(id);
  };

  const saveConfig = async (patch: Partial<DailyConfig>) => {
    if (!selectedBrandId || !config) return;
    const next = { ...config, ...patch };
    setConfig(next);
    const res = await fetch("/api/daily-content/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...next, businessProfileId: selectedBrandId }),
    });
    const data = await res.json();
    if (data.ok) {
      setConfig(data.config);
      setNotice("Daily content settings saved.");
    }
  };

  const handleGenerate = async (dayOffset: 0 | 1) => {
    if (!selectedBrandId) return;
    setBusy(true);
    setNotice(dayOffset === 0 ? "Generating today's content batch..." : "Generating tomorrow's content batch...");
    try {
      const res = await fetch("/api/daily-content/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessProfileId: selectedBrandId,
          dayOffset,
          topicOverride: topicOverride.trim() || undefined,
          languageOverride: config?.preferredLanguage,
          reuseExistingVideo: true,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setNotice(`Generated ${data.items?.length || 0} items for ${dayOffset === 0 ? "today" : "tomorrow"}.`);
        await loadFeed(selectedBrandId);
        onRefreshDashboard?.();
      } else {
        setNotice(`Generation failed: ${data.error || "Unknown error"}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateMode = async (
    generationMode: "competitor_research" | "selected_references" | "new_concept" | "design_variations"
  ) => {
    if (!selectedBrandId) return;
    setBusy(true);
    setNotice(`Generating via ${generationMode.replace(/_/g, " ")}...`);
    try {
      const res = await fetch("/api/daily-content/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessProfileId: selectedBrandId,
          generationMode,
          selectedRefIds,
          topicOverride: topicOverride.trim() || undefined,
          languageOverride: config?.preferredLanguage,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setNotice(`Generated ${data.items?.length || 1} original post via ${generationMode.replace(/_/g, " ")}.`);
        setActiveTab("FEED");
        await loadFeed(selectedBrandId);
        onRefreshDashboard?.();
      } else {
        setNotice(`Generation failed: ${data.error || "Unknown error"}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleItemAction = async (itemId: string, action: string, payload?: Record<string, any>) => {
    const res = await fetch(`/api/daily-content/items/${itemId}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await res.json();
    if (data.ok) {
      setNotice(`Action "${action}" completed.`);
      await loadFeed(selectedBrandId);
      onRefreshDashboard?.();
    } else {
      setNotice(`Action failed: ${data.error || "Unknown error"}`);
    }
  };

  const handleCompetitorAction = async (action: string, extra?: Record<string, any>) => {
    if (!selectedBrandId) return;
    setBusy(true);
    try {
      const res = await fetch("/api/daily-content/competitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessProfileId: selectedBrandId, action, ...extra }),
      });
      const data = await res.json();
      if (data.ok) {
        setNotice(`Competitor action "${action}" completed.`);
        await loadFeed(selectedBrandId);
      } else {
        setNotice(`Competitor error: ${data.error}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleOpenChromiumHandoff = async (item: DailyItem) => {
    setBusy(true);
    setNotice("Opening persistent Chromium (@rameshgaytonde7) for Instagram Create handoff...");
    try {
      const res = await fetch("/api/daily-content/chromium-handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: item.id }),
      });
      const data = await res.json();
      if (data.ok) {
        setHandoffData({ itemId: item.id, ...data });
        setPermalinkInput(item.publishedPermalink || "");
        setNotice("Chromium handoff ready.");
      } else {
        setNotice(`Chromium handoff error: ${data.error}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const activeBrand = profiles.find((p) => p.id === selectedBrandId) || null;
  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowDate = new Date();
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowStr = tomorrowDate.toISOString().slice(0, 10);

  const filteredItems = items.filter((item) => {
    if (feedFilter === "ALL") return true;
    if (feedFilter === "IMAGE_POST" || feedFilter === "REEL" || feedFilter === "CAROUSEL" || feedFilter === "STORY") {
      return item.format === feedFilter;
    }
    if (feedFilter === "TODAY") return item.targetDate === todayStr;
    if (feedFilter === "TOMORROW") return item.targetDate === tomorrowStr;
    return item.publishingStatus === feedFilter;
  });

  const openProfileEditor = () => {
    if (!activeBrand) return;
    setProfileDraft({
      id: activeBrand.id,
      name: activeBrand.name,
      website: activeBrand.website || "",
      logoUrl: activeBrand.logoUrl || "",
      primaryColor: activeBrand.primaryColor,
      secondaryColor: activeBrand.secondaryColor,
      accentColor: activeBrand.accentColor,
      description: activeBrand.description,
      industry: activeBrand.industry,
      targetAudience: activeBrand.targetAudience,
      brandVoice: activeBrand.brandVoice,
      location: activeBrand.location || "India",
      preferredLanguage: activeBrand.preferredLanguage || "en",
      productsServices: (activeBrand.productsServices || []).join(", "),
      competitors: (activeBrand.competitors || []).join(", "),
      marketingObjectives: (activeBrand.marketingObjectives || []).join(", "),
      approvedOffers: (activeBrand.approvedOffers || []).join(", "),
      approvedPricing: (activeBrand.approvedPricing || []).join(", "),
      approvedTestimonials: (activeBrand.approvedTestimonials || []).join("\n"),
      forbiddenClaims: (activeBrand.forbiddenClaims || []).join(", "),
      contentPillars: (activeBrand.contentPillars || []).join(", "),
      visualStyle: activeBrand.visualStyle || "clean-modern",
      ctaPreferences: activeBrand.ctaPreferences || "",
      contactPhone: activeBrand.contactInfo?.phone || "",
      contactEmail: activeBrand.contactInfo?.email || "",
    });
    setShowProfileModal(true);
  };

  const saveProfile = async () => {
    const res = await fetch("/api/video/brand", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...profileDraft,
        contactInfo: {
          phone: profileDraft.contactPhone || "",
          email: profileDraft.contactEmail || "",
        },
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setShowProfileModal(false);
      setNotice("Business profile updated.");
      await loadConfig(data.profile.id);
    } else {
      setNotice(`Profile save error: ${data.error}`);
    }
  };

  return (
    <div className="content-wrap">
      <div className="welcome-row">
        <div>
          <div className="eyebrow">DAILY BUSINESS CONTENT FACTORY</div>
          <h1>Daily Content Manager<span>.</span></h1>
          <p>Research-backed daily posts, Reels, carousels &amp; Stories with Chromium publishing handoff.</p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="primary-button"
            disabled={busy || !selectedBrandId}
            onClick={() => void handleGenerate(0)}
          >
            ⚡ Generate Today&apos;s Content
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy || !selectedBrandId}
            onClick={() => void handleGenerate(1)}
          >
            ⏭ Tomorrow&apos;s Content
          </button>
        </div>
      </div>

      {notice && (
        <div className="post-notice" style={{ marginBottom: "14px" }}>
          {notice}
        </div>
      )}

      {selectedBrandId && (
        <>
          <TopicManagerPanel
            businessProfileId={selectedBrandId}
            onFeedRefresh={() => {
              void loadFeed(selectedBrandId);
              onRefreshDashboard?.();
            }}
          />
          <CreativeStudioWorkflow
            businessProfileId={selectedBrandId}
            onFeedRefresh={() => {
              void loadFeed(selectedBrandId);
              onRefreshDashboard?.();
            }}
          />
        </>
      )}

      {/* Configuration Bar */}
      <div className="card" style={{ padding: "18px", marginBottom: "18px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px", alignItems: "end" }}>
          <div style={{ gridColumn: "span 2" }}>
            <label className="field-label">Business Profile</label>
            <div style={{ display: "flex", gap: "6px" }}>
              <select
                className="filter-select"
                style={{ width: "100%" }}
                value={selectedBrandId}
                onChange={(e) => void handleSelectBrand(e.target.value)}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.industry})
                  </option>
                ))}
              </select>
              <button type="button" className="btn-secondary" onClick={openProfileEditor} title="Edit Business Profile">
                ✎
              </button>
            </div>
          </div>
        </div>

        <details style={{ marginTop: "12px" }}>
          <summary style={{ cursor: "pointer", fontSize: "12px", fontWeight: 600, color: "#94a3b8" }}>
            Advanced Daily Automation, Counts &amp; Publishing Settings
          </summary>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px", alignItems: "end", marginTop: "12px" }}>

          <div>
            <label className="field-label">Images</label>
            <input
              type="number"
              min={0}
              max={10}
              className="text-input"
              value={config?.dailyImageCount ?? 2}
              onChange={(e) => void saveConfig({ dailyImageCount: Number(e.target.value) })}
            />
          </div>

          <div>
            <label className="field-label">Reels</label>
            <input
              type="number"
              min={0}
              max={5}
              className="text-input"
              value={config?.dailyReelCount ?? 1}
              onChange={(e) => void saveConfig({ dailyReelCount: Number(e.target.value) })}
            />
          </div>

          <div>
            <label className="field-label">Carousels</label>
            <input
              type="number"
              min={0}
              max={5}
              className="text-input"
              value={config?.dailyCarouselCount ?? 1}
              onChange={(e) => void saveConfig({ dailyCarouselCount: Number(e.target.value) })}
            />
          </div>

          <div>
            <label className="field-label">Stories</label>
            <input
              type="number"
              min={0}
              max={10}
              className="text-input"
              value={config?.dailyStoryCount ?? 1}
              onChange={(e) => void saveConfig({ dailyStoryCount: Number(e.target.value) })}
            />
          </div>

          <div>
            <label className="field-label">Language</label>
            <select
              className="filter-select"
              style={{ width: "100%" }}
              value={config?.preferredLanguage || "en"}
              onChange={(e) => void saveConfig({ preferredLanguage: e.target.value as any })}
            >
              <option value="en">English</option>
              <option value="hi-en">Hinglish</option>
              <option value="hi">Hindi</option>
              <option value="mr">Marathi</option>
            </select>
          </div>

          <div>
            <label className="field-label">Publishing Method</label>
            <select
              className="filter-select"
              style={{ width: "100%" }}
              value={config?.publishingMethod || "CHROMIUM"}
              onChange={(e) => void saveConfig({ publishingMethod: e.target.value as any })}
            >
              <option value="CHROMIUM">Chromium (@rameshgaytonde7)</option>
              <option value="OFFICIAL_API">Official Meta API</option>
            </select>
          </div>

          <div>
            <label className="field-label">Creative Engine</label>
            <select
              className="filter-select"
              style={{ width: "100%" }}
              value={config?.creativeEngine || "LOCAL"}
              onChange={(e) => void saveConfig({ creativeEngine: e.target.value as any })}
            >
              <option value="LOCAL">Existing Local Engine</option>
              <option value="GEMINI_BROWSER">Gemini Browser (No API)</option>
              <option value="GEMINI_HYBRID">Gemini Hybrid (Browser + Local)</option>
            </select>
          </div>

          <div>
            <label className="field-label">Gen Time</label>
            <input
              type="time"
              className="text-input"
              value={config?.generationTime || "09:00"}
              onChange={(e) => void saveConfig({ generationTime: e.target.value })}
            />
          </div>
        </div>

        <div style={{ display: "flex", gap: "10px", marginTop: "14px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            className="text-input"
            style={{ flex: "1 1 260px" }}
            placeholder="Optional focus topic override (auto-researched if blank)"
            value={topicOverride}
            onChange={(e) => setTopicOverride(e.target.value)}
          />
          <button
            type="button"
            className={config?.enabled ? "primary-button" : "btn-secondary"}
            onClick={() => void saveConfig({ enabled: !config?.enabled, paused: false })}
          >
            {config?.enabled ? "✓ Daily Auto-Run Enabled" : "Enable Daily Generation"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void saveConfig({ paused: !config?.paused })}
          >
            {config?.paused ? "▶ Resume" : "⏸ Pause"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void saveConfig({ enabled: false, paused: false })}
          >
            ⏹ Stop
          </button>
          <span style={{ fontSize: "12px", color: "#94a3b8" }}>
            Last run: {config?.lastRunStatus || "IDLE"}
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px", marginTop: "10px" }}>
            <div>
              <label className="field-label">Research Mode</label>
              <select
                className="filter-select"
                style={{ width: "100%" }}
                value={config?.researchMode || "QUICK"}
                onChange={(e) => void saveConfig({ researchMode: e.target.value })}
              >
                <option value="QUICK">Quick (Fast + Grounded)</option>
                <option value="DEEP">Deep Research</option>
                <option value="TRENDING">Trending Focus</option>
                <option value="DAILY">Daily Evergreen + Trends</option>
              </select>
            </div>
            <div>
              <label className="field-label">Carousel Slides</label>
              <input
                type="number"
                min={3}
                max={8}
                className="text-input"
                value={config?.carouselSlideCount ?? 3}
                onChange={(e) => void saveConfig({ carouselSlideCount: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="field-label">Educational %</label>
              <input
                type="number"
                className="text-input"
                value={config?.strategyWeights?.educational ?? 30}
                onChange={(e) =>
                  config &&
                  void saveConfig({
                    strategyWeights: { ...config.strategyWeights, educational: Number(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <label className="field-label">Promotional %</label>
              <input
                type="number"
                className="text-input"
                value={config?.strategyWeights?.promotional ?? 25}
                onChange={(e) =>
                  config &&
                  void saveConfig({
                    strategyWeights: { ...config.strategyWeights, promotional: Number(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <label className="field-label">Trending %</label>
              <input
                type="number"
                className="text-input"
                value={config?.strategyWeights?.trending ?? 15}
                onChange={(e) =>
                  config &&
                  void saveConfig({
                    strategyWeights: { ...config.strategyWeights, trending: Number(e.target.value) },
                  })
                }
              />
            </div>
            <div>
              <label className="field-label">Preferred Slots (comma)</label>
              <input
                type="text"
                className="text-input"
                value={(config?.preferredSlots || []).join(", ")}
                onChange={(e) =>
                  void saveConfig({
                    preferredSlots: e.target.value.split(",").map((s) => s.trim()).filter(Boolean),
                  })
                }
              />
            </div>
          </div>
        </details>
      </div>

      {/* Section Tabs */}
      <div style={{ display: "flex", gap: "8px", marginBottom: "12px", flexWrap: "wrap" }}>
        <button
          type="button"
          className={`filter-pill ${activeTab === "FEED" ? "active" : ""}`}
          onClick={() => setActiveTab("FEED")}
        >
          Generated Content ({items.length})
        </button>
        <button
          type="button"
          className={`filter-pill ${activeTab === "COMPETITORS" ? "active" : ""}`}
          onClick={() => setActiveTab("COMPETITORS")}
        >
          Competitor Intelligence ({competitors.length})
        </button>
        <button
          type="button"
          className={`filter-pill ${activeTab === "IDEAS" ? "active" : ""}`}
          onClick={() => setActiveTab("IDEAS")}
        >
          Content Ideas ({ideas.length})
        </button>
        <button
          type="button"
          className={`filter-pill ${activeTab === "GEMINI_QUEUE" ? "active" : ""}`}
          onClick={() => setActiveTab("GEMINI_QUEUE")}
        >
          Gemini Queue ({geminiJobs.length})
        </button>
      </div>

      {/* Feed Filters */}
      {activeTab === "FEED" && (
        <>
          <div style={{ display: "flex", gap: "6px", marginBottom: "14px", flexWrap: "wrap" }}>
            {(
              [
                ["ALL", "All"],
                ["IMAGE_POST", "Images"],
                ["REEL", "Reels"],
                ["CAROUSEL", "Carousels"],
                ["STORY", "Stories"],
                ["TODAY", "Today"],
                ["TOMORROW", "Tomorrow"],
                ["PENDING_APPROVAL", "Pending Approval"],
                ["READY_TO_PUBLISH", "Ready to Publish"],
                ["PUBLISHED", "Published"],
              ] as Array<[FeedFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`filter-pill ${feedFilter === key ? "active" : ""}`}
                onClick={() => setFeedFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(290px, 1fr))", gap: "16px" }}>
            {filteredItems.length === 0 ? (
              <div className="card" style={{ padding: "28px", gridColumn: "1 / -1", textAlign: "center", color: "#94a3b8" }}>
                No items match this filter. Click <strong>Generate Today&apos;s Content</strong> above to create a batch.
              </div>
            ) : (
              filteredItems.map((item) => {
                const firstUrl = item.mediaUrls?.[0];
                const isVideo = item.format === "REEL" || (firstUrl && firstUrl.endsWith(".mp4"));
                return (
                  <div key={item.id} className="card" style={{ padding: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <span className="badge active">{item.format.replace("_", " ")}</span>
                      <span className="badge">{item.category}</span>
                      <span
                        className="badge"
                        style={{
                          background:
                            item.publishingStatus === "READY_TO_PUBLISH"
                              ? "#f59e0b33"
                              : item.publishingStatus === "PUBLISHED"
                              ? "#10b98133"
                              : undefined,
                          color: item.publishingStatus === "READY_TO_PUBLISH" ? "#fbbf24" : undefined,
                        }}
                      >
                        {item.publishingStatus}
                      </span>
                    </div>

                    {/* Media-first thumbnail */}
                    <div
                      onClick={() => {
                        setPreviewSlideIdx(0);
                        setPreviewItem(item);
                      }}
                      style={{
                        position: "relative",
                        borderRadius: "10px",
                        overflow: "hidden",
                        background: "#020617",
                        height: "220px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                      }}
                      title="Click to open full preview"
                    >
                      {firstUrl ? (
                        isVideo ? (
                          <video
                            src={`${firstUrl}#t=0.5`}
                            preload="metadata"
                            muted
                            playsInline
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        ) : (
                          <img
                            src={firstUrl}
                            alt={item.headline}
                            style={{ width: "100%", height: "100%", objectFit: "contain" }}
                          />
                        )
                      ) : (
                        <span style={{ fontSize: "12px", color: "#64748b" }}>No media attached</span>
                      )}
                      {item.format === "CAROUSEL" && item.mediaUrls && item.mediaUrls.length > 1 && (
                        <span
                          style={{
                            position: "absolute",
                            bottom: "8px",
                            right: "8px",
                            background: "rgba(2,6,23,0.8)",
                            color: "#fff",
                            fontSize: "11px",
                            padding: "2px 8px",
                            borderRadius: "999px",
                          }}
                        >
                          1 / {item.mediaUrls.length} slides
                        </span>
                      )}
                    </div>

                    <div style={{ fontSize: "14px", fontWeight: 700, lineHeight: 1.3 }}>{item.headline}</div>
                    <div style={{ fontSize: "11px", color: "#94a3b8" }}>
                      {item.scheduledFor ? new Date(item.scheduledFor).toLocaleString() : item.targetDate}
                    </div>

                    {/* Compact primary actions + overflow menu */}
                    <div style={{ display: "flex", gap: "6px", alignItems: "center", marginTop: "auto", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="action-btn-small"
                        onClick={() => {
                          setPreviewSlideIdx(0);
                          setPreviewItem(item);
                        }}
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        className="action-btn-small"
                        onClick={() => {
                          setEditingItem(item);
                          setEditForm({
                            headline: item.headline,
                            caption: item.caption,
                            hashtags: item.hashtags.join(" "),
                            cta: item.cta,
                            scheduledFor: item.scheduledFor ? item.scheduledFor.slice(0, 16) : "",
                          });
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="action-btn-small"
                        style={{ background: "#0284c7", color: "#fff" }}
                        onClick={() => void handleOpenChromiumHandoff(item)}
                      >
                        Publish via Chromium
                      </button>

                      <details style={{ position: "relative", marginLeft: "auto" }}>
                        <summary className="action-btn-small" style={{ cursor: "pointer", listStyle: "none" }} title="More actions">
                          ⋯
                        </summary>
                        <div
                          style={{
                            position: "absolute",
                            right: 0,
                            bottom: "28px",
                            zIndex: 20,
                            background: "#0f172a",
                            border: "1px solid rgba(255,255,255,0.16)",
                            borderRadius: "8px",
                            padding: "6px",
                            display: "flex",
                            flexDirection: "column",
                            gap: "4px",
                            minWidth: "140px",
                          }}
                        >
                          {(item.publishingStatus === "PENDING_APPROVAL" || item.publishingStatus === "DRAFT") && (
                            <button type="button" className="action-btn-small" onClick={() => void handleItemAction(item.id, "approve")}>
                              ✓ Approve
                            </button>
                          )}
                          <button type="button" className="action-btn-small" onClick={() => void handleItemAction(item.id, "regenerate")}>
                            ↻ Regenerate
                          </button>
                          <button type="button" className="action-btn-small" onClick={() => void handleItemAction(item.id, "create_variation")}>
                            ⧉ Variation
                          </button>
                          <button
                            type="button"
                            className="action-btn-small"
                            onClick={async () => {
                              const res = await fetch("/api/gemini/jobs", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  businessProfileId: item.businessProfileId,
                                  dailyContentItemId: item.id,
                                  jobType: item.format === "REEL" ? "VIDEO" : "IMAGE",
                                  topicOverride: item.headline,
                                  openBrowser: false,
                                }),
                              });
                              const d = await res.json();
                              if (d.ok) {
                                setNotice(`Queued Gemini ${d.job.jobType} job (${d.job.status}).`);
                                setActiveTab("GEMINI_QUEUE");
                                await loadFeed(selectedBrandId);
                              }
                            }}
                          >
                            ✦ Generate with Gemini
                          </button>
                          <button
                            type="button"
                            className="action-btn-small"
                            onClick={async () => {
                              const res = await fetch("/api/gemini/jobs", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  businessProfileId: item.businessProfileId,
                                  dailyContentItemId: item.id,
                                  jobType: "VIDEO",
                                  topicOverride: `Animate visual for: ${item.headline}`,
                                  durationSeconds: 8,
                                  openBrowser: false,
                                }),
                              });
                              const d = await res.json();
                              if (d.ok) {
                                setNotice(`Queued Gemini animation job (${d.job.status}).`);
                                setActiveTab("GEMINI_QUEUE");
                                await loadFeed(selectedBrandId);
                              }
                            }}
                          >
                            ▶ Animate Image
                          </button>
                          <button
                            type="button"
                            className="action-btn-small"
                            onClick={() => {
                              void navigator.clipboard?.writeText(`${item.caption}\n\n${item.hashtags.join(" ")}`);
                              setNotice("Caption and hashtags copied.");
                            }}
                          >
                            ⎘ Copy Caption
                          </button>
                          {item.mediaIds.length > 1 ? (
                            <a
                              className="action-btn-small"
                              href={`/api/daily-content/carousel-zip?ids=${encodeURIComponent(item.mediaIds.join(","))}`}
                              download
                            >
                              ⬇ ZIP ({item.mediaIds.length})
                            </a>
                          ) : firstUrl ? (
                            <a className="action-btn-small" href={firstUrl} download>
                              ⬇ Download
                            </a>
                          ) : null}
                          <button
                            type="button"
                            className="action-btn-small btn-cancel"
                            onClick={() => void handleItemAction(item.id, "delete")}
                          >
                            ✕ Delete
                          </button>
                        </div>
                      </details>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Competitor Intelligence Tab */}
      {activeTab === "COMPETITORS" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="card" style={{ padding: "16px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => void handleCompetitorAction("discover")}
            >
              🔍 Discover Similar Businesses
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void handleCompetitorAction("refresh")}
            >
              ↻ Research All Competitors
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void handleGenerateMode("competitor_research")}
            >
              ⚡ Generate From Competitor Research
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || selectedRefIds.length === 0}
              onClick={() => void handleGenerateMode("selected_references")}
              title="Select one or more reference posts below"
            >
              🎯 Generate From Selected ({selectedRefIds.length})
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void handleGenerateMode("new_concept")}
            >
              ✦ New Creative Concept
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => void handleGenerateMode("design_variations")}
            >
              ⧉ Design Variations
            </button>
            <div style={{ display: "flex", gap: "6px", flex: "1 1 260px" }}>
              <input
                type="url"
                className="text-input"
                placeholder="Add Competitor URL (e.g. https://www.instagram.com/dotphisolutions/)"
                value={newCompUrl}
                onChange={(e) => setNewCompUrl(e.target.value)}
              />
              <button
                type="button"
                className="btn-secondary"
                disabled={!newCompUrl.trim() || busy}
                onClick={() => {
                  void handleCompetitorAction("add_url", { url: newCompUrl });
                  setNewCompUrl("");
                }}
              >
                + Add
              </button>
            </div>
          </div>

          {/* Competitor List */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "12px" }}>
            {competitors.map((comp) => (
              <div key={comp.id} className="card" style={{ padding: "14px", display: "flex", flexDirection: "column", gap: "6px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{comp.name}</strong>
                  <span className="badge">{comp.verificationStatus}</span>
                </div>
                <div style={{ fontSize: "11px", color: "#38bdf8", wordBreak: "break-all" }}>
                  <a href={comp.profileUrl} target="_blank" rel="noreferrer">{comp.profileUrl}</a>
                </div>
                <div style={{ fontSize: "11px", color: "#94a3b8" }}>
                  {comp.category} · {comp.platform} · Relevance {comp.relevanceScore}% · Posts: {comp.postCount}
                </div>
                <div style={{ fontSize: "11px", color: "#cbd5e1" }}>
                  Services: {comp.services.join(", ") || "—"}
                </div>
                <div style={{ display: "flex", gap: "4px", marginTop: "6px", flexWrap: "wrap" }}>
                  <button type="button" className="action-btn-small" onClick={() => void handleCompetitorAction("update_status", { competitorId: comp.id, statusAction: "approve" })}>
                    Approve
                  </button>
                  <button type="button" className="action-btn-small" onClick={() => void handleCompetitorAction("update_status", { competitorId: comp.id, statusAction: "pin" })}>
                    Pin
                  </button>
                  <button type="button" className="action-btn-small" onClick={() => void handleCompetitorAction("update_status", { competitorId: comp.id, statusAction: "exclude" })}>
                    Exclude
                  </button>
                  <button type="button" className="action-btn-small btn-cancel" onClick={() => void handleCompetitorAction("update_status", { competitorId: comp.id, statusAction: "remove" })}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Creative Patterns & Reference Content */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
            <div className="card" style={{ padding: "14px" }}>
              <h3 style={{ marginBottom: "8px", fontSize: "14px" }}>Creative Pattern Library ({patterns.length})</h3>
              {patterns.map((p) => (
                <div key={p.id} style={{ padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "12px" }}>
                  <div style={{ fontWeight: 700 }}>{p.title} <span className="badge">{p.category}</span></div>
                  <div style={{ color: "#94a3b8", marginTop: "2px" }}>{p.description}</div>
                </div>
              ))}
            </div>
            <div className="card" style={{ padding: "14px" }}>
              <h3 style={{ marginBottom: "8px", fontSize: "14px" }}>Observed Reference Content ({compRefs.length})</h3>
              {compRefs.length === 0 ? (
                <div style={{ fontSize: "12px", color: "#94a3b8" }}>Click &quot;Research All Competitors&quot; to collect available public references.</div>
              ) : (
                compRefs.slice(0, 12).map((r) => {
                  const checked = selectedRefIds.includes(r.id);
                  const previewUrl = r.visualAnalysis?.previewUrl;
                  return (
                    <div key={r.id} style={{ padding: "10px 0", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "12px", display: "flex", gap: "10px", alignItems: "flex-start" }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedRefIds((prev) =>
                            checked ? prev.filter((x) => x !== r.id) : [...prev, r.id]
                          )
                        }
                        title="Select reference for generation"
                      />
                      {previewUrl && (
                        <img
                          src={previewUrl}
                          alt={r.contentType}
                          style={{ width: "64px", height: "64px", objectFit: "cover", borderRadius: "6px", flexShrink: 0 }}
                        />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700 }}>{r.competitorName || r.platform} · {r.contentType}</div>
                        <div style={{ color: "#94a3b8", overflow: "hidden", textOverflow: "ellipsis" }}>{r.captionExcerpt || r.sourceUrl}</div>
                        <div style={{ fontSize: "10px", color: "#64748b", display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", marginTop: "3px" }}>
                          <span>Evidence: {r.evidenceQuality}</span>
                          {r.visualAnalysis?.backgroundTone && <span>· {r.visualAnalysis.backgroundTone}</span>}
                          {(r.visualAnalysis?.dominantColors || []).map((c) => (
                            <span key={c} style={{ display: "inline-block", width: "10px", height: "10px", borderRadius: "2px", background: c, border: "1px solid rgba(255,255,255,0.2)" }} title={c} />
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Ideas Tab */}
      {activeTab === "IDEAS" && (
        <div className="card" style={{ padding: "14px" }}>
          <table className="data-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>Headline</th>
                <th>Category</th>
                <th>Format</th>
                <th>Freshness</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {ideas.map((idea) => (
                <tr key={idea.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{idea.headline}</div>
                    <div style={{ fontSize: "11px", color: "#94a3b8" }}>{idea.contentAngle}</div>
                  </td>
                  <td>{idea.category}</td>
                  <td>{idea.recommendedFormat}</td>
                  <td>{idea.freshness}</td>
                  <td>{idea.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Gemini Generation Queue Tab */}
      {activeTab === "GEMINI_QUEUE" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div className="card" style={{ padding: "14px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="primary-button"
              disabled={busy || !selectedBrandId}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch("/api/gemini/jobs", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      businessProfileId: selectedBrandId,
                      jobType: "IMAGE",
                      creativeMode: "PROMOTIONAL",
                      topicOverride: topicOverride.trim() || undefined,
                      openBrowser: false,
                    }),
                  });
                  const d = await res.json();
                  setNotice(d.ok ? `Prepared Gemini image prompt (${d.job.status}).` : `Error: ${d.error}`);
                  await loadFeed(selectedBrandId);
                } finally {
                  setBusy(false);
                }
              }}
            >
              ✦ Generate Image with Gemini
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !selectedBrandId}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch("/api/gemini/studio-v2", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "generate_campaign",
                      businessProfileId: selectedBrandId,
                      topicOverride: topicOverride.trim() || undefined,
                    }),
                  });
                  const d = await res.json();
                  setNotice(
                    d.ok
                      ? `V2 Campaign: "${d.campaign.selectedConcept.title}" (${d.campaign.selectedConcept.creativeStyle}) — 3 concepts evaluated, 1 image + 30s storyboard queued.`
                      : `Error: ${d.error}`
                  );
                  await loadFeed(selectedBrandId);
                } finally {
                  setBusy(false);
                }
              }}
            >
              ✨ Generate Original Campaign (V2)
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={async () => {
                const res = await fetch("/api/gemini/studio-v2", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "open_flow" }),
                });
                const d = await res.json();
                setNotice(d.ok ? `Google Flow opened (${d.status.state}).` : `Error: ${d.error}`);
              }}
            >
              ↗ Open Flow
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !selectedBrandId}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch("/api/gemini/jobs", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      businessProfileId: selectedBrandId,
                      jobType: "VIDEO",
                      topicOverride: topicOverride.trim() || undefined,
                      durationSeconds: 8,
                      openBrowser: false,
                    }),
                  });
                  const d = await res.json();
                  setNotice(d.ok ? `Prepared Gemini video prompt (${d.job.status}).` : `Error: ${d.error}`);
                  await loadFeed(selectedBrandId);
                } finally {
                  setBusy(false);
                }
              }}
            >
              ▶ Generate Video with Gemini
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !selectedBrandId}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch("/api/gemini/studio-v2", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "generate_campaign",
                      businessProfileId: selectedBrandId,
                      topicOverride: topicOverride.trim() || undefined,
                    }),
                  });
                  const d = await res.json();
                  setNotice(
                    d.ok
                      ? `V2 Campaign: "${d.campaign.selectedConcept.title}" (${d.campaign.selectedConcept.creativeStyle}) — 3 concepts evaluated, 1 image + 30s storyboard queued.`
                      : `Error: ${d.error}`
                  );
                  await loadFeed(selectedBrandId);
                } finally {
                  setBusy(false);
                }
              }}
            >
              ✨ Generate Original Campaign (V2)
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={async () => {
                const res = await fetch("/api/gemini/studio-v2", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "open_flow" }),
                });
                const d = await res.json();
                setNotice(d.ok ? `Google Flow opened (${d.status.state}).` : `Error: ${d.error}`);
              }}
            >
              ↗ Open Flow
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !selectedBrandId}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch("/api/gemini/jobs", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "prepare_30s_plus",
                      businessProfileId: selectedBrandId,
                      topicOverride: topicOverride.trim() || undefined,
                      productionMode: "PREMIUM_HYBRID",
                    }),
                  });
                  const d = await res.json();
                  setNotice(
                    d.ok
                      ? `Prepared 30s Plus Production (${d.production.sceneDurations.join("s+")}s, Presenter: ${d.production.presenter.name}, Gate: ${d.production.qualityGate.passed ? "PASS" : "CHECK"}).`
                      : `Error: ${d.error}`
                  );
                  await loadFeed(selectedBrandId);
                } finally {
                  setBusy(false);
                }
              }}
            >
              🎬 Prepare 30s Plus Production
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch("/api/gemini/jobs", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "scan_downloads" }),
                  });
                  const d = await res.json();
                  if (d.ok) {
                    setNotice(
                      `Scanned ${d.scan.downloadDir}: imported ${d.scan.imported.length} new file(s), skipped ${d.scan.skippedDuplicates} duplicate(s).`
                    );
                    await loadFeed(selectedBrandId);
                    onRefreshDashboard?.();
                  }
                } finally {
                  setBusy(false);
                }
              }}
            >
              ⬇ Import Downloaded Media
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={async () => {
                const res = await fetch("/api/gemini/browser", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "open" }),
                });
                const d = await res.json();
                setNotice(d.ok ? `Gemini Browser: ${d.status.state}` : `Error: ${d.error}`);
              }}
            >
              ↗ Open Gemini
            </button>
          </div>

          {geminiJobs.length === 0 ? (
            <div className="card" style={{ padding: "24px", textAlign: "center", color: "#94a3b8" }}>
              No Gemini browser jobs yet. Click <strong>Generate Image with Gemini</strong> or <strong>Generate Video with Gemini</strong> above.
            </div>
          ) : (
            geminiJobs.map((job) => (
              <div key={job.id} className="card" style={{ padding: "14px", display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                  <div>
                    <span className="badge active">{job.jobType}</span>{" "}
                    <span className="badge">{job.creativeMode}</span>{" "}
                    <span className="badge">{job.aspectRatio}</span>
                  </div>
                  <span className="badge">{job.status}</span>
                </div>
                <textarea
                  readOnly
                  rows={3}
                  className="text-input"
                  value={job.promptText}
                />
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="action-btn-small"
                    onClick={() => {
                      void navigator.clipboard?.writeText(job.promptText);
                      setNotice("Gemini creative prompt copied.");
                    }}
                  >
                    Copy Creative Prompt
                  </button>
                  <button
                    type="button"
                    className="action-btn-small"
                    style={{ background: "#0284c7", color: "#fff" }}
                    onClick={async () => {
                      const res = await fetch(`/api/gemini/jobs/${job.id}/action`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "open_gemini" }),
                      });
                      const d = await res.json();
                      if (d.ok) {
                        setNotice(`Opened Gemini browser (${d.job.status}).`);
                        await loadFeed(selectedBrandId);
                      }
                    }}
                  >
                    Open in Gemini
                  </button>
                  <button
                    type="button"
                    className="action-btn-small"
                    onClick={async () => {
                      await fetch(`/api/gemini/jobs/${job.id}/action`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "import_file" }),
                      });
                      setNotice("Scanned downloads for this job.");
                      await loadFeed(selectedBrandId);
                      onRefreshDashboard?.();
                    }}
                  >
                    Import Downloaded File
                  </button>
                  <button
                    type="button"
                    className="action-btn-small"
                    onClick={async () => {
                      await fetch(`/api/gemini/jobs/${job.id}/action`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: job.status === "PAUSED" ? "resume" : "pause" }),
                      });
                      await loadFeed(selectedBrandId);
                    }}
                  >
                    {job.status === "PAUSED" ? "Resume" : "Pause"}
                  </button>
                  <button
                    type="button"
                    className="action-btn-small btn-cancel"
                    onClick={async () => {
                      await fetch(`/api/gemini/jobs/${job.id}/action`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "cancel" }),
                      });
                      await loadFeed(selectedBrandId);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Structured Preview Modal */}
      {previewItem && (
        <div className="modal-backdrop" onClick={() => setPreviewItem(null)}>
          <div
            className="modal-card"
            style={{ maxWidth: "780px", width: "92vw", maxHeight: "90vh", overflowY: "auto", padding: "24px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <div>
                <span className="badge active">{previewItem.format.replace("_", " ")}</span>{" "}
                <span className="badge">{previewItem.category}</span>{" "}
                <span className="badge">{previewItem.publishingStatus}</span>
              </div>
              <button type="button" className="btn-secondary" onClick={() => setPreviewItem(null)}>
                ✕ Close
              </button>
            </div>

            <h3 style={{ marginBottom: "14px" }}>{previewItem.headline}</h3>

            {/* Media Viewer */}
            {previewItem.mediaUrls && previewItem.mediaUrls.length > 0 && (
              <div style={{ background: "#020617", borderRadius: "12px", padding: "12px", marginBottom: "16px", textAlign: "center" }}>
                {previewItem.mediaUrls[previewSlideIdx]?.endsWith(".mp4") ? (
                  <video
                    src={previewItem.mediaUrls[previewSlideIdx]}
                    controls
                    preload="metadata"
                    playsInline
                    style={{ maxHeight: "420px", width: "100%", borderRadius: "8px" }}
                  />
                ) : (
                  <img
                    src={previewItem.mediaUrls[previewSlideIdx]}
                    alt={`${previewItem.headline} slide ${previewSlideIdx + 1}`}
                    style={{ maxHeight: "420px", maxWidth: "100%", objectFit: "contain", borderRadius: "8px" }}
                  />
                )}
                {previewItem.mediaUrls.length > 1 && (
                  <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "12px", marginTop: "10px" }}>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={previewSlideIdx === 0}
                      onClick={() => setPreviewSlideIdx((i) => Math.max(0, i - 1))}
                    >
                      ← Prev Slide
                    </button>
                    <span style={{ fontSize: "12px" }}>
                      Slide {previewSlideIdx + 1} of {previewItem.mediaUrls.length}
                    </span>
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={previewSlideIdx >= previewItem.mediaUrls.length - 1}
                      onClick={() => setPreviewSlideIdx((i) => Math.min(previewItem.mediaUrls!.length - 1, i + 1))}
                    >
                      Next Slide →
                    </button>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "grid", gap: "12px", fontSize: "13px" }}>
              <div>
                <div className="field-label">Full Caption</div>
                <div style={{ whiteSpace: "pre-wrap", background: "rgba(255,255,255,0.04)", padding: "12px", borderRadius: "8px" }}>
                  {previewItem.caption}
                </div>
              </div>
              <div>
                <div className="field-label">Hashtags</div>
                <div style={{ color: "#38bdf8" }}>{previewItem.hashtags.join(" ")}</div>
              </div>
              <div>
                <div className="field-label">Scheduled Date &amp; Time</div>
                <div>{previewItem.scheduledFor ? new Date(previewItem.scheduledFor).toLocaleString() : "Not scheduled"}</div>
              </div>

              {previewItem.whyThisContent && (
                <div style={{ background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.2)", padding: "12px", borderRadius: "8px" }}>
                  <div className="field-label" style={{ color: "#38bdf8" }}>Why This Content (Research &amp; Creative Provenance)</div>
                  <div><strong>Opportunity:</strong> {previewItem.whyThisContent.selectedOpportunity}</div>
                  <div><strong>Observed Principles:</strong> {previewItem.whyThisContent.observedPrinciples?.join(" · ")}</div>
                  <div><strong>Original Adaptation:</strong> {previewItem.whyThisContent.originalAdaptation}</div>
                  <div><strong>Brand Objective:</strong> {previewItem.whyThisContent.brandObjective}</div>
                  <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "4px" }}>
                    <strong>Evidence Note:</strong> {previewItem.whyThisContent.evidenceLimitations}
                  </div>
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "18px", paddingTop: "14px", borderTop: "1px solid rgba(255,255,255,0.1)" }}>
              {(previewItem.publishingStatus === "PENDING_APPROVAL" || previewItem.publishingStatus === "DRAFT") && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={async () => {
                    await handleItemAction(previewItem.id, "approve");
                    setPreviewItem(null);
                  }}
                >
                  ✓ Approve
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setEditingItem(previewItem);
                  setEditForm({
                    headline: previewItem.headline,
                    caption: previewItem.caption,
                    hashtags: previewItem.hashtags.join(" "),
                    cta: previewItem.cta,
                    scheduledFor: previewItem.scheduledFor ? previewItem.scheduledFor.slice(0, 16) : "",
                  });
                  setPreviewItem(null);
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(`${previewItem.caption}\n\n${previewItem.hashtags.join(" ")}`);
                  setNotice("Caption copied.");
                }}
              >
                Copy Caption
              </button>
              {previewItem.mediaIds.length > 1 ? (
                <a
                  className="btn-secondary"
                  href={`/api/daily-content/carousel-zip?ids=${encodeURIComponent(previewItem.mediaIds.join(","))}`}
                  download
                >
                  Download ZIP
                </a>
              ) : previewItem.mediaUrls?.[0] ? (
                <a className="btn-secondary" href={previewItem.mediaUrls[0]} download>
                  Download Media
                </a>
              ) : null}
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  const target = previewItem;
                  setPreviewItem(null);
                  void handleOpenChromiumHandoff(target);
                }}
              >
                Publish via Chromium
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Chromium Handoff Modal */}
      {handoffData && (
        <div className="modal-backdrop" onClick={() => setHandoffData(null)}>
          <div className="modal-card" style={{ maxWidth: "620px", padding: "24px" }} onClick={(e) => e.stopPropagation()}>
            <h3>Chromium Publishing Handoff (@{handoffData.browserStatus.expectedUsername})</h3>
            <p style={{ fontSize: "12px", color: "#94a3b8" }}>
              Browser State: <strong>{handoffData.browserStatus.state}</strong> · Verified:{" "}
              <strong>{handoffData.browserStatus.verifiedUsername || "Pending login"}</strong> · Create UI:{" "}
              <strong>{handoffData.createInterfaceOpened ? "Opened" : "Instagram Home Ready"}</strong>
            </p>
            <div style={{ margin: "10px 0", fontSize: "12px" }}>
              {handoffData.checklist.map((step, i) => (
                <div key={i} style={{ marginBottom: "4px" }}>{step}</div>
              ))}
            </div>
            <label className="field-label">Local Media Path(s)</label>
            <div style={{ fontSize: "11px", fontFamily: "monospace", background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: "6px", marginBottom: "8px" }}>
              {handoffData.localFilePaths.join("\n")}
            </div>
            <label className="field-label">Ready-to-Copy Caption &amp; Hashtags</label>
            <textarea readOnly rows={5} className="text-input" value={handoffData.captionWithHashtags} />
            <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(handoffData.captionWithHashtags);
                  setNotice("Caption copied for Instagram.");
                }}
              >
                Copy Caption
              </button>
              {handoffData.carouselZipUrl ? (
                <a className="btn-secondary" href={handoffData.carouselZipUrl} download>
                  Download Carousel ZIP
                </a>
              ) : handoffData.downloadUrls[0] ? (
                <a className="btn-secondary" href={handoffData.downloadUrls[0]} download>
                  Download Media
                </a>
              ) : null}
            </div>
            <div style={{ marginTop: "14px", borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: "10px" }}>
              <label className="field-label">Record Published Instagram Permalink</label>
              <div style={{ display: "flex", gap: "8px" }}>
                <input
                  type="url"
                  className="text-input"
                  placeholder="https://www.instagram.com/p/..."
                  value={permalinkInput}
                  onChange={(e) => setPermalinkInput(e.target.value)}
                />
                <button
                  type="button"
                  className="primary-button"
                  onClick={async () => {
                    await handleItemAction(handoffData.itemId, "record_published", {
                      permalink: permalinkInput,
                    });
                    setHandoffData(null);
                  }}
                >
                  Mark Published
                </button>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "12px" }}>
              <button type="button" className="btn-secondary" onClick={() => setHandoffData(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Item Modal */}
      {editingItem && (
        <div className="modal-backdrop" onClick={() => setEditingItem(null)}>
          <div className="modal-card" style={{ maxWidth: "520px", padding: "24px" }} onClick={(e) => e.stopPropagation()}>
            <h3>Edit Daily Content Item</h3>
            <label className="field-label">Headline</label>
            <input className="text-input" value={editForm.headline} onChange={(e) => setEditForm({ ...editForm, headline: e.target.value })} />
            <label className="field-label">Caption</label>
            <textarea rows={4} className="text-input" value={editForm.caption} onChange={(e) => setEditForm({ ...editForm, caption: e.target.value })} />
            <label className="field-label">Hashtags (space separated)</label>
            <input className="text-input" value={editForm.hashtags} onChange={(e) => setEditForm({ ...editForm, hashtags: e.target.value })} />
            <label className="field-label">Scheduled Slot</label>
            <input type="datetime-local" className="text-input" value={editForm.scheduledFor} onChange={(e) => setEditForm({ ...editForm, scheduledFor: e.target.value })} />
            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "12px" }}>
              <button type="button" className="btn-secondary" onClick={() => setEditingItem(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                onClick={async () => {
                  await handleItemAction(editingItem.id, "edit", {
                    headline: editForm.headline,
                    caption: editForm.caption,
                    hashtags: editForm.hashtags.split(/\s+/).filter(Boolean),
                    cta: editForm.cta,
                  });
                  if (editForm.scheduledFor) {
                    await handleItemAction(editingItem.id, "schedule", {
                      scheduledFor: new Date(editForm.scheduledFor).toISOString(),
                    });
                  }
                  setEditingItem(null);
                }}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Business Profile Editor Modal */}
      {showProfileModal && (
        <div className="modal-backdrop" onClick={() => setShowProfileModal(false)}>
          <div className="modal-card" style={{ maxWidth: "680px", maxHeight: "88vh", overflowY: "auto", padding: "24px" }} onClick={(e) => e.stopPropagation()}>
            <h3>Edit Business Content Profile</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div>
                <label className="field-label">Business Name</label>
                <input className="text-input" value={profileDraft.name || ""} onChange={(e) => setProfileDraft({ ...profileDraft, name: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Website</label>
                <input className="text-input" value={profileDraft.website || ""} onChange={(e) => setProfileDraft({ ...profileDraft, website: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Industry</label>
                <input className="text-input" value={profileDraft.industry || ""} onChange={(e) => setProfileDraft({ ...profileDraft, industry: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Location</label>
                <input className="text-input" value={profileDraft.location || ""} onChange={(e) => setProfileDraft({ ...profileDraft, location: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Logo URL</label>
                <input className="text-input" value={profileDraft.logoUrl || ""} onChange={(e) => setProfileDraft({ ...profileDraft, logoUrl: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Visual Style</label>
                <input className="text-input" value={profileDraft.visualStyle || ""} onChange={(e) => setProfileDraft({ ...profileDraft, visualStyle: e.target.value })} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="field-label">Business Description</label>
                <textarea rows={2} className="text-input" value={profileDraft.description || ""} onChange={(e) => setProfileDraft({ ...profileDraft, description: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Target Audience</label>
                <input className="text-input" value={profileDraft.targetAudience || ""} onChange={(e) => setProfileDraft({ ...profileDraft, targetAudience: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Products &amp; Services (comma separated)</label>
                <input className="text-input" value={profileDraft.productsServices || ""} onChange={(e) => setProfileDraft({ ...profileDraft, productsServices: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Competitors</label>
                <input className="text-input" value={profileDraft.competitors || ""} onChange={(e) => setProfileDraft({ ...profileDraft, competitors: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Marketing Objectives</label>
                <input className="text-input" value={profileDraft.marketingObjectives || ""} onChange={(e) => setProfileDraft({ ...profileDraft, marketingObjectives: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Approved Offers</label>
                <input className="text-input" value={profileDraft.approvedOffers || ""} onChange={(e) => setProfileDraft({ ...profileDraft, approvedOffers: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Approved Pricing</label>
                <input className="text-input" value={profileDraft.approvedPricing || ""} onChange={(e) => setProfileDraft({ ...profileDraft, approvedPricing: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Content Pillars</label>
                <input className="text-input" value={profileDraft.contentPillars || ""} onChange={(e) => setProfileDraft({ ...profileDraft, contentPillars: e.target.value })} />
              </div>
              <div>
                <label className="field-label">Content Restrictions / Forbidden Claims</label>
                <input className="text-input" value={profileDraft.forbiddenClaims || ""} onChange={(e) => setProfileDraft({ ...profileDraft, forbiddenClaims: e.target.value })} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="field-label">Approved Testimonials (one per line)</label>
                <textarea rows={2} className="text-input" value={profileDraft.approvedTestimonials || ""} onChange={(e) => setProfileDraft({ ...profileDraft, approvedTestimonials: e.target.value })} />
              </div>
            </div>
            <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "14px" }}>
              <button type="button" className="btn-secondary" onClick={() => setShowProfileModal(false)}>
                Cancel
              </button>
              <button type="button" className="primary-button" onClick={() => void saveProfile()}>
                Save Business Profile
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
