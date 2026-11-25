import { NextRequest, NextResponse } from "next/server";
import { SocialVideoProducer } from "@/lib/video/producer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const projectId = body?.projectId;
    if (!projectId) {
      return NextResponse.json({ ok: false, error: "projectId is required." }, { status: 400 });
    }

    const action = body?.action;
    if (action === "APPROVE_STYLE") {
      const project = SocialVideoProducer.updateProjectScenes(projectId, {
        styleApproved: true,
      });
      return NextResponse.json({ ok: true, project });
    }

    if (action === "SEND_TO_STUDIO") {
      const result = await SocialVideoProducer.sendToContentStudio(projectId);
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ ok: false, error: `Unknown action "${action}".` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Video approval action failed." },
      { status: 400 }
    );
  }
}
