import { NextRequest, NextResponse } from "next/server";
import { SocialVideoProducer } from "@/lib/video/producer";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    if (!body?.projectId) {
      return NextResponse.json({ ok: false, error: "projectId is required." }, { status: 400 });
    }
    const result = await SocialVideoProducer.renderProjectLocally(body.projectId, {
      idempotencyKey: body.idempotencyKey,
      skipVoiceover: Boolean(body.skipVoiceover),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Local MP4 render failed." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const jobId = new URL(req.url).searchParams.get("jobId");
    if (!jobId) {
      return NextResponse.json({ ok: false, error: "jobId is required." }, { status: 400 });
    }
    const job = SocialVideoProducer.cancelJob(jobId);
    if (!job) {
      return NextResponse.json({ ok: false, error: "Video job not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, job });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to cancel video job." },
      { status: 500 }
    );
  }
}
