"use client";

import { useCallback, useEffect, useState } from "react";

interface GeminiAccountItem {
  id: string;
  label: string;
  emailOrHandle: string | null;
  profileDir: string;
  subscriptionTier: string;
  state: string;
  isActive: boolean;
  lastCheckedAt: string | null;
}

interface GeminiStatusPayload {
  status: {
    state: string;
    profileDir: string;
    downloadDir: string;
    browserRunning: boolean;
    cdpEndpoint: string | null;
    accountLabel: string | null;
    lastCheckedAt: string | null;
    lastError: string | null;
    quotaNote: string | null;
    capabilities: {
      imageGeneration: boolean;
      videoGeneration: boolean;
      promptAssistance: boolean;
      downloadImport: boolean;
    };
    plusCapabilities?: {
      subscriptionTier: string;
      reasoningModels: string[];
      imageModels: string[];
      videoModels: string[];
      supportedDurationsSec: number[];
      imageToVideoSupported: boolean;
      videoExtensionSupported: boolean;
      videoUpscaleSupported: boolean;
      geminiAppUsageLimitNote: string | null;
      flowDailyCredits: number | null;
      flowMonthlyCredits: number | null;
    };
  };
  accounts?: GeminiAccountItem[];
  importStats: {
    importedCount: number;
    lastImportedAt: string | null;
  };
  activeJob: { id: string; jobType: string; status: string } | null;
  pendingJobsCount: number;
}

export function GeminiBrowserCard() {
  const [data, setData] = useState<GeminiStatusPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [watermarkJobs, setWatermarkJobs] = useState<
    Array<{
      id: string;
      kind: string;
      source_file_name: string;
      status: string;
      error_message: string | null;
      attempts: number;
    }>
  >([]);

  const load = useCallback(async () => {
    const [res, jobsRes] = await Promise.all([
      fetch("/api/gemini/browser"),
      fetch("/api/gemini/jobs"),
    ]);
    const json = await res.json();
    if (json.ok) setData(json);
    const jobsJson = await jobsRes.json().catch(() => null);
    if (jobsJson?.ok && Array.isArray(jobsJson.watermarkJobs)) {
      setWatermarkJobs(jobsJson.watermarkJobs);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (action: string, extra?: Record<string, unknown>) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/gemini/browser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const json = await res.json();
      if (json.ok) {
        setNotice(`Gemini status: ${json.status?.state || "Updated"}`);
        await load();
      } else {
        setNotice(`Error: ${json.error}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const st = data?.status;
  const accounts = data?.accounts || [];
  const isConnected = st?.state === "CONNECTED";

  return (
    <div className="card" style={{ padding: "18px", marginBottom: "18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <div className="eyebrow">NO API KEY · MULTI-ACCOUNT PERSISTENT CHROMIUM</div>
          <h3 style={{ margin: "2px 0" }}>Google Gemini Accounts ({accounts.length || 1})</h3>
          <p style={{ fontSize: "12px", color: "#94a3b8", margin: 0 }}>
            Active Profile: <code>{st?.profileDir || "D:\\Hermes\\gemini-creative-profile"}</code> · Downloads:{" "}
            <code>{st?.downloadDir || "D:\\Hermes\\gemini-downloads"}</code>
          </p>
        </div>
        <span
          className="badge"
          style={{
            background: isConnected ? "#10b98133" : "#f59e0b33",
            color: isConnected ? "#34d399" : "#fbbf24",
          }}
        >
          {isConnected ? "LOGGED IN (CONNECTED)" : st?.state || "NOT_CONNECTED"}
        </span>
      </div>

      {notice && (
        <div className="post-notice" style={{ marginTop: "10px" }}>
          {notice}
        </div>
      )}
      {st?.lastError && (
        <div style={{ marginTop: "8px", fontSize: "12px", color: "#f87171" }}>
          {st.lastError}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px", marginTop: "14px", fontSize: "12px" }}>
        <div><strong>Login Status:</strong> {isConnected ? "Logged In" : st?.state || "Login Required"}</div>
        <div><strong>Image Gen:</strong> {st?.capabilities.imageGeneration ? "Available" : "Check after login"}</div>
        <div><strong>Video Gen:</strong> {st?.capabilities.videoGeneration ? "Visible in UI" : "Account dependent"}</div>
        <div><strong>Active Job:</strong> {data?.activeJob ? `${data.activeJob.jobType} (${data.activeJob.status})` : "None"}</div>
        <div><strong>Pending Jobs:</strong> {data?.pendingJobsCount ?? 0}</div>
        <div><strong>Imported Media:</strong> {data?.importStats.importedCount ?? 0}</div>
        <div><strong>Plus Tier:</strong> {st?.plusCapabilities?.subscriptionTier || "UNKNOWN"}</div>
        <div><strong>Flow Daily / Monthly:</strong> {st?.plusCapabilities?.flowDailyCredits ?? "?"} / {st?.plusCapabilities?.flowMonthlyCredits ?? "?"}</div>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "14px" }}>
        <button type="button" className="primary-button" disabled={busy} onClick={() => void act("connect")}>
          Login / Open Gemini
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void act("verify")}>
          Check Login Status
        </button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void act("disconnect")}>
          Logout / Disconnect
        </button>
      </div>

      {/* Multi-Account Switcher */}
      <div style={{ marginTop: "16px", paddingTop: "14px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "8px" }}>
          Configured Gemini Accounts (Switch Anytime)
        </div>
        <div style={{ display: "grid", gap: "8px" }}>
          {accounts.map((acc) => (
            <div
              key={acc.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                padding: "10px 12px",
                borderRadius: "8px",
                background: acc.isActive ? "rgba(56,189,248,0.10)" : "rgba(255,255,255,0.03)",
                border: acc.isActive ? "1px solid rgba(56,189,248,0.35)" : "1px solid rgba(255,255,255,0.08)",
                fontSize: "12px",
              }}
            >
              <div>
                <strong>{acc.label}</strong>{" "}
                {acc.emailOrHandle && <span style={{ color: "#94a3b8" }}>({acc.emailOrHandle})</span>}{" "}
                {acc.isActive && <span className="badge active">ACTIVE</span>}{" "}
                <span className="badge">{acc.state}</span>
                <div style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                  Profile: <code>{acc.profileDir}</code>
                </div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                {!acc.isActive && (
                  <button
                    type="button"
                    className="action-btn-small"
                    disabled={busy}
                    onClick={() => void act("switch_account", { accountId: acc.id, openAfterSwitch: true })}
                  >
                    Switch &amp; Open
                  </button>
                )}
                {acc.isActive && (
                  <button
                    type="button"
                    className="action-btn-small"
                    disabled={busy}
                    onClick={() => void act("verify")}
                  >
                    Check Login
                  </button>
                )}
                {acc.id !== "default-gemini" && (
                  <button
                    type="button"
                    className="action-btn-small btn-cancel"
                    disabled={busy}
                    onClick={() => void act("remove_account", { accountId: acc.id })}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Add Additional Gemini Account */}
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px", alignItems: "center" }}>
          <input
            type="text"
            className="text-input"
            style={{ flex: "1 1 180px" }}
            placeholder="New account label (e.g. Second Google Plus)"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
          />
          <input
            type="text"
            className="text-input"
            style={{ flex: "1 1 180px" }}
            placeholder="Optional email note (e.g. team@tazorixx.in)"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
          />
          <button
            type="button"
            className="btn-secondary"
            disabled={busy || !newLabel.trim()}
            onClick={async () => {
              await act("add_account", {
                label: newLabel.trim(),
                emailOrHandle: newEmail.trim() || null,
                openImmediately: true,
              });
              setNewLabel("");
              setNewEmail("");
            }}
          >
            + Add &amp; Login
          </button>
        </div>

        {/* Automatic Watermark Removal Activity */}
        {watermarkJobs.length > 0 && (
          <div style={{ marginTop: "14px", borderTop: "1px solid #1e293b", paddingTop: "10px" }}>
            <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: "6px" }}>
              Automatic Watermark Removal ({watermarkJobs.length})
            </div>
            <div style={{ display: "grid", gap: "6px" }}>
              {watermarkJobs.slice(0, 6).map((wj) => (
                <div
                  key={wj.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    padding: "6px 10px",
                    borderRadius: "6px",
                    background: "#0f172a88",
                    fontSize: "11px",
                  }}
                >
                  <div>
                    <strong>{wj.source_file_name}</strong> ({wj.kind}) ·{" "}
                    <span className="badge">{wj.status}</span>
                    {wj.error_message && (
                      <div style={{ color: "#f87171", marginTop: "2px" }}>{wj.error_message}</div>
                    )}
                  </div>
                  {(wj.status === "WATERMARK_PROCESSING_FAILED" ||
                    wj.status === "WATERMARK_VERIFICATION_FAILED" ||
                    wj.status === "ACTION_REQUIRED") && (
                    <button
                      type="button"
                      className="action-btn-small"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const r = await fetch("/api/gemini/jobs", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "retry_watermark", watermarkJobId: wj.id }),
                          });
                          const j = await r.json();
                          setNotice(
                            j.ok
                              ? `Retried watermark removal for ${wj.source_file_name}: ${j.watermarkJob?.status || "done"}`
                              : `Retry failed: ${j.error}`
                          );
                          await load();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Retry
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
