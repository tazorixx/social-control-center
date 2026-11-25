import { NextRequest, NextResponse } from "next/server";
import { BrandProfileService } from "@/lib/video/brand-profile";

export const runtime = "nodejs";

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
      forbiddenClaims: Array.isArray(body.forbiddenClaims)
        ? body.forbiddenClaims
        : typeof body.forbiddenClaims === "string"
        ? body.forbiddenClaims.split(",").map((s: string) => s.trim()).filter(Boolean)
        : [],
      ctaPreferences: body.ctaPreferences,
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
