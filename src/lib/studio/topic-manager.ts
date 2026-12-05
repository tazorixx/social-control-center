import { createHash, randomUUID } from "node:crypto";
import zlib from "node:zlib";
import { getDb } from "@/lib/db";
import { getIstDateAndTime } from "@/lib/studio/auto-production";

export type TopicStatus =
  | "PENDING"
  | "NEEDS_PLANNING"
  | "READY"
  | "SCHEDULED"
  | "IN_PROGRESS"
  | "WAITING_FOR_CREDITS"
  | "ACTION_REQUIRED"
  | "PARTIALLY_COMPLETED"
  | "COMPLETED"
  | "PAUSED"
  | "SKIPPED"
  | "FAILED";

export interface TopicRecord {
  id: string;
  businessProfileId: string;
  schemaVersion: string;
  campaignKey: string;
  originalDay: number | null;
  topicId: string;
  topicSlug: string;
  phase: string;
  audience: string;
  topic: string;
  learningGoal: string;
  objective: string;
  cta: string;
  language: string;
  voiceGender: string;
  audioMode: string;
  contentType: "IMAGE" | "REEL" | "BOTH";
  imageRatio: string;
  sceneDurationSec: number;
  rawReelDurationSec: number;
  targetReelDurationSec: number;
  style: string;
  palette: string;
  visualConcept: string;
  caption: string;
  hashtags: string;
  altText: string;
  sourceIds: string;
  sourceUrls: string;
  contentHash: string;
  imagePrompt: string;
  masterScript: string;
  videoPrompt: string;
  continuityProfile: string;
  chatgptRefinementPrompt: string;
  scene1Prompt: string;
  scene2Prompt: string;
  scene3Prompt: string;
  scene4Prompt: string;
  promptRevision: number;
  activePromptRevision: number | null;
  queuePosition: number;
  priority: number;
  scheduledDate: string | null;
  status: TopicStatus;
  imageStatus: string;
  sceneStatuses: string[];
  imageMediaId: string | null;
  sceneMediaIds: Array<string | null>;
  finalReelMediaId: string | null;
  reelWorkflowMode: "OMNI_CONTINUOUS" | "FOUR_PART_FALLBACK";
  flowProjectUrl: string | null;
  extensionPlan: Array<{ stepIndex: number; mode: string; role: string; targetDurationSec: number; cumulativeTargetSec: number; prompt: string }>;
  extensionStatuses: string[];
  qaReport: Record<string, unknown>;
  dailyContentItemIds: string[];
  geminiJobIds: string[];
  actionRequiredReason: string | null;
  isTestArtifact: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toTopicRecord(row: any): TopicRecord {
  return {
    id: row.id,
    businessProfileId: row.business_profile_id,
    schemaVersion: row.schema_version,
    campaignKey: row.campaign_key,
    originalDay: row.original_day ?? null,
    topicId: row.topic_id,
    topicSlug: row.topic_slug || "",
    phase: row.phase || "",
    audience: row.audience || "",
    topic: row.topic,
    learningGoal: row.learning_goal || "",
    objective: row.objective || "",
    cta: row.cta || "",
    language: row.language || "hi-en",
    voiceGender: row.voice_gender || "AUTO",
    audioMode: row.audio_mode || "",
    contentType: row.content_type || "BOTH",
    imageRatio: row.image_ratio || "4:5",
    sceneDurationSec: Number(row.scene_duration_sec ?? 8),
    rawReelDurationSec: Number(row.raw_reel_duration_sec ?? 32),
    targetReelDurationSec: Number(row.target_reel_duration_sec ?? 30),
    style: row.style || "",
    palette: row.palette || "",
    visualConcept: row.visual_concept || "",
    caption: row.caption || "",
    hashtags: row.hashtags || "",
    altText: row.alt_text || "",
    sourceIds: row.source_ids || "",
    sourceUrls: row.source_urls || "",
    contentHash: row.content_hash,
    imagePrompt: row.image_prompt || "",
    masterScript: row.master_script || "",
    videoPrompt: row.video_prompt || "",
    continuityProfile: row.continuity_profile || "",
    chatgptRefinementPrompt: row.chatgpt_refinement_prompt || "",
    scene1Prompt: row.scene_1_prompt || "",
    scene2Prompt: row.scene_2_prompt || "",
    scene3Prompt: row.scene_3_prompt || "",
    scene4Prompt: row.scene_4_prompt || "",
    promptRevision: Number(row.prompt_revision ?? 1),
    activePromptRevision: row.active_prompt_revision ?? null,
    queuePosition: Number(row.queue_position ?? 0),
    priority: Number(row.priority ?? 0),
    scheduledDate: row.scheduled_date ?? null,
    status: row.status,
    imageStatus: row.image_status || "PENDING",
    sceneStatuses: safeJson<string[]>(row.scene_statuses_json, ["PENDING", "PENDING", "PENDING", "PENDING"]),
    imageMediaId: row.image_media_id ?? null,
    sceneMediaIds: safeJson<Array<string | null>>(row.scene_media_ids_json, [null, null, null, null]),
    finalReelMediaId: row.final_reel_media_id ?? null,
    reelWorkflowMode: row.reel_workflow_mode === "FOUR_PART_FALLBACK" ? "FOUR_PART_FALLBACK" : "OMNI_CONTINUOUS",
    flowProjectUrl: row.flow_project_url ?? null,
    extensionPlan: safeJson(row.extension_plan_json, []),
    extensionStatuses: safeJson<string[]>(row.extension_statuses_json, []),
    qaReport: safeJson<Record<string, unknown>>(row.qa_report_json, {}),
    dailyContentItemIds: safeJson<string[]>(row.daily_content_item_ids_json, []),
    geminiJobIds: safeJson<string[]>(row.gemini_job_ids_json, []),
    actionRequiredReason: row.action_required_reason ?? null,
    isTestArtifact: Boolean(row.is_test_artifact),
    archived: Boolean(row.archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * RFC-4180 compliant UTF-8 CSV parser supporting BOM stripping, quoted fields,
 * escaped quotes (""), multiline prompts, and Unicode/Hindi text.
 */
export function parseCsvRows(rawCsv: string): string[][] {
  const text = rawCsv.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(field);
        field = "";
      } else if (ch === "\r") {
        if (text[i + 1] === "\n") i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else if (ch === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/**
 * Lightweight zero-dependency .xlsx reader for the `Bot_Import` worksheet (or first sheet).
 * Reads ZIP central/local entries via Node built-in zlib without executing formulas.
 */
export function parseXlsxBotImportRows(buffer: Buffer): string[][] {
  const entries = new Map<string, Buffer>();
  // Locate End of Central Directory (PK\x05\x06) for reliable compressed sizes
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset !== -1) {
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
    let pos = cdOffset;
    for (let n = 0; n < totalEntries && pos + 46 <= buffer.length; n++) {
      if (buffer.readUInt32LE(pos) !== 0x02014b50) break;
      const compMethod = buffer.readUInt16LE(pos + 10);
      const compSize = buffer.readUInt32LE(pos + 20);
      const nameLen = buffer.readUInt16LE(pos + 28);
      const extraLen = buffer.readUInt16LE(pos + 30);
      const commentLen = buffer.readUInt16LE(pos + 32);
      const localHeaderOffset = buffer.readUInt32LE(pos + 42);
      const name = buffer.toString("utf8", pos + 46, pos + 46 + nameLen);
      const lNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
      const lExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
      const raw = buffer.subarray(dataStart, dataStart + compSize);
      entries.set(name, compMethod === 8 ? zlib.inflateRawSync(raw) : raw);
      pos += 46 + nameLen + extraLen + commentLen;
    }
  }

  const decodeXml = (s: string) =>
    s
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");

  const sharedStrings: string[] = [];
  const ssXml = entries.get("xl/sharedStrings.xml")?.toString("utf8");
  if (ssXml) {
    const siMatches = ssXml.match(/<(?:[a-z0-9]+:)?si\b[^>]*>[\s\S]*?<\/(?:[a-z0-9]+:)?si>/gi) || [];
    for (const si of siMatches) {
      const tMatches = si.match(/<(?:[a-z0-9]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?t>/gi) || [];
      sharedStrings.push(tMatches.map((t) => decodeXml(t.replace(/<[^>]+>/g, ""))).join(""));
    }
  }

  let targetSheetPath = "xl/worksheets/sheet1.xml";
  const wbXml = entries.get("xl/workbook.xml")?.toString("utf8") || "";
  const relsXml = entries.get("xl/_rels/workbook.xml.rels")?.toString("utf8") || "";
  const sheetTags = wbXml.match(/<(?:[a-z0-9]+:)?sheet\b[^>]*>/gi) || [];
  const botTag = sheetTags.find((tag) => /name=["']Bot_Import["']/i.test(tag));
  const ridMatch = botTag?.match(/r:id=["']([^"']+)["']/i);
  if (ridMatch) {
    const rid = ridMatch[1];
    const relTags = relsXml.match(/<Relationship\b[^>]*>/gi) || [];
    const relTag = relTags.find((tag) => new RegExp(`Id=["']${rid}["']`, "i").test(tag));
    const targetMatch = relTag?.match(/Target=["']([^"']+)["']/i);
    if (targetMatch) {
      const tgt = targetMatch[1].replace(/^\/+/, "");
      targetSheetPath = tgt.startsWith("xl/") ? tgt : `xl/${tgt}`;
    }
  }

  const sheetXml = entries.get(targetSheetPath)?.toString("utf8");
  if (!sheetXml) return [];

  const colToIdx = (ref: string): number => {
    const letters = ref.replace(/[0-9]/g, "");
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return Math.max(0, idx - 1);
  };

  const result: string[][] = [];
  const rowMatches = sheetXml.match(/<(?:[a-z0-9]+:)?row\b[^>]*>[\s\S]*?<\/(?:[a-z0-9]+:)?row>/gi) || [];
  for (const rXml of rowMatches) {
    const rowArr: string[] = [];
    const cellMatches = rXml.match(/<(?:[a-z0-9]+:)?c\b[^>]*>[\s\S]*?<\/(?:[a-z0-9]+:)?c>/gi) || [];
    for (const cXml of cellMatches) {
      const refMatch = cXml.match(/\br="([A-Z]+\d+)"/);
      const typeMatch = cXml.match(/\bt="([^"]+)"/);
      const cIdx = refMatch ? colToIdx(refMatch[1]) : rowArr.length;
      let val = "";
      if (typeMatch?.[1] === "inlineStr") {
        const isMatch = cXml.match(/<(?:[a-z0-9]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9]+:)?t>/i);
        val = isMatch ? decodeXml(isMatch[1]) : "";
      } else {
        const vMatch = cXml.match(/<(?:[a-z0-9]+:)?v>([\s\S]*?)<\/(?:[a-z0-9]+:)?v>/i);
        if (vMatch) {
          val = typeMatch?.[1] === "s" ? (sharedStrings[Number(vMatch[1])] ?? "") : decodeXml(vMatch[1]);
        }
      }
      while (rowArr.length <= cIdx) rowArr.push("");
      rowArr[cIdx] = val;
    }
    if (rowArr.some((c) => c.trim() !== "")) result.push(rowArr);
  }
  return result;
}

function hasCompletePrompts(row: {
  contentType: "IMAGE" | "REEL" | "BOTH";
  imagePrompt: string;
  scene1Prompt: string;
  scene2Prompt: string;
  scene3Prompt: string;
  scene4Prompt: string;
}): boolean {
  const hasImg = Boolean(row.imagePrompt.trim());
  const hasScenes =
    Boolean(row.scene1Prompt.trim()) &&
    Boolean(row.scene2Prompt.trim()) &&
    Boolean(row.scene3Prompt.trim()) &&
    Boolean(row.scene4Prompt.trim());
  if (row.contentType === "IMAGE") return hasImg;
  if (row.contentType === "REEL") return hasScenes;
  return hasImg && hasScenes;
}

export interface ParsedTopicImportRow {
  rowIndex: number;
  schemaVersion: string;
  campaignKey: string;
  brand: string;
  day: number | null;
  topicId: string;
  topicSlug: string;
  phase: string;
  audience: string;
  topic: string;
  learningGoal: string;
  objective: string;
  cta: string;
  language: string;
  voiceGender: string;
  audioMode: string;
  contentType: "IMAGE" | "REEL" | "BOTH";
  imageRatio: string;
  sceneDurationSec: number;
  rawReelDurationSec: number;
  targetReelDurationSec: number;
  style: string;
  palette: string;
  visualConcept: string;
  caption: string;
  hashtags: string;
  altText: string;
  sourceIds: string;
  sourceUrls: string;
  contentHash: string;
  imagePrompt: string;
  masterScript: string;
  videoPrompt: string;
  continuityProfile: string;
  chatgptRefinementPrompt: string;
  scene1Prompt: string;
  scene2Prompt: string;
  scene3Prompt: string;
  scene4Prompt: string;
  status: "READY" | "NEEDS_PLANNING";
  duplicateReason?: string;
  overlapWarning?: string;
}

export class TopicManagerService {
  static getTopicModeEnabled(businessProfileId: string): boolean {
    const row = getDb()
      .prepare("SELECT topic_mode_enabled FROM daily_content_configs WHERE business_profile_id = ?")
      .get(businessProfileId) as { topic_mode_enabled?: number } | undefined;
    return Boolean(row?.topic_mode_enabled);
  }

  static setTopicModeEnabled(businessProfileId: string, enabled: boolean): boolean {
    const db = getDb();
    const existing = db
      .prepare("SELECT id FROM daily_content_configs WHERE business_profile_id = ?")
      .get(businessProfileId);
    if (existing) {
      db.prepare("UPDATE daily_content_configs SET topic_mode_enabled = ?, updated_at = ? WHERE business_profile_id = ?").run(
        enabled ? 1 : 0,
        new Date().toISOString(),
        businessProfileId
      );
    }
    return enabled;
  }

  static getAutoProductionSettings(businessProfileId: string): {
    autoImageEnabled: boolean;
    autoReelEnabled: boolean;
    dailyCreditBudget: number;
  } {
    const row = getDb()
      .prepare(
        "SELECT auto_image_enabled, auto_reel_enabled, daily_credit_budget FROM daily_content_configs WHERE business_profile_id = ?"
      )
      .get(businessProfileId) as any;
    return {
      autoImageEnabled: row?.auto_image_enabled === undefined ? true : Boolean(row.auto_image_enabled),
      autoReelEnabled: row?.auto_reel_enabled === undefined ? true : Boolean(row.auto_reel_enabled),
      dailyCreditBudget: Number(row?.daily_credit_budget ?? 100),
    };
  }

  static setAutoProductionSettings(
    businessProfileId: string,
    patch: { autoImageEnabled?: boolean; autoReelEnabled?: boolean; dailyCreditBudget?: number }
  ) {
    const db = getDb();
    const cur = this.getAutoProductionSettings(businessProfileId);
    const nextImg = patch.autoImageEnabled !== undefined ? patch.autoImageEnabled : cur.autoImageEnabled;
    const nextReel = patch.autoReelEnabled !== undefined ? patch.autoReelEnabled : cur.autoReelEnabled;
    const nextBudget =
      patch.dailyCreditBudget !== undefined && Number.isFinite(Number(patch.dailyCreditBudget))
        ? Math.max(0, Math.round(Number(patch.dailyCreditBudget)))
        : cur.dailyCreditBudget;

    db.prepare(
      `UPDATE daily_content_configs
       SET auto_image_enabled = ?, auto_reel_enabled = ?, daily_credit_budget = ?, updated_at = ?
       WHERE business_profile_id = ?`
    ).run(nextImg ? 1 : 0, nextReel ? 1 : 0, nextBudget, new Date().toISOString(), businessProfileId);

    return { autoImageEnabled: nextImg, autoReelEnabled: nextReel, dailyCreditBudget: nextBudget };
  }

  static listTopics(businessProfileId: string, includeArchived = false): TopicRecord[] {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? ${includeArchived ? "" : "AND archived = 0"}
         ORDER BY queue_position ASC, created_at ASC`
      )
      .all(businessProfileId) as any[];
    return rows.map(toTopicRecord);
  }

  static getDashboardSummary(businessProfileId: string) {
    const topics = this.listTopics(businessProfileId, false).filter((t) => !t.isTestArtifact);
    const { dateStr } = getIstDateAndTime();
    const tomorrowStr = getIstDateAndTime(new Date(Date.now() + 86_400_000)).dateStr;
    const topicModeEnabled = this.getTopicModeEnabled(businessProfileId);

    const completedTopics = topics.filter((t) => t.status === "COMPLETED").length;
    const remainingTopics = topics.filter((t) => !["COMPLETED", "SKIPPED"].includes(t.status)).length;
    const completedImageCount = topics.filter((t) => t.imageStatus === "COMPLETED" && t.imageMediaId).length;
    const completedReelCount = topics.filter((t) => t.finalReelMediaId).length;
    const blockedTopics = topics.filter((t) => ["WAITING_FOR_CREDITS", "ACTION_REQUIRED", "FAILED"].includes(t.status));

    const todaysTopic =
      topics.find((t) => ["IN_PROGRESS", "PARTIALLY_COMPLETED", "WAITING_FOR_CREDITS", "ACTION_REQUIRED"].includes(t.status)) ||
      topics.find((t) => t.scheduledDate === dateStr && ["READY", "SCHEDULED"].includes(t.status)) ||
      topics.find((t) => ["READY", "SCHEDULED"].includes(t.status) && !t.scheduledDate) ||
      null;

    const tomorrowsTopic =
      topics.find((t) => t.scheduledDate === tomorrowStr && ["READY", "SCHEDULED", "PENDING", "NEEDS_PLANNING"].includes(t.status)) ||
      topics.find((t) => t.id !== todaysTopic?.id && ["READY", "SCHEDULED", "PENDING"].includes(t.status)) ||
      null;

    const upcomingTopics = topics
      .filter((t) => t.id !== todaysTopic?.id && !["COMPLETED", "SKIPPED"].includes(t.status))
      .slice(0, 10);

    const autoSettings = this.getAutoProductionSettings(businessProfileId);

    return {
      topicModeEnabled,
      autoImageEnabled: autoSettings.autoImageEnabled,
      autoReelEnabled: autoSettings.autoReelEnabled,
      dailyCreditBudget: autoSettings.dailyCreditBudget,
      todayIst: dateStr,
      tomorrowIst: tomorrowStr,
      totalTopics: topics.length,
      completedTopics,
      remainingTopics,
      completedImageCount,
      completedReelCount,
      todaysTopic,
      tomorrowsTopic,
      upcomingTopics,
      blockedTopics,
      topics,
    };
  }

  static previewImport(params: {
    businessProfileId: string;
    csvText?: string;
    xlsxBuffer?: Buffer;
  }): {
    totalRows: number;
    validCount: number;
    invalidCount: number;
    duplicateCount: number;
    overlapCount: number;
    validRows: ParsedTopicImportRow[];
    duplicateRows: ParsedTopicImportRow[];
    errors: Array<{ rowIndex: number; reason: string }>;
  } {
    const rawMatrix = params.xlsxBuffer
      ? parseXlsxBotImportRows(params.xlsxBuffer)
      : parseCsvRows(params.csvText || "");

    if (rawMatrix.length < 2) {
      return {
        totalRows: 0,
        validCount: 0,
        invalidCount: 0,
        duplicateCount: 0,
        overlapCount: 0,
        validRows: [],
        duplicateRows: [],
        errors: [{ rowIndex: 0, reason: "No data rows found in uploaded sheet." }],
      };
    }

    const headers = rawMatrix[0].map((h) => h.trim().toLowerCase());
    const col = (r: string[], name: string): string => {
      const idx = headers.indexOf(name);
      return idx >= 0 ? (r[idx] ?? "").trim() : "";
    };

    const db = getDb();
    const existingTopics = db
      .prepare("SELECT topic_id, content_hash, topic FROM topic_queue WHERE business_profile_id = ? AND archived = 0")
      .all(params.businessProfileId) as Array<{ topic_id: string; content_hash: string; topic: string }>;
    const existingIds = new Set(existingTopics.map((e) => e.topic_id));
    const existingHashes = new Set(existingTopics.map((e) => e.content_hash));

    const prevContent = db
      .prepare("SELECT headline, topic FROM daily_content_items WHERE business_profile_id = ?")
      .all(params.businessProfileId) as Array<{ headline: string; topic: string }>;
    const prevTexts = prevContent.map((p) => `${p.headline} ${p.topic}`.toLowerCase());

    const seenInFileIds = new Set<string>();
    const seenInFileHashes = new Set<string>();
    const validRows: ParsedTopicImportRow[] = [];
    const duplicateRows: ParsedTopicImportRow[] = [];
    const errors: Array<{ rowIndex: number; reason: string }> = [];
    let overlapCount = 0;

    for (let i = 1; i < rawMatrix.length; i++) {
      const r = rawMatrix[i];
      const topic = col(r, "topic");
      if (!topic) {
        errors.push({ rowIndex: i + 1, reason: "Missing required 'topic' title." });
        continue;
      }

      const topicId = col(r, "topic_id") || `TOPIC-${createHash("sha1").update(`${i}:${topic}`).digest("hex").slice(0, 8).toUpperCase()}`;
      const imagePrompt = col(r, "image_prompt");
      const scene1Prompt = col(r, "scene_1_prompt");
      const scene2Prompt = col(r, "scene_2_prompt");
      const scene3Prompt = col(r, "scene_3_prompt");
      const scene4Prompt = col(r, "scene_4_prompt");
      const contentHash =
        col(r, "content_hash") ||
        createHash("sha256")
          .update(`${topic}|${imagePrompt}|${scene1Prompt}|${scene2Prompt}|${scene3Prompt}|${scene4Prompt}`)
          .digest("hex");

      const contentType: "IMAGE" | "REEL" | "BOTH" =
        imagePrompt && scene1Prompt ? "BOTH" : imagePrompt ? "IMAGE" : scene1Prompt ? "REEL" : "BOTH";

      const dayRaw = col(r, "day");
      const parsedDay = dayRaw && /^\d+$/.test(dayRaw) ? Number(dayRaw) : null;

      const parsedRow: ParsedTopicImportRow = {
        rowIndex: i + 1,
        schemaVersion: col(r, "schema_version") || "mission60.v1",
        campaignKey: col(r, "campaign_key") || "CUSTOM",
        brand: col(r, "brand"),
        day: parsedDay,
        topicId,
        topicSlug: col(r, "topic_slug"),
        phase: col(r, "phase"),
        audience: col(r, "audience"),
        topic,
        learningGoal: col(r, "learning_goal"),
        objective: col(r, "objective"),
        cta: col(r, "cta"),
        language: col(r, "language") || "hi-en",
        voiceGender: col(r, "voice_gender") || "AUTO",
        audioMode: col(r, "audio_mode"),
        contentType,
        imageRatio: col(r, "image_ratio") || "4:5",
        sceneDurationSec: Number(col(r, "scene_duration_sec")) || 8,
        rawReelDurationSec: Number(col(r, "raw_reel_duration_sec")) || 32,
        targetReelDurationSec: Number(col(r, "target_reel_duration_sec")) || 30,
        style: col(r, "style"),
        palette: col(r, "palette"),
        visualConcept: col(r, "visual_concept"),
        caption: col(r, "caption"),
        hashtags: col(r, "hashtags"),
        altText: col(r, "alt_text"),
        sourceIds: col(r, "source_ids"),
        sourceUrls: col(r, "source_urls"),
        contentHash,
        imagePrompt,
        masterScript: col(r, "master_script"),
        videoPrompt: col(r, "video_prompt"),
        continuityProfile: col(r, "continuity_profile"),
        chatgptRefinementPrompt: col(r, "chatgpt_refinement_prompt"),
        scene1Prompt,
        scene2Prompt,
        scene3Prompt,
        scene4Prompt,
        status: hasCompletePrompts({ contentType, imagePrompt, scene1Prompt, scene2Prompt, scene3Prompt, scene4Prompt })
          ? "READY"
          : "NEEDS_PLANNING",
      };

      if (prevTexts.some((t) => t.includes(topic.toLowerCase()))) {
        parsedRow.overlapWarning = "Similar topic found in previous Mission/Daily Content history.";
        overlapCount++;
      }

      if (
        existingIds.has(topicId) ||
        existingHashes.has(contentHash) ||
        seenInFileIds.has(topicId) ||
        seenInFileHashes.has(contentHash)
      ) {
        parsedRow.duplicateReason = existingIds.has(topicId)
          ? `Topic ID "${topicId}" already exists`
          : "Matching content_hash already exists";
        duplicateRows.push(parsedRow);
        continue;
      }

      seenInFileIds.add(topicId);
      seenInFileHashes.add(contentHash);
      validRows.push(parsedRow);
    }

    return {
      totalRows: rawMatrix.length - 1,
      validCount: validRows.length,
      invalidCount: errors.length,
      duplicateCount: duplicateRows.length,
      overlapCount,
      validRows,
      duplicateRows,
      errors,
    };
  }

  static confirmImport(params: {
    businessProfileId: string;
    rows: ParsedTopicImportRow[];
    isTestArtifact?: boolean;
  }): { importedCount: number; skippedDuplicates: number; topicModeEnabled: boolean } {
    const db = getDb();
    const now = new Date().toISOString();
    const maxPosRow = db
      .prepare("SELECT COALESCE(MAX(queue_position), 0) as max_pos FROM topic_queue WHERE business_profile_id = ?")
      .get(params.businessProfileId) as { max_pos: number };
    let nextPos = Number(maxPosRow?.max_pos ?? 0) + 1;

    let importedCount = 0;
    let skippedDuplicates = 0;

    for (const r of params.rows) {
      const exists = db
        .prepare("SELECT id FROM topic_queue WHERE business_profile_id = ? AND (topic_id = ? OR content_hash = ?)")
        .get(params.businessProfileId, r.topicId, r.contentHash);
      if (exists) {
        skippedDuplicates++;
        continue;
      }

      db.prepare(
        `INSERT INTO topic_queue (
          id, business_profile_id, schema_version, campaign_key, original_day, topic_id,
          topic_slug, phase, audience, topic, learning_goal, objective, cta, language,
          voice_gender, audio_mode, content_type, image_ratio, scene_duration_sec,
          raw_reel_duration_sec, target_reel_duration_sec, style, palette, visual_concept,
          caption, hashtags, alt_text, source_ids, source_urls, content_hash,
          image_prompt, master_script, video_prompt, continuity_profile, chatgpt_refinement_prompt,
          scene_1_prompt, scene_2_prompt, scene_3_prompt, scene_4_prompt,
          queue_position, status, is_test_artifact, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(),
        params.businessProfileId,
        r.schemaVersion,
        r.campaignKey,
        r.day,
        r.topicId,
        r.topicSlug,
        r.phase,
        r.audience,
        r.topic,
        r.learningGoal,
        r.objective,
        r.cta,
        r.language,
        r.voiceGender,
        r.audioMode,
        r.contentType,
        r.imageRatio,
        r.sceneDurationSec,
        r.rawReelDurationSec,
        r.targetReelDurationSec,
        r.style,
        r.palette,
        r.visualConcept,
        r.caption,
        r.hashtags,
        r.altText,
        r.sourceIds,
        r.sourceUrls,
        r.contentHash,
        r.imagePrompt,
        r.masterScript,
        r.videoPrompt,
        r.continuityProfile,
        r.chatgptRefinementPrompt,
        r.scene1Prompt,
        r.scene2Prompt,
        r.scene3Prompt,
        r.scene4Prompt,
        nextPos++,
        r.status,
        params.isTestArtifact ? 1 : 0,
        now,
        now
      );
      importedCount++;
    }

    // Automatically enable Topic Mode when eligible topics are added (unless user paused campaign)
    if (importedCount > 0 && !params.isTestArtifact) {
      const cfg = db
        .prepare("SELECT paused FROM daily_content_configs WHERE business_profile_id = ?")
        .get(params.businessProfileId) as { paused?: number } | undefined;
      if (!cfg?.paused) {
        this.setTopicModeEnabled(params.businessProfileId, true);
      }
    }

    return {
      importedCount,
      skippedDuplicates,
      topicModeEnabled: this.getTopicModeEnabled(params.businessProfileId),
    };
  }

  static addIndividualTopic(params: {
    businessProfileId: string;
    topic: string;
    visualConcept?: string;
    contentType?: "IMAGE" | "REEL" | "BOTH";
    language?: string;
    objective?: string;
    style?: string;
    voiceGender?: string;
    scheduledDate?: string | null;
    priority?: number;
    imagePrompt?: string;
    masterScript?: string;
    scene1Prompt?: string;
    scene2Prompt?: string;
    scene3Prompt?: string;
    scene4Prompt?: string;
    isTestArtifact?: boolean;
  }): TopicRecord {
    const db = getDb();
    const cleanTopic = params.topic.trim();
    if (!cleanTopic) throw new Error("Topic name is required.");

    const cfg = db
      .prepare("SELECT preferred_language, creative_style, paused FROM daily_content_configs WHERE business_profile_id = ?")
      .get(params.businessProfileId) as any;

    const id = randomUUID();
    const topicId = `TOPIC-${id.slice(0, 8).toUpperCase()}`;
    const contentType = params.contentType || "BOTH";
    const imagePrompt = params.imagePrompt?.trim() || "";
    const scene1Prompt = params.scene1Prompt?.trim() || "";
    const scene2Prompt = params.scene2Prompt?.trim() || "";
    const scene3Prompt = params.scene3Prompt?.trim() || "";
    const scene4Prompt = params.scene4Prompt?.trim() || "";
    const masterScript = params.masterScript?.trim() || "";

    const complete = hasCompletePrompts({ contentType, imagePrompt, scene1Prompt, scene2Prompt, scene3Prompt, scene4Prompt });
    const status: TopicStatus = params.scheduledDate && complete ? "SCHEDULED" : complete ? "READY" : "NEEDS_PLANNING";

    const maxPosRow = db
      .prepare("SELECT COALESCE(MAX(queue_position), 0) as max_pos FROM topic_queue WHERE business_profile_id = ?")
      .get(params.businessProfileId) as { max_pos: number };
    const nextPos = Number(maxPosRow?.max_pos ?? 0) + 1;
    const now = new Date().toISOString();
    const contentHash = createHash("sha256").update(`${topicId}|${cleanTopic}|${now}`).digest("hex");

    db.prepare(
      `INSERT INTO topic_queue (
        id, business_profile_id, schema_version, campaign_key, topic_id, topic,
        visual_concept, content_type, language, objective, style, voice_gender,
        scheduled_date, priority, image_prompt, master_script,
        scene_1_prompt, scene_2_prompt, scene_3_prompt, scene_4_prompt,
        content_hash, queue_position, status, is_test_artifact, created_at, updated_at
      ) VALUES (?, ?, 'mission60.v1', 'CUSTOM', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      params.businessProfileId,
      topicId,
      cleanTopic,
      params.visualConcept?.trim() || "",
      contentType,
      params.language || cfg?.preferred_language || "hi-en",
      params.objective?.trim() || "Brand Awareness",
      params.style?.trim() || cfg?.creative_style || "AUTO",
      params.voiceGender || "AUTO",
      params.scheduledDate || null,
      Number(params.priority ?? 0),
      imagePrompt,
      masterScript,
      scene1Prompt,
      scene2Prompt,
      scene3Prompt,
      scene4Prompt,
      contentHash,
      nextPos,
      status,
      params.isTestArtifact ? 1 : 0,
      now,
      now
    );

    if (!params.isTestArtifact && !cfg?.paused) {
      this.setTopicModeEnabled(params.businessProfileId, true);
    }

    return toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(id));
  }

  static updateTopic(
    id: string,
    patch: Partial<{
      topic: string;
      visualConcept: string;
      objective: string;
      cta: string;
      caption: string;
      hashtags: string;
      imagePrompt: string;
      masterScript: string;
      scene1Prompt: string;
      scene2Prompt: string;
      scene3Prompt: string;
      scene4Prompt: string;
      priority: number;
      status: TopicStatus;
      scheduledDate: string | null;
      forceReplaceActive: boolean;
    }>
  ): TopicRecord {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(id) as any;
    if (!cur) throw new Error(`Topic "${id}" not found.`);
    if (cur.status === "COMPLETED") {
      throw new Error("Completed topics and media are protected and cannot be overwritten.");
    }
    if (cur.status === "IN_PROGRESS" && !patch.forceReplaceActive) {
      throw new Error("Topic is currently IN_PROGRESS; active prompt revision is locked.");
    }

    const nextPromptChanged =
      patch.imagePrompt !== undefined ||
      patch.masterScript !== undefined ||
      patch.scene1Prompt !== undefined ||
      patch.scene2Prompt !== undefined ||
      patch.scene3Prompt !== undefined ||
      patch.scene4Prompt !== undefined;

    const nextRev = nextPromptChanged ? Number(cur.prompt_revision ?? 1) + 1 : Number(cur.prompt_revision ?? 1);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE topic_queue SET
        topic = ?, visual_concept = ?, objective = ?, cta = ?, caption = ?, hashtags = ?,
        image_prompt = ?, master_script = ?, scene_1_prompt = ?, scene_2_prompt = ?,
        scene_3_prompt = ?, scene_4_prompt = ?, prompt_revision = ?, priority = ?,
        status = ?, scheduled_date = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      patch.topic ?? cur.topic,
      patch.visualConcept ?? cur.visual_concept,
      patch.objective ?? cur.objective,
      patch.cta ?? cur.cta,
      patch.caption ?? cur.caption,
      patch.hashtags ?? cur.hashtags,
      patch.imagePrompt ?? cur.image_prompt,
      patch.masterScript ?? cur.master_script,
      patch.scene1Prompt ?? cur.scene_1_prompt,
      patch.scene2Prompt ?? cur.scene_2_prompt,
      patch.scene3Prompt ?? cur.scene_3_prompt,
      patch.scene4Prompt ?? cur.scene_4_prompt,
      nextRev,
      patch.priority ?? cur.priority,
      patch.status ?? cur.status,
      patch.scheduledDate !== undefined ? patch.scheduledDate : cur.scheduled_date,
      now,
      id
    );

    return toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(id));
  }

  static scheduleTopicDate(params: {
    id: string;
    scheduledDate: string;
    moveConflictingPendingToNextAvailable?: boolean;
  }): { topic: TopicRecord; conflictTopic?: TopicRecord | null; movedTopicTo?: string | null } {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(params.id) as any;
    if (!cur) throw new Error("Topic not found.");
    if (cur.status === "COMPLETED") throw new Error("Completed topic cannot be rescheduled.");

    const conflict = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? AND scheduled_date = ? AND id != ? AND archived = 0
           AND status IN ('READY', 'SCHEDULED', 'PENDING', 'NEEDS_PLANNING')
         LIMIT 1`
      )
      .get(cur.business_profile_id, params.scheduledDate, params.id) as any;

    let movedTo: string | null = null;
    if (conflict) {
      if (!params.moveConflictingPendingToNextAvailable) {
        return { topic: toTopicRecord(cur), conflictTopic: toTopicRecord(conflict), movedTopicTo: null };
      }
      // Find next unoccupied calendar date
      const occupied = new Set(
        (
          db
            .prepare("SELECT scheduled_date FROM topic_queue WHERE business_profile_id = ? AND scheduled_date IS NOT NULL AND archived = 0")
            .all(cur.business_profile_id) as Array<{ scheduled_date: string }>
        ).map((r) => r.scheduled_date)
      );
      let d = new Date(`${params.scheduledDate}T00:00:00Z`);
      for (let i = 1; i <= 365; i++) {
        d = new Date(d.getTime() + 86_400_000);
        const cand = d.toISOString().slice(0, 10);
        if (!occupied.has(cand)) {
          movedTo = cand;
          break;
        }
      }
      if (movedTo) {
        db.prepare("UPDATE topic_queue SET scheduled_date = ?, updated_at = ? WHERE id = ?").run(
          movedTo,
          new Date().toISOString(),
          conflict.id
        );
      }
    }

    const nextStatus = cur.status === "PENDING" || cur.status === "READY" ? "SCHEDULED" : cur.status;
    db.prepare("UPDATE topic_queue SET scheduled_date = ?, status = ?, updated_at = ? WHERE id = ?").run(
      params.scheduledDate,
      nextStatus,
      new Date().toISOString(),
      params.id
    );

    return {
      topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(params.id)),
      conflictTopic: conflict ? toTopicRecord(conflict) : null,
      movedTopicTo: movedTo,
    };
  }

  static moveTopicQueueOrder(id: string, direction: "UP" | "DOWN"): void {
    const db = getDb();
    const cur = db.prepare("SELECT id, business_profile_id, queue_position FROM topic_queue WHERE id = ?").get(id) as any;
    if (!cur) return;
    const neighbor = db
      .prepare(
        direction === "UP"
          ? "SELECT id, queue_position FROM topic_queue WHERE business_profile_id = ? AND archived = 0 AND queue_position < ? ORDER BY queue_position DESC LIMIT 1"
          : "SELECT id, queue_position FROM topic_queue WHERE business_profile_id = ? AND archived = 0 AND queue_position > ? ORDER BY queue_position ASC LIMIT 1"
      )
      .get(cur.business_profile_id, cur.queue_position) as any;
    if (!neighbor) return;

    const now = new Date().toISOString();
    db.prepare("UPDATE topic_queue SET queue_position = ?, updated_at = ? WHERE id = ?").run(neighbor.queue_position, now, cur.id);
    db.prepare("UPDATE topic_queue SET queue_position = ?, updated_at = ? WHERE id = ?").run(cur.queue_position, now, neighbor.id);
  }

  static archiveOrDeletePendingTopic(id: string): void {
    const db = getDb();
    const cur = db.prepare("SELECT status FROM topic_queue WHERE id = ?").get(id) as any;
    if (!cur) return;
    if (cur.status === "COMPLETED" || cur.status === "IN_PROGRESS") {
      throw new Error("Cannot delete or archive an IN_PROGRESS or COMPLETED topic.");
    }
    db.prepare("UPDATE topic_queue SET archived = 1, updated_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  }

  /**
   * Selects at most ONE eligible topic per calendar day (Asia/Kolkata):
   * 1. Resume unfinished eligible production
   * 2. Select topic explicitly scheduled for today
   * 3. Select next eligible queued topic (if no new topic has already run today)
   */
  static selectEligibleTopicForToday(
    businessProfileId: string,
    todayIst?: string,
    opts?: { forKind?: "image" | "reel" | "any" }
  ): TopicRecord | null {
    const db = getDb();
    const today = todayIst || getIstDateAndTime().dateStr;
    const forKind = opts?.forKind || "any";

    // 1. Resume unfinished eligible production (for image selection, skip topics whose image is already COMPLETED)
    const unfinishedQuery =
      forKind === "image"
        ? `SELECT * FROM topic_queue
           WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
             AND status IN ('IN_PROGRESS', 'PARTIALLY_COMPLETED')
             AND image_status != 'COMPLETED'
           ORDER BY queue_position ASC LIMIT 1`
        : `SELECT * FROM topic_queue
           WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
             AND status IN ('IN_PROGRESS', 'PARTIALLY_COMPLETED')
           ORDER BY queue_position ASC LIMIT 1`;
    const unfinished = db.prepare(unfinishedQuery).get(businessProfileId) as any;
    if (unfinished) return toTopicRecord(unfinished);

    // Check if today already completed or has an active/blocked topic for today
    const alreadyToday = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
           AND scheduled_date = ?
           AND (
             status IN ('COMPLETED', 'WAITING_FOR_CREDITS', 'ACTION_REQUIRED')
             OR (? = 'image' AND image_status = 'COMPLETED')
           )
         LIMIT 1`
      )
      .get(businessProfileId, today, forKind) as any;
    if (alreadyToday) return toTopicRecord(alreadyToday);

    // 2. Topic explicitly scheduled for today
    const scheduledToday = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
           AND scheduled_date = ? AND status IN ('READY', 'SCHEDULED')
         ORDER BY priority DESC, queue_position ASC LIMIT 1`
      )
      .get(businessProfileId, today) as any;
    if (scheduledToday) return toTopicRecord(scheduledToday);

    // 3. Next eligible queued READY topic
    const nextQueued = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
           AND (scheduled_date IS NULL OR scheduled_date <= ?)
           AND status IN ('READY', 'SCHEDULED')
           AND (? != 'image' OR image_status != 'COMPLETED')
         ORDER BY priority DESC, queue_position ASC LIMIT 1`
      )
      .get(businessProfileId, today, forKind) as any;
    return nextQueued ? toTopicRecord(nextQueued) : null;
  }

  /**
   * Executes supported image production for a single eligible topic from the permanent
   * application worker/scheduler without Antigravity scripts or Hermes/ChatGPT calls.
   * Never regenerates an already-completed image.
   */
  static async runDailyImageForTopic(
    topicRowId: string,
    todayIst?: string
  ): Promise<{ ok: boolean; skipped?: boolean; topic: TopicRecord; error?: string }> {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(topicRowId) as any;
    if (!cur) throw new Error("Topic not found.");
    const rec = toTopicRecord(cur);

    if (rec.imageStatus === "COMPLETED" && rec.imageMediaId) {
      return { ok: true, skipped: true, topic: rec };
    }

    let jobIds = rec.geminiJobIds;
    if (rec.status === "READY" || rec.status === "SCHEDULED") {
      const claimed = this.claimAndPrepareTopicJobs(rec.id, todayIst);
      jobIds = claimed.createdJobIds;
    }

    const imageJob = jobIds.length
      ? (db
          .prepare(
            `SELECT * FROM gemini_generation_jobs WHERE id IN (${jobIds.map(() => "?").join(",")}) AND job_type = 'IMAGE' LIMIT 1`
          )
          .get(...jobIds) as any)
      : null;

    if (!imageJob) {
      return { ok: false, topic: rec, error: "No IMAGE job found for topic." };
    }
    if (imageJob.status === "COMPLETED" && imageJob.final_media_id) {
      const updated = this.recordTopicAssetProgress(rec.id, { kind: "image", mediaAssetId: imageJob.final_media_id });
      return { ok: true, skipped: true, topic: updated };
    }

    const { geminiBrowserManager } = await import("@/lib/gemini/browser-manager");
    const { GeminiDownloadWatcher } = await import("@/lib/gemini/download-watcher");

    const gen = await geminiBrowserManager.generateAndDownloadImage({
      promptText: imageJob.prompt_text,
      destFileName: `${rec.topicId.toLowerCase()}_${Date.now()}.png`,
    });

    if (!gen.ok) {
      const now = new Date().toISOString();
      db.prepare("UPDATE topic_queue SET status = ?, action_required_reason = ?, updated_at = ? WHERE id = ?").run(
        gen.actionRequired ? "ACTION_REQUIRED" : "FAILED",
        gen.error || "Gemini image generation failed.",
        now,
        rec.id
      );
      return {
        ok: false,
        topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(rec.id)),
        error: gen.error,
      };
    }

    const scanRes = await GeminiDownloadWatcher.scanAndImport({ jobId: imageJob.id });
    const importedAsset = scanRes.imported.find((i) => i.assignedJobId === imageJob.id)?.mediaAsset;
    if (!importedAsset) {
      return { ok: false, topic: rec, error: "Downloaded image failed validation or job assignment." };
    }

    if (imageJob.daily_content_item_id) {
      db.prepare(
        "UPDATE daily_content_items SET media_ids_json = ?, generation_status = 'COMPLETED', publishing_status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?"
      ).run(JSON.stringify([importedAsset.id]), new Date().toISOString(), imageJob.daily_content_item_id);
    }

    const updated = this.recordTopicAssetProgress(rec.id, { kind: "image", mediaAssetId: importedAsset.id });
    return { ok: true, topic: updated };
  }

  /**
   * Selects the next eligible topic with an unfinished Reel independently of image production.
   */
  static selectEligibleTopicForReel(businessProfileId: string, todayIst?: string): TopicRecord | null {
    const db = getDb();
    const today = todayIst || getIstDateAndTime().dateStr;

    const unfinished = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
           AND content_type IN ('REEL', 'BOTH')
           AND final_reel_media_id IS NULL
           AND scene_1_prompt != ''
           AND status IN ('IN_PROGRESS', 'PARTIALLY_COMPLETED')
         ORDER BY queue_position ASC LIMIT 1`
      )
      .get(businessProfileId) as any;
    if (unfinished) return toTopicRecord(unfinished);

    const scheduledToday = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
           AND content_type IN ('REEL', 'BOTH')
           AND final_reel_media_id IS NULL
           AND scene_1_prompt != ''
           AND scheduled_date = ? AND status IN ('READY', 'SCHEDULED')
         ORDER BY priority DESC, queue_position ASC LIMIT 1`
      )
      .get(businessProfileId, today) as any;
    if (scheduledToday) return toTopicRecord(scheduledToday);

    const nextQueued = db
      .prepare(
        `SELECT * FROM topic_queue
         WHERE business_profile_id = ? AND archived = 0 AND is_test_artifact = 0
           AND content_type IN ('REEL', 'BOTH')
           AND final_reel_media_id IS NULL
           AND scene_1_prompt != ''
           AND (scheduled_date IS NULL OR scheduled_date <= ?)
           AND status IN ('READY', 'SCHEDULED')
         ORDER BY priority DESC, queue_position ASC LIMIT 1`
      )
      .get(businessProfileId, today) as any;
    return nextQueued ? toTopicRecord(nextQueued) : null;
  }

  /**
   * Primary Reel workflow: Gemini Omni 1.2 Flash continuous video using native Extend.
   * Preserves `runFourPartFallbackReelForTopic` when `reelWorkflowMode === 'FOUR_PART_FALLBACK'`.
   */
  static async runDailyReelForTopic(
    topicRowId: string,
    todayIst?: string
  ): Promise<{
    ok: boolean;
    skipped?: boolean;
    topic: TopicRecord;
    sceneClipPaths?: string[];
    finalVideoPath?: string;
    durationSeconds?: number;
    extensionsCompleted?: number;
    waitingForCredits?: boolean;
    error?: string;
  }> {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(topicRowId) as any;
    if (!cur) throw new Error("Topic not found.");
    const rec = toTopicRecord(cur);

    if (rec.finalReelMediaId) {
      return { ok: true, skipped: true, topic: rec };
    }

    if (rec.reelWorkflowMode === "FOUR_PART_FALLBACK") {
      return this.runFourPartFallbackReelForTopic(rec.id, todayIst);
    }
    return this.runOmniContinuousReelForTopic(rec.id, todayIst);
  }

  static async runOmniContinuousReelForTopic(
    topicRowId: string,
    todayIst?: string
  ): Promise<{
    ok: boolean;
    skipped?: boolean;
    topic: TopicRecord;
    finalVideoPath?: string;
    durationSeconds?: number;
    extensionsCompleted?: number;
    waitingForCredits?: boolean;
    error?: string;
  }> {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(topicRowId) as any;
    if (!cur) throw new Error("Topic not found.");
    const rec = toTopicRecord(cur);

    if (rec.finalReelMediaId) {
      return { ok: true, skipped: true, topic: rec };
    }

    let jobIds = rec.geminiJobIds;
    if (rec.status === "READY" || rec.status === "SCHEDULED") {
      const claimed = this.claimAndPrepareTopicJobs(rec.id, todayIst);
      jobIds = claimed.createdJobIds;
    }

    const videoJobs = jobIds.length
      ? (db
          .prepare(
            `SELECT * FROM gemini_generation_jobs
             WHERE id IN (${jobIds.map(() => "?").join(",")}) AND job_type = 'VIDEO'
             ORDER BY created_at ASC`
          )
          .all(...jobIds) as any[])
      : [];
    const primaryVideoJob = videoJobs[0];
    if (!primaryVideoJob) {
      return { ok: false, topic: rec, error: "No VIDEO job materialized for topic." };
    }

    const { buildOmniContinuationPlan, trimContinuousVideoTo30s, validateContinuousVideoQa } = await import(
      "@/lib/gemini/omni-continuous"
    );
    const { geminiBrowserManager } = await import("@/lib/gemini/browser-manager");
    const { GeminiDownloadWatcher } = await import("@/lib/gemini/download-watcher");

    // If topic already has a saved 7-step extension plan, preserve it; otherwise build 30s (8s + 6x4s = 32s -> 30s) plan
    const builtPlan = buildOmniContinuationPlan({
      topic: rec.topic,
      masterScript: rec.masterScript,
      continuityProfile: rec.continuityProfile,
      scenePrompts: [rec.scene1Prompt, rec.scene2Prompt, rec.scene3Prompt, rec.scene4Prompt],
      targetDurationSec: 30,
    });
    const activeSteps =
      rec.extensionPlan && rec.extensionPlan.length === 7 ? rec.extensionPlan : builtPlan.steps;

    const extStatuses =
      rec.extensionStatuses.length === activeSteps.length
        ? [...rec.extensionStatuses]
        : activeSteps.map(() => "PENDING");

    db.prepare(
      `UPDATE topic_queue
       SET extension_plan_json = ?, extension_statuses_json = ?, status = 'IN_PROGRESS', updated_at = ?
       WHERE id = ?`
    ).run(JSON.stringify(activeSteps), JSON.stringify(extStatuses), new Date().toISOString(), rec.id);

    const completedStepIndices = extStatuses
      .map((s, idx) => (s === "COMPLETED" ? idx : -1))
      .filter((idx) => idx >= 0);

    const gen = await geminiBrowserManager.generateOrExtendOmniContinuousVideo({
      steps: activeSteps.map((s: any) => ({ stepIndex: s.stepIndex, mode: s.mode, prompt: s.prompt })),
      completedStepIndices,
      existingProjectUrl: rec.flowProjectUrl,
      destFileName: `${rec.topicId.toLowerCase()}_omni_continuous_${Date.now()}.mp4`,
      autoApproveWithinBudget: true,
      onStepComplete: (stepIndex, info) => {
        extStatuses[stepIndex] = "COMPLETED";
        db.prepare(
          `UPDATE topic_queue
           SET flow_project_url = ?, extension_statuses_json = ?, status = 'IN_PROGRESS', action_required_reason = NULL, updated_at = ?
           WHERE id = ?`
        ).run(info.projectUrl, JSON.stringify(extStatuses), new Date().toISOString(), rec.id);
      },
    });

    if (!gen.ok || !gen.filePath) {
      const nextStatus: TopicStatus = gen.waitingForCredits
        ? "WAITING_FOR_CREDITS"
        : gen.actionRequired
        ? "ACTION_REQUIRED"
        : "FAILED";
      db.prepare(
        `UPDATE topic_queue
         SET flow_project_url = COALESCE(?, flow_project_url),
             extension_statuses_json = ?,
             status = ?,
             action_required_reason = ?,
             updated_at = ?
         WHERE id = ?`
      ).run(
        gen.projectUrl ?? null,
        JSON.stringify(extStatuses),
        nextStatus,
        gen.error || "Omni continuous generation failed.",
        new Date().toISOString(),
        rec.id
      );
      return {
        ok: false,
        topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(rec.id)),
        extensionsCompleted: gen.extensionsCompleted,
        waitingForCredits: gen.waitingForCredits,
        error: gen.error,
      };
    }

    // Final continuous video passes through GeminiWatermarkProcessor once via scanAndImport
    const scanRes = await GeminiDownloadWatcher.scanAndImport({ jobId: primaryVideoJob.id });
    let importedAsset = scanRes.imported.find((imp) => imp.assignedJobId === primaryVideoJob.id)?.mediaAsset;
    if (!importedAsset) {
      const wmFailure = scanRes.watermarkFailures[0]?.error || "Final continuous video failed watermark removal or import.";
      db.prepare(
        "UPDATE topic_queue SET status = 'FAILED', action_required_reason = ?, updated_at = ? WHERE id = ?"
      ).run(wmFailure, new Date().toISOString(), rec.id);
      return {
        ok: false,
        topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(rec.id)),
        extensionsCompleted: gen.extensionsCompleted,
        error: wmFailure,
      };
    }

    // Trim 32s Omni timeline cleanly to exact 30s export (preserving 30-32s visual tail removal)
    let qaReport = await validateContinuousVideoQa(importedAsset.file_path);
    if (qaReport.durationSeconds > 30.2) {
      const fsMod = await import("node:fs");
      const pathMod = await import("node:path");
      const { MediaService } = await import("@/lib/services/media");
      const trimmedPath = pathMod.join(
        pathMod.dirname(importedAsset.file_path),
        `trimmed30_${pathMod.basename(importedAsset.file_path)}`
      );
      await trimContinuousVideoTo30s(importedAsset.file_path, trimmedPath, 30);
      if (fsMod.existsSync(trimmedPath)) {
        const trimmedAsset = await MediaService.uploadMedia({
          buffer: fsMod.readFileSync(trimmedPath),
          fileName: `${rec.topicId.toLowerCase()}_omni_30s.mp4`,
          mimeType: "video/mp4",
          altText: `${rec.topicId} 30s Continuous Omni Reel`,
          tags: ["omni-continuous", "30s-reel", "watermark-cleaned"],
          width: qaReport.width || undefined,
          height: qaReport.height || undefined,
          durationSeconds: 30,
        });
        fsMod.rmSync(trimmedPath, { force: true });
        importedAsset = trimmedAsset;
        qaReport = await validateContinuousVideoQa(importedAsset.file_path);
      }
    }
    db.prepare("UPDATE topic_queue SET qa_report_json = ?, updated_at = ? WHERE id = ?").run(
      JSON.stringify(qaReport),
      new Date().toISOString(),
      rec.id
    );

    if (primaryVideoJob.daily_content_item_id) {
      db.prepare(
        "UPDATE daily_content_items SET media_ids_json = ?, generation_status = 'COMPLETED', publishing_status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?"
      ).run(JSON.stringify([importedAsset.id]), new Date().toISOString(), primaryVideoJob.daily_content_item_id);
    }

    const updated = this.recordTopicAssetProgress(rec.id, { kind: "reel", mediaAssetId: importedAsset.id });
    return {
      ok: true,
      topic: updated,
      finalVideoPath: importedAsset.file_path,
      durationSeconds: qaReport.durationSeconds,
      extensionsCompleted: gen.extensionsCompleted,
    };
  }

  /**
   * Preserved 4-part independent clip fallback workflow.
   */
  static async runFourPartFallbackReelForTopic(
    topicRowId: string,
    todayIst?: string
  ): Promise<{
    ok: boolean;
    skipped?: boolean;
    topic: TopicRecord;
    sceneClipPaths?: string[];
    finalVideoPath?: string;
    durationSeconds?: number;
    error?: string;
  }> {
    const fsMod = await import("node:fs");
    const db = getDb();
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(topicRowId) as any;
    if (!cur) throw new Error("Topic not found.");
    const rec = toTopicRecord(cur);

    if (rec.finalReelMediaId) {
      return { ok: true, skipped: true, topic: rec };
    }

    if (![rec.scene1Prompt, rec.scene2Prompt, rec.scene3Prompt, rec.scene4Prompt].every((p) => p.trim().length > 0)) {
      return { ok: false, topic: rec, error: "Topic is missing one or more of the 4 scene prompts." };
    }

    let jobIds = rec.geminiJobIds;
    if (rec.status === "READY" || rec.status === "SCHEDULED") {
      const claimed = this.claimAndPrepareTopicJobs(rec.id, todayIst);
      jobIds = claimed.createdJobIds;
    }

    const videoJobs = jobIds.length
      ? (db
          .prepare(
            `SELECT * FROM gemini_generation_jobs
             WHERE id IN (${jobIds.map(() => "?").join(",")}) AND job_type = 'VIDEO'
             ORDER BY created_at ASC`
          )
          .all(...jobIds) as any[])
      : [];

    if (videoJobs.length < 4) {
      return { ok: false, topic: rec, error: `Expected 4 VIDEO jobs for topic, found ${videoJobs.length}.` };
    }

    const autoSettings = this.getAutoProductionSettings(rec.businessProfileId);
    const maxCreditsPerScene = Math.max(12, Math.floor(autoSettings.dailyCreditBudget / 4));

    const { geminiBrowserManager } = await import("@/lib/gemini/browser-manager");
    const { GeminiDownloadWatcher, extractContinuityFrames } = await import("@/lib/gemini/download-watcher");
    const { GeminiVideoAssembler } = await import("@/lib/gemini/video-assembler");

    const sceneStatuses = [...(rec.sceneStatuses.length === 4 ? rec.sceneStatuses : ["PENDING", "PENDING", "PENDING", "PENDING"])];
    const sceneMediaIds: Array<string | null> = [
      rec.sceneMediaIds[0] ?? null,
      rec.sceneMediaIds[1] ?? null,
      rec.sceneMediaIds[2] ?? null,
      rec.sceneMediaIds[3] ?? null,
    ];
    const sceneClipPaths: string[] = ["", "", "", ""];
    let activeProjectUrl: string | undefined;

    for (let i = 0; i < 4; i++) {
      const job = videoJobs[i];
      const existingMediaId = sceneMediaIds[i] || job.final_media_id;
      if (sceneStatuses[i] === "COMPLETED" && existingMediaId) {
        const mediaRow = db.prepare("SELECT file_path FROM media_assets WHERE id = ?").get(existingMediaId) as
          | { file_path?: string }
          | undefined;
        if (mediaRow?.file_path && fsMod.existsSync(mediaRow.file_path)) {
          sceneMediaIds[i] = existingMediaId;
          sceneClipPaths[i] = mediaRow.file_path;
          continue;
        }
      }

      let referenceImagePath: string | undefined;
      if (i > 0 && sceneClipPaths[i - 1] && fsMod.existsSync(/*turbopackIgnore: true*/ sceneClipPaths[i - 1])) {
        try {
          const cont = await extractContinuityFrames(sceneClipPaths[i - 1], `${rec.topicId.toLowerCase()}_s${i}`);
          referenceImagePath = cont.exitAsset?.file_path || cont.presenterAsset?.file_path;
        } catch {
          referenceImagePath = undefined;
        }
      }

      const basePrompt = String(job.prompt_text || "").trim();
      const continuityHint = rec.continuityProfile?.trim()
        ? `${basePrompt}\n\nContinuity: ${rec.continuityProfile.trim()}`
        : basePrompt;

      const gen = await geminiBrowserManager.generateAndDownloadFlowScene({
        promptText: continuityHint,
        destFileName: `${rec.topicId.toLowerCase()}_scene${i + 1}_${Date.now()}.mp4`,
        projectUrl: activeProjectUrl,
        referenceImagePath,
        autoApproveWithinBudget: true,
        maxCreditsPerScene,
      });

      if (gen.projectUrl) activeProjectUrl = gen.projectUrl;

      if (!gen.ok || !gen.filePath) {
        sceneStatuses[i] = gen.actionRequired ? "ACTION_REQUIRED" : "FAILED";
        const now = new Date().toISOString();
        db.prepare(
          `UPDATE topic_queue
           SET scene_statuses_json = ?, scene_media_ids_json = ?, status = ?, action_required_reason = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          JSON.stringify(sceneStatuses),
          JSON.stringify(sceneMediaIds.filter(Boolean)),
          gen.actionRequired ? "ACTION_REQUIRED" : "FAILED",
          gen.error || `Scene ${i + 1} generation failed.`,
          now,
          rec.id
        );
        return {
          ok: false,
          topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(rec.id)),
          sceneClipPaths: sceneClipPaths.filter(Boolean),
          error: gen.error || `Scene ${i + 1} generation failed.`,
        };
      }

      const scanRes = await GeminiDownloadWatcher.scanAndImport({ jobId: job.id });
      const importedAsset = scanRes.imported.find((imp) => imp.assignedJobId === job.id)?.mediaAsset;
      if (!importedAsset) {
        sceneStatuses[i] = "FAILED";
        db.prepare(
          "UPDATE topic_queue SET scene_statuses_json = ?, status = 'FAILED', action_required_reason = ?, updated_at = ? WHERE id = ?"
        ).run(JSON.stringify(sceneStatuses), `Scene ${i + 1} import failed.`, new Date().toISOString(), rec.id);
        return {
          ok: false,
          topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(rec.id)),
          sceneClipPaths: sceneClipPaths.filter(Boolean),
          error: `Scene ${i + 1} import failed.`,
        };
      }

      sceneStatuses[i] = "COMPLETED";
      sceneMediaIds[i] = importedAsset.id;
      sceneClipPaths[i] = importedAsset.file_path;

      db.prepare(
        `UPDATE topic_queue
         SET scene_statuses_json = ?, scene_media_ids_json = ?, status = 'IN_PROGRESS', action_required_reason = NULL, updated_at = ?
         WHERE id = ?`
      ).run(JSON.stringify(sceneStatuses), JSON.stringify(sceneMediaIds.filter(Boolean)), new Date().toISOString(), rec.id);
    }

    const assembled = await GeminiVideoAssembler.assembleFourPartReel({
      packageId: rec.id,
      sceneClipPaths,
      title: `${rec.topicId} - ${rec.topic}`,
      allowFlexibleSceneDuration: true,
    });

    const reelDailyItemId = videoJobs[0]?.daily_content_item_id;
    if (reelDailyItemId) {
      db.prepare(
        "UPDATE daily_content_items SET media_ids_json = ?, generation_status = 'COMPLETED', publishing_status = 'PENDING_APPROVAL', updated_at = ? WHERE id = ?"
      ).run(JSON.stringify([assembled.asset.id]), new Date().toISOString(), reelDailyItemId);
    }

    const updated = this.recordTopicAssetProgress(rec.id, { kind: "reel", mediaAssetId: assembled.asset.id });
    return {
      ok: true,
      topic: updated,
      sceneClipPaths,
      finalVideoPath: assembled.outputPath,
      durationSeconds: assembled.durationSeconds,
    };
  }

  /**
   * Atomically claims an eligible READY/SCHEDULED topic, materializes its stored
   * image + 4-scene prompts into `gemini_generation_jobs` & `daily_content_items`
   * without calling ChatGPT or Hermes, and protects against duplicate worker claims.
   */
  static claimAndPrepareTopicJobs(topicIdOrRowId: string, todayIst?: string): {
    claimed: boolean;
    topic: TopicRecord;
    createdJobIds: string[];
    createdDailyItemIds: string[];
  } {
    const db = getDb();
    const today = todayIst || getIstDateAndTime().dateStr;
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(topicIdOrRowId) as any;
    if (!cur) throw new Error("Topic not found.");

    if (cur.status === "COMPLETED") {
      return { claimed: false, topic: toTopicRecord(cur), createdJobIds: [], createdDailyItemIds: [] };
    }

    // Atomic claim prevents multiple workers from claiming the same topic
    const now = new Date().toISOString();
    const claim = db
      .prepare(
        `UPDATE topic_queue
         SET status = 'IN_PROGRESS', active_prompt_revision = prompt_revision,
             scheduled_date = COALESCE(scheduled_date, ?), updated_at = ?
         WHERE id = ? AND status IN ('READY', 'SCHEDULED')`
      )
      .run(today, now, cur.id);

    if (Number(claim.changes || 0) === 0) {
      return {
        claimed: false,
        topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(cur.id)),
        createdJobIds: [],
        createdDailyItemIds: [],
      };
    }

    const createdJobIds: string[] = [];
    const createdDailyItemIds: string[] = [];
    const hashtagsArr = String(cur.hashtags || "")
      .split(/\s+/)
      .filter((h) => h.startsWith("#"));

    // Materialize Image job if needed
    if ((cur.content_type === "IMAGE" || cur.content_type === "BOTH") && cur.image_prompt) {
      const postId = randomUUID();
      const dciId = randomUUID();
      const jobId = randomUUID();

      db.prepare(
        "INSERT INTO posts (id, title, master_content, status, tags, created_at, updated_at) VALUES (?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?)"
      ).run(postId, cur.topic, cur.caption || cur.topic, JSON.stringify(["topic-mode", cur.campaign_key]), now, now);

      db.prepare(
        `INSERT INTO daily_content_items (
          id, business_profile_id, post_id, target_date, format, category, topic,
          headline, caption, hashtags_json, search_keywords_json, cta, media_ids_json,
          metadata_json, generation_status, publishing_method, publishing_status,
          fingerprint, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'IMAGE_POST', ?, ?, ?, ?, ?, '[]', ?, '[]', ?, 'GENERATING', 'CHROMIUM', 'PENDING_APPROVAL', ?, ?, ?)`
      ).run(
        dciId,
        cur.business_profile_id,
        postId,
        today,
        cur.objective || "Topic Mode",
        cur.topic,
        cur.topic,
        cur.caption || cur.topic,
        JSON.stringify(hashtagsArr),
        cur.cta || "",
        JSON.stringify({ topicQueueId: cur.id, topicId: cur.topic_id, promptRevision: cur.prompt_revision }),
        `topic-${cur.id}-img-r${cur.prompt_revision}`,
        now,
        now
      );

      db.prepare(
        `INSERT INTO gemini_generation_jobs (
          id, business_profile_id, daily_content_item_id, post_id, job_type, creative_mode,
          status, prompt_text, aspect_ratio, creative_brief_json, destination,
          error_category, provenance_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'IMAGE', 'TOPIC_MODE', 'PROMPT_READY', ?, ?, ?, 'GEMINI', 'NONE', ?, ?, ?)`
      ).run(
        jobId,
        cur.business_profile_id,
        dciId,
        postId,
        cur.image_prompt,
        cur.image_ratio || "4:5",
        JSON.stringify({ topicQueueId: cur.id, topicId: cur.topic_id, kind: "image", altText: cur.alt_text }),
        JSON.stringify({ topicQueueId: cur.id, topicId: cur.topic_id, promptRevision: cur.prompt_revision }),
        now,
        now
      );
      createdJobIds.push(jobId);
      createdDailyItemIds.push(dciId);
    }

    // Materialize 4-part Reel jobs if needed
    const scenePrompts = [cur.scene_1_prompt, cur.scene_2_prompt, cur.scene_3_prompt, cur.scene_4_prompt];
    if ((cur.content_type === "REEL" || cur.content_type === "BOTH") && scenePrompts.every((p) => Boolean(String(p || "").trim()))) {
      const postId = randomUUID();
      const dciId = randomUUID();
      db.prepare(
        "INSERT INTO posts (id, title, master_content, status, tags, created_at, updated_at) VALUES (?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?)"
      ).run(postId, `${cur.topic} (Reel)`, cur.caption || cur.master_script || cur.topic, JSON.stringify(["topic-mode", "reel"]), now, now);

      db.prepare(
        `INSERT INTO daily_content_items (
          id, business_profile_id, post_id, target_date, format, category, topic,
          headline, caption, hashtags_json, search_keywords_json, cta, media_ids_json,
          metadata_json, generation_status, publishing_method, publishing_status,
          fingerprint, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'REEL', ?, ?, ?, ?, ?, '[]', ?, '[]', ?, 'GENERATING', 'CHROMIUM', 'PENDING_APPROVAL', ?, ?, ?)`
      ).run(
        dciId,
        cur.business_profile_id,
        postId,
        today,
        cur.objective || "Topic Mode",
        cur.topic,
        cur.topic,
        cur.caption || cur.master_script || cur.topic,
        JSON.stringify(hashtagsArr),
        cur.cta || "",
        JSON.stringify({ topicQueueId: cur.id, topicId: cur.topic_id, masterScript: cur.master_script }),
        `topic-${cur.id}-reel-r${cur.prompt_revision}`,
        now,
        now
      );
      createdDailyItemIds.push(dciId);

      scenePrompts.forEach((sp, idx) => {
        const jobId = randomUUID();
        db.prepare(
          `INSERT INTO gemini_generation_jobs (
            id, business_profile_id, daily_content_item_id, post_id, job_type, creative_mode,
            status, prompt_text, aspect_ratio, duration_seconds, creative_brief_json,
            destination, error_category, provenance_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'VIDEO', 'TOPIC_MODE', 'PROMPT_READY', ?, '9:16', ?, ?, 'FLOW', 'NONE', ?, ?, ?)`
        ).run(
          jobId,
          cur.business_profile_id,
          dciId,
          postId,
          sp,
          Number(cur.scene_duration_sec ?? 8),
          JSON.stringify({ topicQueueId: cur.id, topicId: cur.topic_id, sceneNumber: idx + 1 }),
          JSON.stringify({ topicQueueId: cur.id, topicId: cur.topic_id, sceneNumber: idx + 1, promptRevision: cur.prompt_revision }),
          now,
          now
        );
        createdJobIds.push(jobId);
      });
    }

    db.prepare(
      "UPDATE topic_queue SET daily_content_item_ids_json = ?, gemini_job_ids_json = ?, updated_at = ? WHERE id = ?"
    ).run(JSON.stringify(createdDailyItemIds), JSON.stringify(createdJobIds), now, cur.id);

    return {
      claimed: true,
      topic: toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(cur.id)),
      createdJobIds,
      createdDailyItemIds,
    };
  }

  static recordTopicAssetProgress(
    topicQueueId: string,
    opts: { kind: "image" | "reel"; mediaAssetId: string }
  ): TopicRecord {
    const db = getDb();
    const cur = db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(topicQueueId) as any;
    if (!cur) throw new Error("Topic not found.");
    const now = new Date().toISOString();

    let nextImageStatus = cur.image_status || "PENDING";
    let nextImageMediaId = cur.image_media_id ?? null;
    let nextFinalReelId = cur.final_reel_media_id ?? null;

    if (opts.kind === "image") {
      nextImageStatus = "COMPLETED";
      nextImageMediaId = opts.mediaAssetId;
    } else {
      nextFinalReelId = opts.mediaAssetId;
    }

    const needImage = cur.content_type === "IMAGE" || cur.content_type === "BOTH";
    const needReel = cur.content_type === "REEL" || cur.content_type === "BOTH";
    const imageDone = !needImage || (nextImageStatus === "COMPLETED" && Boolean(nextImageMediaId));
    const reelDone = !needReel || Boolean(nextFinalReelId);
    const nextStatus: TopicStatus = imageDone && reelDone ? "COMPLETED" : "PARTIALLY_COMPLETED";

    db.prepare(
      `UPDATE topic_queue
       SET image_status = ?, image_media_id = ?, final_reel_media_id = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextImageStatus, nextImageMediaId, nextFinalReelId, nextStatus, now, topicQueueId);

    return toTopicRecord(db.prepare("SELECT * FROM topic_queue WHERE id = ?").get(topicQueueId));
  }

  static exportTopicsCsv(businessProfileId: string): string {
    const topics = this.listTopics(businessProfileId, false).filter((t) => !t.isTestArtifact);
    const cols = [
      "topic_id", "original_day", "queue_position", "scheduled_date", "status", "topic",
      "objective", "language", "image_ratio", "image_status", "caption", "hashtags",
      "image_prompt", "scene_1_prompt", "scene_2_prompt", "scene_3_prompt", "scene_4_prompt",
    ];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [cols.join(",")];
    for (const t of topics) {
      lines.push(
        [
          t.topicId, t.originalDay ?? "", t.queuePosition, t.scheduledDate ?? "", t.status, t.topic,
          t.objective, t.language, t.imageRatio, t.imageStatus, t.caption, t.hashtags,
          t.imagePrompt, t.scene1Prompt, t.scene2Prompt, t.scene3Prompt, t.scene4Prompt,
        ]
          .map(esc)
          .join(",")
      );
    }
    return "\uFEFF" + lines.join("\n");
  }
}
