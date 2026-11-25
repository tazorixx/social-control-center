import { NextRequest, NextResponse } from "next/server";
import { getStorageAdapter, ALLOWED_MIME_TYPES } from "@/lib/storage/adapter";
import { verifySignedMediaParams } from "@/lib/storage/media-delivery";
import fs from "node:fs";
import path from "node:path";

function resolveMediaContext(storageKey: string) {
  const storage = getStorageAdapter();
  const filePath = storage.getFilePath(storageKey);
  if (!filePath || !fs.existsSync(filePath)) {
    return null;
  }

  const ext = path.extname(storageKey).toLowerCase();
  let contentType = "application/octet-stream";
  for (const [mime, config] of ALLOWED_MIME_TYPES.entries()) {
    if (config.ext === ext) {
      contentType = mime;
      break;
    }
  }

  return { storageKey, filePath, contentType };
}

function authorizeRequest(req: NextRequest, storageKey: string): NextResponse | null {
  const url = new URL(req.url);
  const exp = url.searchParams.get("exp");
  const sig = url.searchParams.get("sig");
  const requireSigned =
    process.env.MEDIA_REQUIRE_SIGNED_EXTERNAL === "true" ||
    process.env.PUBLISHING_MODE === "live";

  const hostHeader = req.headers.get("host") || "";
  const isLocalHost =
    hostHeader.startsWith("127.0.0.1") || hostHeader.startsWith("localhost");

  // Always verify if signature params are present, or if strict signing is required for non-local/external access
  if (exp !== null || sig !== null || (requireSigned && !isLocalHost) || process.env.MEDIA_REQUIRE_SIGNED_EXTERNAL === "true") {
    try {
      const check = verifySignedMediaParams(storageKey, exp, sig);
      if (!check.valid) {
        return new NextResponse(check.reason || "Forbidden", { status: 403 });
      }
    } catch {
      return new NextResponse("Forbidden", { status: 403 });
    }
  }

  return null;
}

export async function HEAD(
  req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await params;
    const authError = authorizeRequest(req, filename);
    if (authError) {
      return new NextResponse(null, { status: authError.status });
    }

    const ctx = resolveMediaContext(filename);
    if (!ctx) {
      return new NextResponse(null, { status: 404 });
    }

    const stat = await fs.promises.stat(ctx.filePath);
    return new NextResponse(null, {
      status: 200,
      headers: {
        "Content-Type": ctx.contentType,
        "Content-Length": stat.size.toString(),
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse(null, { status: 500 });
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await params;
    const authError = authorizeRequest(req, filename);
    if (authError) {
      return authError;
    }

    const ctx = resolveMediaContext(filename);
    if (!ctx) {
      return new NextResponse("File Not Found", { status: 404 });
    }

    const stat = await fs.promises.stat(ctx.filePath);
    const totalSize = stat.size;
    const rangeHeader = req.headers.get("range");

    if (rangeHeader && rangeHeader.startsWith("bytes=")) {
      const [startStr, endStr] = rangeHeader.replace("bytes=", "").split("-");
      const start = Number.parseInt(startStr, 10);
      const end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;

      if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= totalSize) {
        return new NextResponse("Range Not Satisfiable", {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }

      const chunkSize = end - start + 1;
      const fh = await fs.promises.open(ctx.filePath, "r");
      try {
        const buffer = Buffer.alloc(chunkSize);
        await fh.read(buffer, 0, chunkSize, start);
        return new NextResponse(buffer, {
          status: 206,
          headers: {
            "Content-Type": ctx.contentType,
            "Content-Length": chunkSize.toString(),
            "Content-Range": `bytes ${start}-${end}/${totalSize}`,
            "Accept-Ranges": "bytes",
            "X-Content-Type-Options": "nosniff",
          },
        });
      } finally {
        await fh.close();
      }
    }

    const fileBuffer = await fs.promises.readFile(ctx.filePath);

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type": ctx.contentType,
        "Content-Length": fileBuffer.length.toString(),
        "Accept-Ranges": "bytes",
        "Cache-Control": req.url.includes("sig=") ? "private, max-age=300" : "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
