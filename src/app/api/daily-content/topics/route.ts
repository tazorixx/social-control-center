import { NextRequest, NextResponse } from "next/server";
import { TopicManagerService, TopicStatus } from "@/lib/studio/topic-manager";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const businessProfileId = req.nextUrl.searchParams.get("businessProfileId") || "";
    const format = req.nextUrl.searchParams.get("format") || "json";
    if (!businessProfileId) {
      return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
    }

    if (format === "csv") {
      const csv = TopicManagerService.exportTopicsCsv(businessProfileId);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="topics-export-${businessProfileId.slice(0, 8)}.csv"`,
        },
      });
    }

    const summary = TopicManagerService.getDashboardSummary(businessProfileId);
    return NextResponse.json({ ok: true, ...summary });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Failed to load topics." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    let body: any = {};
    let uploadedFileBuffer: Buffer | undefined;
    let uploadedFileName = "";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      body = {
        action: String(form.get("action") || "preview_import"),
        businessProfileId: String(form.get("businessProfileId") || ""),
      };
      const file = form.get("file");
      if (file && typeof file === "object" && "arrayBuffer" in file) {
        uploadedFileName = (file as File).name || "";
        uploadedFileBuffer = Buffer.from(await (file as File).arrayBuffer());
      }
    } else {
      body = (await req.json()) as any;
    }

    const action = String(body?.action || "");
    const businessProfileId = String(body?.businessProfileId || "");

    if (action === "toggle_topic_mode") {
      if (!businessProfileId) return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      const enabled = TopicManagerService.setTopicModeEnabled(businessProfileId, Boolean(body?.enabled));
      return NextResponse.json({ ok: true, topicModeEnabled: enabled });
    }

    if (action === "update_auto_settings") {
      if (!businessProfileId) return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      const settings = TopicManagerService.setAutoProductionSettings(businessProfileId, {
        autoImageEnabled: body?.autoImageEnabled,
        autoReelEnabled: body?.autoReelEnabled,
        dailyCreditBudget: body?.dailyCreditBudget,
      });
      return NextResponse.json({ ok: true, ...settings });
    }

    if (action === "run_reel_for_topic") {
      if (!businessProfileId && !body?.topicRowId) {
        return NextResponse.json({ ok: false, error: "businessProfileId or topicRowId is required." }, { status: 400 });
      }
      const targetId =
        String(body?.topicRowId || "") ||
        TopicManagerService.selectEligibleTopicForReel(businessProfileId)?.id ||
        "";
      if (!targetId) {
        return NextResponse.json({ ok: false, error: "No eligible topic available for Reel production." }, { status: 404 });
      }
      const res = await TopicManagerService.runDailyReelForTopic(targetId);
      return NextResponse.json({ ...res }, { status: res.ok ? 200 : 422 });
    }

    if (action === "resolve_browser_action") {
      const { geminiBrowserManager } = await import("@/lib/gemini/browser-manager");
      const status = await geminiBrowserManager.openFlow({ headless: false });
      await geminiBrowserManager.showBrowser().catch(() => {});
      return NextResponse.json({ ok: true, status });
    }

    if (action === "preview_import") {
      if (!businessProfileId) return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      const isXlsx = uploadedFileName.toLowerCase().endsWith(".xlsx");
      const preview = TopicManagerService.previewImport({
        businessProfileId,
        csvText: isXlsx ? undefined : uploadedFileBuffer ? uploadedFileBuffer.toString("utf8") : String(body?.csvText || ""),
        xlsxBuffer: isXlsx ? uploadedFileBuffer : undefined,
      });
      return NextResponse.json({ ok: true, preview });
    }

    if (action === "confirm_import") {
      if (!businessProfileId || !Array.isArray(body?.rows)) {
        return NextResponse.json({ ok: false, error: "businessProfileId and rows are required." }, { status: 400 });
      }
      const res = TopicManagerService.confirmImport({
        businessProfileId,
        rows: body.rows,
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "add_topic") {
      if (!businessProfileId || !body?.topic) {
        return NextResponse.json({ ok: false, error: "businessProfileId and topic are required." }, { status: 400 });
      }
      const created = TopicManagerService.addIndividualTopic({
        businessProfileId,
        topic: String(body.topic),
        visualConcept: body.visualConcept,
        contentType: body.contentType,
        language: body.language,
        objective: body.objective,
        style: body.style,
        voiceGender: body.voiceGender,
        scheduledDate: body.scheduledDate || null,
        priority: body.priority,
        imagePrompt: body.imagePrompt,
        masterScript: body.masterScript,
        scene1Prompt: body.scene1Prompt,
        scene2Prompt: body.scene2Prompt,
        scene3Prompt: body.scene3Prompt,
        scene4Prompt: body.scene4Prompt,
      });
      return NextResponse.json({ ok: true, topic: created });
    }

    if (action === "update_topic") {
      const updated = TopicManagerService.updateTopic(String(body?.id || ""), body?.patch || {});
      return NextResponse.json({ ok: true, topic: updated });
    }

    if (action === "delete_topic") {
      TopicManagerService.archiveOrDeletePendingTopic(String(body?.id || ""));
      return NextResponse.json({ ok: true });
    }

    if (action === "schedule_topic") {
      const res = TopicManagerService.scheduleTopicDate({
        id: String(body?.id || ""),
        scheduledDate: String(body?.scheduledDate || ""),
        moveConflictingPendingToNextAvailable: Boolean(body?.moveConflictingPendingToNextAvailable),
      });
      return NextResponse.json({ ok: true, ...res });
    }

    if (action === "move_topic") {
      TopicManagerService.moveTopicQueueOrder(String(body?.id || ""), body?.direction === "DOWN" ? "DOWN" : "UP");
      return NextResponse.json({ ok: true });
    }

    if (action === "set_status") {
      const updated = TopicManagerService.updateTopic(String(body?.id || ""), {
        status: String(body?.status || "PAUSED") as TopicStatus,
      });
      return NextResponse.json({ ok: true, topic: updated });
    }

    if (action === "run_today_topic") {
      if (!businessProfileId) return NextResponse.json({ ok: false, error: "businessProfileId is required." }, { status: 400 });
      const eligible = TopicManagerService.selectEligibleTopicForToday(businessProfileId);
      if (!eligible) {
        return NextResponse.json({ ok: false, error: "No eligible topic available for today." }, { status: 404 });
      }
      const res = TopicManagerService.claimAndPrepareTopicJobs(eligible.id);
      return NextResponse.json({ ok: true, ...res });
    }

    return NextResponse.json({ ok: false, error: `Unknown topic action "${action}".` }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Topic action failed." }, { status: 500 });
  }
}
