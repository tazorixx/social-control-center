import { NextRequest, NextResponse } from "next/server";
import { PostService, PostStatusError } from "@/lib/services/post";
import { MediaService, MediaAssetRecord } from "@/lib/services/media";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const post = PostService.getPostById(id);
    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    // Extract all unique media_ids referenced in variants
    const allMediaIds = new Set<string>();
    for (const v of post.variants ?? []) {
      try {
        const ids: string[] = JSON.parse(v.media_ids);
        ids.forEach((mid) => allMediaIds.add(mid));
      } catch {
        /* ignore */
      }
    }

    const attachedMedia: MediaAssetRecord[] = [];
    for (const mid of allMediaIds) {
      const asset = MediaService.getMediaById(mid);
      if (asset) attachedMedia.push(asset);
    }

    return NextResponse.json({ post, media: attachedMedia }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch post" },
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

    const updated = PostService.updatePost(id, {
      title: body.title,
      masterContent: body.masterContent,
      status: body.status,
      scheduledAt: body.scheduledAt,
      tags: body.tags,
      rejectionReason: body.rejectionReason,
      platformVariants: body.platformVariants,
    });

    return NextResponse.json({ post: updated }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update post" },
      { status: error instanceof PostStatusError ? 409 : 400 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const success = PostService.deletePost(id);
    if (!success) {
      return NextResponse.json({ error: "Post not found or could not be deleted" }, { status: 404 });
    }
    return NextResponse.json({ success: true, id }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to delete post" },
      { status: 500 }
    );
  }
}
