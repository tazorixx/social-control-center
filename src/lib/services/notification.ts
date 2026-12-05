import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";

/**
 * Owner alerts (failed posts, auto-scheduled content, blocked content).
 * Stored in SQLite and shown in the dashboard. Telegram delivery is added in Phase 4
 * using `delivered_telegram_at` to track what has been sent.
 */
export type NotificationSeverity = "INFO" | "WARNING" | "ERROR";

export interface NotificationRecord {
  id: string;
  kind: string;
  severity: NotificationSeverity;
  title: string;
  body: string;
  entity_type: string | null;
  entity_id: string | null;
  dedupe_key: string | null;
  created_at: string;
  read_at: string | null;
  delivered_telegram_at: string | null;
}

export class NotificationService {
  /** Creates an alert. With a dedupeKey, a second alert for the same event is ignored. */
  static notify(params: {
    kind: string;
    severity?: NotificationSeverity;
    title: string;
    body?: string;
    entityType?: string | null;
    entityId?: string | null;
    dedupeKey?: string | null;
    /** Database handle to write to (defaults to the app database). */
    db?: DatabaseSync;
  }): NotificationRecord | null {
    const db = params.db ?? getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    const result = db
      .prepare(
        `INSERT OR IGNORE INTO notifications
           (id, kind, severity, title, body, entity_type, entity_id, dedupe_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.kind,
        params.severity ?? "INFO",
        params.title.slice(0, 300),
        (params.body ?? "").slice(0, 4000),
        params.entityType ?? null,
        params.entityId ?? null,
        params.dedupeKey ?? null,
        now
      );
    if (Number(result.changes) === 0) return null;
    return db.prepare("SELECT * FROM notifications WHERE id = ?").get(id) as unknown as NotificationRecord;
  }

  static list(opts: { unreadOnly?: boolean; limit?: number } = {}): NotificationRecord[] {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const where = opts.unreadOnly ? "WHERE read_at IS NULL" : "";
    return getDb()
      .prepare(`SELECT * FROM notifications ${where} ORDER BY created_at DESC LIMIT ?`)
      .all(limit) as unknown as NotificationRecord[];
  }

  static unreadCount(): number {
    const row = getDb().prepare("SELECT COUNT(*) AS c FROM notifications WHERE read_at IS NULL").get() as any;
    return Number(row?.c ?? 0);
  }

  /** Marks the given alerts (or all, when ids is omitted) as read. */
  static markRead(ids?: string[]): number {
    const db = getDb();
    const now = new Date().toISOString();
    if (!ids) {
      return Number(db.prepare("UPDATE notifications SET read_at = ? WHERE read_at IS NULL").run(now).changes);
    }
    let changed = 0;
    const stmt = db.prepare("UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL");
    for (const id of ids) changed += Number(stmt.run(now, id).changes);
    return changed;
  }
}
