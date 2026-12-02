import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { BrandAssetService, appendUniversalBrandLogoInstruction } from "@/lib/studio/brand-assets";
import { applyDynamicLogoOverlayToImage, applyDynamicLogoOverlayToVideo } from "@/lib/studio/logo-overlay";
import { MediaService } from "@/lib/services/media";
import { PostService } from "@/lib/services/post";
import { BrandProfileService } from "@/lib/video/brand-profile";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const businessProfileId =
      req.nextUrl.searchParams.get("businessProfileId") ||
      BrandProfileService.getDefaultProfile()?.id ||
      null;

    const brandAssets = BrandAssetService.listBrandAssets(businessProfileId);
    const creations = db
      .prepare("SELECT * FROM creation_records ORDER BY created_at DESC LIMIT 20")
      .all() as any[];

    let opportunities: any[] = [];
    try {
      opportunities = db
        .prepare("SELECT * FROM growth_opportunities ORDER BY created_at DESC LIMIT 12")
        .all() as any[];
    } catch {
      opportunities = [];
    }

    return NextResponse.json({
      ok: true,
      businessProfileId,
      brandAssets,
      creations,
      opportunities,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load Creation Studio state." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body?.action || "create_draft");
    const db = getDb();

    if (action === "create_draft") {
      const mode = (body?.mode || "DIRECT_PROMPT") as "RESEARCH" | "DIRECT_PROMPT" | "VISUAL_DESIGN";
      const platform = String(body?.platform || "instagram");
      const format = String(body?.format || "4:5");
      const objective = String(body?.objective || "");
      const originalPrompt = String(body?.originalPrompt || "");
      const brandingEnabled = Boolean(body?.brandingEnabled);
      const brandAssetId = brandingEnabled && body?.brandAssetId ? String(body.brandAssetId) : null;
      const businessProfileId =
        String(body?.businessProfileId || "") || BrandProfileService.getDefaultProfile()?.id || null;
      const provider = String(body?.provider || "GEMINI");

      if (!originalPrompt.trim()) {
        return NextResponse.json({ ok: false, error: "Please provide a prompt or topic." }, { status: 400 });
      }

      // Preserve originalPrompt unchanged; append Universal Brand Logo Instruction only when branding is enabled
      const promptRes = appendUniversalBrandLogoInstruction(originalPrompt, brandingEnabled);

      let postId: string | null = null;
      const shouldCreatePost = mode !== "VISUAL_DESIGN" || Boolean(body?.saveAsPost);
      if (shouldCreatePost) {
        const title = String(body?.headline || originalPrompt.slice(0, 80)).trim();
        const caption = String(body?.caption || originalPrompt).trim();
        const cta = String(body?.cta || "").trim();
        const hashtags = String(body?.hashtags || "").trim();
        const masterContent = [caption, cta, hashtags].filter(Boolean).join("\n\n");

        const post = PostService.createPost({
          title,
          masterContent,
          tags: [mode.toLowerCase(), format, ...(brandingEnabled ? ["branded"] : [])],
          platforms: [platform === "facebook" || platform === "linkedin" || platform === "x" || platform === "youtube" ? platform : "instagram"],
        });
        // Keep all creations in PENDING_APPROVAL until explicitly approved
        db.prepare("UPDATE posts SET status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?").run(
          new Date().toISOString(),
          post.id
        );
        postId = post.id;
      }

      const id = randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO creation_records (
          id, business_profile_id, mode, platform, format, objective,
          branding_enabled, brand_asset_id, original_prompt, universal_logo_instruction_version,
          combined_prompt, provider, reference_attached, overlay_status, output_media_ids_json,
          post_id, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'NOT_APPLIED', '[]', ?, 'PENDING_APPROVAL', ?, ?)`
      ).run(
        id,
        businessProfileId,
        mode,
        platform,
        format,
        objective,
        brandingEnabled ? 1 : 0,
        brandAssetId,
        promptRes.originalPrompt,
        promptRes.version,
        promptRes.combinedPrompt,
        provider,
        postId,
        now,
        now
      );

      const created = db.prepare("SELECT * FROM creation_records WHERE id = ?").get(id);
      return NextResponse.json({ ok: true, creation: created, promptInfo: promptRes }, { status: 201 });
    }

    if (action === "apply_logo_overlay") {
      const creationId = String(body?.creationId || "");
      const mediaAssetId = String(body?.mediaAssetId || "");
      const brandAssetId = String(body?.brandAssetId || "");
      if (!mediaAssetId || !brandAssetId) {
        return NextResponse.json({ ok: false, error: "mediaAssetId and brandAssetId are required." }, { status: 400 });
      }

      const creation = creationId
        ? (db.prepare("SELECT * FROM creation_records WHERE id = ?").get(creationId) as any)
        : null;
      if (creation && creation.overlay_status === "APPLIED" && !body?.force) {
        return NextResponse.json(
          { ok: false, error: "Logo overlay has already been applied to this creation (prevented double overlay)." },
          { status: 409 }
        );
      }

      const targetMedia = MediaService.getMediaById(mediaAssetId);
      const brandAsset = BrandAssetService.getBrandAssetById(brandAssetId);
      if (!targetMedia || !brandAsset?.media) {
        return NextResponse.json({ ok: false, error: "Target media or brand logo asset not found." }, { status: 404 });
      }

      const isVideo = targetMedia.mime_type.startsWith("video/");
      const tmpOut = path.resolve(
        process.cwd(),
        "data",
        "tmp_watermark_clean",
        `${randomUUID()}_logo.${isVideo ? "mp4" : "png"}`
      );

      let placementInfo: any = {};
      if (isVideo) {
        const res = await applyDynamicLogoOverlayToVideo({
          videoPath: targetMedia.file_path,
          logoPath: brandAsset.media.file_path,
          outputPath: tmpOut,
        });
        placementInfo = { corner: res.corner };
      } else {
        const res = await applyDynamicLogoOverlayToImage({
          imagePath: targetMedia.file_path,
          logoPath: brandAsset.media.file_path,
          outputPath: tmpOut,
        });
        placementInfo = res.placement;
      }

      const overlaidMedia = await MediaService.uploadMedia({
        buffer: fs.readFileSync(tmpOut),
        fileName: `${targetMedia.file_name.replace(/\.[^.]+$/, "")}_branded.${isVideo ? "mp4" : "png"}`,
        mimeType: isVideo ? "video/mp4" : "image/png",
        altText: `${targetMedia.alt_text || targetMedia.file_name} (Logo Overlay)`,
        tags: ["logo-overlaid", isVideo ? "video" : "image", brandAsset.brandName],
        width: targetMedia.width ?? undefined,
        height: targetMedia.height ?? undefined,
        durationSeconds: targetMedia.duration_seconds ?? undefined,
      });
      if (fs.existsSync(tmpOut)) fs.rmSync(tmpOut, { force: true });

      if (creation) {
        db.prepare(
          "UPDATE creation_records SET overlay_status = 'APPLIED', output_media_ids_json = ?, updated_at = ? WHERE id = ?"
        ).run(JSON.stringify([overlaidMedia.id]), new Date().toISOString(), creation.id);
      }

      return NextResponse.json({ ok: true, overlaidMedia, placement: placementInfo });
    }

    if (action === "handoff_chatgpt") {
      const { chatGPTBrowserManager } = await import("@/lib/chatgpt/browser-manager");
      const brandAsset = body?.brandAssetId ? BrandAssetService.getBrandAssetById(String(body.brandAssetId)) : null;
      const res = await chatGPTBrowserManager.sendPromptWithOptionalReference({
        promptText: String(body?.combinedPrompt || ""),
        referenceImagePath: brandAsset?.media?.file_path || null,
      });
      return NextResponse.json(res);
    }

    if (action === "handoff_gemini") {
      const { geminiBrowserManager } = await import("@/lib/gemini/browser-manager");
      const brandAsset = body?.brandAssetId ? BrandAssetService.getBrandAssetById(String(body.brandAssetId)) : null;
      const res = await geminiBrowserManager.generateAndDownloadImage({
        promptText: String(body?.combinedPrompt || ""),
        destFileName: `studio_${Date.now()}.png`,
        referenceImagePath: brandAsset?.media?.file_path || undefined,
      });
      return NextResponse.json(res);
    }

    return NextResponse.json({ ok: false, error: `Unknown unified studio action "${action}".` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Unified studio action failed." },
      { status: 500 }
    );
  }
}
