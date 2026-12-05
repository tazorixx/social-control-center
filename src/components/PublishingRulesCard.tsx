"use client";

import { useCallback, useEffect, useState } from "react";

interface Policy {
  approvalMode: "DIRECT" | "REQUIRED";
  autoPublishDaily: boolean;
  timezone: string;
  dailySlots: string[];
  updatedAt: string | null;
}

/** Settings card for the owner's publishing rules (Phase 1). */
export default function PublishingRulesCard() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [slotsInput, setSlotsInput] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/publishing/policy", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to load publishing rules.");
      setPolicy(data.policy);
      setSlotsInput(data.policy.dailySlots.join(", "));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to load publishing rules.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(patch: Partial<Policy>) {
    setSaving(true);
    setNotice("");
    try {
      const res = await fetch("/api/publishing/policy", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to save.");
      setPolicy(data.policy);
      setSlotsInput(data.policy.dailySlots.join(", "));
      setNotice("✓ Saved.");
    } catch (err) {
      setNotice(err instanceof Error ? `Error: ${err.message}` : "Failed to save.");
    } finally {
      setSaving(false);
    }
  }

  if (!policy) {
    return (
      <div className="surface-card" style={{ marginBottom: "18px" }}>
        <p>{notice || "Loading publishing rules…"}</p>
      </div>
    );
  }

  const direct = policy.approvalMode === "DIRECT";

  return (
    <div className="surface-card" style={{ marginBottom: "18px" }} data-testid="publishing-rules-card">
      <div className="card-heading">
        <div>
          <h3>Publishing Rules</h3>
          <p>How posts move from created to scheduled. Every automatic step is recorded in the audit log.</p>
        </div>
        <span className="card-icon">⚖</span>
      </div>

      <div className="capability-list">
        <div className="capability-row" style={{ alignItems: "center", gap: "12px" }}>
          <span>
            <strong>Direct scheduling</strong>
            <br />
            <small>
              {direct
                ? "ON: posts you schedule (dashboard or chatbot) are queued straight away, without an approval step."
                : "OFF: every scheduled post waits in Pending Approval until you approve it."}
            </small>
          </span>
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            aria-pressed={direct}
            onClick={() => void save({ approvalMode: direct ? "REQUIRED" : "DIRECT" })}
          >
            {direct ? "Turn off" : "Turn on"}
          </button>
        </div>

        <div className="capability-row" style={{ alignItems: "center", gap: "12px" }}>
          <span>
            <strong>Auto-publish daily content</strong>
            <br />
            <small>
              {policy.autoPublishDaily
                ? "ON: finished daily / Topic Mode content is scheduled automatically to every platform its format allows. Content with missing or wrong media is blocked."
                : "OFF: finished daily content waits for you in Pending Approval."}
            </small>
          </span>
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            aria-pressed={policy.autoPublishDaily}
            onClick={() => void save({ autoPublishDaily: !policy.autoPublishDaily })}
          >
            {policy.autoPublishDaily ? "Turn off" : "Turn on"}
          </button>
        </div>

        <div className="capability-row" style={{ alignItems: "center", gap: "12px" }}>
          <span>
            <strong>Daily posting times</strong>
            <br />
            <small>Used when no time is given ({policy.timezone}). 24-hour format, comma separated.</small>
          </span>
          <span style={{ display: "flex", gap: "8px" }}>
            <input
              aria-label="Daily posting times"
              value={slotsInput}
              onChange={(e) => setSlotsInput(e.target.value)}
              style={{ width: "140px" }}
            />
            <button
              type="button"
              className="btn-secondary"
              disabled={saving}
              onClick={() =>
                void save({
                  dailySlots: slotsInput
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            >
              Save
            </button>
          </span>
        </div>
      </div>
      {notice && <p style={{ marginTop: "10px", fontSize: "12px" }}>{notice}</p>}
    </div>
  );
}
