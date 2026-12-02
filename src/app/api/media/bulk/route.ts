import { NextRequest, NextResponse } from "next/server";
import { MediaService } from "@/lib/services/media";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const ids: string[] = Array.isArray(body?.ids) ? body.ids.map(String) : [];
    const action = String(body?.action || "trash") as "trash" | "restore" | "delete";
    const force = Boolean(body?.force);

    if (ids.length === 0) {
      return NextResponse.json({ error: "No media IDs provided." }, { status: 400 });
    }

    const succeeded: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    for (const id of ids) {
      try {
        if (action === "trash") {
          MediaService.moveToTrash(id);
        } else if (action === "restore") {
          MediaService.restoreFromTrash(id);
        } else if (action === "delete") {
          await MediaService.deleteMedia(id, force);
        } else {
          throw new Error(`Unsupported bulk action "${action}".`);
        }
        succeeded.push(id);
      } catch (err) {
        failed.push({ id, error: err instanceof Error ? err.message : "Operation failed" });
      }
    }

    return NextResponse.json({ ok: failed.length === 0, succeeded, failed }, { status: 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Bulk media action failed" },
      { status: 400 }
    );
  }
}
