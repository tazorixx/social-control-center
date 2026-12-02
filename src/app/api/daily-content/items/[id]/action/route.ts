import { NextRequest, NextResponse } from "next/server";
import { DailyContentFactory } from "@/lib/studio/daily-factory";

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

    const result = await DailyContentFactory.performItemAction(id, action, body);
    return NextResponse.json({ ok: true, result });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to perform action on daily content item." },
      { status: 500 }
    );
  }
}
