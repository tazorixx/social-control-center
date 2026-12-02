import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";

export function recordAuditEvent(params: {
  eventType: string;
  actor?: string;
  entityType: string;
  entityId?: string | null;
  detail?: Record<string, unknown>;
}) {
  const db = getDb();
  db.prepare(`
    INSERT INTO audit_events (id, event_type, actor, entity_type, entity_id, detail_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(),
    params.eventType,
    params.actor || "system",
    params.entityType,
    params.entityId ?? null,
    JSON.stringify(params.detail || {}),
    new Date().toISOString()
  );
}

export function getEmergencyStopState(customDb?: DatabaseSync): { active: boolean; reason: string; updatedAt: string | null } {
  const db = customDb ?? getDb();
  const row = db.prepare("SELECT * FROM publishing_controls WHERE id = 'global'").get() as any;
  return {
    active: Boolean(row?.emergency_stop),
    reason: row?.reason || "",
    updatedAt: row?.updated_at ?? null,
  };
}

export function setEmergencyStopState(active: boolean, reason = ""): { active: boolean; reason: string; updatedAt: string } {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO publishing_controls (id, emergency_stop, reason, updated_at)
    VALUES ('global', ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET emergency_stop = excluded.emergency_stop, reason = excluded.reason, updated_at = excluded.updated_at
  `).run(active ? 1 : 0, reason, now);

  recordAuditEvent({
    eventType: active ? "EMERGENCY_STOP_ENABLED" : "EMERGENCY_STOP_DISABLED",
    actor: "user",
    entityType: "publishing_controls",
    entityId: "global",
    detail: { active, reason },
  });

  return { active, reason, updatedAt: now };
}
