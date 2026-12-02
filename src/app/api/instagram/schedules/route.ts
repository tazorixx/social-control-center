import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { InstagramResearchJobManager } from "@/lib/instagram/job-manager";
import { AutoVideoGenerationManager } from "@/lib/video/auto-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  const db = getDb();
  const rows = db.prepare("SELECT * FROM instagram_research_schedules ORDER BY created_at DESC").all() as any[];
  return NextResponse.json({
    ok: true,
    schedules: rows.map((r) => ({ ...r, enabled: Boolean(r.enabled) })),
    localServiceNotice: "Scheduled local research requires the local Next.js/worker service and computer to remain running.",
  });
}

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const body = (await req.json()) as any;
    const db = getDb();
    const now = new Date().toISOString();
    const action = body?.action || "create";

    if (action === "create") {
      const topic = typeof body?.topic === "string" ? body.topic.trim() : "";
      if (!topic) return NextResponse.json({ ok: false, error: "Topic is required." }, { status: 400 });
      const id = randomUUID();
      const cadence = body?.cadence === "WEEKLY" || body?.cadence === "CUSTOM" ? body.cadence : "DAILY";
      const nextHours = cadence === "DAILY" ? 24 : cadence === "WEEKLY" ? 168 : Number(body?.customHours || 12);
      const nextRunAt = new Date(Date.now() + nextHours * 3600_000).toISOString();

      db.prepare(`
        INSERT INTO instagram_research_schedules (
          id, name, topic, niche, audience, cadence, cron_or_hours, research_mode, enabled,
          auto_generate_video, video_mode, video_duration, video_language, business_profile_id,
          next_run_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        body?.name || `${cadence} — ${topic}`,
        topic,
        body?.niche || topic,
        body?.audience || "Indian SMBs",
        cadence,
        String(nextHours),
        body?.researchMode || "QUICK",
        body?.autoGenerateVideo ? 1 : 0,
        body?.videoMode || "ORIGINAL_MOTION",
        Number(body?.videoDuration || 15),
        body?.videoLanguage || "en",
        body?.businessProfileId || null,
        nextRunAt,
        now,
        now
      );
      return NextResponse.json({ ok: true, id }, { status: 201 });
    }

    if (action === "toggle" && body?.id) {
      db.prepare("UPDATE instagram_research_schedules SET enabled = ?, updated_at = ? WHERE id = ?")
        .run(body.enabled ? 1 : 0, now, body.id);
      return NextResponse.json({ ok: true });
    }

    if (action === "run_now" && body?.id) {
      const sched = db.prepare("SELECT * FROM instagram_research_schedules WHERE id = ?").get(body.id) as any;
      if (!sched) return NextResponse.json({ ok: false, error: "Schedule not found." }, { status: 404 });
      const job = InstagramResearchJobManager.createAndRunJob({
        topic: sched.topic,
        niche: sched.niche,
        audience: sched.audience,
        researchMode: sched.research_mode,
      });
      const hrs = Number(sched.cron_or_hours) || 24;
      const nextRunAt = new Date(Date.now() + hrs * 3600_000).toISOString();
      db.prepare("UPDATE instagram_research_schedules SET last_run_at = ?, next_run_at = ?, last_job_id = ?, updated_at = ? WHERE id = ?")
        .run(now, nextRunAt, job?.id ?? null, now, sched.id);

      let autoVideoJob: any = null;
      let duplicateSkipped = false;
      if (sched.auto_generate_video) {
        const twelveHoursAgo = new Date(Date.now() - 12 * 3600_000).toISOString();
        const existingRecent = !body?.allowDuplicate
          ? (db
              .prepare(
                "SELECT id, status FROM auto_video_jobs WHERE topic = ? AND source_trigger = 'SCHEDULED' AND created_at > ? AND status != 'FAILED' AND status != 'CANCELLED' LIMIT 1"
              )
              .get(sched.topic, twelveHoursAgo) as any)
          : null;

        if (existingRecent) {
          duplicateSkipped = true;
        } else {
          autoVideoJob = AutoVideoGenerationManager.startJob({
            businessProfileId: sched.business_profile_id || null,
            topic: sched.topic,
            mode: sched.video_mode || "ORIGINAL_MOTION",
            sourceTrigger: "SCHEDULED",
            durationSeconds: Number(sched.video_duration || 15),
            language: sched.video_language || "en",
          });
        }
      }
      return NextResponse.json({ ok: true, job, autoVideoJob, duplicateSkipped });
    }

    if (action === "delete" && body?.id) {
      db.prepare("DELETE FROM instagram_research_schedules WHERE id = ?").run(body.id);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: "Unknown schedule action." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Schedule error." }, { status: 500 });
  }
}
