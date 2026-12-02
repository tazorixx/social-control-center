import { NextRequest, NextResponse } from "next/server";
import { chatGPTBrowserManager } from "@/lib/chatgpt/browser-manager";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const lightweight = req.nextUrl.searchParams.get("verify") === "1";
    const status = lightweight
      ? await chatGPTBrowserManager.verifyConnection({ lightweight: true })
      : chatGPTBrowserManager.getStatus();
    return NextResponse.json({
      ok: true,
      status,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load ChatGPT browser status." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { action?: string; headless?: boolean; lightweight?: boolean };
    const action = String(body?.action || "connect");

    let status;
    if (action === "connect" || action === "open") {
      status = await chatGPTBrowserManager.connectChatGPT({ headless: Boolean(body?.headless) });
    } else if (action === "verify") {
      status = await chatGPTBrowserManager.verifyConnection({ lightweight: Boolean(body?.lightweight) });
    } else if (action === "reopen" || action === "reconnect") {
      status = await chatGPTBrowserManager.reconnect();
    } else if (action === "close") {
      status = await chatGPTBrowserManager.closeBrowser();
    } else if (action === "disconnect") {
      status = await chatGPTBrowserManager.disconnect();
    } else {
      return NextResponse.json({ ok: false, error: `Unknown action "${action}".` }, { status: 400 });
    }

    return NextResponse.json({ ok: true, status });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "ChatGPT browser action failed." },
      { status: 500 }
    );
  }
}
