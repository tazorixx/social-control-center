"use client";

import { useCallback, useEffect, useState } from "react";
import { appendUniversalBrandLogoInstruction } from "@/lib/studio/brand-logo-prompt";
import { DailyContentManager } from "@/components/DailyContentManager";
import { CreativeStudioWorkflow } from "@/components/CreativeStudioWorkflow";

type CreationMode = "RESEARCH" | "DIRECT_PROMPT" | "VISUAL_DESIGN";
type GuidedStep = 1 | 2 | 3;

interface BrandAssetItem {
  id: string;
  brandName: string;
  assetName: string;
  hasTransparency: boolean;
  isDefault: boolean;
  usageNotes: string;
  media: { id: string; url: string; file_name: string; width: number | null; height: number | null } | null;
}

interface OpportunityItem {
  id: string;
  title: string;
  summary?: string;
  source_url?: string;
  platform?: string;
}

export function CreationStudio({
  businessProfileId,
  onRefreshFeed,
}: {
  businessProfileId: string;
  onRefreshFeed?: () => void;
}) {
  const [step, setStep] = useState<GuidedStep>(1);
  const [mode, setMode] = useState<CreationMode>("DIRECT_PROMPT");
  const [platform, setPlatform] = useState("instagram");
  const [format, setFormat] = useState("4:5");
  const [objective, setObjective] = useState("Lead Generation");

  // Mode A / B / C inputs
  const [originalPrompt, setOriginalPrompt] = useState("");
  const [caption, setCaption] = useState("");
  const [cta, setCta] = useState("");
  const [hashtags, setHashtags] = useState("");

  // Brand Logo state
  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [brandingEnabled, setBrandingEnabled] = useState(false);
  const [selectedBrandAssetId, setSelectedBrandAssetId] = useState<string>("");
  const [showLogoUpload, setShowLogoUpload] = useState(false);
  const [logoBrandName, setLogoBrandName] = useState("TAZORIXX");
  const [logoAssetName, setLogoAssetName] = useState("");
  const [logoRemoveBg, setLogoRemoveBg] = useState(false);
  const [logoIsDefault, setLogoIsDefault] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);

  // Research opportunities
  const [opportunities, setOpportunities] = useState<OpportunityItem[]>([]);
  const [selectedOppId, setSelectedOppId] = useState<string>("");
  const [researchBusy, setResearchBusy] = useState(false);

  // Daily 2-post generation
  const [dailyBusy, setDailyBusy] = useState(false);
  const [dailyNotice, setDailyNotice] = useState<string | null>(null);

  // Advanced collapsed by default
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Creation output & handoff
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedCreation, setSavedCreation] = useState<any>(null);
  const [handoffResult, setHandoffResult] = useState<{
    provider: string;
    referenceAttached?: boolean;
    manualFallbackRequired?: boolean;
    filePath?: string;
    error?: string;
  } | null>(null);

  const loadState = useCallback(async () => {
    const res = await fetch(
      `/api/studio/unified?businessProfileId=${encodeURIComponent(businessProfileId || "")}`
    );
    const json = await res.json();
    if (json.ok) {
      setBrandAssets(json.brandAssets || []);
      setOpportunities(json.opportunities || []);
      const def = (json.brandAssets || []).find((b: BrandAssetItem) => b.isDefault);
      if (def && !selectedBrandAssetId) {
        setSelectedBrandAssetId(def.id);
      }
    }
  }, [businessProfileId, selectedBrandAssetId]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const activeLogo = brandAssets.find((b) => b.id === selectedBrandAssetId) || null;
  const promptPreview = appendUniversalBrandLogoInstruction(originalPrompt, brandingEnabled && Boolean(activeLogo));

  async function handleRunResearch() {
    setResearchBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/growth/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, objective }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Research run failed.");
      setNotice("✓ Research updated with fresh opportunities.");
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Research failed.");
    } finally {
      setResearchBusy(false);
    }
  }

  async function handleUploadLogo() {
    if (!logoFile) {
      setError("Please choose a PNG, WebP, JPG, or SVG logo file.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", logoFile);
      form.append("businessProfileId", businessProfileId || "");
      form.append("brandName", logoBrandName || "Brand");
      form.append("assetName", logoAssetName || logoFile.name);
      form.append("removeBackground", String(logoRemoveBg));
      form.append("isDefault", String(logoIsDefault));

      const res = await fetch("/api/brand-assets", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Logo upload failed.");
      setNotice(
        `✓ Logo "${json.brandAsset.assetName}" uploaded${json.backgroundRemoved ? " (transparent background created)" : ""}.${json.note ? ` Note: ${json.note}` : ""}`
      );
      setLogoFile(null);
      setLogoAssetName("");
      setShowLogoUpload(false);
      setBrandingEnabled(true);
      setSelectedBrandAssetId(json.brandAsset.id);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Logo upload failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDraft() {
    if (!originalPrompt.trim()) {
      setError("Please enter your topic, prompt, or visual description first.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/studio/unified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_draft",
          businessProfileId,
          mode,
          platform,
          format,
          objective,
          originalPrompt,
          brandingEnabled: brandingEnabled && Boolean(activeLogo),
          brandAssetId: brandingEnabled && activeLogo ? activeLogo.id : null,
          caption: mode === "VISUAL_DESIGN" ? "" : caption || originalPrompt,
          cta: mode === "VISUAL_DESIGN" ? "" : cta,
          hashtags: mode === "VISUAL_DESIGN" ? "" : hashtags,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save creation.");
      setSavedCreation(json.creation);
      setStep(3);
      setNotice("✓ Creation saved as PENDING_APPROVAL. Review or send to your image/video generator below.");
      onRefreshFeed?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save creation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleHandoff(provider: "CHATGPT" | "GEMINI") {
    setBusy(true);
    setError(null);
    setHandoffResult(null);
    try {
      const res = await fetch("/api/studio/unified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: provider === "CHATGPT" ? "handoff_chatgpt" : "handoff_gemini",
          combinedPrompt: promptPreview.combinedPrompt,
          brandAssetId: brandingEnabled && activeLogo ? activeLogo.id : null,
        }),
      });
      const json = await res.json();
      setHandoffResult({ provider, ...json });
      if (json.ok) {
        setNotice(
          provider === "CHATGPT"
            ? `✓ Sent to ChatGPT${json.referenceAttached ? " with logo attached" : " (attach logo manually if needed)"}.`
            : `✓ Gemini generation completed${json.referenceAttached ? " with logo reference" : ""}.`
        );
      } else {
        setError(json.error || `${provider} handoff requires manual action.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Handoff failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateTodaysTwoPosts() {
    setDailyBusy(true);
    setDailyNotice(null);
    try {
      const res = await fetch("/api/daily-content/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessProfileId, targetCount: 2 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Daily 2-post generation failed.");
      setDailyNotice("✓ Today's 2-post daily workflow triggered. Items appear in PENDING_APPROVAL.");
      onRefreshFeed?.();
    } catch (err) {
      setDailyNotice(err instanceof Error ? `Error: ${err.message}` : "Daily generation failed.");
    } finally {
      setDailyBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      {/* Daily Generation Quick Bar */}
      <div className="card" style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <div className="eyebrow">DAILY AUTOMATION · DEFAULT TARGET: 2 POSTS / DAY</div>
          <h3 style={{ margin: "2px 0", fontSize: "15px", fontWeight: 700 }}>Daily Content Production</h3>
          <p style={{ margin: 0, fontSize: "12px", color: "var(--muted)" }}>
            Generates up to 2 original posts per day without duplicate topics. Everything stays in Pending Approval.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="primary-button"
            disabled={dailyBusy}
            onClick={() => void handleGenerateTodaysTwoPosts()}
          >
            {dailyBusy ? "Generating…" : "Generate Today's 2 Posts"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? "Hide Advanced Studio" : "Advanced & Topic Queue"}
          </button>
        </div>
      </div>

      {dailyNotice && <div className="post-notice">{dailyNotice}</div>}

      {/* 3-Step Guided Creation Studio */}
      <div className="card" style={{ padding: "20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "16px" }}>
          <div>
            <div className="eyebrow">UNIFIED CREATION STUDIO</div>
            <h2 style={{ margin: "2px 0", fontSize: "18px" }}>Create Content in 3 Steps</h2>
          </div>
          <div style={{ display: "flex", gap: "6px" }}>
            {([
              [1, "1. Choose"],
              [2, "2. Create"],
              [3, "3. Review"],
            ] as const).map(([s, label]) => (
              <button
                key={s}
                type="button"
                className={step === s ? "primary-button" : "btn-secondary"}
                style={{ padding: "6px 12px", fontSize: "12px" }}
                onClick={() => setStep(s)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {notice && <div className="post-notice" style={{ marginBottom: "12px" }}>{notice}</div>}
        {error && (
          <div style={{ background: "var(--red-soft)", border: "1px solid #fecaca", color: "var(--red)", padding: "10px 12px", borderRadius: "8px", fontSize: "12px", marginBottom: "12px" }}>
            {error}
          </div>
        )}

        {/* STEP 1: CHOOSE */}
        {step === 1 && (
          <div style={{ display: "grid", gap: "16px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
              {([
                ["RESEARCH", "Mode A — Research-based", "Find trending ideas and evidence, then turn one into an original post."],
                ["DIRECT_PROMPT", "Mode B — Direct prompt-based", "Write your exact instructions. Your original prompt is never overwritten."],
                ["VISUAL_DESIGN", "Mode C — Visual creation", "Create posters, product graphics, carousels, or thumbnails without forced captions."],
              ] as const).map(([m, title, desc]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  style={{
                    textAlign: "left",
                    padding: "14px",
                    borderRadius: "10px",
                    border: mode === m ? "2px solid var(--accent)" : "1px solid var(--line)",
                    background: mode === m ? "var(--accent-soft)" : "var(--surface)",
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "4px" }}>{title}</div>
                  <div style={{ fontSize: "12px", color: "var(--muted)" }}>{desc}</div>
                </button>
              ))}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
                <span>Platform</span>
                <select className="filter-select" value={platform} onChange={(e) => setPlatform(e.target.value)}>
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="youtube">YouTube</option>
                  <option value="x">X (Twitter)</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
                <span>Format</span>
                <select className="filter-select" value={format} onChange={(e) => setFormat(e.target.value)}>
                  <option value="4:5">Portrait Post (4:5)</option>
                  <option value="1:1">Square Post (1:1)</option>
                  <option value="9:16">Vertical Reel / Story (9:16)</option>
                  <option value="carousel">Carousel</option>
                  <option value="thumbnail">Thumbnail (16:9)</option>
                  <option value="poster">Poster / Banner</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: "4px", fontSize: "12px" }}>
                <span>Objective</span>
                <select className="filter-select" value={objective} onChange={(e) => setObjective(e.target.value)}>
                  <option value="Lead Generation">Lead Generation</option>
                  <option value="Education">Education</option>
                  <option value="Brand Awareness">Brand Awareness</option>
                  <option value="Promotion">Promotion</option>
                  <option value="Engagement">Engagement</option>
                </select>
              </label>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button type="button" className="primary-button" onClick={() => setStep(2)}>
                Continue to Create →
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: CREATE */}
        {step === 2 && (
          <div style={{ display: "grid", gap: "16px" }}>
            {mode === "RESEARCH" && (
              <div style={{ padding: "12px", borderRadius: "8px", border: "1px solid var(--line)", background: "var(--surface-subtle)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                  <strong style={{ fontSize: "13px" }}>Researched Opportunities ({opportunities.length})</strong>
                  <button type="button" className="btn-secondary" disabled={researchBusy} onClick={() => void handleRunResearch()}>
                    {researchBusy ? "Researching…" : "Find Fresh Ideas"}
                  </button>
                </div>
                {opportunities.length === 0 ? (
                  <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                    No opportunities cached yet. Click &ldquo;Find Fresh Ideas&rdquo; to gather real topic opportunities.
                  </div>
                ) : (
                  <div style={{ display: "grid", gap: "6px", maxHeight: "180px", overflowY: "auto" }}>
                    {opportunities.map((opp) => (
                      <button
                        key={opp.id}
                        type="button"
                        onClick={() => {
                          setSelectedOppId(opp.id);
                          setOriginalPrompt(opp.title + (opp.summary ? `\n\n${opp.summary}` : ""));
                        }}
                        style={{
                          textAlign: "left",
                          padding: "8px 10px",
                          borderRadius: "6px",
                          border: selectedOppId === opp.id ? "1px solid var(--accent)" : "1px solid var(--line)",
                          background: selectedOppId === opp.id ? "var(--accent-soft)" : "#fff",
                          fontSize: "12px",
                        }}
                      >
                        <strong>{opp.title}</strong>
                        {opp.source_url && (
                          <div style={{ fontSize: "11px", color: "var(--muted)" }}>Source: {opp.source_url}</div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <label style={{ display: "grid", gap: "6px", fontSize: "12px" }}>
              <strong>
                {mode === "VISUAL_DESIGN"
                  ? "Visual Description (no caption required)"
                  : "Your Original Prompt / Instructions (preserved unchanged)"}
              </strong>
              <textarea
                className="form-input"
                rows={4}
                value={originalPrompt}
                onChange={(e) => setOriginalPrompt(e.target.value)}
                placeholder={
                  mode === "VISUAL_DESIGN"
                    ? "Describe the poster, product image, thumbnail, or graphic..."
                    : "Enter your topic, concept, or exact prompt instructions..."
                }
              />
            </label>

            {/* Reusable Brand Logo Selector */}
            <div style={{ padding: "12px", borderRadius: "8px", border: "1px solid var(--line)", background: "var(--surface-subtle)", display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={brandingEnabled}
                    onChange={(e) => setBrandingEnabled(e.target.checked)}
                  />
                  Include Company Brand Logo (Dynamic Placement)
                </label>
                <button type="button" className="btn-secondary" style={{ fontSize: "11px", padding: "4px 10px" }} onClick={() => setShowLogoUpload((v) => !v)}>
                  {showLogoUpload ? "Close Logo Upload" : "+ Upload Brand Logo"}
                </button>
              </div>

              {brandingEnabled && (
                <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                  <select
                    className="filter-select"
                    style={{ minWidth: "240px" }}
                    value={selectedBrandAssetId}
                    onChange={(e) => setSelectedBrandAssetId(e.target.value)}
                  >
                    <option value="">No logo selected</option>
                    {brandAssets.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.brandName} — {b.assetName} {b.hasTransparency ? "(Transparent)" : ""} {b.isDefault ? "[Default]" : ""}
                      </option>
                    ))}
                  </select>
                  {activeLogo?.media?.url && (
                    <img
                      src={activeLogo.media.url}
                      alt={activeLogo.assetName}
                      style={{ height: "36px", maxWidth: "120px", objectFit: "contain", background: "#e2e8f0", padding: "3px", borderRadius: "4px" }}
                    />
                  )}
                </div>
              )}

              {showLogoUpload && (
                <div style={{ display: "grid", gap: "8px", padding: "10px", borderRadius: "6px", background: "#fff", border: "1px solid var(--line)" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "8px" }}>
                    <input className="form-input" placeholder="Brand name" value={logoBrandName} onChange={(e) => setLogoBrandName(e.target.value)} />
                    <input className="form-input" placeholder="Logo name (e.g. Dark Wordmark)" value={logoAssetName} onChange={(e) => setLogoAssetName(e.target.value)} />
                    <input type="file" accept="image/png,image/webp,image/jpeg,image/svg+xml" onChange={(e) => setLogoFile(e.target.files?.[0] || null)} />
                  </div>
                  <div style={{ display: "flex", gap: "14px", fontSize: "12px", flexWrap: "wrap", alignItems: "center" }}>
                    <label><input type="checkbox" checked={logoRemoveBg} onChange={(e) => setLogoRemoveBg(e.target.checked)} /> Remove solid background (preserve transparency)</label>
                    <label><input type="checkbox" checked={logoIsDefault} onChange={(e) => setLogoIsDefault(e.target.checked)} /> Set as default</label>
                    <button type="button" className="primary-button" disabled={busy} onClick={() => void handleUploadLogo()}>
                      Save Brand Logo
                    </button>
                  </div>
                </div>
              )}
            </div>

            {mode !== "VISUAL_DESIGN" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
                <input className="form-input" placeholder="Optional caption" value={caption} onChange={(e) => setCaption(e.target.value)} />
                <input className="form-input" placeholder="Optional CTA" value={cta} onChange={(e) => setCta(e.target.value)} />
                <input className="form-input" placeholder="Optional hashtags" value={hashtags} onChange={(e) => setHashtags(e.target.value)} />
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
              <button type="button" className="btn-secondary" onClick={() => setStep(1)}>← Back</button>
              <button type="button" className="primary-button" disabled={busy} onClick={() => void handleCreateDraft()}>
                {busy ? "Saving…" : "Save & Review →"}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: REVIEW */}
        {step === 3 && (
          <div style={{ display: "grid", gap: "14px" }}>
            <div style={{ padding: "12px", borderRadius: "8px", border: "1px solid var(--line)", background: "var(--surface-subtle)", fontSize: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                <strong>Final Prompt Preview</strong>
                <span className="badge draft">{savedCreation?.status || "PENDING_APPROVAL"}</span>
              </div>
              <pre style={{ whiteSpace: "pre-wrap", margin: 0, fontFamily: "inherit", fontSize: "12px" }}>
                {promptPreview.combinedPrompt || "No prompt entered yet."}
              </pre>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void navigator.clipboard?.writeText(promptPreview.combinedPrompt)}
              >
                Copy Combined Prompt
              </button>
              {activeLogo?.media?.url && (
                <a className="btn-secondary" href={activeLogo.media.url} download={activeLogo.media.file_name}>
                  Download Selected Logo
                </a>
              )}
              <button type="button" className="primary-button" disabled={busy} onClick={() => void handleHandoff("CHATGPT")}>
                Send to ChatGPT
              </button>
              <button type="button" className="primary-button" disabled={busy} onClick={() => void handleHandoff("GEMINI")}>
                Generate in Gemini
              </button>
            </div>

            {handoffResult && (
              <div className="post-notice" style={{ fontSize: "12px" }}>
                <strong>{handoffResult.provider} Handoff:</strong>{" "}
                {handoffResult.referenceAttached
                  ? "Actual logo file attached automatically."
                  : handoffResult.manualFallbackRequired
                  ? "Logo was NOT automatically attached — use Download Selected Logo above and attach it manually."
                  : handoffResult.error || "Prompt delivered."}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <button type="button" className="btn-secondary" onClick={() => setStep(2)}>← Edit Inputs</button>
              <button type="button" className="btn-secondary" onClick={() => { setSavedCreation(null); setStep(1); }}>
                Start Another Creation
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Advanced Tools (Preserves existing DailyContentManager & CreativeStudioWorkflow) */}
      {showAdvanced && (
        <div style={{ display: "grid", gap: "18px" }}>
          <DailyContentManager onRefreshDashboard={onRefreshFeed} />
          <CreativeStudioWorkflow businessProfileId={businessProfileId} onFeedRefresh={onRefreshFeed} />
        </div>
      )}
    </div>
  );
}
