import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { SocialVideoProducer } from "@/lib/video/producer";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ projectId: string; file: string }> }
) {
  try {
    const { projectId, file } = await params;
    if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) {
      return new NextResponse("Invalid Project ID", { status: 400 });
    }
    const safeProjectId = projectId;
    const safeFile = path.basename(file);

    if (safeFile === "preview.html") {
      const project = SocialVideoProducer.getProjectById(safeProjectId);
      if (!project) return new NextResponse("Not Found", { status: 404 });
      return new NextResponse(project.htmlSource, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:;",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const allowedFiles: Record<string, string> = {
      "output.mp4": "video/mp4",
      "thumbnail.jpg": "image/jpeg",
    };
    const contentType = allowedFiles[safeFile];
    if (!contentType) {
      return new NextResponse("Forbidden", { status: 403 });
    }

    const rendersRoot = path.resolve(process.cwd(), "data", "video_renders");
    const baseDir = path.resolve(rendersRoot, safeProjectId);
    const targetPath = path.resolve(baseDir, safeFile);
    if (
      !baseDir.startsWith(rendersRoot + path.sep) ||
      !targetPath.startsWith(baseDir + path.sep) ||
      !fs.existsSync(targetPath)
    ) {
      return new NextResponse("Not Found", { status: 404 });
    }

    const buf = await fs.promises.readFile(targetPath);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": buf.length.toString(),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
