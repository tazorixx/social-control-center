import { NextRequest, NextResponse } from "next/server";
import { InstagramResearchProvider, ImportedInstagramRecord } from "@/lib/instagram/research-provider";
import { GrowthOrchestrator } from "@/lib/growth/orchestrator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const q = new URL(req.url).searchParams.get("q") || undefined;
    const overview = InstagramResearchProvider.getOverview(q);
    return NextResponse.json({ ok: true, ...overview });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to load Instagram research overview." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const action = body?.action;

    if (action === "import_content") {
      const records: ImportedInstagramRecord[] = Array.isArray(body?.records) ? body.records : [];
      const result = InstagramResearchProvider.importRecords(
        records,
        typeof body?.sourceMethod === "string" ? body.sourceMethod : "manual_import",
        typeof body?.queryContext === "string" ? body.queryContext : ""
      );
      return NextResponse.json({ ok: true, ...result, overview: InstagramResearchProvider.getOverview() });
    }

    if (action === "analyze_comments") {
      const rawText = typeof body?.rawText === "string" ? body.rawText : "";
      const format = body?.format === "csv" || body?.format === "json" ? body.format : "text";
      if (!rawText.trim()) {
        return NextResponse.json({ ok: false, error: "Comment input text is required." }, { status: 400 });
      }
      const analysis = InstagramResearchProvider.analyzeComments(rawText, format);
      return NextResponse.json({ ok: true, analysis, overview: InstagramResearchProvider.getOverview() });
    }

    if (action === "create_draft") {
      const title = typeof body?.title === "string" ? body.title.trim() : "";
      const context = typeof body?.context === "string" ? body.context.trim() : "";
      if (!title || !context) {
        return NextResponse.json({ ok: false, error: "Title and context are required." }, { status: 400 });
      }
      const post = GrowthOrchestrator.convertResearchToDraft({
        sourceType: "viral",
        title,
        context,
        recommendedPlatform: "instagram",
        sourceUrl: typeof body?.sourceUrl === "string" ? body.sourceUrl : undefined,
      });
      return NextResponse.json({ ok: true, post }, { status: 201 });
    }

    return NextResponse.json({ ok: false, error: "Unknown Instagram research action." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Instagram research request failed." },
      { status: 500 }
    );
  }
}
