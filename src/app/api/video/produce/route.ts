import { NextRequest, NextResponse } from "next/server";
import { SocialVideoProducer } from "@/lib/video/producer";
import { VideoFingerprint, VideoLanguage } from "@/lib/video/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const ALLOWED_FINGERPRINTS = new Set<VideoFingerprint>([
  "kinetic-camera-world",
  "editorial-split-journey",
  "metric-spotlight-continuous",
]);

const ALLOWED_LANGUAGES = new Set<VideoLanguage>(["en", "hi", "mr", "hi-en"]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    if (body?.fingerprint !== undefined && !ALLOWED_FINGERPRINTS.has(body.fingerprint)) {
      return NextResponse.json({ ok: false, error: "Invalid fingerprint value." }, { status: 400 });
    }
    if (body?.language !== undefined && !ALLOWED_LANGUAGES.has(body.language)) {
      return NextResponse.json({ ok: false, error: "Invalid language value." }, { status: 400 });
    }
    if (body?.durationSeconds !== undefined) {
      const dur = Number(body.durationSeconds);
      if (!Number.isFinite(dur) || dur < 4 || dur > 600) {
        return NextResponse.json(
          { ok: false, error: "durationSeconds must be a finite number between 4 and 600." },
          { status: 400 }
        );
      }
    }

    const project = await SocialVideoProducer.createProjectFromBrief({
      brandProfileId: typeof body.brandProfileId === "string" ? body.brandProfileId : undefined,
      trendId: typeof body.trendId === "string" ? body.trendId : undefined,
      topic: typeof body.topic === "string" ? body.topic : undefined,
      objective: typeof body.objective === "string" ? body.objective : undefined,
      presetId: typeof body.presetId === "string" ? body.presetId : undefined,
      language: body.language,
      durationSeconds: body.durationSeconds !== undefined ? Number(body.durationSeconds) : undefined,
      fingerprint: body.fingerprint,
      mediaIds: Array.isArray(body.mediaIds) ? body.mediaIds : undefined,
    });

    return NextResponse.json({ ok: true, project }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to create video project." },
      { status: 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    if (typeof body?.projectId !== "string" || !body.projectId.trim()) {
      return NextResponse.json({ ok: false, error: "projectId is required." }, { status: 400 });
    }
    if (body?.styleDirection !== undefined && !ALLOWED_FINGERPRINTS.has(body.styleDirection)) {
      return NextResponse.json({ ok: false, error: "Invalid styleDirection." }, { status: 400 });
    }
    if (body?.storyboard !== undefined) {
      if (
        !Array.isArray(body.storyboard) ||
        body.storyboard.some(
          (s: any) =>
            !s ||
            typeof s.narration !== "string" ||
            typeof s.onScreenHeadline !== "string" ||
            !Number.isFinite(Number(s.startSec)) ||
            !Number.isFinite(Number(s.endSec))
        )
      ) {
        return NextResponse.json({ ok: false, error: "Invalid storyboard format." }, { status: 400 });
      }
    }

    const project = SocialVideoProducer.updateProjectScenes(body.projectId, {
      selectedHook: typeof body.selectedHook === "string" ? body.selectedHook : undefined,
      storyboard: body.storyboard,
      styleDirection: body.styleDirection,
      styleApproved: typeof body.styleApproved === "boolean" ? body.styleApproved : undefined,
    });
    return NextResponse.json({ ok: true, project });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to update video project." },
      { status: 400 }
    );
  }
}
