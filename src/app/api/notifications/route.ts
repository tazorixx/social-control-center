import { NextRequest, NextResponse } from "next/server";
import { assertLocalBrowserRequest } from "@/lib/instagram/request-guard";
import { NotificationService } from "@/lib/services/notification";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;
  const { searchParams } = new URL(req.url);
  const unreadOnly = searchParams.get("unread") === "1";
  const limit = Number(searchParams.get("limit") || 30);
  return NextResponse.json({
    ok: true,
    unreadCount: NotificationService.unreadCount(),
    notifications: NotificationService.list({ unreadOnly, limit }),
  });
}

/** Body: { ids?: string[] } — marks those alerts (or all when ids is omitted) as read. */
export async function POST(req: NextRequest) {
  const blocked = assertLocalBrowserRequest(req);
  if (blocked) return blocked;
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    /* empty body = mark all */
  }
  const ids = Array.isArray(body?.ids) ? body.ids.map(String) : undefined;
  const changed = NotificationService.markRead(ids);
  return NextResponse.json({ ok: true, changed, unreadCount: NotificationService.unreadCount() });
}
