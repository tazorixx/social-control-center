import { NextRequest, NextResponse } from "next/server";
import { BrandAssetService } from "@/lib/studio/brand-assets";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId") || undefined;
    const assets = BrandAssetService.listBrandAssets(businessProfileId);
    return NextResponse.json({ ok: true, brandAssets: assets });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load brand assets." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!file || !(file instanceof Blob)) {
        return NextResponse.json({ ok: false, error: "Logo file is required." }, { status: 400 });
      }
      const brandName = String(form.get("brandName") || "").trim() || "Brand";
      const assetName = String(form.get("assetName") || "").trim() || (file as any).name || "Logo";
      const businessProfileId = String(form.get("businessProfileId") || "").trim() || null;
      const usageNotes = String(form.get("usageNotes") || "");
      const isDefault = String(form.get("isDefault") || "") === "true";
      const removeBackground = String(form.get("removeBackground") || "") === "true";

      const buffer = Buffer.from(await file.arrayBuffer());
      const res = await BrandAssetService.uploadBrandLogo({
        businessProfileId,
        brandName,
        assetName,
        buffer,
        fileName: (file as any).name || "logo.png",
        mimeType: file.type || "image/png",
        usageNotes,
        isDefault,
        removeBackground,
      });

      return NextResponse.json({ ok: true, ...res }, { status: 201 });
    }

    const body = await req.json();
    const action = String(body?.action || "");
    if (action === "set_default") {
      const brandAsset = BrandAssetService.setDefaultBrandAsset(String(body?.id || ""));
      return NextResponse.json({ ok: true, brandAsset });
    }
    if (action === "archive") {
      BrandAssetService.archiveBrandAsset(String(body?.id || ""));
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ ok: false, error: `Unknown brand asset action "${action}".` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Brand asset operation failed." },
      { status: 400 }
    );
  }
}
