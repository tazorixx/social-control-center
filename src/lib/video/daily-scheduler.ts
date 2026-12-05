import { getDb } from "@/lib/db";
import { AutoVideoGenerationManager, AutoVideoMode } from "@/lib/video/auto-engine";
import { DailyContentFactory } from "@/lib/studio/daily-factory";
import { VideoLanguage } from "@/lib/video/types";
import { DailyAutoPublisher } from "@/lib/services/daily-auto-publisher";

interface SchedulerGlobalState {
  timer: ReturnType<typeof setInterval> | null;
  started: boolean;
  lastTickAt: string | null;
  activeScheduleIds: Set<string>;
  totalRunsRecorded: number;
}

const g = globalThis as unknown as {
  __dailyProductionScheduler?: SchedulerGlobalState;
};

function getState(): SchedulerGlobalState {
  if (!g.__dailyProductionScheduler) {
    g.__dailyProductionScheduler = {
      timer: null,
      started: false,
      lastTickAt: null,
      activeScheduleIds: new Set<string>(),
      totalRunsRecorded: 0,
    };
  }
  return g.__dailyProductionScheduler;
}

export class DailyProductionScheduler {
  static ensureStarted(intervalMs = 15_000) {
    const st = getState();
    if (st.started) return;
    st.started = true;
    // Recover any crashed/interrupted RUNNING schedules older than 5 min on boot
    try {
      const db = getDb();
      const staleCutoff = new Date(Date.now() - 5 * 60_000).toISOString();
      db.prepare(
        "UPDATE instagram_research_schedules SET last_execution_status = 'INTERRUPTED', updated_at = ? WHERE last_execution_status = 'RUNNING' AND updated_at < ?"
      ).run(new Date().toISOString(), staleCutoff);
    } catch {
      /* ignore if DB not initialized yet */
    }
    // Recover any missed due schedules immediately on boot
    const tick = () => {
      // Owner policy: finished daily content is scheduled automatically (see DailyAutoPublisher).
      try {
        DailyAutoPublisher.sweep();
      } catch (err) {
        console.error("[DailyProductionScheduler] Auto-publish sweep failed:", err);
      }
      void this.runDueSchedules().catch(() => undefined);
    };
    tick();
    st.timer = setInterval(tick, intervalMs);
    if (typeof st.timer.unref === "function") {
      st.timer.unref();
    }
  }

  static stop() {
    const st = getState();
    if (st.timer) {
      clearInterval(st.timer);
      st.timer = null;
    }
    st.started = false;
  }

  static getStatus() {
    const st = getState();
    return {
      running: st.started,
      lastTickAt: st.lastTickAt,
      activeScheduleIds: Array.from(st.activeScheduleIds),
      totalRunsRecorded: st.totalRunsRecorded,
    };
  }

  static async runDueSchedules(options?: { nowIso?: string; waitForRender?: boolean; skipRenderForTest?: boolean }) {
    const st = getState();
    const nowIso = options?.nowIso || new Date().toISOString();
    st.lastTickAt = nowIso;

    const db = getDb();
    const due = db
      .prepare(
        "SELECT * FROM instagram_research_schedules WHERE enabled = 1 AND (next_run_at IS NULL OR next_run_at <= ?) ORDER BY next_run_at ASC"
      )
      .all(nowIso) as any[];

    const results: Array<{ scheduleId: string; status: string; researchJobId?: string | null; videoJobIds: string[]; error?: string }> = [];

    for (const sched of due) {
      if (st.activeScheduleIds.has(sched.id)) continue;

      // Atomic claim: do NOT advance next_run_at until execution succeeds so crashes recover
      const claim = db
        .prepare(
          "UPDATE instagram_research_schedules SET last_execution_status = 'RUNNING', last_run_at = ?, last_execution_error = NULL, updated_at = ? WHERE id = ? AND (last_execution_status IS NULL OR last_execution_status != 'RUNNING')"
        )
        .run(nowIso, nowIso, sched.id);
      if (Number(claim.changes || 0) === 0) continue;

      st.activeScheduleIds.add(sched.id);
      const hrs = Number(sched.cron_or_hours) || 24;
      const nextRunAt = new Date(Date.now() + hrs * 3600_000).toISOString();

      try {
        const out = await AutoVideoGenerationManager.researchAndGenerate({
          businessProfileId: sched.business_profile_id || null,
          topic: sched.topic,
          mode: (sched.video_mode || "ORIGINAL_MOTION") as AutoVideoMode,
          durationSeconds: Number(sched.video_duration || 15),
          language: (sched.video_language || "en") as VideoLanguage,
          variationCount: Number(sched.video_count || 1),
          waitForRender: options?.waitForRender,
          skipRenderForTest: options?.skipRenderForTest,
        });

        const videoJobIds = (out.jobs || []).map((j: any) => j.id);
        if (sched.create_draft && options?.waitForRender && !options?.skipRenderForTest) {
          for (const j of out.jobs || []) {
            if (j?.status === "COMPLETED") {
              AutoVideoGenerationManager.createDraftFromAutoJob(j.id);
            }
          }
        }

        db.prepare(
          "UPDATE instagram_research_schedules SET next_run_at = ?, last_job_id = ?, last_execution_status = 'SUCCEEDED', last_execution_error = NULL, updated_at = ? WHERE id = ?"
        ).run(nextRunAt, out.researchJob?.id ?? null, new Date().toISOString(), sched.id);

        st.totalRunsRecorded += 1;
        results.push({
          scheduleId: sched.id,
          status: "SUCCEEDED",
          researchJobId: out.researchJob?.id ?? null,
          videoJobIds,
        });
      } catch (err: any) {
        const msg = err?.message || "Scheduled execution failed";
        db.prepare(
          "UPDATE instagram_research_schedules SET last_execution_status = 'FAILED', last_execution_error = ?, updated_at = ? WHERE id = ?"
        ).run(msg, new Date().toISOString(), sched.id);
        results.push({
          scheduleId: sched.id,
          status: "FAILED",
          videoJobIds: [],
          error: msg,
        });
      } finally {
        st.activeScheduleIds.delete(sched.id);
      }
    }

    // Also process enabled & unpaused daily_content_configs
    const dueDailyConfigs = db
      .prepare(
        "SELECT * FROM daily_content_configs WHERE enabled = 1 AND paused = 0 AND (next_run_at IS NULL OR next_run_at <= ?) ORDER BY next_run_at ASC"
      )
      .all(nowIso) as any[];

    for (const cfg of dueDailyConfigs) {
      const claimKey = `daily:${cfg.id}`;
      if (st.activeScheduleIds.has(claimKey)) continue;
      const claim = db
        .prepare(
          "UPDATE daily_content_configs SET last_run_status = 'RUNNING', last_run_at = ?, last_run_error = NULL, updated_at = ? WHERE id = ? AND (last_run_status IS NULL OR last_run_status != 'RUNNING')"
        )
        .run(nowIso, nowIso, cfg.id);
      if (Number(claim.changes || 0) === 0) continue;

      st.activeScheduleIds.add(claimKey);
      try {
        const targetDate = nowIso.slice(0, 10);
        if (cfg.topic_mode_enabled) {
          const { TopicManagerService } = await import("@/lib/studio/topic-manager");
          const { getIstDateAndTime } = await import("@/lib/studio/auto-production");
          const todayIst = getIstDateAndTime(new Date(nowIso)).dateStr;
          const autoSettings = TopicManagerService.getAutoProductionSettings(cfg.business_profile_id);

          if (autoSettings.autoImageEnabled && Number(cfg.daily_image_count ?? 1) > 0) {
            try {
              const eligibleImg = TopicManagerService.selectEligibleTopicForToday(cfg.business_profile_id, todayIst, {
                forKind: "image",
              });
              if (eligibleImg && eligibleImg.imageStatus !== "COMPLETED") {
                await TopicManagerService.runDailyImageForTopic(eligibleImg.id, todayIst);
              }
            } catch {
              /* image stream failure must not block independent reel stream */
            }
          }

          if (autoSettings.autoReelEnabled && Number(cfg.daily_video_count ?? 1) > 0) {
            try {
              const eligibleReel = TopicManagerService.selectEligibleTopicForReel(cfg.business_profile_id, todayIst);
              if (eligibleReel && !eligibleReel.finalReelMediaId) {
                await TopicManagerService.runDailyReelForTopic(eligibleReel.id, todayIst);
              }
            } catch {
              /* reel stream failure must not block future daily images */
            }
          }
        } else {
          await DailyContentFactory.generateDailyBatch({
            businessProfileId: cfg.business_profile_id,
            targetDate,
            reuseExistingVideo: true,
            skipRenderForTest: options?.skipRenderForTest,
          });
        }
        const nextRunAt = new Date(Date.now() + 24 * 3600_000).toISOString();
        db.prepare(
          "UPDATE daily_content_configs SET next_run_at = ?, last_run_status = 'SUCCEEDED', last_run_error = NULL, updated_at = ? WHERE id = ?"
        ).run(nextRunAt, new Date().toISOString(), cfg.id);
        st.totalRunsRecorded += 1;
      } catch (err: any) {
        db.prepare(
          "UPDATE daily_content_configs SET last_run_status = 'FAILED', last_run_error = ?, updated_at = ? WHERE id = ?"
        ).run(err?.message || "Daily content run failed", new Date().toISOString(), cfg.id);
      } finally {
        st.activeScheduleIds.delete(claimKey);
      }
    }

    // Promote due Chromium items to READY_TO_PUBLISH (never auto-marked PUBLISHED)
    try {
      DailyContentFactory.promoteDueChromiumItems(nowIso);
    } catch {
      /* ignore */
    }

    // Run/recover automatic daily studio production runs (RESEARCHING -> READY_FOR_REVIEW)
    try {
      const { AutomaticProductionService } = await import("@/lib/studio/auto-production");
      await AutomaticProductionService.runDueDailyProductions(new Date(nowIso));
    } catch {
      /* ignore */
    }

    return results;
  }
}
