import { NextRequest, NextResponse } from "next/server";
import { MediaService } from "@/lib/services/media";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") ?? undefined;
    const typeParam = searchParams.get("type");
    const type = typeParam === "image" || typeParam === "video" ? typeParam : undefined;
    const tag = searchParams.get("tag") ?? undefined;

    const media = MediaService.listMedia({ search, type, tag });
    return NextResponse.json({ media }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list media assets" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json(
        { error: "A valid file must be provided in the 'file' form field." },
        { status: 400 }
      );
    }

    const fileName = (file as any).name || "uploaded_media";
    const mimeType = file.type || "application/octet-stream";
    const buffer = Buffer.from(await file.arrayBuffer());

    const altText = (formData.get("altText") as string) || undefined;
    const tagsRaw = formData.get("tags") as string;
    let tags: string[] | undefined;
    if (tagsRaw) {
      try {
        tags = JSON.parse(tagsRaw);
      } catch {
        tags = tagsRaw.split(",").map((t) => t.trim()).filter(Boolean);
      }
    }

    const record = await MediaService.uploadMedia({
      buffer,
      fileName,
      mimeType,
      altText,
      tags,
    });

    return NextResponse.json({ media: record }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to upload media asset";
    const status = message.includes("exceeds maximum") || message.includes("Unsupported MIME") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
