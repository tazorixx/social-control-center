import { NextRequest, NextResponse } from "next/server";
import { CompetitorIntelligenceService } from "@/lib/studio/competitor-intelligence";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId") || "";
    if (!businessProfileId) {
      return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
    }
    const config = CompetitorIntelligenceService.getOrCreateResearchConfig(businessProfileId);
    const competitors = CompetitorIntelligenceService.listCompetitors(businessProfileId);
    const refs = CompetitorIntelligenceService.listContentRefs(businessProfileId, 40);
    const patterns = CompetitorIntelligenceService.listCreativePatterns(businessProfileId);
    return NextResponse.json({ ok: true, config, competitors, refs, patterns });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load competitor intelligence." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const businessProfileId = String(body?.businessProfileId || "").trim();
    const action = String(body?.action || "").trim();
    if (!businessProfileId || !action) {
      return NextResponse.json(
        { ok: false, error: "businessProfileId and action are required." },
        { status: 400 }
      );
    }

    if (action === "discover") {
      const competitors = await CompetitorIntelligenceService.discoverSimilarBusinesses(businessProfileId, {
        verifyWebsites: body.verifyWebsites !== false,
      });
      return NextResponse.json({ ok: true, competitors });
    }

    if (action === "refresh") {
      const result = await CompetitorIntelligenceService.refreshCompetitorResearch(businessProfileId, {
        competitorIds: Array.isArray(body.competitorIds) ? body.competitorIds : undefined,
        useBrowser: body.useBrowser !== false,
      });
      const competitors = CompetitorIntelligenceService.listCompetitors(businessProfileId);
      const refs = CompetitorIntelligenceService.listContentRefs(businessProfileId, 40);
      const patterns = CompetitorIntelligenceService.listCreativePatterns(businessProfileId);
      return NextResponse.json({ ok: true, result, competitors, refs, patterns });
    }

    if (action === "add_url") {
      const competitor = CompetitorIntelligenceService.addCompetitorUrl({
        businessProfileId,
        url: String(body.url || ""),
        name: body.name,
        websiteUrl: body.websiteUrl,
        category: body.category,
      });
      return NextResponse.json({ ok: true, competitor });
    }

    if (action === "update_status") {
      const result = CompetitorIntelligenceService.updateCompetitorStatus(
        String(body.competitorId || ""),
        body.statusAction
      );
      return NextResponse.json({ ok: true, result });
    }

    if (action === "save_config") {
      const config = CompetitorIntelligenceService.saveResearchConfig({
        businessProfileId,
        ...body.config,
      });
      return NextResponse.json({ ok: true, config });
    }

    return NextResponse.json({ ok: false, error: `Unknown action "${action}".` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Competitor intelligence action failed." },
      { status: 500 }
    );
  }
}
