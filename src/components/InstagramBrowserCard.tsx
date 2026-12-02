"use client";

import { useCallback, useEffect, useState } from "react";
import { PlatformLogo, RefreshIcon } from "./Icons";
import type { InstagramBrowserStatus, PermittedDestination } from "@/lib/instagram/browser-manager";

const STATE_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  CONNECTED: { label: "Connected", cls: "badge active" },
  NOT_CONNECTED: { label: "Not Connected", cls: "badge disconnected" },
  STARTING_BROWSER: { label: "Starting Browser", cls: "badge scheduled" },
  LOGIN_REQUIRED: { label: "Login Required", cls: "badge pending_approval" },
  LOGIN_IN_PROGRESS: { label: "Login In Progress", cls: "badge scheduled" },
  VERIFICATION_REQUIRED: { label: "Verification Required", cls: "badge pending_approval" },
  VERIFYING_ACCOUNT: { label: "Verifying Account", cls: "badge scheduled" },
  WRONG_ACCOUNT: { label: "Wrong Account", cls: "badge failed" },
  SESSION_EXPIRED: { label: "Session Expired", cls: "badge failed" },
  BROWSER_CLOSED: { label: "Browser Closed (Session Saved)", cls: "badge scheduled" },
  CONNECTION_ERROR: { label: "Connection Error", cls: "badge failed" },
};

export function InstagramBrowserCard({
  hermesConnected = false,
  onOpenWorkspace,
  showControls = false,
}: {
  hermesConnected?: boolean;
  onOpenWorkspace?: () => void;
  showControls?: boolean;
}) {
  const [status, setStatus] = useState<InstagramBrowserStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [expectedUsername, setExpectedUsername] = useState("rameshgaytonde7");
  const [competitorInput, setCompetitorInput] = useState("");
  const [searchInput, setSearchInput] = useState("");

  const refreshStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/instagram/browser/status", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.ok) {
        setStatus(data);
        if (data.expectedUsername) setExpectedUsername(data.expectedUsername);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  async function callBrowserApi(endpoint: string, payload?: Record<string, unknown>) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/instagram/browser/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Browser ${endpoint} failed`);
      }
      setStatus(data);
      if (data.state === "CONNECTED" && showConnectModal) {
        setShowConnectModal(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Browser action failed");
    } finally {
      setBusy(false);
    }
  }

  async function openDest(destination: PermittedDestination, extra?: Record<string, string>) {
    await callBrowserApi("open", { destination, ...extra });
  }

  const badge = STATE_BADGE_MAP[status?.state || "NOT_CONNECTED"] ?? {
    label: status?.state || "NOT_CONNECTED",
    cls: "badge disconnected",
  };

  return (
    <>
      <div className="account-card-full" data-testid="instagram-research-browser-card">
        <div>
          <div className="account-card-header">
            <div className="account-platform-title">
              <div className="account-platform-icon icon-instagram">
                <PlatformLogo platform="instagram" size={18} />
              </div>
              <div>
                <strong>Instagram Research Browser</strong>
                <span style={{ display: "block", fontSize: "11px", color: "var(--muted)" }}>
                  @{status?.verifiedUsername || status?.expectedUsername || "rameshgaytonde7"} · Dedicated Chromium
                </span>
              </div>
            </div>
            <span className={badge.cls} data-testid="ig-browser-state-badge">
              {badge.label}
            </span>
          </div>

          <div className="account-meta-list">
            <div className="account-meta-item">
              <span>Account Status</span>
              <strong>{status?.state || "NOT_CONNECTED"}</strong>
            </div>
            <div className="account-meta-item">
              <span>Browser Process</span>
              <strong style={{ color: status?.browserRunning ? "var(--green)" : "var(--muted)" }}>
                {status?.browserRunning ? "Running (Headed / Local)" : "Stopped (Session Preserved)"}
              </strong>
            </div>
            <div className="account-meta-item">
              <span>Isolated Profile</span>
              <strong style={{ fontSize: "10px" }}>{status?.profileDir || "D:\\Hermes\\instagram-research-profile"}</strong>
            </div>
            <div className="account-meta-item">
              <span>Hermes Integration</span>
              <strong style={{ color: hermesConnected ? "var(--green)" : "var(--muted)" }}>
                {hermesConnected ? "Connected · browser_cdp" : status?.browserRunning ? "CDP Ready (127.0.0.1:9229)" : "Standby"}
              </strong>
            </div>
            <div className="account-meta-item">
              <span>Last Verified</span>
              <strong>{status?.lastCheckedAt ? new Date(status.lastCheckedAt).toLocaleString() : "Never"}</strong>
            </div>
            <div className="account-meta-item">
              <span>Capabilities</span>
              <strong style={{ fontSize: "10px" }}>
                {status?.state === "CONNECTED"
                  ? "Explore, Reels, Competitors, Saved, Comments, Video"
                  : "Comments & Local Video Ready (Login for Live Browser)"}
              </strong>
            </div>
          </div>

          {(status?.lastError || errorMsg) && (
            <div style={{ marginTop: "8px", padding: "8px 10px", background: "var(--red-soft)", border: "1px solid #fecaca", borderRadius: "7px", fontSize: "11px", color: "#991b1b" }}>
              {errorMsg || status?.lastError}
            </div>
          )}

          {status?.state === "SESSION_EXPIRED" && (
            <div style={{ marginTop: "8px", padding: "8px 10px", background: "var(--amber-soft)", border: "1px solid #fde68a", borderRadius: "7px", fontSize: "11px", color: "#92400e" }}>
              Session expired. Click <strong>Reconnect</strong> to sign in again inside Chromium.
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn-primary"
            style={{ flex: 1 }}
            onClick={() => setShowConnectModal(true)}
            disabled={busy}
          >
            {status?.state === "CONNECTED" || status?.state === "BROWSER_CLOSED" ? "Reconnect" : "Connect Instagram"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void callBrowserApi("verify")}
            disabled={busy || loading}
            title="Check Instagram connection"
          >
            <RefreshIcon size={13} /> Check
          </button>
          {onOpenWorkspace && (
            <button type="button" className="btn-secondary" onClick={onOpenWorkspace}>
              Workspace →
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            style={{ color: "#dc2626" }}
            onClick={() => void callBrowserApi("disconnect")}
            disabled={busy}
          >
            Disconnect
          </button>
        </div>

        {showControls && (
          <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: "1px solid var(--line-subtle)", display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <button type="button" className="btn-secondary" style={{ padding: "5px 10px", fontSize: "11px" }} disabled={busy} onClick={() => void openDest("home")}>
                Open Home
              </button>
              <button type="button" className="btn-secondary" style={{ padding: "5px 10px", fontSize: "11px" }} disabled={busy} onClick={() => void openDest("explore")}>
                Open Explore
              </button>
              <button type="button" className="btn-secondary" style={{ padding: "5px 10px", fontSize: "11px" }} disabled={busy} onClick={() => void openDest("reels")}>
                Open Reels
              </button>
              <button type="button" className="btn-secondary" style={{ padding: "5px 10px", fontSize: "11px" }} disabled={busy} onClick={() => void openDest("saved")}>
                Open Saved
              </button>
              <button type="button" className="btn-secondary" style={{ padding: "5px 10px", fontSize: "11px" }} disabled={busy || !status?.browserRunning} onClick={() => void callBrowserApi("close")}>
                Close Browser
              </button>
            </div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <input
                type="text"
                className="form-input"
                style={{ flex: 1, minWidth: "150px", padding: "6px 10px", fontSize: "12px" }}
                placeholder="Search hashtag/topic…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <button type="button" className="btn-secondary" style={{ padding: "6px 10px", fontSize: "11px" }} disabled={busy || !searchInput.trim()} onClick={() => void openDest("search", { query: searchInput })}>
                Open Search
              </button>
              <input
                type="text"
                className="form-input"
                style={{ flex: 1, minWidth: "150px", padding: "6px 10px", fontSize: "12px" }}
                placeholder="Competitor @handle…"
                value={competitorInput}
                onChange={(e) => setCompetitorInput(e.target.value)}
              />
              <button type="button" className="btn-secondary" style={{ padding: "6px 10px", fontSize: "11px" }} disabled={busy || !competitorInput.trim()} onClick={() => void openDest("competitor", { competitorHandle: competitorInput })}>
                Open Competitor
              </button>
            </div>
          </div>
        )}
      </div>

      {/* CONNECT INSTAGRAM POPUP MODAL */}
      {showConnectModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ig-connect-modal-title"
          onClick={() => !busy && setShowConnectModal(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "460px" }}>
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div className="account-platform-icon icon-instagram" style={{ width: "30px", height: "30px" }}>
                  <PlatformLogo platform="instagram" size={16} />
                </div>
                <h3 id="ig-connect-modal-title">Connect Instagram Research Browser</h3>
              </div>
              <button className="modal-close-btn" onClick={() => setShowConnectModal(false)} aria-label="Close modal">
                ×
              </button>
            </div>

            <div className="modal-body">
              <div className="form-group">
                <label className="form-label" htmlFor="ig-expected-username">
                  Expected Instagram Username
                </label>
                <input
                  id="ig-expected-username"
                  type="text"
                  className="form-input"
                  value={expectedUsername}
                  onChange={(e) => setExpectedUsername(e.target.value)}
                  placeholder="rameshgaytonde7"
                />
              </div>

              <div style={{ padding: "10px 12px", background: "var(--surface-subtle)", border: "1px solid var(--line)", borderRadius: "8px", fontSize: "12px", color: "var(--ink-secondary)", lineHeight: 1.55, marginBottom: "12px" }}>
                <strong>Secure Direct Login:</strong> Your Instagram password and OTP are never entered or stored in this dashboard. Clicking <strong>Connect with Chromium</strong> opens the official Instagram login page in a dedicated local Chromium profile (<code>D:\Hermes\instagram-research-profile</code>) isolated from your personal browser.
              </div>

              {status && (
                <div style={{ fontSize: "12px", color: "var(--muted)", marginBottom: "8px" }}>
                  Current state: <strong>{status.state}</strong>
                  {busy ? " · Launching dedicated Chromium…" : ""}
                </div>
              )}

              {errorMsg && (
                <div style={{ padding: "8px 10px", background: "var(--red-soft)", border: "1px solid #fecaca", borderRadius: "7px", fontSize: "12px", color: "#991b1b" }}>
                  {errorMsg}
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button type="button" className="btn-secondary" onClick={() => setShowConnectModal(false)} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void callBrowserApi("connect", { expectedUsername })}
                disabled={busy}
              >
                {busy ? "Connecting…" : "Connect with Chromium"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
