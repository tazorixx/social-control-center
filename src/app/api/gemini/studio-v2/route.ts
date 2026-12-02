import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { CreativeResearchService } from "@/lib/gemini/creative-research";
import { AdvertisingStudioV2, CreativeStyleV2 } from "@/lib/gemini/studio-v2";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";
import { GeminiVideoAssembler } from "@/lib/gemini/video-assembler";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId") || "";
    const sources = CreativeResearchService.seedAdvertisingSources();
    const campaigns = businessProfileId
      ? (getDb()
          .prepare("SELECT * FROM creative_campaigns WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 10")
          .all(businessProfileId) as any[])
      : [];
    return NextResponse.json({
      ok: true,
      sources,
      campaigns: campaigns.map((c) => ({
        id: c.id,
        campaignName: c.campaign_name,
        selectedConceptId: c.selected_concept_id,
        concepts: JSON.parse(c.concepts_json || "[]"),
        createdAt: c.created_at,
      })),
    });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Failed to load Studio V2" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const action = String(body?.action || "");

    if (action === "open_flow") {
      const status = await geminiBrowserManager.openFlow({ headless: Boolean(body?.headless) });
      return NextResponse.json({ ok: true, status });
    }

    if (action === "generate_campaign") {
      const businessProfileId = String(body?.businessProfileId || "");
      const campaign = AdvertisingStudioV2.generateCampaignConcepts({
        businessProfileId,
        topicOverride: body?.topicOverride,
        preferredStyle: body?.preferredStyle as CreativeStyleV2 | undefined,
      });
      const imageSpec = AdvertisingStudioV2.prepareArtDirectedImageSpec({
        businessProfileId,
        concept: campaign.selectedConcept,
      });
      const production = AdvertisingStudioV2.prepare30sDirectorProduction({
        businessProfileId,
        concept: campaign.selectedConcept,
        campaignId: campaign.campaignId,
        destination: body?.destination || "GEMINI",
      });

      const db = getDb();
      const now = new Date().toISOString();
      const imgJobId = randomUUID();
      const vidJobId = randomUUID();

      db.prepare(`
        INSERT INTO gemini_generation_jobs (
          id, business_profile_id, campaign_id, correlation_id, destination,
          job_type, creative_mode, status, prompt_text, aspect_ratio,
          creative_brief_json, visual_style, story_structure, creative_concept_json,
          imported_media_ids_json, provenance_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'GEMINI', 'IMAGE', 'CONCEPTUAL', 'PROMPT_READY', ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)
      `).run(
        imgJobId,
        businessProfileId,
        campaign.campaignId,
        `img-${production.correlationId}`,
        imageSpec.compiledPrompt,
        imageSpec.aspectRatio,
        JSON.stringify(imageSpec),
        campaign.selectedConcept.creativeStyle,
        campaign.selectedConcept.storyStructure,
        JSON.stringify(campaign.selectedConcept),
        JSON.stringify({ aiGenerated: true, engine: "studio-v2", apiKeyUsed: false }),
        now,
        now
      );

      db.prepare(`
        INSERT INTO gemini_generation_jobs (
          id, business_profile_id, campaign_id, correlation_id, destination,
          audio_mode, visual_style, story_structure, creative_concept_json,
          job_type, creative_mode, status, prompt_text, video_storyboard_json,
          aspect_ratio, duration_seconds, creative_brief_json, scene_prompts_json,
          quality_gate_json, imported_media_ids_json, provenance_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'HYBRID_REEL', 'CONCEPTUAL', 'PROMPT_READY', ?, ?, '9:16', 30, ?, ?, ?, '[]', ?, ?, ?)
      `).run(
        vidJobId,
        businessProfileId,
        campaign.campaignId,
        production.correlationId,
        production.destination,
        production.audioMode,
        campaign.selectedConcept.creativeStyle,
        campaign.selectedConcept.storyStructure,
        JSON.stringify(campaign.selectedConcept),
        production.scenes.map((s) => `Scene ${s.sceneNumber} (${s.startSec}-${s.endSec}s): ${s.compiledPrompt}`).join("\n\n"),
        JSON.stringify({ scenes: production.scenes }),
        JSON.stringify({ referenceAssets: production.referenceAssets }),
        JSON.stringify(production.scenes),
        JSON.stringify(production.validation),
        JSON.stringify({ aiGenerated: true, engine: "studio-v2", apiKeyUsed: false }),
        now,
        now
      );

      return NextResponse.json(
        { ok: true, campaign, imageSpec, production, imageJobId: imgJobId, videoJobId: vidJobId },
        { status: 201 }
      );
    }

    if (action === "record_feedback") {
      const res = AdvertisingStudioV2.recordFeedback(body);
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "assemble_reel") {
      const res = await GeminiVideoAssembler.assemble30sReel({
        jobId: String(body.jobId),
        clipPaths: Array.isArray(body.clipPaths) ? body.clipPaths : [],
        title: body.title,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ ok: false, error: `Unknown action "${action}"` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Studio V2 action failed" }, { status: 500 });
  }
}
