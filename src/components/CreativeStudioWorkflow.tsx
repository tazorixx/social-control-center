"use client";

import { useCallback, useEffect, useState } from "react";

interface RefItem {
  id: string;
  bucket: "COMPETITOR" | "HIGH_PERFORMING" | "AI_CREATIVE";
  sourceUrl: string;
  creatorHandle: string;
  contentFormat: string;
  observed: { openingHook: string };
  interpretation: { creativePrinciple: string };
}

interface StudioJob {
  id: string;
  jobType: "IMAGE" | "VIDEO" | "HYBRID_REEL";
  destination: string;
  status: string;
  aspectRatio: string;
  promptText: string;
  creativeBrief: {
    packageId?: string;
    kind?: string;
    concept?: string;
    headline?: string;
    altText?: string;
    sceneNumber?: number;
    partName?: string;
    spokenDialogue?: string;
    entryFrame?: string;
    exitFrame?: string;
    accepted?: boolean;
  };
  finalMediaId: string | null;
  finalMedia: { id: string; fileName: string; url: string; durationSeconds: number | null } | null;
  errorMessage: string | null;
  errorCategory: string;
}

interface WorkflowState {
  businessProfileId: string;
  research: {
    competitorRefs: RefItem[];
    highPerformingRefs: RefItem[];
    aiCreativeRefs: RefItem[];
    totalCount: number;
  };
  latestPackage: {
    id: string;
    status: string;
    campaignConcept: string;
    masterPromptText: string;
    importedPackage: any;
    geminiJobIds: string[];
  } | null;
  jobs: StudioJob[];
  continuityAssets: Array<{ id: string; fileName: string; url: string; tags: string[] }>;
  chatgptStatus: { state: string; browserRunning: boolean; profileDir: string; lastVerifiedAt?: string | null };
  geminiStatus: { state: string; browserRunning: boolean; downloadDir: string; plusCapabilities?: { videoModels?: string[] } };
  importStats: { importedCount: number; lastImportedAt: string | null };
}

const PART_TITLES = ["Part 1 — Hook", "Part 2 — Development", "Part 3 — Solution", "Part 4 — Ending"];

export function CreativeStudioWorkflow({
  businessProfileId,
  onFeedRefresh,
}: {
  businessProfileId: string;
  onFeedRefresh?: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [state, setState] = useState<WorkflowState | null>(null);

  // Step 1 unified inputs
  const [contentType, setContentType] = useState<"IMAGE" | "VIDEO" | "BOTH">("BOTH");
  const [imageAspectRatio, setImageAspectRatio] = useState<"4:5" | "1:1" | "9:16">("4:5");
  const [imageCount, setImageCount] = useState<1 | 2>(1);
  const [smallIdea, setSmallIdea] = useState("");
  const [language, setLanguage] = useState<"en" | "hi-en" | "hi" | "mr">("hi-en");
  const [voiceGender, setVoiceGender] = useState<"AUTO" | "FEMALE" | "MALE">("AUTO");
  const [creativeStyle, setCreativeStyle] = useState("AUTO");
  const [marketingObjective, setMarketingObjective] = useState("Lead generation & brand trust");
  const [targetDurationSec, setTargetDurationSec] = useState<32 | 30>(30);

  // Step 2 ChatGPT prompt & validation
  const [masterPrompt, setMasterPrompt] = useState("");
  const [packageId, setPackageId] = useState("");
  const [importJsonText, setImportJsonText] = useState("");
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  // Step 3 Credit estimator & reviews
  const [costPerScene, setCostPerScene] = useState(10);
  const [availableCredits, setAvailableCredits] = useState(50);
  const [selectedPresenterIdx, setSelectedPresenterIdx] = useState(0);
  const [reviewChecks, setReviewChecks] = useState({ faceClothing: false, voicePronunciation: false, lipSyncSubtitles: false });
  const [imageReviewMap, setImageReviewMap] = useState<Record<string, boolean>>({});
  const [assembledResult, setAssembledResult] = useState<{ url: string; durationSeconds: number } | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [silentMode, setSilentMode] = useState(true);

  const load = useCallback(async () => {
    if (!businessProfileId) return;
    const [res, silentRes] = await Promise.all([
      fetch(`/api/studio/workflow?businessProfileId=${encodeURIComponent(businessProfileId)}`),
      fetch("/api/browser/silent-mode").catch(() => null),
    ]);
    const json = await res.json();
    if (json.ok) {
      setState(json);
      if (json.latestPackage?.masterPromptText && !masterPrompt) {
        setMasterPrompt(json.latestPackage.masterPromptText);
        setPackageId(json.latestPackage.id);
      }
    }
    if (silentRes) {
      const sj = await silentRes.json().catch(() => null);
      if (sj?.ok && typeof sj.silentMode === "boolean") setSilentMode(sj.silentMode);
    }
  }, [businessProfileId, masterPrompt]);

  useEffect(() => {
    void load();
  }, [load]);

  // Lightweight periodic ChatGPT status check while Step 2 is open
  useEffect(() => {
    if (step !== 2) return;
    const verifyLight = async () => {
      const res = await fetch("/api/chatgpt/browser?verify=1").then((r) => r.json()).catch(() => null);
      if (res?.ok && res.status) {
        setState((prev) => (prev ? { ...prev, chatgptStatus: res.status } : prev));
      }
    };
    void verifyLight();
    const timer = setInterval(() => void verifyLight(), 15_000);
    return () => clearInterval(timer);
  }, [step]);

  const callAction = async (action: string, payload?: Record<string, unknown>) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/studio/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, businessProfileId, ...payload }),
      });
      const json = await res.json();
      if (!json.ok) {
        if (Array.isArray(json.errors)) setValidationErrors(json.errors);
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

  const handlePreparePrompt = async () => {
    const res = await callAction("prepare_package", {
      contentType,
      imageAspectRatio,
      imageCount,
      smallIdea,
      language,
      voiceGender,
      creativeStyle,
      marketingObjective,
      targetDurationSec,
    });
    if (res?.masterPrompt) {
      setMasterPrompt(res.masterPrompt);
      setPackageId(res.packageId || "");
      setStep(2);
      setNotice("Master prompt prepared. Copy and paste into ChatGPT.");
    }
  };

  const handleValidateAndImport = async () => {
    setValidationErrors([]);
    if (!importJsonText.trim()) {
      setValidationErrors(["Paste the ChatGPT JSON response first."]);
      return;
    }
    const valRes = await fetch("/api/studio/workflow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "validate_package",
        businessProfileId,
        contentType,
        rawPackageJson: importJsonText,
        fourPartMode: contentType !== "IMAGE",
        requireExact30Hold: contentType !== "IMAGE" && targetDurationSec === 30,
      }),
    }).then((r) => r.json());

    if (!valRes.ok) {
      setValidationErrors(valRes.errors || ["Validation failed."]);
      return;
    }

    const res = await callAction("import_package", {
      packageId: packageId || undefined,
      rawPackageJson: importJsonText,
    });
    if (res?.ok) {
      setStep(3);
      setNotice(`Validated & imported "${res.imported?.campaignConcept}".`);
    }
  };

  const activePkgId = state?.latestPackage?.id || packageId;
  const pkgJobs = (state?.jobs || []).filter((j) => !activePkgId || j.creativeBrief?.packageId === activePkgId);
  const imageJobs = pkgJobs.filter((j) => j.jobType === "IMAGE");
  const sceneJobs = pkgJobs.filter((j) => j.jobType === "VIDEO");
  const completedCount = sceneJobs.filter((j) => j.status === "COMPLETED" && j.finalMedia).length;
  const acceptedCount = sceneJobs.filter((j) => j.status === "COMPLETED" && j.finalMedia && j.creativeBrief?.accepted).length;
  const remainingCount = Math.max(0, 4 - completedCount);
  const estimatedTotalCost = 4 * costPerScene;
  const remainingCost = remainingCount * costPerScene;
  const creditsInsufficient = remainingCost > availableCredits;

  const r = state?.research;
  const imported = state?.latestPackage?.importedPackage;
  const presenterCandidates = (state?.continuityAssets || []).filter((a) => a.tags.includes("presenter-frame"));
  const presenterRef = presenterCandidates[selectedPresenterIdx] || presenterCandidates[0];
  const exitRef = state?.continuityAssets?.find((a) => a.tags.includes("exit-frame"));
  const chatgptConnected = state?.chatgptStatus?.state === "CONNECTED";
  const geminiConnected = state?.geminiStatus?.state === "CONNECTED";
  const flowAvailable = Boolean(state?.geminiStatus?.plusCapabilities?.videoModels?.length || geminiConnected);
  const allReviewsChecked = reviewChecks.faceClothing && reviewChecks.voicePronunciation && reviewChecks.lipSyncSubtitles;

  return (
    <div className="card" style={{ padding: "18px", marginBottom: "18px", border: "1px solid #334155" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "10px" }}>
        <div>
          <div className="eyebrow">CREATIVE STUDIO · IMAGE POSTS &amp; 30S OMNI CONTINUOUS REELS</div>
          <h2 style={{ margin: "2px 0", fontSize: "18px" }}>Unified Production Workflow</h2>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button type="button" className={step === 1 ? "primary-button" : "btn-secondary"} onClick={() => setStep(1)}>
            1. Idea &amp; Research ({r?.totalCount ?? 0})
          </button>
          <button type="button" className={step === 2 ? "primary-button" : "btn-secondary"} onClick={() => setStep(2)}>
            2. ChatGPT Plan
          </button>
          <button type="button" className={step === 3 ? "primary-button" : "btn-secondary"} onClick={() => setStep(3)}>
            3. Production ({imageJobs.length} img · {completedCount}/4 vid)
          </button>
        </div>
      </div>

      {/* Account Status & Silent Browser Mode Strip */}
      <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", fontSize: "11px", color: "#94a3b8", marginBottom: "12px" }}>
        <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
          <span>ChatGPT: <strong style={{ color: chatgptConnected ? "#34d399" : "#fbbf24" }}>{state?.chatgptStatus?.state || "NOT_CONNECTED"}</strong></span>
          <span>Gemini: <strong style={{ color: geminiConnected ? "#34d399" : "#fbbf24" }}>{state?.geminiStatus?.state || "NOT_CONNECTED"}</strong></span>
          <span>Google Flow: <strong style={{ color: flowAvailable ? "#34d399" : "#94a3b8" }}>{flowAvailable ? "Available" : "Check Gemini Plus"}</strong></span>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className={silentMode ? "primary-button" : "btn-secondary"}
            style={{ fontSize: "11px", padding: "3px 8px" }}
            onClick={async () => {
              const next = !silentMode;
              const r = await fetch("/api/browser/silent-mode", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ silentMode: next }),
              }).then((x) => x.json());
              if (r?.ok) setSilentMode(r.silentMode);
            }}
          >
            Silent Browser Mode: {silentMode ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: "11px", padding: "3px 8px" }}
            onClick={() =>
              void fetch("/api/browser/silent-mode", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "show", target: "all" }),
              })
            }
          >
            Show Browser
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: "11px", padding: "3px 8px" }}
            onClick={() =>
              void fetch("/api/browser/silent-mode", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "minimize", target: "all" }),
              })
            }
          >
            Minimize Browser
          </button>
        </div>
      </div>

      {notice && <div className="post-notice" style={{ marginBottom: "12px" }}>{notice}</div>}

      {step === 1 && (
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px", marginBottom: "12px" }}>
            <div>
              <label className="field-label">Content Type</label>
              <select className="filter-select" style={{ width: "100%" }} value={contentType} onChange={(e) => setContentType(e.target.value as any)}>
                <option value="IMAGE">Image Post</option>
                <option value="VIDEO">Video Reel (4×8s)</option>
                <option value="BOTH">Both (Image + Reel)</option>
              </select>
            </div>
            {contentType !== "VIDEO" && (
              <>
                <div>
                  <label className="field-label">Image Ratio</label>
                  <select className="filter-select" style={{ width: "100%" }} value={imageAspectRatio} onChange={(e) => setImageAspectRatio(e.target.value as any)}>
                    <option value="4:5">4:5 Portrait (Default)</option>
                    <option value="1:1">1:1 Square</option>
                    <option value="9:16">9:16 Story</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Image Count</label>
                  <select className="filter-select" style={{ width: "100%" }} value={imageCount} onChange={(e) => setImageCount(Number(e.target.value) as 1 | 2)}>
                    <option value={1}>1 Image (Promo)</option>
                    <option value={2}>2 Images (Promo + Edu)</option>
                  </select>
                </div>
              </>
            )}
            <div>
              <label className="field-label">Language</label>
              <select className="filter-select" style={{ width: "100%" }} value={language} onChange={(e) => setLanguage(e.target.value as any)}>
                <option value="hi-en">Hinglish</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="mr">Marathi</option>
              </select>
            </div>
            {contentType !== "IMAGE" && (
              <>
                <div>
                  <label className="field-label">Voice</label>
                  <select className="filter-select" style={{ width: "100%" }} value={voiceGender} onChange={(e) => setVoiceGender(e.target.value as any)}>
                    <option value="AUTO">Automatic</option>
                    <option value="FEMALE">Female</option>
                    <option value="MALE">Male</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Reel Duration</label>
                  <select className="filter-select" style={{ width: "100%" }} value={targetDurationSec} onChange={(e) => setTargetDurationSec(Number(e.target.value) as 32 | 30)}>
                    <option value={32}>32s (4 × 8s scenes)</option>
                    <option value={30}>Exact 30s (Omni 8s + 6×4s → 30s trim)</option>
                  </select>
                </div>
              </>
            )}
            <div>
              <label className="field-label">Creative Style</label>
              <select className="filter-select" style={{ width: "100%" }} value={creativeStyle} onChange={(e) => setCreativeStyle(e.target.value)}>
                <option value="AUTO">Automatic</option>
                <option value="Commercial Photography">Commercial Photography</option>
                <option value="Modern Graphic Design">Modern Graphic Design</option>
                <option value="3D Product Illustration">3D Product Illustration</option>
                <option value="Cinematic Story">Cinematic Story</option>
                <option value="Visual Metaphor">Visual Metaphor</option>
              </select>
            </div>
            <div>
              <label className="field-label">Marketing Objective</label>
              <input type="text" className="text-input" value={marketingObjective} onChange={(e) => setMarketingObjective(e.target.value)} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label className="field-label">Small Creative Idea</label>
              <input
                type="text"
                className="text-input"
                placeholder="e.g. Highlight how TAZORIXX turns morning WhatsApp inquiries into tracked customer orders"
                value={smallIdea}
                onChange={(e) => setSmallIdea(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" className="btn-secondary" disabled={busy || !businessProfileId} onClick={() => void callAction("refresh_research")}>
              Refresh Research ({r?.totalCount ?? 0})
            </button>
            <button type="button" className="primary-button" disabled={busy || !businessProfileId} onClick={() => void handlePreparePrompt()}>
              Prepare Master Prompt &amp; Next →
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", padding: "10px 12px", borderRadius: "8px", background: "#0f172a88", border: "1px solid #1e293b", marginBottom: "10px", fontSize: "12px" }}>
            <div>
              <strong>ChatGPT Connection:</strong>{" "}
              <span className="badge" style={{ background: chatgptConnected ? "#10b98133" : "#f59e0b33", color: chatgptConnected ? "#34d399" : "#fbbf24" }}>
                {chatgptConnected ? "CONNECTED" : state?.chatgptStatus?.state || "NOT_CONNECTED"}
              </span>
              {state?.chatgptStatus?.lastVerifiedAt && (
                <span style={{ color: "#94a3b8", marginLeft: "8px" }}>
                  Verified: {new Date(state.chatgptStatus.lastVerifiedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button type="button" className={chatgptConnected ? "btn-secondary" : "primary-button"} disabled={busy} onClick={() => void callAction("open_chatgpt")}>
                {chatgptConnected ? "Open ChatGPT" : "Connect ChatGPT / Open Login"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy}
                onClick={async () => {
                  const res = await fetch("/api/chatgpt/browser", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "verify" }),
                  }).then((r) => r.json());
                  if (res?.ok) {
                    setState((prev) => (prev ? { ...prev, chatgptStatus: res.status } : prev));
                    setNotice(`ChatGPT verified: ${res.status?.state}`);
                  }
                }}
              >
                Verify Connection
              </button>
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "10px" }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void handlePreparePrompt()}>
              Rebuild Master Prompt
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={!masterPrompt}
              onClick={() => {
                void navigator.clipboard.writeText(masterPrompt);
                setNotice("Master prompt copied.");
              }}
            >
              Copy Master Prompt
            </button>
          </div>

          {masterPrompt && (
            <textarea className="text-input" rows={4} readOnly value={masterPrompt} style={{ width: "100%", fontFamily: "monospace", fontSize: "11px", marginBottom: "10px" }} />
          )}

          <label className="field-label">Paste ChatGPT JSON Response (validated before any credits are spent)</label>
          <textarea
            className="text-input"
            rows={5}
            placeholder='{"schemaVersion":"1.0", ...}'
            value={importJsonText}
            onChange={(e) => setImportJsonText(e.target.value)}
            style={{ width: "100%", fontFamily: "monospace", fontSize: "11px" }}
          />
          {validationErrors.length > 0 && (
            <div style={{ marginTop: "8px", padding: "10px", borderRadius: "6px", background: "#7f1d1d44", border: "1px solid #ef4444", fontSize: "12px", color: "#fecaca" }}>
              <strong>Validation Issues:</strong>
              <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
                {validationErrors.map((err, i) => <li key={i}>{err}</li>)}
              </ul>
            </div>
          )}
          <div style={{ marginTop: "8px" }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void handleValidateAndImport()}>
              Validate &amp; Import Production Plan
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div>
          {/* Image Post Cards */}
          {imageJobs.length > 0 && (
            <div style={{ marginBottom: "18px" }}>
              <h3 style={{ margin: "0 0 10px", fontSize: "15px" }}>Image Posts ({imageJobs.length})</h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "12px" }}>
                {imageJobs.map((imgJob) => {
                  const reviewed = Boolean(imageReviewMap[imgJob.id]);
                  return (
                    <div key={imgJob.id} style={{ padding: "12px", borderRadius: "8px", background: "#0f172a99", border: "1px solid #334155", fontSize: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong>{imgJob.creativeBrief?.kind === "educational" ? "Educational Image" : "Promotional Image"} ({imgJob.aspectRatio})</strong>
                        <span className="badge">{imgJob.creativeBrief?.accepted ? "APPROVED" : imgJob.status}</span>
                      </div>
                      <div style={{ color: "#cbd5e1" }}><strong>Headline:</strong> {imgJob.creativeBrief?.headline || imgJob.creativeBrief?.concept || "—"}</div>
                      {imgJob.finalMedia && (
                        <img src={imgJob.finalMedia.url} alt={imgJob.creativeBrief?.altText || "Generated image"} style={{ width: "100%", maxHeight: "260px", objectFit: "contain", borderRadius: "6px", background: "#000" }} />
                      )}
                      {imgJob.finalMedia && (
                        <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <input type="checkbox" checked={reviewed} onChange={(e) => setImageReviewMap((m) => ({ ...m, [imgJob.id]: e.target.checked }))} />
                          Reviewed: relevance, headline, spelling, logo &amp; composition
                        </label>
                      )}
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        <button type="button" className="btn-secondary" onClick={() => { void navigator.clipboard.writeText(imgJob.promptText); setNotice("Image prompt copied."); }}>
                          Copy Image Prompt
                        </button>
                        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void callAction("open_gemini", { promptText: imgJob.promptText })}>
                          Open Gemini
                        </button>
                        <button type="button" className="primary-button" disabled={busy} onClick={() => void callAction("import_downloads", { jobId: imgJob.id })}>
                          {imgJob.finalMedia ? "Replace Image" : "Import Image"}
                        </button>
                        {imgJob.finalMedia && (
                          <>
                            <a className="btn-secondary" href={imgJob.finalMedia.url} download={imgJob.finalMedia.fileName}>
                              Download
                            </a>
                            <button
                              type="button"
                              className="primary-button"
                              disabled={busy || !reviewed}
                              onClick={() => void callAction("approve_image", { jobId: imgJob.id })}
                            >
                              {imgJob.creativeBrief?.accepted ? "✓ Approved (Draft)" : "Approve Image"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Four-Part Video Reel Cards */}
          {sceneJobs.length > 0 && (
            <div>
              <h3 style={{ margin: "0 0 10px", fontSize: "15px" }}>Four-Part AI Reel ({completedCount}/4 imported)</h3>
              <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center", padding: "10px 12px", borderRadius: "8px", background: "#0f172a88", border: "1px solid #1e293b", marginBottom: "12px", fontSize: "12px" }}>
                <label>
                  Model Cost / Scene:
                  <input type="number" min={0} className="text-input" style={{ width: "68px", marginLeft: "6px" }} value={costPerScene} onChange={(e) => setCostPerScene(Number(e.target.value) || 0)} />
                </label>
                <label>
                  Available Balance:
                  <input type="number" min={0} className="text-input" style={{ width: "74px", marginLeft: "6px" }} value={availableCredits} onChange={(e) => setAvailableCredits(Number(e.target.value) || 0)} />
                </label>
                <span><strong>4-Scene Est. Total:</strong> {estimatedTotalCost} credits</span>
                <span><strong>Remaining Needed:</strong> {remainingCost} credits ({completedCount}/4 done)</span>
                {creditsInsufficient && (
                  <span style={{ color: "#f87171", fontWeight: 600 }}>
                    Insufficient balance — completed scenes preserved; resume when credits refresh.
                  </span>
                )}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px", marginBottom: "14px" }}>
                {[0, 1, 2, 3].map((idx) => {
                  const job = sceneJobs[idx];
                  const sceneSpec = imported?.videoReel?.scenes?.[idx];
                  const refImg = idx > 0 ? (exitRef || presenterRef) : null;
                  return (
                    <div key={idx} style={{ padding: "12px", borderRadius: "8px", background: "#0f172a99", border: "1px solid #334155", fontSize: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong>{PART_TITLES[idx]}</strong>
                        <span className="badge">{job?.status || "PENDING"}</span>
                      </div>
                      <div style={{ color: "#cbd5e1" }}>
                        <strong>Dialogue:</strong> {job?.creativeBrief?.spokenDialogue || sceneSpec?.spokenDialogue || "—"}
                      </div>

                      {refImg && (
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <img src={refImg.url} alt="Continuity ref" style={{ width: "44px", height: "72px", objectFit: "cover", borderRadius: "4px" }} />
                          <a className="btn-secondary" href={refImg.url} download={refImg.fileName} style={{ fontSize: "11px", padding: "4px 8px" }}>
                            Download Reference
                          </a>
                        </div>
                      )}

                      {job?.finalMedia && (
                        <video src={job.finalMedia.url} controls style={{ width: "100%", maxHeight: "220px", borderRadius: "6px", background: "#000" }} />
                      )}

                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={!job?.promptText}
                          onClick={() => {
                            void navigator.clipboard.writeText(job?.promptText || "");
                            setNotice(`Copied ${PART_TITLES[idx]} prompt.`);
                          }}
                        >
                          Copy Prompt
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={busy || creditsInsufficient}
                          onClick={() => void callAction(job?.destination === "GEMINI" ? "open_gemini" : "open_flow", { promptText: job?.promptText || "" })}
                        >
                          Open {job?.destination === "GEMINI" ? "Gemini" : "Flow"}
                        </button>
                        <button
                          type="button"
                          className="primary-button"
                          disabled={busy || !job}
                          onClick={() =>
                            void callAction("import_downloads", { jobId: job?.id }).then(async (res) => {
                              if (idx === 0 && res?.imported?.[0]?.mediaAsset?.id) {
                                await callAction("extract_continuity", { mediaAssetId: res.imported[0].mediaAsset.id, labelPrefix: "part1" });
                              }
                            })
                          }
                        >
                          {job?.finalMedia ? "Replace Scene" : "Import Video"}
                        </button>
                        {job?.finalMedia && (
                          <button
                            type="button"
                            className={job.creativeBrief?.accepted ? "primary-button" : "btn-secondary"}
                            disabled={busy}
                            onClick={() => void callAction("approve_scene", { jobId: job.id, accepted: !job.creativeBrief?.accepted })}
                          >
                            {job.creativeBrief?.accepted ? "✓ Accepted" : "Approve Scene"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {presenterCandidates.length > 1 && (
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "10px", fontSize: "12px" }}>
                  <strong>Select Presenter Reference Frame:</strong>
                  {presenterCandidates.map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      className={selectedPresenterIdx === idx ? "primary-button" : "btn-secondary"}
                      onClick={() => setSelectedPresenterIdx(idx)}
                    >
                      Frame {idx + 1}
                    </button>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", padding: "10px 12px", borderRadius: "8px", background: "#0f172a88", border: "1px solid #1e293b", marginBottom: "10px", fontSize: "12px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <input type="checkbox" checked={reviewChecks.faceClothing} onChange={(e) => setReviewChecks((p) => ({ ...p, faceClothing: e.target.checked }))} />
                  Face &amp; Clothing Continuity Verified
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <input type="checkbox" checked={reviewChecks.voicePronunciation} onChange={(e) => setReviewChecks((p) => ({ ...p, voicePronunciation: e.target.checked }))} />
                  Native Voice &amp; Pronunciation Verified
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <input type="checkbox" checked={reviewChecks.lipSyncSubtitles} onChange={(e) => setReviewChecks((p) => ({ ...p, lipSyncSubtitles: e.target.checked }))} />
                  Lip-Sync &amp; Subtitle Accuracy Verified
                </label>
              </div>

              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  className="primary-button"
                  disabled={busy || acceptedCount < 4 || !allReviewsChecked || !activePkgId}
                  onClick={() =>
                    void callAction("assemble_four_part", {
                      packageId: activePkgId,
                      sceneJobIds: sceneJobs.slice(0, 4).map((j) => j.id),
                      title: imported?.videoReel?.publishingTitle || "TAZORIXX Four-Part Reel",
                      exactThirtySeconds: targetDurationSec === 30,
                    }).then((res) => {
                      if (res?.asset?.url) {
                        setAssembledResult({ url: res.asset.url, durationSeconds: res.durationSeconds });
                        setNotice(`Final ${res.durationSeconds}s Reel assembled and saved to Media Library & Daily Content Manager.`);
                      }
                    })
                  }
                >
                  Assemble Final {targetDurationSec === 30 ? "30s" : "32s"} Reel ({acceptedCount}/4 accepted)
                </button>
                {assembledResult && (
                  <a className="btn-secondary" href={assembledResult.url} download="final-four-part-reel.mp4">
                    Download Final {assembledResult.durationSeconds}s Reel
                  </a>
                )}
              </div>
              {assembledResult && (
                <div style={{ marginTop: "12px" }}>
                  <video src={assembledResult.url} controls style={{ maxHeight: "340px", borderRadius: "8px" }} />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
