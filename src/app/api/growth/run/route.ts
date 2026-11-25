import { NextRequest, NextResponse } from "next/server";
import { GrowthOrchestrator } from "@/lib/growth/orchestrator";
import { GrowthAgentName, GrowthPlatform } from "@/lib/growth/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const ALLOWED_AGENTS = new Set<GrowthAgentName>([
  "trend-discovery",
  "viral-content",
  "community-research",
  "hook-strategist",
  "competitor-intelligence",
  "growth-strategist",
]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const niche = typeof body?.niche === "string" ? body.niche.trim() : "";
    const targetAudience =
      typeof body?.targetAudience === "string" && body.targetAudience.trim()
        ? body.targetAudience.trim()
        : "Small business owners and creators";

    if (!niche) {
      return NextResponse.json(
        { ok: false, error: "Please provide a business niche or topic to research." },
        { status: 400 }
      );
    }

    const platforms: GrowthPlatform[] | undefined = Array.isArray(body?.platforms)
      ? body.platforms
      : undefined;

    const mode = body?.mode === "single" ? "single" : "pipeline";
    if (mode === "single") {
      const agentName = body?.agentName as GrowthAgentName;
      if (!ALLOWED_AGENTS.has(agentName)) {
        return NextResponse.json(
          { ok: false, error: `Unknown agent "${body?.agentName}".` },
          { status: 400 }
        );
      }
      const result = await GrowthOrchestrator.runSingleAgent(agentName, {
        niche,
        industry: typeof body?.industry === "string" ? body.industry : niche,
        targetAudience,
        platforms,
        geo: typeof body?.geo === "string" ? body.geo : "US",
        referenceUrls: Array.isArray(body?.referenceUrls) ? body.referenceUrls : undefined,
        forceRefresh: Boolean(body?.forceRefresh),
        periodType: body?.periodType === "MONTHLY" ? "MONTHLY" : "WEEKLY",
        competitor: body?.competitor,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const result = await GrowthOrchestrator.runFullPipeline({
      niche,
      industry: typeof body?.industry === "string" ? body.industry : niche,
      targetAudience,
      platforms,
      geo: typeof body?.geo === "string" ? body.geo : "US",
      referenceUrls: Array.isArray(body?.referenceUrls) ? body.referenceUrls : undefined,
      forceRefresh: Boolean(body?.forceRefresh),
      periodType: body?.periodType === "MONTHLY" ? "MONTHLY" : "WEEKLY",
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error: any) {
    return NextResponse.json(
      {
        ok: false,
        error: error?.message || "Research execution encountered an error.",
      },
      { status: 500 }
    );
  }
}
