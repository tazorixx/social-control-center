import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { LocalStorageAdapter, setStorageAdapter } from "@/lib/storage/adapter";
import { MediaService } from "@/lib/services/media";
import { PostService } from "@/lib/services/post";
import { PublishingPolicyService } from "@/lib/services/publishing-policy";
import { NotificationService } from "@/lib/services/notification";
import { DailyAutoPublisher } from "@/lib/services/daily-auto-publisher";
import { setEmergencyStopState } from "@/lib/publishing/emergency-stop";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
    "1f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

let uploadsDir: string;

async function makeItem(opts: { format?: string; withMedia?: boolean; scheduledFor?: string | null } = {}) {
  const media = opts.withMedia === false ? null : await MediaService.uploadMedia({ buffer: PNG, fileName: "post.png", mimeType: "image/png" });
  const now = new Date().toISOString();
  const postId = randomUUID();
  const itemId = randomUUID();
  const db = getDb();
  // Same shape Topic Mode creates: a bare PENDING_APPROVAL post with no platforms and no time.
  db.prepare(
    "INSERT INTO posts (id, title, master_content, status, tags, created_at, updated_at) VALUES (?, 'Website tips', 'Why every shop needs a website', 'PENDING_APPROVAL', '[]', ?, ?)"
  ).run(postId, now, now);
  db.exec("PRAGMA foreign_keys = OFF;");
  db.prepare(
    `INSERT INTO daily_content_items (id, business_profile_id, post_id, target_date, format, category, topic, headline, caption,
       hashtags_json, cta, media_ids_json, scheduled_for, generation_status, publishing_status, fingerprint, created_at, updated_at)
     VALUES (?, 'biz', ?, '2026-12-07', ?, 'educational', 'Website tips', 'Your shop needs a website', 'Why every shop needs a website',
       '["#Tazorixx","#WebDesign"]', 'DM us', ?, ?, 'COMPLETED', 'PENDING_APPROVAL', ?, ?, ?)`
  ).run(itemId, postId, opts.format ?? "IMAGE_POST", JSON.stringify(media ? [media.id] : []), opts.scheduledFor ?? null, itemId, now, now);
  db.exec("PRAGMA foreign_keys = ON;");
  return { itemId, postId, mediaId: media?.id };
}

describe("Daily content auto-publish (owner decision: no approval for daily posts)", () => {
  beforeEach(() => {
    initDatabase(":memory:");
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "autopub-"));
    setStorageAdapter(new LocalStorageAdapter(uploadsDir));
  });
  afterEach(() => {
    closeDatabase();
    setStorageAdapter(null);
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  });

  it("schedules a finished image post to Instagram, Facebook and LinkedIn in the next IST slot", async () => {
    const { itemId, postId, mediaId } = await makeItem();
    const now = new Date("2026-12-07T03:00:00.000Z"); // 08:30 IST
    const res = DailyAutoPublisher.sweep({ now });

    expect(res.scheduled).toHaveLength(1);
    expect(res.scheduled[0].scheduledAt).toBe("2026-12-07T04:30:00.000Z"); // 10:00 IST

    const post = PostService.getPostById(postId)!;
    expect(post.status).toBe("SCHEDULED");
    expect(post.variants!.map((v) => v.platform).sort()).toEqual(["facebook", "instagram", "linkedin"]);
    expect(JSON.parse(post.variants![0].media_ids)).toEqual([mediaId]);
    expect(post.variants![0].customized_content).toContain("#Tazorixx");

    const jobs = getDb().prepare("SELECT status FROM publishing_jobs WHERE post_id = ?").all(postId) as any[];
    expect(jobs).toHaveLength(3);
    expect(jobs.every((j) => j.status === "QUEUED")).toBe(true);

    const item = getDb().prepare("SELECT publishing_status, publishing_method FROM daily_content_items WHERE id = ?").get(itemId) as any;
    expect(item.publishing_status).toBe("SCHEDULED");
    expect(item.publishing_method).toBe("OFFICIAL_API");

    const approvals = getDb().prepare("SELECT actor FROM audit_logs WHERE entity_id = ? AND action = 'APPROVE'").all(postId) as any[];
    expect(approvals[0].actor).toMatch(/Auto-publish/);
    expect(NotificationService.list().some((n) => n.kind === "AUTO_SCHEDULED")).toBe(true);
  });

  it("puts the second item of the day in the next free slot", async () => {
    await makeItem();
    await makeItem();
    const res = DailyAutoPublisher.sweep({ now: new Date("2026-12-07T03:00:00.000Z") });
    expect(res.scheduled.map((s) => s.scheduledAt)).toEqual(["2026-12-07T04:30:00.000Z", "2026-12-07T12:30:00.000Z"]);
  });

  it("blocks publishing when the media check fails, and alerts once", async () => {
    const { postId } = await makeItem({ withMedia: false });
    DailyAutoPublisher.sweep();
    const res = DailyAutoPublisher.sweep();
    expect(res.blocked[0].reason).toMatch(/no media/);
    expect(PostService.getPostById(postId)!.status).toBe("PENDING_APPROVAL");
    expect(NotificationService.list().filter((n) => n.kind === "AUTO_PUBLISH_BLOCKED")).toHaveLength(1);
  });

  it("blocks a media file that was deleted from disk", async () => {
    const { mediaId } = await makeItem();
    const row = getDb().prepare("SELECT storage_key FROM media_assets WHERE id = ?").get(mediaId!) as any;
    fs.rmSync(path.join(uploadsDir, row.storage_key));
    const res = DailyAutoPublisher.sweep();
    expect(res.blocked[0].reason).toMatch(/missing on disk/);
  });

  it("does not auto-publish a Reel without a video", async () => {
    await makeItem({ format: "REEL" });
    expect(DailyAutoPublisher.sweep().blocked[0].reason).toMatch(/video/);
  });

  it("does nothing when auto-publish is off or the emergency stop is on", async () => {
    await makeItem();
    PublishingPolicyService.update({ autoPublishDaily: false });
    expect(DailyAutoPublisher.sweep().scheduled).toHaveLength(0);
    PublishingPolicyService.update({ autoPublishDaily: true });
    await makeItem(); // re-enabling only covers content created afterwards
    setEmergencyStopState(true, "test");
    expect(DailyAutoPublisher.sweep().scheduled).toHaveLength(0);
    setEmergencyStopState(false);
    expect(DailyAutoPublisher.sweep().scheduled).toHaveLength(1);
  });

  it("never auto-publishes content that existed before auto-publish was switched on", async () => {
    const { itemId } = await makeItem();
    getDb().prepare("UPDATE daily_content_items SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(itemId);
    expect(DailyAutoPublisher.sweep().scheduled).toHaveLength(0);
    // Turning it off and on again moves the cut-off to "now".
    PublishingPolicyService.update({ autoPublishDaily: false });
    PublishingPolicyService.update({ autoPublishDaily: true });
    expect(PublishingPolicyService.get().autoPublishSince! > "2026").toBe(true);
    await makeItem();
    expect(DailyAutoPublisher.sweep().scheduled).toHaveLength(1);
  });

  it("keeps the item's own future time when it has one", async () => {
    const own = "2026-12-09T08:00:00.000Z";
    await makeItem({ scheduledFor: own });
    const res = DailyAutoPublisher.sweep({ now: new Date("2026-12-07T03:00:00.000Z") });
    expect(res.scheduled[0].scheduledAt).toBe(own);
  });
});
