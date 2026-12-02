import { NextRequest, NextResponse } from "next/server";
import { BrandProfileService } from "@/lib/video/brand-profile";

export const runtime = "nodejs";

export async function GET() {
  try {
    const profiles = BrandProfileService.listProfiles();
    return NextResponse.json({ ok: true, profiles });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to list brand profiles." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    if (
      typeof body?.name !== "string" ||
      !body.name.trim() ||
      typeof body?.description !== "string" ||
      !body.description.trim() ||
      typeof body?.industry !== "string" ||
      !body.industry.trim()
    ) {
      return NextResponse.json(
        { ok: false, error: "Brand name, description, and industry must be non-empty strings." },
        { status: 400 }
      );
    }

    const toArr = (v: unknown): string[] =>
      Array.isArray(v)
        ? v.map((s) => String(s).trim()).filter(Boolean)
        : typeof v === "string"
        ? v.split(/[\n,]/).map((s) => s.trim()).filter(Boolean)
        : [];

    const profile = BrandProfileService.upsertProfile({
      id: body.id,
      name: body.name,
      description: body.description,
      website: body.website ?? null,
      industry: body.industry,
      targetAudience: body.targetAudience || "Target customers",
      brandVoice: body.brandVoice || "Clear, practical, authentic",
      primaryColor: body.primaryColor,
      secondaryColor: body.secondaryColor,
      accentColor: body.accentColor,
      logoUrl: body.logoUrl ?? null,
      typography: body.typography,
      preferredDirection: body.preferredDirection,
      forbiddenClaims: toArr(body.forbiddenClaims),
      ctaPreferences: body.ctaPreferences,
      socialProfiles: body.socialProfiles ?? {},
      approvedMediaIds: Array.isArray(body.approvedMediaIds) ? body.approvedMediaIds : [],
      location: body.location || "India",
      preferredLanguage: body.preferredLanguage || "en",
      competitors: toArr(body.competitors),
      productsServices: toArr(body.productsServices),
      marketingObjectives: toArr(body.marketingObjectives),
      contactInfo: body.contactInfo && typeof body.contactInfo === "object" ? body.contactInfo : {},
      approvedOffers: toArr(body.approvedOffers),
      approvedPricing: toArr(body.approvedPricing),
      approvedTestimonials: toArr(body.approvedTestimonials),
      contentPillars: toArr(body.contentPillars),
      visualStyle: body.visualStyle || "clean-modern",
      isDefault: Boolean(body.isDefault),
    });

    return NextResponse.json({ ok: true, profile }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to save brand profile." },
      { status: 500 }
    );
  }
}
