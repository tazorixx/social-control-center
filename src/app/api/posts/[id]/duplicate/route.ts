import { NextRequest, NextResponse } from "next/server";
import { PostService } from "@/lib/services/post";

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const duplicated = PostService.duplicatePost(id);
    return NextResponse.json({ post: duplicated }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to duplicate post" },
      { status: 400 }
    );
  }
}
