import { DatabaseSync } from "node:sqlite";
import { getDb } from "@/lib/db";
import { WorkerHeartbeatRecord, WorkerStatus } from "@/worker/types";
import os from "node:os";

export class WorkerHealthMonitor {
  private db: DatabaseSync;
  private workerId: string;
  private pid: number;
  private hostname: string;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private activeJobsCount: number = 0;

  constructor(workerId: string, customDb?: DatabaseSync) {
    this.workerId = workerId;
    this.db = customDb ?? getDb();
    this.pid = process.pid;
    this.hostname = os.hostname();
  }

  register(): void {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO worker_heartbeats (
        worker_id, hostname, pid, status, active_jobs_count, started_at, last_heartbeat_at, metadata
      ) VALUES (?, ?, ?, 'STARTING', 0, ?, ?, '{}')
      ON CONFLICT(worker_id) DO UPDATE SET
        status = 'STARTING',
        pid = excluded.pid,
        started_at = excluded.started_at,
        last_heartbeat_at = excluded.last_heartbeat_at
    `).run(this.workerId, this.hostname, this.pid, now, now);
  }

  startHeartbeat(intervalMs: number = 5000): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);

    // Initial beat
    this.pulse("HEALTHY");

    this.heartbeatTimer = setInterval(() => {
      try {
        this.pulse("HEALTHY");
      } catch (err) {
        console.error(`[WorkerHealth] Failed to emit heartbeat for ${this.workerId}:`, err);
      }
    }, intervalMs);

    // Ensure timer doesn't prevent process from exiting if unref is supported
    if (this.heartbeatTimer && typeof this.heartbeatTimer.unref === "function") {
      this.heartbeatTimer.unref();
    }
  }

  setActiveJobs(count: number): void {
    this.activeJobsCount = count;
    this.pulse("HEALTHY");
  }

  pulse(status: WorkerStatus = "HEALTHY"): void {
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE worker_heartbeats
      SET status = ?, active_jobs_count = ?, last_heartbeat_at = ?
      WHERE worker_id = ?
    `).run(status, this.activeJobsCount, now, this.workerId);
  }

  stop(status: WorkerStatus = "STOPPED"): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    try {
      this.pulse(status);
    } catch {
      /* ignore shutdown db errors */
    }
  }

  static getClusterStatus(customDb?: DatabaseSync, staleThresholdSeconds: number = 30): {
    workers: WorkerHeartbeatRecord[];
    activeWorkersCount: number;
    staleWorkersCount: number;
    overallStatus: "HEALTHY" | "STALE" | "STOPPED";
  } {
    const db = customDb ?? getDb();
    const rows = db.prepare(`
      SELECT * FROM worker_heartbeats ORDER BY last_heartbeat_at DESC LIMIT 50
    `).all() as unknown as WorkerHeartbeatRecord[];

    const now = Date.now();
    let active = 0;
    let stale = 0;

    for (const w of rows) {
      const lastBeatMs = new Date(w.last_heartbeat_at).getTime();
      const ageSeconds = (now - lastBeatMs) / 1000;
      if (w.status === "HEALTHY" && ageSeconds <= staleThresholdSeconds) {
        active++;
      } else if (w.status === "HEALTHY" && ageSeconds > staleThresholdSeconds) {
        let alive = false;
        try {
          process.kill(w.pid, 0);
          alive = true;
        } catch {
          alive = false;
        }
        if (!alive) {
          try {
            db.prepare("UPDATE worker_heartbeats SET status = 'STOPPED' WHERE worker_id = ?").run(w.worker_id);
          } catch {
            /* ignore */
          }
        } else {
          stale++;
        }
      }
    }

    let overallStatus: "HEALTHY" | "STALE" | "STOPPED" = "STOPPED";
    if (active > 0) {
      overallStatus = "HEALTHY";
    } else if (stale > 0) {
      overallStatus = "STALE";
    }

    return {
      workers: rows,
      activeWorkersCount: active,
      staleWorkersCount: stale,
      overallStatus,
    };
  }
}
