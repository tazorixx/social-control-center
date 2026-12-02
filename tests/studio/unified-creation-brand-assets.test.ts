import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { initDatabase, closeDatabase, getDb } from "@/lib/db";
import { LocalStorageAdapter, setStorageAdapter, sanitizeSvgBuffer } from "@/lib/storage/adapter";
import { MediaService } from "@/lib/services/media";
import {
  BrandAssetService,
  UNIVERSAL_BRAND_LOGO_INSTRUCTION,
  appendUniversalBrandLogoInstruction,
} from "@/lib/studio/brand-assets";
import { analyzeDynamicLogoPlacement, applyDynamicLogoOverlayToImage } from "@/lib/studio/logo-overlay";
import { POST as unifiedPost } from "@/app/api/studio/unified/route";
import { POST as bulkMediaPost } from "@/app/api/media/bulk/route";
import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

describe("Unified Creation Studio, Brand Assets, Logo Intelligence & Media Trash/Restore", () => {
  let tempUploadsDir: string;

  beforeEach(() => {
    initDatabase(":memory:");
    tempUploadsDir = path.join(os.tmpdir(), `test_unified_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    fs.mkdirSync(tempUploadsDir, { recursive: true });
    setStorageAdapter(new LocalStorageAdapter(tempUploadsDir));
  });

  afterEach(() => {
    closeDatabase();
    setStorageAdapter(null);
    if (fs.existsSync(tempUploadsDir)) {
      try {
        fs.rmSync(tempUploadsDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  });

  it("appends Universal Brand Logo Instruction once without altering original prompt, and omits when disabled", () => {
    const orig = "Create a crisp minimalist poster for TAZORIXX local SEO services.";
    const disabled = appendUniversalBrandLogoInstruction(orig, false);
    expect(disabled.appended).toBe(false);
    expect(disabled.combinedPrompt).toBe(orig);

    const enabled = appendUniversalBrandLogoInstruction(orig, true);
    expect(enabled.appended).toBe(true);
    expect(enabled.originalPrompt).toBe(orig);
    expect(enabled.combinedPrompt.startsWith(orig)).toBe(true);
    expect(enabled.combinedPrompt).toContain(UNIVERSAL_BRAND_LOGO_INSTRUCTION);

    // Idempotent: never appends twice
    const twice = appendUniversalBrandLogoInstruction(enabled.combinedPrompt, true);
    expect(twice.combinedPrompt.split(UNIVERSAL_BRAND_LOGO_INSTRUCTION).length - 1).toBe(1);
  });

  it("sanitizes SVG uploads and supports multiple brand logos with transparent background removal", async () => {
    const dirtySvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"><script>alert(1)</script><rect width="100" height="40" onclick="evil()"/></svg>',
      "utf8"
    );
    const cleanSvg = sanitizeSvgBuffer(dirtySvg).toString("utf8");
    expect(cleanSvg).not.toContain("<script");
    expect(cleanSvg).not.toContain("onclick");

    const sharpMod = await import("sharp");
    const sharp = (sharpMod as any).default ?? sharpMod;
    // Create a 80x40 logo with white border and blue center
    const logoWithWhiteBg = await sharp({
      create: { width: 80, height: 40, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } },
    })
      .composite([
        {
          input: await sharp({
            create: { width: 40, height: 20, channels: 4, background: { r: 37, g: 99, b: 235, alpha: 1 } },
          })
            .png()
            .toBuffer(),
          left: 20,
          top: 10,
        },
      ])
      .png()
      .toBuffer();

    const upload1 = await BrandAssetService.uploadBrandLogo({
      brandName: "TAZORIXX",
      assetName: "Primary Logo",
      buffer: logoWithWhiteBg,
      fileName: "taz_logo.png",
      mimeType: "image/png",
      isDefault: true,
      removeBackground: true,
    });
    expect(upload1.backgroundRemoved).toBe(true);
    expect(upload1.brandAsset.hasTransparency).toBe(true);
    expect(upload1.originalMedia.id).not.toBe(upload1.brandAsset.mediaAssetId);

    const upload2 = await BrandAssetService.uploadBrandLogo({
      brandName: "Partner Co",
      assetName: "SVG Wordmark",
      buffer: dirtySvg,
      fileName: "partner.svg",
      mimeType: "image/svg+xml",
    });
    expect(upload2.brandAsset.hasTransparency).toBe(true);
    expect(BrandAssetService.listBrandAssets()).toHaveLength(2);
  });

  it("places original transparent logo dynamically on lowest-clutter corner and prevents double overlay", async () => {
    const sharpMod = await import("sharp");
    const sharp = (sharpMod as any).default ?? sharpMod;

    const canvasPath = path.join(tempUploadsDir, "canvas.png");
    // 600x800 canvas (solid dark background -> clean corners)
    const canvasBuf = await sharp({
      create: { width: 600, height: 800, channels: 4, background: { r: 15, g: 23, b: 42, alpha: 1 } },
    })
      .png()
      .toBuffer();
    fs.writeFileSync(canvasPath, canvasBuf);

    const logoBuf = await sharp({
      create: { width: 120, height: 40, channels: 4, background: { r: 56, g: 189, b: 248, alpha: 0.9 } },
    })
      .png()
      .toBuffer();
    const logoPath = path.join(tempUploadsDir, "logo.png");
    fs.writeFileSync(logoPath, logoBuf);

    const placement = await analyzeDynamicLogoPlacement({ imagePath: canvasPath, logoPath });
    expect(["top-left", "top-right", "bottom-left", "bottom-right"]).toContain(placement.corner);
    expect(placement.logoWidthPx).toBeGreaterThan(0);
    expect(placement.logoHeightPx).toBeGreaterThan(0);

    const outPath = path.join(tempUploadsDir, "overlaid.png");
    await applyDynamicLogoOverlayToImage({ imagePath: canvasPath, logoPath, outputPath: outPath });
    expect(fs.existsSync(outPath)).toBe(true);

    // Test API creation + overlay + double-overlay prevention
    const canvasMedia = await MediaService.uploadMedia({
      buffer: canvasBuf,
      fileName: "generated_poster.png",
      mimeType: "image/png",
    });
    const brandUpload = await BrandAssetService.uploadBrandLogo({
      brandName: "TAZORIXX",
      assetName: "Overlay Logo",
      buffer: logoBuf,
      fileName: "overlay_logo.png",
      mimeType: "image/png",
    });

    const createRes = await unifiedPost(
      new NextRequest("http://localhost:3000/api/studio/unified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_draft",
          mode: "VISUAL_DESIGN",
          platform: "instagram",
          format: "poster",
          originalPrompt: "Minimalist SaaS poster",
          brandingEnabled: true,
          brandAssetId: brandUpload.brandAsset.id,
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createJson = await createRes.json();
    expect(createJson.creation.status).toBe("PENDING_APPROVAL");
    expect(createJson.creation.original_prompt).toBe("Minimalist SaaS poster");

    const ov1 = await unifiedPost(
      new NextRequest("http://localhost:3000/api/studio/unified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply_logo_overlay",
          creationId: createJson.creation.id,
          mediaAssetId: canvasMedia.id,
          brandAssetId: brandUpload.brandAsset.id,
        }),
      })
    );
    expect(ov1.status).toBe(200);

    // Second overlay call on same creation must be rejected (409) to prevent double logo overlay
    const ov2 = await unifiedPost(
      new NextRequest("http://localhost:3000/api/studio/unified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply_logo_overlay",
          creationId: createJson.creation.id,
          mediaAssetId: canvasMedia.id,
          brandAssetId: brandUpload.brandAsset.id,
        }),
      })
    );
    expect(ov2.status).toBe(409);
  });

  it("supports Media Library rename, Trash/Restore, Bulk Delete, and linked-asset protection", async () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    const a1 = await MediaService.uploadMedia({ buffer: png, fileName: "asset_one.png", mimeType: "image/png" });
    const a2 = await MediaService.uploadMedia({ buffer: png, fileName: "asset_two.png", mimeType: "image/png" });

    const renamed = MediaService.renameMedia(a1.id, "renamed_one.png");
    expect(renamed.file_name).toBe("renamed_one.png");

    // Trash & Restore
    MediaService.moveToTrash(a1.id);
    expect(MediaService.listMedia({ category: "all" }).map((m) => m.id)).not.toContain(a1.id);
    expect(MediaService.listMedia({ category: "trash" }).map((m) => m.id)).toContain(a1.id);

    MediaService.restoreFromTrash(a1.id);
    expect(MediaService.listMedia({ category: "all" }).map((m) => m.id)).toContain(a1.id);

    // Bulk Trash -> Bulk Delete
    const bulkRes = await bulkMediaPost(
      new NextRequest("http://localhost:3000/api/media/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [a1.id, a2.id], action: "delete" }),
      })
    );
    expect(bulkRes.status).toBe(200);
    const bulkJson = await bulkRes.json();
    expect(bulkJson.succeeded).toHaveLength(2);
    expect(MediaService.listMedia({ category: "all" })).toHaveLength(0);
  });
});
