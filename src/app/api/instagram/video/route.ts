import { NextRequest, NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { SocialVideoProducer } from "@/lib/video/producer";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { researchLabDir, researchLabPython } from "@/lib/config/paths";

const execFileAsync = promisify(execFile);
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const body = (await req.json()) as any;
    const action = body?.action;

    if (action === "analyze_local_video") {
      const videoPath = typeof body?.videoPath === "string" ? body.videoPath.trim() : "";
      if (!videoPath || !fs.existsSync(/*turbopackIgnore: true*/ videoPath)) {
        return NextResponse.json(
          { ok: false, error: "Authorized local MP4 path does not exist." },
          { status: 400 }
        );
      }
      const pyExe = researchLabPython();
      if (!fs.existsSync(/*turbopackIgnore: true*/ pyExe)) {
        return NextResponse.json(
          { ok: false, error: "Lab Python video analyzer venv not available." },
          { status: 400 }
        );
      }
      const outDir = path.join(process.cwd(), "data", "ig_video_cache");
      fs.mkdirSync(outDir, { recursive: true });
      const script = `
import json, sys
sys.path.insert(0, sys.argv[3])
from hybrid_engine.reel_analyzer import analyze_local_reel
res = analyze_local_reel(sys.argv[1], sys.argv[2], whisper_size="base")
print(json.dumps(res))
`;
      const { stdout } = await execFileAsync(pyExe, ["-c", script, videoPath, outDir, researchLabDir()], { timeout: 90_000 });
      const parsed = JSON.parse(stdout);
      const db = getDb();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT OR REPLACE INTO instagram_media_analysis (
          id, file_sha256, duration_sec, resolution, scenes_json, transcript_json,
          opening_hook, cta_detected, bang_motion_brief_json, analyzed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        parsed.contentHash || randomUUID().slice(0, 16),
        Number(parsed.durationSec || 0),
        String(parsed.resolution || "unknown"),
        JSON.stringify(parsed.scenes || []),
        JSON.stringify(parsed.transcriptSegments || []),
        parsed.openingHook_0_3s || "",
        parsed.ctaDetected ? 1 : 0,
        JSON.stringify({ hook: parsed.openingHook_0_3s, scenes: parsed.scenesCount }),
        now
      );

      return NextResponse.json({ ok: true, analysis: parsed });
    }

    if (action === "generate_original_reel") {
      const oppId = body?.opportunityId;
      const db = getDb();
      const opp = oppId
        ? (db.prepare("SELECT * FROM instagram_opportunities WHERE id = ?").get(oppId) as any)
        : null;

      let brands = BrandProfileService.listProfiles();
      if (brands.length === 0) {
        const created = BrandProfileService.upsertProfile({
          name: "Hermes Growth Brand",
          description: "Automated educational social media brand",
          industry: "Digital Marketing",
          targetAudience: "Indian SMBs and creators",
          brandVoice: "Clear, practical, and direct",
        });
        brands = [created];
      }

      const project = await SocialVideoProducer.createProjectFromBrief({
        brandProfileId: brands[0].id,
        topic: opp ? opp.title : (body?.topic || "Instagram Growth Reel"),
        objective: opp ? opp.reel_concept : "Educate and drive saves",
        presetId: "instagram-reels",
        language: "en",
        durationSeconds: 8,
        fingerprint: "kinetic-camera-world",
      });

      const rendered = await SocialVideoProducer.renderProjectLocally(project.id);
      return NextResponse.json({ ok: true, project: rendered.project, job: rendered.job }, { status: 201 });
    }

    return NextResponse.json({ ok: false, error: "Unsupported video action." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || "Instagram video action failed." }, { status: 500 });
  }
}
