import { NextRequest, NextResponse } from "next/server";
import path from "node:path";
import { getDb } from "@/lib/db";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { PostService } from "@/lib/services/post";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const itemId = body?.itemId ? String(body.itemId) : null;
    const postId = body?.postId ? String(body.postId) : null;
    const skipBrowserLaunch = Boolean(body?.skipBrowserLaunch);

    const db = getDb();
    let captionWithHashtags = "";
    let mediaIds: string[] = [];
    let headline = "";
    let format = "IMAGE_POST";

    if (itemId) {
      const row = db.prepare("SELECT * FROM daily_content_items WHERE id = ?").get(itemId) as any;
      if (!row) {
        return NextResponse.json({ ok: false, error: "Daily content item not found." }, { status: 404 });
      }
      headline = row.headline;
      format = row.format;
      const hashtags = JSON.parse(row.hashtags_json || "[]") as string[];
      captionWithHashtags = `${row.caption}\n\n${hashtags.join(" ")}`.trim();
      mediaIds = JSON.parse(row.media_ids_json || "[]") as string[];
    } else if (postId) {
      const post = PostService.getPostById(postId);
      if (!post) {
        return NextResponse.json({ ok: false, error: "Post not found." }, { status: 404 });
      }
      headline = post.title;
      const igVariant = post.variants?.find((v) => v.platform === "instagram");
      captionWithHashtags = igVariant?.customized_content || post.master_content;
      mediaIds = igVariant ? JSON.parse(igVariant.media_ids || "[]") : [];
    } else {
      return NextResponse.json({ ok: false, error: "itemId or postId is required." }, { status: 400 });
    }

    const localFilePaths: string[] = [];
    const downloadUrls: string[] = [];
    for (const mid of mediaIds) {
      const m = db.prepare("SELECT storage_key, file_name, file_path FROM media_assets WHERE id = ?").get(mid) as any;
      if (m) {
        const key = m.storage_key || (m.file_path ? path.basename(m.file_path) : m.file_name);
        localFilePaths.push(m.file_path);
        downloadUrls.push(`/api/media/serve/${encodeURIComponent(key)}`);
      }
    }

    const handoff = skipBrowserLaunch
      ? {
          status: instagramBrowserManager.getStatus(),
          createInterfaceOpened: false,
          targetUrl: "https://www.instagram.com/",
        }
      : await instagramBrowserManager.openCreateHandoff({
          expectedUsername: "rameshgaytonde7",
          headless: Boolean(body?.headless),
        });

    const checklist = [
      `1. Confirm Chromium is logged into @${handoff.status.expectedUsername} (State: ${handoff.status.state}).`,
      `2. In Instagram Create, upload the prepared media file${localFilePaths.length > 1 ? "s in order" : ""}: ${localFilePaths[0] || "Select from Media Library"}.`,
      `3. Paste the ready-to-copy caption and hashtags into Instagram.`,
      `4. Click Share in Instagram, then paste the published permalink below to mark it Published.`,
    ];

    return NextResponse.json({
      ok: true,
      headline,
      format,
      browserStatus: handoff.status,
      accountVerified: handoff.status.state === "CONNECTED",
      createInterfaceOpened: handoff.createInterfaceOpened,
      targetUrl: handoff.targetUrl,
      captionWithHashtags,
      localFilePaths,
      downloadUrls,
      carouselZipUrl:
        mediaIds.length > 1
          ? `/api/daily-content/carousel-zip?ids=${encodeURIComponent(mediaIds.join(","))}`
          : null,
      checklist,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to open Chromium publishing handoff." },
      { status: 500 }
    );
  }
}
