import { NextRequest, NextResponse } from "next/server";
import { DailyContentFactory } from "@/lib/studio/daily-factory";
import { DailyProductionScheduler } from "@/lib/video/daily-scheduler";
import { CompetitorIntelligenceService } from "@/lib/studio/competitor-intelligence";
import { StaticContentGenerator, DynamicCompositionSpec } from "@/lib/studio/static-generator";
import { generatePlatformMetadata } from "@/lib/studio/metadata-generator";
import { PostService } from "@/lib/services/post";
import { ApprovalService } from "@/lib/services/approval";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { getDb } from "@/lib/db";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId") || undefined;
    const targetDate = req.nextUrl.searchParams.get("targetDate") || undefined;

    // Promote any due Chromium items when dashboard polls
    DailyContentFactory.promoteDueChromiumItems();

    const items = DailyContentFactory.listDailyItems({ businessProfileId, targetDate, limit: 80 });
    const ideas = businessProfileId ? DailyContentFactory.listIdeas(businessProfileId, 40) : [];
    const schedulerStatus = DailyProductionScheduler.getStatus();

    return NextResponse.json({
      ok: true,
      items,
      ideas,
      schedulerStatus,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to list daily content." },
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

    const dayOffset = Number(body?.dayOffset || 0);
    const d = new Date();
    d.setDate(d.getDate() + dayOffset);
    const targetDate = body?.targetDate || d.toISOString().slice(0, 10);
    const generationMode = String(body?.generationMode || "daily_auto");

    if (
      generationMode === "competitor_research" ||
      generationMode === "selected_references" ||
      generationMode === "new_concept" ||
      generationMode === "design_variations"
    ) {
      const brand = BrandProfileService.getProfileById(businessProfileId);
      if (!brand) {
        return NextResponse.json({ ok: false, error: "Business profile not found." }, { status: 404 });
      }
      const config = DailyContentFactory.getOrCreateConfig(businessProfileId);
      const lang = body?.languageOverride || config.preferredLanguage || brand.preferredLanguage || "en";
      const allRefs = CompetitorIntelligenceService.listContentRefs(businessProfileId, 30);
      const selectedRefs = Array.isArray(body?.selectedRefIds) && body.selectedRefIds.length > 0
        ? allRefs.filter((r) => body.selectedRefIds.includes(r.id))
        : allRefs.slice(0, 3);

      const patterns = CompetitorIntelligenceService.ensureCreativePatterns(businessProfileId, brand);
      const isVariation = generationMode === "design_variations";
      const isConcept = generationMode === "new_concept";

      const spec: DynamicCompositionSpec = {
        brandProfileId: brand.id,
        topic: body?.topicOverride || brand.contentPillars[0] || brand.industry,
        headline: isVariation
          ? `${brand.name}: High-Converting Website & Local SEO`
          : isConcept
          ? `Why Local Customers Choose Businesses With Fast Websites`
          : `${brand.name}: Turn Online Searches Into Daily Calls`,
        subheadline: selectedRefs[0]?.captionExcerpt?.slice(0, 90) || brand.description,
        points:
          brand.productsServices.slice(0, 3).length > 0
            ? brand.productsServices.slice(0, 3)
            : ["Mobile-first speed under 2s", "Google Maps & local SEO", "1-tap WhatsApp inquiry"],
        ctaText: brand.approvedOffers[0] || brand.ctaPreferences,
        badgeText: isVariation ? "VARIATION" : isConcept ? "CONCEPT" : "RESEARCH-BACKED",
        backgroundTreatment: isVariation ? "split-duotone" : isConcept ? "editorial-light" : "asymmetric-dark",
        layoutStructure: isVariation ? "numbered-steps" : isConcept ? "split-left-right" : "bento-grid",
        typographyScale: isConcept ? "editorial-clean" : "bold-display",
        decorativeShapes: isConcept ? "grid-dots" : "geometric-rings",
        brandPlacement: "top-pill",
        ctaStyle: isConcept ? "outlined-banner" : "solid-pill",
        presetSize: "1080x1350",
        format: "jpeg",
      };

      const rendered = await StaticContentGenerator.generateDynamicComposition(spec);
      const meta = await generatePlatformMetadata({
        brandProfileId: brand.id,
        topic: spec.topic,
        headline: spec.headline,
        category: isConcept ? "educational" : "promotional",
        language: lang,
        keyPoints: spec.points,
      });

      const why = CompetitorIntelligenceService.buildWhyThisContent({
        brand,
        businessProfileId: brand.id,
        category: isConcept ? "educational" : "promotional",
        format: "IMAGE_POST",
        opportunity: `${generationMode.replace(/_/g, " ")} adaptation`,
        patternsUsed: patterns.slice(0, 2).map((p) => p.title),
      });

      const fullCaption = `${meta.instagram.caption}\n\n${meta.instagram.hashtags.join(" ")}`;
      const post = PostService.createPost({
        title: `[${brand.name}] ${spec.headline}`.slice(0, 120),
        masterContent: fullCaption,
        platforms: ["instagram", "facebook"],
        scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
        tags: [brand.name, generationMode, targetDate],
        createdBy: "CompetitorIntelligence",
        platformVariants: [
          {
            platform: "instagram",
            customizedContent: fullCaption,
            mediaIds: [rendered.asset.id],
            platformMetadata: { generationMode },
          },
          {
            platform: "facebook",
            customizedContent: `${meta.facebook.postText}\n\n${meta.facebook.hashtags.join(" ")}`,
            mediaIds: [rendered.asset.id],
          },
        ],
      });
      ApprovalService.submitForApproval(post.id, "CompetitorIntelligence");

      const itemId = randomUUID();
      const now = new Date().toISOString();
      getDb().prepare(`
        INSERT INTO daily_content_items (
          id, business_profile_id, config_id, batch_id, post_id, target_date, format, category,
          topic, headline, caption, hashtags_json, search_keywords_json, cta,
          media_ids_json, metadata_json, why_this_content_json, scheduled_for,
          generation_status, publishing_method, publishing_status, fingerprint, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'IMAGE_POST', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, 'PENDING_APPROVAL', ?, ?, ?)
      `).run(
        itemId,
        brand.id,
        config.id,
        randomUUID(),
        post.id,
        targetDate,
        isConcept ? "educational" : "promotional",
        spec.topic,
        spec.headline,
        meta.instagram.caption,
        JSON.stringify(meta.instagram.hashtags),
        JSON.stringify(meta.instagram.searchKeywords),
        spec.ctaText || brand.ctaPreferences,
        JSON.stringify([rendered.asset.id]),
        JSON.stringify(meta),
        JSON.stringify(why),
        new Date(Date.now() + 3600_000).toISOString(),
        config.publishingMethod,
        `${generationMode}-${Date.now()}`,
        now,
        now
      );

      const items = DailyContentFactory.listDailyItems({ businessProfileId, limit: 1 });
      return NextResponse.json({ ok: true, items, generationMode }, { status: 201 });
    }

    const result = await DailyContentFactory.generateDailyBatch({
      businessProfileId,
      targetDate,
      topicOverride: body?.topicOverride,
      languageOverride: body?.languageOverride,
      quantities: body?.quantities,
      reuseExistingVideo: body?.reuseExistingVideo !== false,
      skipRenderForTest: Boolean(body?.skipRenderForTest),
      runLiveResearch: Boolean(body?.runLiveResearch),
    });

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to generate daily content batch." },
      { status: 500 }
    );
  }
}
