import { getDb } from "@/lib/db";
import { recordAuditEvent } from "@/lib/publishing/emergency-stop";

/**
 * Owner-controlled publishing rules (stored in publishing_controls, row 'global').
 *
 * approvalMode
 *   DIRECT   – posts the owner schedules (dashboard, chatbot) go straight to SCHEDULED.
 *              Every such skip is written to the audit log.
 *   REQUIRED – any scheduled post waits in PENDING_APPROVAL until approved.
 * autoPublishDaily
 *   When true, finished daily/Topic Mode content is scheduled automatically into the
 *   next free daily slot (timezone + dailySlots), without approval.
 */
export type ApprovalMode = "DIRECT" | "REQUIRED";

export interface PublishingPolicy {
  approvalMode: ApprovalMode;
  autoPublishDaily: boolean;
  timezone: string;
  dailySlots: string[]; // "HH:MM" local times, sorted
  updatedAt: string | null;
}

const DEFAULT_POLICY: PublishingPolicy = {
  approvalMode: "DIRECT",
  autoPublishDaily: true,
  timezone: "Asia/Kolkata",
  dailySlots: ["10:00", "18:00"],
  updatedAt: null,
};

const SLOT_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export class PublishingPolicyService {
  static get(): PublishingPolicy {
    const row = getDb().prepare("SELECT * FROM publishing_controls WHERE id = 'global'").get() as any;
    if (!row) return { ...DEFAULT_POLICY };
    let slots: string[] = DEFAULT_POLICY.dailySlots;
    try {
      const parsed = JSON.parse(row.daily_slots_json ?? "[]");
      if (Array.isArray(parsed) && parsed.every((s) => typeof s === "string" && SLOT_RE.test(s)) && parsed.length > 0) {
        slots = [...parsed].sort();
      }
    } catch {
      /* keep default */
    }
    return {
      approvalMode: row.approval_mode === "REQUIRED" ? "REQUIRED" : "DIRECT",
      autoPublishDaily: row.auto_publish_daily === undefined ? true : Boolean(row.auto_publish_daily),
      timezone: row.timezone && isValidTimezone(row.timezone) ? row.timezone : DEFAULT_POLICY.timezone,
      dailySlots: slots,
      updatedAt: row.updated_at ?? null,
    };
  }

  static isDirect(): boolean {
    return this.get().approvalMode === "DIRECT";
  }

  static update(
    patch: Partial<Pick<PublishingPolicy, "approvalMode" | "autoPublishDaily" | "timezone" | "dailySlots">>,
    actor = "owner"
  ): PublishingPolicy {
    const current = this.get();
    const next = { ...current };

    if (patch.approvalMode !== undefined) {
      if (patch.approvalMode !== "DIRECT" && patch.approvalMode !== "REQUIRED") {
        throw new Error('approvalMode must be "DIRECT" or "REQUIRED".');
      }
      next.approvalMode = patch.approvalMode;
    }
    if (patch.autoPublishDaily !== undefined) {
      next.autoPublishDaily = Boolean(patch.autoPublishDaily);
    }
    if (patch.timezone !== undefined) {
      if (!isValidTimezone(patch.timezone)) throw new Error(`Unknown timezone "${patch.timezone}".`);
      next.timezone = patch.timezone;
    }
    if (patch.dailySlots !== undefined) {
      const slots = Array.from(new Set(patch.dailySlots.map((s) => String(s).trim())));
      if (slots.length === 0 || slots.length > 12 || !slots.every((s) => SLOT_RE.test(s))) {
        throw new Error("dailySlots must be 1–12 times in HH:MM (24h) format.");
      }
      next.dailySlots = slots.sort();
    }

    const now = new Date().toISOString();
    getDb()
      .prepare(
        `UPDATE publishing_controls
         SET approval_mode = ?, auto_publish_daily = ?, timezone = ?, daily_slots_json = ?, updated_at = ?
         WHERE id = 'global'`
      )
      .run(next.approvalMode, next.autoPublishDaily ? 1 : 0, next.timezone, JSON.stringify(next.dailySlots), now);

    recordAuditEvent({
      eventType: "PUBLISHING_POLICY_UPDATED",
      actor,
      entityType: "publishing_controls",
      entityId: "global",
      detail: { before: current, after: next },
    });
    return { ...next, updatedAt: now };
  }
}
