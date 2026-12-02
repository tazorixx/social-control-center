import { NextRequest, NextResponse } from "next/server";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { StaticContentGenerator } from "@/lib/studio/static-generator";
import { generatePlatformMetadata } from "@/lib/studio/metadata-generator";
import { PostService, SocialPlatform } from "@/lib/services/post";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;

  try {
    const body = (await req.json()) as any;
    const topic = typeof body?.topic === "string" && body.topic.trim()
      ? body.topic.trim()
      : "Three essentials of a good business website";
    const headline = typeof body?.headline === "string" && body.headline.trim()
      ? body.headline.trim()
      : topic;

    const bulletPoints = Array.isArray(body?.bulletPoints)
      ? body.bulletPoints.map(String)
      : [
          "Clear 3-second value proposition above the fold",
          "Fast mobile-first layout built for local buyers",
          "Direct WhatsApp & call-to-action button",
        ];

    const graphic = await StaticContentGenerator.generateGraphic({
      brandProfileId: body?.brandProfileId || null,
      topic,
      headline,
      subheadline: body?.subheadline,
      bulletPoints,
      ctaText: body?.ctaText,
      template: body?.template || "educational",
      presetSize: body?.presetSize || "1080x1350",
      format: body?.format || "jpeg",
    });

    const metadata = await generatePlatformMetadata({
      brandProfileId: body?.brandProfileId || null,
      topic,
      language: body?.language || "en",
      keyPoints: bulletPoints,
    });

    let post: any = null;
    if (body?.createDraft) {
      const targetPlatforms: SocialPlatform[] = Array.isArray(body?.platforms)
        ? body.platforms
        : ["instagram"];
      post = PostService.createPost({
        title: topic.slice(0, 80),
        masterContent: `${metadata.instagram.caption}\n\n${metadata.instagram.hashtags.join(" ")}`,
        platforms: targetPlatforms,
        platformVariants: targetPlatforms.map((p) => ({
          platform: p,
          accountId: body?.accountIds?.[p] || null,
          customizedContent:
            p === "facebook"
              ? `${metadata.facebook.postText}\n\n${metadata.facebook.hashtags.join(" ")}`
              : p === "youtube"
              ? metadata.youtube.description
              : `${metadata.instagram.caption}\n\n${metadata.instagram.hashtags.join(" ")}`,
          mediaIds: [graphic.asset.id],
          platformMetadata:
            p === "youtube" ? metadata.youtube : p === "facebook" ? metadata.facebook : metadata.instagram,
        })),
      });
    }

    return NextResponse.json(
      {
        ok: true,
        asset: graphic.asset,
        width: graphic.width,
        height: graphic.height,
        template: graphic.template,
        metadata,
        post,
      },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Static content generation failed." },
      { status: 500 }
    );
  }
}
