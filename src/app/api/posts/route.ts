import { NextRequest, NextResponse } from "next/server";
import { PostService, type SocialPlatform } from "@/lib/services/post";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") ?? undefined;
    const posts = PostService.listPosts(status);
    return NextResponse.json({ posts }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch posts." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { title, masterContent, platforms, scheduledAt, tags } = body;

    if (!title || typeof title !== "string") {
      return NextResponse.json({ error: "Field 'title' is required." }, { status: 400 });
    }
    if (!masterContent || typeof masterContent !== "string") {
      return NextResponse.json({ error: "Field 'masterContent' is required." }, { status: 400 });
    }

    const post = PostService.createPost({
      title,
      masterContent,
      platforms: Array.isArray(platforms) ? (platforms as SocialPlatform[]) : undefined,
      scheduledAt: scheduledAt ?? null,
      tags: Array.isArray(tags) ? tags : [],
      platformVariants: Array.isArray(body.platformVariants) ? body.platformVariants : undefined,
    });

    return NextResponse.json({ post }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to create post." },
      { status: 400 }
    );
  }
}
