import { NextRequest, NextResponse } from "next/server";
import { GeminiCreativeEngine } from "@/lib/gemini/creative-engine";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as any;
    const action = body?.action;
    if (!action) {
      return NextResponse.json({ ok: false, error: "action is required." }, { status: 400 });
    }
    const job = await GeminiCreativeEngine.performJobAction(id, action, body);
    return NextResponse.json({ ok: true, job });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Gemini job action failed." },
      { status: 500 }
    );
  }
}
