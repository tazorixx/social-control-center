import { NextRequest, NextResponse } from "next/server";
import { isSilentBrowserMode, setCdpPortWindowState, setSilentBrowserMode } from "@/lib/browser/silent-mode";
import { chatGPTBrowserManager } from "@/lib/chatgpt/browser-manager";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    ok: true,
    silentMode: isSilentBrowserMode(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      silentMode?: boolean;
      action?: "show" | "minimize" | "toggle";
      target?: "chatgpt" | "gemini" | "instagram" | "all";
    };

    if (typeof body?.silentMode === "boolean") {
      const saved = setSilentBrowserMode(body.silentMode);
      return NextResponse.json({ ok: true, ...saved });
    }

    if (body?.action === "show" || body?.action === "minimize") {
      const target = body.target || "all";
      const wantShow = body.action === "show";
      const ws = wantShow ? "normal" : "minimized";
      const results: Record<string, boolean> = {};
      if (target === "chatgpt" || target === "all") {
        results.chatgpt =
          (typeof chatGPTBrowserManager.showBrowser === "function"
            ? await (wantShow ? chatGPTBrowserManager.showBrowser() : chatGPTBrowserManager.minimizeBrowser())
            : false) || (await setCdpPortWindowState(9231, ws));
      }
      if (target === "gemini" || target === "all") {
        results.gemini =
          (typeof geminiBrowserManager.showBrowser === "function"
            ? await (wantShow ? geminiBrowserManager.showBrowser() : geminiBrowserManager.minimizeBrowser())
            : false) || (await setCdpPortWindowState(9230, ws));
      }
      if (target === "instagram" || target === "all") {
        results.instagram =
          (typeof instagramBrowserManager.showBrowser === "function"
            ? await (wantShow ? instagramBrowserManager.showBrowser() : instagramBrowserManager.minimizeBrowser())
            : false) || (await setCdpPortWindowState(9229, ws));
      }
      return NextResponse.json({ ok: true, silentMode: isSilentBrowserMode(), results });
    }

    return NextResponse.json({ ok: true, silentMode: isSilentBrowserMode() });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Failed to update silent browser mode." }, { status: 500 });
  }
}
