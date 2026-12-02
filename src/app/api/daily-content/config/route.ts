import { NextRequest, NextResponse } from "next/server";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { DailyContentFactory } from "@/lib/studio/daily-factory";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId");
    const profiles = BrandProfileService.listProfiles();
    const activeBrand =
      (businessProfileId ? profiles.find((p) => p.id === businessProfileId) : null) ||
      profiles[0] ||
      null;
    const config = activeBrand ? DailyContentFactory.getOrCreateConfig(activeBrand.id) : null;
    return NextResponse.json({
      ok: true,
      profiles,
      activeBrand,
      config,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load daily content config." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const businessProfileId = String(body?.businessProfileId || "").trim();
    if (!businessProfileId) {
      return NextResponse.json(
        { ok: false, error: "businessProfileId is required." },
        { status: 400 }
      );
    }

    const config = DailyContentFactory.saveConfig({
      businessProfileId,
      enabled: body.enabled,
      paused: body.paused,
      dailyImageCount: body.dailyImageCount,
      dailyReelCount: body.dailyReelCount,
      dailyCarouselCount: body.dailyCarouselCount,
      dailyStoryCount: body.dailyStoryCount,
      carouselSlideCount: body.carouselSlideCount,
      preferredLanguage: body.preferredLanguage,
      researchMode: body.researchMode,
      generationTime: body.generationTime,
      preferredSlots: Array.isArray(body.preferredSlots) ? body.preferredSlots : undefined,
      publishingMethod: body.publishingMethod,
      creativeEngine: body.creativeEngine,
      strategyWeights: body.strategyWeights,
    });

    if (
      body.dailyCreditBudget !== undefined ||
      body.creativeStyle !== undefined ||
      body.localFallbackEnabled !== undefined
    ) {
      const { getDb } = await import("@/lib/db");
      const db = getDb();
      if (body.dailyCreditBudget !== undefined) {
        db.prepare("UPDATE daily_content_configs SET daily_credit_budget = ? WHERE business_profile_id = ?").run(
          Math.max(0, Number(body.dailyCreditBudget) || 0),
          businessProfileId
        );
      }
      if (body.creativeStyle !== undefined) {
        db.prepare("UPDATE daily_content_configs SET creative_style = ? WHERE business_profile_id = ?").run(
          String(body.creativeStyle || "AUTO"),
          businessProfileId
        );
      }
      if (body.localFallbackEnabled !== undefined) {
        db.prepare("UPDATE daily_content_configs SET local_fallback_enabled = ? WHERE business_profile_id = ?").run(
          body.localFallbackEnabled ? 1 : 0,
          businessProfileId
        );
      }
    }

    return NextResponse.json({ ok: true, config });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to save daily content config." },
      { status: 500 }
    );
  }
}
