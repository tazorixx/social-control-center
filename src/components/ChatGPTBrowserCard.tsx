"use client";

import { useCallback, useEffect, useState } from "react";

interface ChatGPTStatus {
  state: string;
  profileDir: string;
  browserRunning: boolean;
  cdpEndpoint: string | null;
  accountLabel: string | null;
  lastVerifiedAt: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export function ChatGPTBrowserCard() {
  const [status, setStatus] = useState<ChatGPTStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (verify = false) => {
    const res = await fetch(`/api/chatgpt/browser${verify ? "?verify=1" : ""}`);
    const json = await res.json();
    if (json.ok) setStatus(json.status);
  }, []);

  useEffect(() => {
    void load(true);
    const timer = setInterval(() => {
      void load(true);
    }, 20_000);
    return () => clearInterval(timer);
  }, [load]);

  const act = async (action: string) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/chatgpt/browser", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (json.ok) {
        setStatus(json.status);
        setNotice(`ChatGPT status: ${json.status?.state || "Updated"}`);
      } else {
        setNotice(`Error: ${json.error}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const isConnected = status?.state === "CONNECTED";
  const badgeBg = isConnected
    ? "#10b98133"
    : status?.state === "CONNECTION_ERROR" || status?.state === "SESSION_EXPIRED"
      ? "#ef444433"
      : "#f59e0b33";
  const badgeColor = isConnected
    ? "#34d399"
    : status?.state === "CONNECTION_ERROR" || status?.state === "SESSION_EXPIRED"
      ? "#f87171"
      : "#fbbf24";

  return (
    <div className="card" style={{ padding: "18px", marginBottom: "18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <div className="eyebrow">NO API KEY · PERSISTENT CHROMIUM CREATIVE PLANNER</div>
          <h3 style={{ margin: "2px 0" }}>ChatGPT Account ({status?.accountLabel || "Manual Login"})</h3>
          <p style={{ fontSize: "12px", color: "#94a3b8", margin: 0 }}>
            Profile: <code>{status?.profileDir || "D:\\Hermes\\chatgpt-creative-profile"}</code> · CDP:{" "}
            <code>{status?.cdpEndpoint || "http://127.0.0.1:9231"}</code>
          </p>
        </div>
        <span className="badge" style={{ background: badgeBg, color: badgeColor }}>
          {busy ? "CHECKING" : isConnected ? "LOGGED IN (CONNECTED)" : status?.state || "NOT_CONNECTED"}
        </span>
      </div>

      {notice && (
        <div className="post-notice" style={{ marginTop: "10px" }}>
          {notice}
        </div>
      )}
      {status?.lastError && (
        <div style={{ marginTop: "8px", fontSize: "12px", color: "#f87171" }}>
          {status.lastError}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px", marginTop: "14px", fontSize: "12px" }}>
        <div><strong>Login Status:</strong> {isConnected ? "Logged In" : status?.state || "LOGIN_REQUIRED"}</div>
        <div><strong>Browser:</strong> {status?.browserRunning ? "Running" : "Closed"}</div>
        <div><strong>Last Verified:</strong> {status?.lastVerifiedAt ? new Date(status.lastVerifiedAt).toLocaleString() : "Never"}</div>
        <div><strong>Session Mode:</strong> Isolated (Instagram &amp; Gemini separate)</div>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "14px" }}>
        <button className="btn btn-primary" disabled={busy} onClick={() => act("connect")}>
          {busy ? "Checking..." : "Connect ChatGPT"}
        </button>
        <button className="btn" disabled={busy} onClick={() => act("verify")}>
          Verify Connection
        </button>
        <button className="btn" disabled={busy} onClick={() => act("open")}>
          Open ChatGPT
        </button>
        <button className="btn" disabled={busy} onClick={() => act("reconnect")}>
          Reconnect
        </button>
        <button className="btn" disabled={busy} onClick={() => act("disconnect")}>
          Disconnect Browser
        </button>
      </div>
    </div>
  );
}
