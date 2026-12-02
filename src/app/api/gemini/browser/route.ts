import { NextRequest, NextResponse } from "next/server";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";
import { GeminiDownloadWatcher } from "@/lib/gemini/download-watcher";
import { GeminiCreativeEngine } from "@/lib/gemini/creative-engine";

export const runtime = "nodejs";

export async function GET() {
  try {
    const status = geminiBrowserManager.getStatus();
    const importStats = GeminiDownloadWatcher.getImportStats();
    const jobs = GeminiCreativeEngine.listJobs(undefined, 50);
    const activeJob = jobs.find((j) =>
      ["GENERATING", "WAITING_FOR_DOWNLOAD", "IMPORTING", "COMPOSING"].includes(j.status)
    ) || null;
    const pendingJobsCount = jobs.filter((j) =>
      ["PROMPT_READY", "WAITING_FOR_BROWSER", "LOGIN_REQUIRED", "WAITING_FOR_USER", "WAITING_FOR_DOWNLOAD"].includes(j.status)
    ).length;

    const accounts = geminiBrowserManager.listAccounts();

    return NextResponse.json({
      ok: true,
      status,
      accounts,
      importStats,
      activeJob,
      pendingJobsCount,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Failed to load Gemini browser status." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as any;
    const action = String(body?.action || "connect");

    let status;
    if (action === "connect" || action === "open") {
      status = await geminiBrowserManager.connectGemini({ headless: Boolean(body?.headless) });
    } else if (action === "verify") {
      status = await geminiBrowserManager.verifyConnection();
    } else if (action === "reopen") {
      status = await geminiBrowserManager.reopenBrowser();
    } else if (action === "close") {
      status = await geminiBrowserManager.closeBrowser();
    } else if (action === "disconnect") {
      status = await geminiBrowserManager.disconnect();
    } else if (action === "add_account") {
      const label = String(body?.label || "").trim();
      if (!label) {
        return NextResponse.json({ ok: false, error: "Account label is required." }, { status: 400 });
      }
      const account = geminiBrowserManager.addAccount(label, body?.emailOrHandle);
      if (body?.openImmediately) {
        status = await geminiBrowserManager.switchAccount(account.id, true);
      } else {
        status = geminiBrowserManager.getStatus();
      }
      return NextResponse.json({ ok: true, account, status, accounts: geminiBrowserManager.listAccounts() });
    } else if (action === "switch_account") {
      status = await geminiBrowserManager.switchAccount(String(body?.accountId || ""), body?.openAfterSwitch !== false);
    } else if (action === "remove_account") {
      await geminiBrowserManager.removeAccount(String(body?.accountId || ""));
      status = geminiBrowserManager.getStatus();
    } else if (action === "confirm_plus") {
      geminiBrowserManager.confirmPlusCapabilities({
        subscriptionTier: body?.subscriptionTier,
        reasoningModels: Array.isArray(body?.reasoningModels) ? body.reasoningModels : undefined,
        imageModels: Array.isArray(body?.imageModels) ? body.imageModels : undefined,
        videoModels: Array.isArray(body?.videoModels) ? body.videoModels : undefined,
        supportedDurationsSec: Array.isArray(body?.supportedDurationsSec) ? body.supportedDurationsSec : undefined,
        imageToVideoSupported: body?.imageToVideoSupported,
        videoExtensionSupported: body?.videoExtensionSupported,
        videoUpscaleSupported: body?.videoUpscaleSupported,
        flowDailyCredits: body?.flowDailyCredits !== undefined ? Number(body.flowDailyCredits) : undefined,
        flowMonthlyCredits: body?.flowMonthlyCredits !== undefined ? Number(body.flowMonthlyCredits) : undefined,
        geminiAppUsageLimitNote: body?.geminiAppUsageLimitNote,
      });
      status = geminiBrowserManager.getStatus();
    } else {
      return NextResponse.json({ ok: false, error: `Unknown action "${action}".` }, { status: 400 });
    }

    return NextResponse.json({ ok: true, status, accounts: geminiBrowserManager.listAccounts() });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Gemini browser action failed." },
      { status: 500 }
    );
  }
}
