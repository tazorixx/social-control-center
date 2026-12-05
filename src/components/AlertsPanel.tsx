"use client";

import { useCallback, useEffect, useState } from "react";

interface Alert {
  id: string;
  kind: string;
  severity: "INFO" | "WARNING" | "ERROR";
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

const SEVERITY_COLOR: Record<Alert["severity"], string> = {
  INFO: "#2563eb",
  WARNING: "#d97706",
  ERROR: "#dc2626",
};

/** Overview panel listing owner alerts: failed posts, blocked content, auto-scheduled posts. */
export default function AlertsPanel() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications?limit=15", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to load alerts.");
      setAlerts(data.notifications);
      setUnread(data.unreadCount);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load alerts.");
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function markAllRead() {
    await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    void load();
  }

  return (
    <div className="surface-card" style={{ marginBottom: "18px" }} data-testid="alerts-panel">
      <div className="card-heading">
        <div>
          <h3>Alerts {unread > 0 && <span style={{ color: SEVERITY_COLOR.ERROR }}>({unread} new)</span>}</h3>
          <p>Failed posts, blocked content and automatically scheduled posts.</p>
        </div>
        {unread > 0 && (
          <button type="button" className="btn-secondary" onClick={() => void markAllRead()}>
            Mark all read
          </button>
        )}
      </div>
      {error && <p style={{ fontSize: "12px" }}>{error}</p>}
      {!error && alerts.length === 0 && <p style={{ fontSize: "13px", color: "#64748b" }}>No alerts yet.</p>}
      <div className="capability-list">
        {alerts.map((a) => (
          <div
            key={a.id}
            className="capability-row"
            style={{ borderLeft: `3px solid ${SEVERITY_COLOR[a.severity]}`, paddingLeft: "10px", opacity: a.read_at ? 0.65 : 1 }}
          >
            <span>
              <strong>{a.title}</strong>
              <br />
              <small>{a.body}</small>
            </span>
            <small style={{ whiteSpace: "nowrap" }}>{new Date(a.created_at).toLocaleString()}</small>
          </div>
        ))}
      </div>
    </div>
  );
}
