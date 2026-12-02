import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ filename: string }> }
) {
  const { filename } = await context.params;
  const safeName = path.basename(filename);
  const cacheDir = path.resolve(process.cwd(), "data", "competitor_cache");
  const target = path.resolve(cacheDir, safeName);
  if (!target.startsWith(cacheDir) || !fs.existsSync(target)) {
    return new NextResponse("Not Found", { status: 404 });
  }
  const buf = fs.readFileSync(target);
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
