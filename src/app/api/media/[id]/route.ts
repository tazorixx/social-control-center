import { NextRequest, NextResponse } from "next/server";
import { MediaService } from "@/lib/services/media";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const media = MediaService.getMediaById(id);
    if (!media) {
      return NextResponse.json({ error: "Media asset not found" }, { status: 404 });
    }

    const usage = MediaService.getMediaUsage(id);
    return NextResponse.json({ media, usage }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch media" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();

    if (body.action === "restore") {
      const media = MediaService.restoreFromTrash(id);
      return NextResponse.json({ media }, { status: 200 });
    }
    if (body.action === "trash") {
      const result = MediaService.moveToTrash(id);
      return NextResponse.json(result, { status: 200 });
    }

    let updated = MediaService.getMediaById(id);
    if (!updated) {
      return NextResponse.json({ error: "Media asset not found" }, { status: 404 });
    }
    if (typeof body.fileName === "string" && body.fileName.trim()) {
      updated = MediaService.renameMedia(id, body.fileName);
    }
    if (body.altText !== undefined || body.tags !== undefined) {
      updated = MediaService.updateMediaMetadata(id, {
        altText: body.altText,
        tags: body.tags,
      });
    }

    return NextResponse.json({ media: updated }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update media metadata" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const force = searchParams.get("force") === "true";
    const mode = searchParams.get("mode");

    if (mode === "trash") {
      const result = MediaService.moveToTrash(id);
      return NextResponse.json(result, { status: 200 });
    }

    const result = await MediaService.deleteMedia(id, force);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete media asset";
    const status = message.includes("currently referenced") ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
