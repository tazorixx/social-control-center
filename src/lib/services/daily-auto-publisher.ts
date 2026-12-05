import fs from "node:fs";
import { getDb } from "@/lib/db";
import { getStorageAdapter } from "@/lib/storage/adapter";
import { PostService, type SocialPlatform } from "@/lib/services/post";
import { ApprovalService } from "@/lib/services/approval";
import { PublishingPolicyService } from "@/lib/services/publishing-policy";
import { NotificationService } from "@/lib/services/notification";
import { pickNextSlot } from "@/lib/services/slot-picker";
import { getEmergencyStopState } from "@/lib/publishing/emergency-stop";

/**
 * Owner decision (Phase 1): finished daily / Topic Mode content publishes without approval.
 *
 * Each sweep takes daily_content_items whose generation is COMPLETED and that still wait in
 * PENDING_APPROVAL, and for each one:
 *   1. checks the media really exists (missing, deleted or wrong-type media blocks publishing),
 *   2. targets every platform the format can go to,
 *   3. picks the item's own time if it is in the future, else the next free daily slot (IST),
 *   4. approves + schedules the post as "Auto-publish (daily content policy)" (audit-logged),
 *   5. leaves an alert for the owner.
 */

export const AUTO_PUBLISH_ACTOR = "Auto-publish (daily content policy)";

type DailyFormat = "IMAGE_POST" | "CAROUSEL" | "REEL" | "STORY";

/** Platforms each format can be published to through the official APIs. */
export const PLATFORMS_BY_FORMAT: Record<DailyFormat, SocialPlatform[]> = {
  IMAGE_POST: ["instagram", "facebook", "linkedin"], // YouTube only accepts video
  CAROUSEL: ["instagram", "facebook", "linkedin"],
  REEL: ["instagram", "facebook", "youtube", "linkedin"],
  STORY: [], // Stories are not auto-published; they stay for manual posting
};

export interface SweepResult {
  scheduled: Array<{ itemId: string; postId: string; scheduledAt: string; platforms: SocialPlatform[] }>;
  blocked: Array<{ itemId: string; reason: string }>;
  skipped: Array<{ itemId: string; reason: string }>;
}

interface DailyItemRow {
  id: string;
  post_id: string | null;
  format: DailyFormat;
  topic: string;
  headline: string;
  caption: string;
  hashtags_json: string;
  media_ids_json: string;
  scheduled_for: string | null;
}

function parseJsonArray(raw: string | null | undefined): string[] {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Returns a reason string when the media cannot be published, otherwise null. */
function checkMedia(format: DailyFormat, mediaIds: string[]): string | null {
  if (mediaIds.length === 0) return "no media attached";
  const db = getDb();
  const storage = getStorageAdapter();
  for (const id of mediaIds) {
    const row = db.prepare("SELECT * FROM media_assets WHERE id = ?").get(id) as any;
    if (!row) return `media ${id} not found`;
    if (row.deleted_at) return `media "${row.file_name}" is in the trash`;
    const filePath = (row.storage_key && storage.getFilePath(row.storage_key)) || row.file_path;
    if (!filePath || !fs.existsSync(/*turbopackIgnore: true*/ filePath)) return `media file "${row.file_name}" is missing on disk`;
    if (Number(row.file_size_bytes) <= 0) return `media "${row.file_name}" is empty`;
  }
  const mimes = mediaIds.map(
    (id) => String((db.prepare("SELECT mime_type FROM media_assets WHERE id = ?").get(id) as any)?.mime_type || "")
  );
  if (format === "REEL" && !mimes.some((m) => m.startsWith("video/"))) return "a Reel needs a video file";
  if ((format === "IMAGE_POST" || format === "CAROUSEL") && !mimes.every((m) => m.startsWith("image/"))) {
    return "an image post can only contain images";
  }
  return null;
}

function activeAccountId(platform: SocialPlatform): string | null {
  const row = getDb()
    .prepare("SELECT id FROM social_accounts WHERE platform = ? AND status = 'ACTIVE' ORDER BY updated_at DESC LIMIT 1")
    .get(platform) as { id: string } | undefined;
  return row?.id ?? null;
}

function formatLocal(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export class DailyAutoPublisher {
  static sweep(options: { now?: Date; limit?: number } = {}): SweepResult {
    const result: SweepResult = { scheduled: [], blocked: [], skipped: [] };
    const policy = PublishingPolicyService.get();
    if (!policy.autoPublishDaily) return result;
    if (getEmergencyStopState().active) return result;

    const now = options.now ?? new Date();
    const db = getDb();
    const items = db
      .prepare(
        `SELECT id, post_id, format, topic, headline, caption, hashtags_json, media_ids_json, scheduled_for
         FROM daily_content_items
         WHERE generation_status = 'COMPLETED' AND publishing_status = 'PENDING_APPROVAL' AND post_id IS NOT NULL
           AND created_at >= ?
         ORDER BY created_at ASC
         LIMIT ?`
      )
      .all(policy.autoPublishSince ?? "", options.limit ?? 10) as unknown as DailyItemRow[];

    for (const item of items) {
      try {
        this.processItem(item, policy, now, result);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        result.skipped.push({ itemId: item.id, reason });
        NotificationService.notify({
          kind: "AUTO_PUBLISH_ERROR",
          severity: "ERROR",
          title: `Could not auto-schedule "${item.topic}"`,
          body: reason,
          entityType: "daily_content_item",
          entityId: item.id,
          dedupeKey: `auto-publish-error:${item.id}:${reason}`,
        });
      }
    }
    return result;
  }

  private static processItem(
    item: DailyItemRow,
    policy: ReturnType<typeof PublishingPolicyService.get>,
    now: Date,
    result: SweepResult
  ): void {
    const db = getDb();
    const post = PostService.getPostById(item.post_id!);
    if (!post) {
      result.skipped.push({ itemId: item.id, reason: "linked post no longer exists" });
      return;
    }
    if (post.status !== "DRAFT" && post.status !== "PENDING_APPROVAL") {
      // Already handled by the owner (approved, rejected, scheduled, archived…).
      result.skipped.push({ itemId: item.id, reason: `post is ${post.status}` });
      return;
    }

    const platforms = PLATFORMS_BY_FORMAT[item.format] ?? [];
    if (platforms.length === 0) {
      result.skipped.push({ itemId: item.id, reason: `${item.format} is not auto-published` });
      NotificationService.notify({
        kind: "AUTO_PUBLISH_SKIPPED",
        severity: "INFO",
        title: `"${item.topic}" (${item.format}) needs manual posting`,
        body: "Stories are not published automatically.",
        entityType: "daily_content_item",
        entityId: item.id,
        dedupeKey: `auto-publish-skipped:${item.id}`,
      });
      return;
    }

    const mediaIds = parseJsonArray(item.media_ids_json);
    const mediaProblem = checkMedia(item.format, mediaIds);
    if (mediaProblem) {
      result.blocked.push({ itemId: item.id, reason: mediaProblem });
      NotificationService.notify({
        kind: "AUTO_PUBLISH_BLOCKED",
        severity: "WARNING",
        title: `Not published: "${item.topic}"`,
        body: `Blocked by the media check: ${mediaProblem}. Fix it in the Media Library or Daily Content, and it will be scheduled automatically.`,
        entityType: "daily_content_item",
        entityId: item.id,
        dedupeKey: `auto-publish-blocked:${item.id}:${mediaProblem}`,
      });
      return;
    }

    const hashtags = parseJsonArray(item.hashtags_json).filter((h) => h.startsWith("#"));
    const baseCaption = (item.caption || post.master_content || item.topic).trim();
    const caption = hashtags.length && !hashtags.every((h) => baseCaption.includes(h))
      ? `${baseCaption}\n\n${hashtags.join(" ")}`
      : baseCaption;

    // Time: the item's own future time, otherwise the next free daily slot.
    let scheduledAt: string;
    if (item.scheduled_for && new Date(item.scheduled_for).getTime() > now.getTime() + 5 * 60_000) {
      scheduledAt = new Date(item.scheduled_for).toISOString();
    } else {
      const taken = (
        db.prepare("SELECT scheduled_at FROM posts WHERE status = 'SCHEDULED' AND scheduled_at IS NOT NULL").all() as Array<{
          scheduled_at: string;
        }>
      ).map((r) => r.scheduled_at);
      const slot = pickNextSlot({ now, timezone: policy.timezone, slots: policy.dailySlots, taken });
      if (!slot) throw new Error("No free posting slot in the next 30 days.");
      scheduledAt = slot.toISOString();
    }

    // Replace the post's platforms with the ones this format can go to.
    db.prepare("DELETE FROM post_variants WHERE post_id = ? AND platform NOT IN (" + platforms.map(() => "?").join(",") + ")")
      .run(post.id, ...platforms);
    PostService.updatePost(post.id, {
      masterContent: caption,
      scheduledAt,
      platformVariants: platforms.map((platform) => ({
        platform,
        accountId: activeAccountId(platform),
        customizedContent: caption,
        mediaIds,
        platformMetadata: {
          dailyContentItemId: item.id,
          format: item.format,
          title: item.headline || item.topic,
          aiGenerated: true,
        },
      })),
    });

    if (PostService.getPostById(post.id)!.status === "DRAFT") {
      ApprovalService.submitForApproval(post.id, AUTO_PUBLISH_ACTOR);
    }
    ApprovalService.approvePost(post.id, AUTO_PUBLISH_ACTOR);

    db.prepare(
      "UPDATE daily_content_items SET publishing_status = 'SCHEDULED', publishing_method = 'OFFICIAL_API', scheduled_for = ?, updated_at = ? WHERE id = ?"
    ).run(scheduledAt, new Date().toISOString(), item.id);

    result.scheduled.push({ itemId: item.id, postId: post.id, scheduledAt, platforms });
    NotificationService.notify({
      kind: "AUTO_SCHEDULED",
      severity: "INFO",
      title: `Scheduled: "${item.topic}"`,
      body: `${item.format.replace("_", " ").toLowerCase()} → ${platforms.join(", ")} at ${formatLocal(scheduledAt, policy.timezone)} (${policy.timezone}). Cancel it from Calendar & Publishing before then if needed.`,
      entityType: "post",
      entityId: post.id,
      dedupeKey: `auto-scheduled:${post.id}:${scheduledAt}`,
    });
  }
}
