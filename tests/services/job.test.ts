import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { PostService } from "@/lib/services/post";
import { JobService } from "@/lib/services/job";

describe("Publishing Job Preparation & Lifecycle Tests", () => {
  beforeEach(() => {
    initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("creates idempotent publishing jobs for all post variants", () => {
    const post = PostService.createPost({
      title: "Job Prep Test Post",
      masterContent: "Scheduled for tomorrow",
      platforms: ["x", "linkedin", "facebook"],
    });

    const runAt = "2026-12-20T15:30:00.000Z";
    const jobs = JobService.createJobsForPost(post.id, runAt, "America/New_York");

    expect(jobs).toHaveLength(3);
    for (const job of jobs) {
      expect(job.post_id).toBe(post.id);
      expect(job.status).toBe("QUEUED");
      expect(job.run_at).toBe(runAt);
      expect(job.timezone).toBe("America/New_York");
      expect(job.attempts_count).toBe(0);
      expect(job.max_attempts).toBe(3);
    }

    // Calling again with same parameters must not create duplicate jobs
    const duplicateJobs = JobService.createJobsForPost(post.id, runAt);
    expect(duplicateJobs).toHaveLength(0);

    const allJobs = JobService.listJobs();
    expect(allJobs).toHaveLength(3);
  });

  it("reschedules and cancels jobs correctly", () => {
    const post = PostService.createPost({
      title: "Reschedule Test",
      masterContent: "Will be rescheduled",
      platforms: ["x"],
      scheduledAt: "2026-12-01T10:00:00.000Z",
    });

    const initialJobs = JobService.listJobs({ status: "QUEUED" });
    expect(initialJobs).toHaveLength(1);
    expect(initialJobs[0].run_at).toBe("2026-12-01T10:00:00.000Z");

    // Reschedule to later date
    const newRunAt = "2026-12-05T18:00:00.000Z";
    JobService.rescheduleJobsForPost(post.id, newRunAt);

    const activeJobs = JobService.listJobs({ status: "QUEUED" });
    expect(activeJobs).toHaveLength(1);
    expect(activeJobs[0].run_at).toBe(newRunAt);

    // Cancel job
    JobService.cancelJobsForPost(post.id);
    const afterCancel = JobService.listJobs({ status: "QUEUED" });
    expect(afterCancel).toHaveLength(0);

    const cancelledJobs = JobService.listJobs({ status: "CANCELLED" });
    expect(cancelledJobs.length).toBeGreaterThanOrEqual(1);
  });
});
