import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase } from "@/lib/db";
import { JobService } from "@/lib/services/job";
import { PostService } from "@/lib/services/post";
import { WorkerHealthMonitor } from "@/worker/health";
import { GET as getWorkerStatus } from "@/app/api/worker/status/route";
import { GET as listJobsRoute } from "@/app/api/jobs/route";
import { POST as retryJobRoute } from "@/app/api/jobs/[id]/retry/route";
import { POST as cancelJobRoute } from "@/app/api/jobs/[id]/cancel/route";
import { POST as reconcileJobRoute } from "@/app/api/jobs/[id]/reconcile/route";
import { GET as getJobAttemptsRoute } from "@/app/api/jobs/[id]/attempts/route";
import { NextRequest } from "next/server";
import { DatabaseSync } from "node:sqlite";

describe("JobService & Jobs API Routes", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = initDatabase(":memory:");
  });

  afterEach(() => {
    closeDatabase();
  });

  it("should create jobs with complete immutable content snapshots in payload", () => {
    const post = PostService.createPost({
      title: "Scheduled Release",
      masterContent: "Master Content for all destinations",
      scheduledAt: "2026-12-01T10:00:00.000Z",
      platformVariants: [
        { platform: "x", customizedContent: "X specific caption #tech" },
        { platform: "linkedin", customizedContent: "LinkedIn longer post version" },
      ],
    });

    const jobs = JobService.listJobs();
    expect(jobs.length).toBe(2);

    const xJob = jobs.find((j) => j.platform === "x")!;
    expect(xJob).toBeDefined();
    expect(xJob.status).toBe("QUEUED");
    expect(xJob.run_at).toBe("2026-12-01T10:00:00.000Z");

    const payload = JSON.parse(xJob.payload);
    expect(payload.platform).toBe("x");
    expect(payload.caption).toBe("X specific caption #tech");
    expect(payload.scheduledAt).toBe("2026-12-01T10:00:00.000Z");
    expect(payload.version).toBe(1);
  });

  it("should support manual retry for failed or attention-needed jobs", () => {
    const post = PostService.createPost({
      title: "Retry Post",
      masterContent: "Content",
      scheduledAt: "2026-12-01T10:00:00.000Z",
      platforms: ["x"],
    });

    const job = JobService.listJobs()[0];

    // Simulate failure
    db.prepare("UPDATE publishing_jobs SET status = 'PERMANENTLY_FAILED', last_error_code = 'RATE_LIMITED' WHERE id = ?").run(job.id);

    const retried = JobService.retryJob(job.id);
    expect(retried.status).toBe("QUEUED");
    expect(retried.last_error_code).toBeNull();
    expect(retried.attempts_count).toBe(0);
  });

  it("should support cancelling queued jobs", () => {
    const post = PostService.createPost({
      title: "Cancel Post",
      masterContent: "Content",
      scheduledAt: "2026-12-01T10:00:00.000Z",
      platforms: ["x"],
    });

    const job = JobService.listJobs()[0];
    const cancelled = JobService.cancelJob(job.id);
    expect(cancelled.status).toBe("CANCELLED");
  });

  it("should support reconciling OUTCOME_UNKNOWN jobs", () => {
    const post = PostService.createPost({
      title: "Reconcile Post",
      masterContent: "Content",
      scheduledAt: "2026-12-01T10:00:00.000Z",
      platforms: ["x"],
    });

    const job = JobService.listJobs()[0];
    db.prepare("UPDATE publishing_jobs SET status = 'OUTCOME_UNKNOWN' WHERE id = ?").run(job.id);

    // Confirm Succeeded
    const reconciled = JobService.reconcileJob(job.id, "CONFIRM_SUCCEEDED", "ext-confirmed-123");
    expect(reconciled.status).toBe("SUCCEEDED");
    expect(reconciled.external_post_id).toBe("ext-confirmed-123");
  });

  it("should query worker status via /api/worker/status", async () => {
    const monitor = new WorkerHealthMonitor("worker-test-api", db);
    monitor.register();
    monitor.pulse("HEALTHY");

    const res = await getWorkerStatus();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.overallStatus).toBe("HEALTHY");
    expect(data.activeWorkersCount).toBe(1);
    expect(data.workers[0].worker_id).toBe("worker-test-api");
  });

  it("should query job list and summary stats via /api/jobs", async () => {
    PostService.createPost({
      title: "API Post",
      masterContent: "Content",
      scheduledAt: "2026-12-01T10:00:00.000Z",
      platforms: ["x"],
    });

    const req = new NextRequest("http://localhost:3000/api/jobs");
    const res = await listJobsRoute(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.jobs.length).toBe(1);
    expect(data.stats.QUEUED).toBe(1);
  });

  it("should trigger retry and cancel via REST API routes", async () => {
    PostService.createPost({
      title: "API Action Post",
      masterContent: "Content",
      scheduledAt: "2026-12-01T10:00:00.000Z",
      platforms: ["x"],
    });

    const job = JobService.listJobs()[0];

    // Cancel route
    const cancelRes = await cancelJobRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${job.id}/cancel`, { method: "POST" }),
      { params: Promise.resolve({ id: job.id }) }
    );
    expect(cancelRes.status).toBe(200);
    const cancelData = await cancelRes.json();
    expect(cancelData.ok).toBe(true);
    expect(cancelData.job.status).toBe("CANCELLED");

    // Retry route (set to PERMANENTLY_FAILED first)
    db.prepare("UPDATE publishing_jobs SET status = 'PERMANENTLY_FAILED' WHERE id = ?").run(job.id);
    const retryRes = await retryJobRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${job.id}/retry`, { method: "POST" }),
      { params: Promise.resolve({ id: job.id }) }
    );
    expect(retryRes.status).toBe(200);
    const retryData = await retryRes.json();
    expect(retryData.ok).toBe(true);
    expect(retryData.job.status).toBe("QUEUED");

    // Attempts route
    const attemptsRes = await getJobAttemptsRoute(
      new NextRequest(`http://localhost:3000/api/jobs/${job.id}/attempts`),
      { params: Promise.resolve({ id: job.id }) }
    );
    expect(attemptsRes.status).toBe(200);
    const attemptsData = await attemptsRes.json();
    expect(attemptsData.ok).toBe(true);
    expect(Array.isArray(attemptsData.attempts)).toBe(true);
  });
});
