import { NextRequest, NextResponse } from "next/server";
import { getStorageAdapter, ALLOWED_MIME_TYPES } from "@/lib/storage/adapter";
import fs from "node:fs";
import path from "node:path";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await params;
    const decodedName = decodeURIComponent(filename);

    const storage = getStorageAdapter();
    const filePath = storage.getFilePath(decodedName);

    if (!filePath || !fs.existsSync(filePath)) {
      return new NextResponse("File Not Found", { status: 404 });
    }

    // Determine MIME type from extension
    const ext = path.extname(decodedName).toLowerCase();
    let contentType = "application/octet-stream";
    for (const [mime, config] of ALLOWED_MIME_TYPES.entries()) {
      if (config.ext === ext) {
        contentType = mime;
        break;
      }
    }

    const fileBuffer = await fs.promises.readFile(filePath);

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": fileBuffer.length.toString(),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
