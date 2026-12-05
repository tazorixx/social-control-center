import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { PostService } from "@/lib/services/post";
import { ApprovalService } from "@/lib/services/approval";
import { PublishingPolicyService } from "@/lib/services/publishing-policy";
import { LeaseManager } from "@/worker/lease-manager";
import { pickNextSlot, zonedTimeToUtc } from "@/lib/services/slot-picker";
import { NotificationService } from "@/lib/services/notification";

const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const jobs = (postId: string) =>
  getDb().prepare("SELECT status, run_at FROM publishing_jobs WHERE post_id = ? ORDER BY run_at").all(postId) as Array<{
    status: string;
    run_at: string;
  }>;
const activeJobs = (postId: string) => jobs(postId).filter((j) => j.status === "QUEUED" || j.status === "RETRY_WAIT");
const audit = (postId: string) =>
  (getDb().prepare("SELECT action FROM audit_logs WHERE entity_id = ?").all(postId) as Array<{ action: string }>).map(
    (r) => r.action
  );

function newPost(scheduledAt: string | null = null) {
  return PostService.createPost({
    title: "Policy test",
    masterContent: "Tazorixx builds websites for local businesses.",
    platforms: ["facebook", "linkedin"],
    scheduledAt,
  });
}

describe("Publishing policy & approval safety (Phase 1)", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });
  afterEach(() => {
    closeDatabase();
  });

  it("defaults to the owner's decisions: direct scheduling, auto-publish daily, IST slots", () => {
    const policy = PublishingPolicyService.get();
    expect(policy.approvalMode).toBe("DIRECT");
    expect(policy.autoPublishDaily).toBe(true);
    expect(policy.timezone).toBe("Asia/Kolkata");
    expect(policy.dailySlots).toEqual(["10:00", "18:00"]);
  });

  it("DIRECT: a scheduled post is queued immediately and the skip is audit-logged", () => {
    const post = newPost(inHours(2));
    expect(post.status).toBe("SCHEDULED");
    expect(activeJobs(post.id)).toHaveLength(2);
    expect(audit(post.id)).toContain("DIRECT_SCHEDULE");
  });

  it("REQUIRED: a scheduled post waits for approval with no jobs, and approval queues it", () => {
    PublishingPolicyService.update({ approvalMode: "REQUIRED" });
    const post = newPost(inHours(2));
    expect(post.status).toBe("PENDING_APPROVAL");
    expect(jobs(post.id)).toHaveLength(0);

    const approved = ApprovalService.approvePost(post.id);
    expect(approved.status).toBe("SCHEDULED");
    expect(activeJobs(post.id)).toHaveLength(2);
  });

  it("REQUIRED: scheduling a draft through the editor sends it to approval instead", () => {
    PublishingPolicyService.update({ approvalMode: "REQUIRED" });
    const post = newPost();
    const updated = PostService.updatePost(post.id, { status: "SCHEDULED", scheduledAt: inHours(3) });
    expect(updated.status).toBe("PENDING_APPROVAL");
    expect(activeJobs(post.id)).toHaveLength(0);
  });

  it("REQUIRED: editing approved content requires approval again", () => {
    PublishingPolicyService.update({ approvalMode: "REQUIRED" });
    const post = newPost(inHours(2));
    ApprovalService.approvePost(post.id);
    const edited = PostService.updatePost(post.id, {
      masterContent: "Changed after approval",
      status: "SCHEDULED",
      scheduledAt: inHours(2),
    });
    expect(edited.status).toBe("PENDING_APPROVAL");
    expect(activeJobs(post.id)).toHaveLength(0);
  });

  it("the editor API cannot set approval or publishing statuses directly", () => {
    const post = newPost();
    for (const status of ["APPROVED", "PUBLISHED", "PENDING_APPROVAL", "FAILED"] as const) {
      expect(() => PostService.updatePost(post.id, { status })).toThrow(/cannot be set directly/);
    }
    // Re-sending the current status (what the editor does on save) is still allowed.
    expect(PostService.updatePost(post.id, { status: "DRAFT", title: "Renamed" }).title).toBe("Renamed");
  });

  it("submitting a scheduled post for approval cancels its queued jobs", () => {
    const post = newPost(inHours(1));
    expect(activeJobs(post.id)).toHaveLength(2);
    ApprovalService.submitForApproval(post.id);
    expect(activeJobs(post.id)).toHaveLength(0);
  });

  it("the worker never publishes a job whose post is not cleared to publish", () => {
    const post = newPost(inHours(1));
    // Simulate a leftover due job on a post that went back to approval.
    getDb().prepare("UPDATE posts SET status = 'PENDING_APPROVAL' WHERE id = ?").run(post.id);
    getDb().prepare("UPDATE publishing_jobs SET run_at = ? WHERE post_id = ?").run(inHours(-1), post.id);

    const lm = new LeaseManager();
    expect(lm.claimDueJob("test-worker")).toBeNull();

    getDb().prepare("UPDATE posts SET status = 'SCHEDULED' WHERE id = ?").run(post.id);
    expect(lm.claimDueJob("test-worker")).not.toBeNull();
  });

  it("rescheduling away and back to the same time leaves exactly one active job per platform", () => {
    const a = inHours(5);
    const b = inHours(8);
    const post = newPost(a);
    PostService.updatePost(post.id, { status: "SCHEDULED", scheduledAt: b });
    PostService.updatePost(post.id, { status: "SCHEDULED", scheduledAt: a });
    const active = activeJobs(post.id);
    expect(active).toHaveLength(2);
    expect(active.every((j) => j.run_at === a)).toBe(true);
  });

  it("approving after a reschedule does not revive jobs for the old time slot", () => {
    const oldTime = inHours(5);
    const newTime = inHours(9);
    const post = newPost(oldTime); // DIRECT: jobs at oldTime
    PublishingPolicyService.update({ approvalMode: "REQUIRED" });
    PostService.updatePost(post.id, { status: "SCHEDULED", scheduledAt: newTime, masterContent: "edited" });
    ApprovalService.approvePost(post.id);
    const active = activeJobs(post.id);
    expect(active).toHaveLength(2);
    expect(active.every((j) => j.run_at === newTime)).toBe(true);
  });

  it("alerts the owner only when a job finally fails, not while it is still retrying", () => {
    const post = newPost(inHours(1));
    getDb().prepare("UPDATE publishing_jobs SET run_at = ? WHERE post_id = ?").run(inHours(-1), post.id);
    const lm = new LeaseManager();
    const failure = {
      success: false,
      httpStatus: 503,
      errorCode: "TRANSIENT_NETWORK_ERROR" as const,
      errorMessage: "Platform unavailable",
      rawResponse: {},
      durationMs: 5,
      isRetryable: true,
    };

    const job1 = lm.claimDueJob("w")!;
    lm.failJob(job1.id, job1.leaseToken, failure, "RETRY_WAIT", new Date().toISOString(), 1);
    expect(NotificationService.list()).toHaveLength(0);

    const job2 = lm.claimDueJob("w")!;
    lm.failJob(job2.id, job2.leaseToken, { ...failure, isRetryable: false }, "PERMANENTLY_FAILED", null, 3);
    const alerts = NotificationService.list();
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe("ERROR");
    expect(alerts[0].title).toMatch(/failed after 3 attempts/);
    expect(alerts[0].body).toMatch(/Platform unavailable/);
  });

  it("rejects invalid policy values", () => {
    expect(() => PublishingPolicyService.update({ approvalMode: "SOMETIMES" as any })).toThrow();
    expect(() => PublishingPolicyService.update({ timezone: "Mars/Olympus" })).toThrow();
    expect(() => PublishingPolicyService.update({ dailySlots: ["25:00"] })).toThrow();
    const p = PublishingPolicyService.update({ dailySlots: ["18:30", "09:15"] });
    expect(p.dailySlots).toEqual(["09:15", "18:30"]);
  });
});

describe("slot picker (IST)", () => {
  it("converts 10:00 IST to 04:30 UTC", () => {
    expect(zonedTimeToUtc("2026-12-07", "10:00", "Asia/Kolkata").toISOString()).toBe("2026-12-07T04:30:00.000Z");
  });

  it("picks the next free slot and skips taken ones", () => {
    const now = new Date("2026-12-07T03:00:00.000Z"); // 08:30 IST
    const first = pickNextSlot({ now, timezone: "Asia/Kolkata", slots: ["10:00", "18:00"], taken: [] });
    expect(first?.toISOString()).toBe("2026-12-07T04:30:00.000Z");

    const second = pickNextSlot({
      now,
      timezone: "Asia/Kolkata",
      slots: ["10:00", "18:00"],
      taken: ["2026-12-07T04:30:00.000Z"],
    });
    expect(second?.toISOString()).toBe("2026-12-07T12:30:00.000Z"); // 18:00 IST

    const late = new Date("2026-12-07T13:00:00.000Z"); // 18:30 IST -> tomorrow 10:00
    expect(pickNextSlot({ now: late, timezone: "Asia/Kolkata", slots: ["10:00", "18:00"], taken: [] })?.toISOString()).toBe(
      "2026-12-08T04:30:00.000Z"
    );
  });
});
