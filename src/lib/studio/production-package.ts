import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { ResearchCollectorService, ThreeBucketResearchResult } from "@/lib/studio/research-collector";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";

function isCleanProductionAsset(fileName: string): boolean {
  return Boolean(fileName) && !/smoke-import|test-image|placeholder|sample-dummy/i.test(fileName);
}

export interface CompactResearchPackage {
  schemaVersion: "1.0";
  generatedAt: string;
  businessProfile: {
    id: string;
    name: string;
    industry: string;
    description: string;
    targetAudience: string;
    preferredLanguage: string;
    location: string;
    brandVoice: string;
    visualStyle: string;
    approvedServices: string[];
    approvedOffers: string[];
    ctaPreferences: string;
    forbiddenClaims: string[];
  };
  existingAssets: Array<{ id: string; fileName: string; mimeType: string; tags: string[] }>;
  research: ThreeBucketResearchResult;
  previouslyGeneratedHooksAndTitles: string[];
  productionCapabilities: {
    geminiPlus: {
      tier: string;
      imageModels: string[];
      videoModels: string[];
      supportedVideoDurationsSec: number[];
    };
    localRenderer: {
      bangMotionSupported: string[];
      ffmpegAssembler: string;
      ttsLanguages: string[];
      subtitleRules: string;
    };
  };
  requiredOutputs: string[];
}

export interface CreativeInputOptions {
  contentType?: "IMAGE" | "VIDEO" | "BOTH";
  imageAspectRatio?: "4:5" | "1:1" | "9:16";
  imageCount?: number;
  smallIdea?: string;
  language?: "en" | "hi-en" | "hi" | "mr";
  voiceGender?: "FEMALE" | "MALE" | "AUTO";
  creativeStyle?: string;
  marketingObjective?: string;
  targetDurationSec?: 32 | 30;
}

export interface ImageProductionSpec {
  concept: string;
  marketingObjective?: string;
  headline?: string;
  supportingText?: string;
  cta: string;
  exactImageText?: string;
  artDirection?: string;
  composition?: string;
  typography?: string;
  colors?: string;
  lighting?: string;
  requiredReferenceAssets?: string[];
  prompt: string;
  aspectRatio: "4:5" | "1:1" | "9:16";
  caption: string;
  hashtags: string[];
  altText?: string;
  publishingTitle: string;
}

export interface ProductionSceneSpec {
  sceneNumber: number;
  partName?: "Hook" | "Development" | "Solution" | "Ending";
  startSec: number;
  endSec: number;
  productionMode: "AI_VIDEO" | "AI_IMAGE" | "LOCAL_MOTION" | "WEBSITE_RECORDING" | "BUSINESS_ASSET";
  destination: "GEMINI" | "FLOW" | "LOCAL_BANG_MOTION";
  visualPrompt: string;
  finalPrompt?: string;
  entryFrame?: string;
  exitFrame?: string;
  motionDesignInstructions: string;
  cameraMovement: string;
  transition: string;
  spokenDialogue: string;
  dialogueTiming?: string;
  subtitleText: string;
  subtitlePhrases?: string[];
  soundEffects: string;
}

export interface ChatGPTProductionPackageV1 {
  schemaVersion: "1.0";
  campaignConcept: string;
  targetAudience: string;
  mainMessage: string;
  creativeHook: string;
  researchPrinciplesUsed: string[];
  promotionalImage?: ImageProductionSpec;
  educationalImage?: ImageProductionSpec;
  videoReel?: {
    concept: string;
    creativeCategory: string;
    durationSeconds: number;
    language: "en" | "hi-en" | "hi" | "mr";
    voiceGender: "FEMALE" | "MALE";
    masterScript?: string;
    sharedCharacterProfile?: string;
    sharedVoiceProfile?: string;
    sharedVisualStyle?: string;
    removableFinalTwoSecondHold?: boolean;
    fourFinalPrompts?: string[];
    narratorInstructions: string;
    pronunciationNotes: string;
    audioDirection: string;
    soundEffects: string;
    cameraMovement: string;
    sceneTransitions: string;
    localAnimationInstructions: string;
    requiredReferenceAssets: string[];
    caption: string;
    hashtags: string[];
    publishingTitle: string;
    cta: string;
    fullScript: string;
    scenes: ProductionSceneSpec[];
  };
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function buildCompactResearchPackage(businessProfileId: string): CompactResearchPackage {
  const db = getDb();
  const bp = db.prepare("SELECT * FROM brand_profiles WHERE id = ?").get(businessProfileId) as any;
  if (!bp) throw new Error(`Business profile "${businessProfileId}" not found.`);

  const research = ResearchCollectorService.refreshThreeBucketResearch(businessProfileId);

  const mediaRows = db
    .prepare("SELECT id, file_name, mime_type, tags FROM media_assets ORDER BY created_at DESC LIMIT 25")
    .all() as any[];
  const existingAssets = mediaRows
    .filter((m) => isCleanProductionAsset(String(m.file_name || "")))
    .slice(0, 8)
    .map((m) => ({
      id: m.id,
      fileName: m.file_name,
      mimeType: m.mime_type,
      tags: safeJson<string[]>(m.tags, []),
    }));

  const prevRows = db
    .prepare("SELECT headline, topic FROM daily_content_items WHERE business_profile_id = ? ORDER BY created_at DESC LIMIT 12")
    .all(businessProfileId) as any[];
  const previouslyGeneratedHooksAndTitles = prevRows
    .map((r) => String(r.headline || r.topic || "").trim())
    .filter(Boolean);

  const geminiStatus = geminiBrowserManager.getStatus();

  return {
    schemaVersion: "1.0",
    generatedAt: new Date().toISOString(),
    businessProfile: {
      id: bp.id,
      name: bp.name,
      industry: bp.industry || "",
      description: bp.description || "",
      targetAudience: bp.target_audience || "",
      preferredLanguage: bp.preferred_language || "hi-en",
      location: bp.location || "",
      brandVoice: bp.brand_voice || "",
      visualStyle: bp.visual_style || "",
      approvedServices: safeJson<string[]>(bp.products_services_json, []),
      approvedOffers: safeJson<string[]>(bp.approved_offers_json, []),
      ctaPreferences: bp.cta_preferences || "",
      forbiddenClaims: safeJson<string[]>(bp.forbidden_claims_json, []),
    },
    existingAssets,
    research,
    previouslyGeneratedHooksAndTitles,
    productionCapabilities: {
      geminiPlus: {
        tier: geminiStatus.plusCapabilities?.subscriptionTier || "GOOGLE_AI_PLUS",
        imageModels: geminiStatus.plusCapabilities?.imageModels || ["Nano Banana Pro", "Nano Banana 2"],
        videoModels: geminiStatus.plusCapabilities?.videoModels || ["Omni 1.2 Flash", "Veo 3.1 - Lite", "Veo 3.1 - Fast"],
        supportedVideoDurationsSec: geminiStatus.plusCapabilities?.supportedDurationsSec || [4, 8],
      },
      localRenderer: {
        bangMotionSupported: [
          "sliding cards",
          "popup notifications",
          "website demonstrations",
          "kinetic typography",
          "animated icons",
          "mask reveals",
          "parallax",
          "product mockups",
          "brand reveals",
          "CTA animations",
        ],
        ffmpegAssembler: "1080x1920 9:16 30fps H.264/AAC 30s final compositor",
        ttsLanguages: ["en", "hi-en", "hi", "mr"],
        subtitleRules: "Max 2 lines per cue, safe-zone lower third, matched to actual spoken timing",
      },
    },
    requiredOutputs: [
      "1 promotional image concept + Gemini prompt",
      "1 educational image concept + Gemini prompt",
      "1 complete 30-second animated Reel combining AI video clips (4s/8s) and/or local Bang Motion animations",
    ],
  };
}

export function buildChatGPTMasterPrompt(
  pkg: CompactResearchPackage,
  options?: CreativeInputOptions
): string {
  const contentType = options?.contentType || "VIDEO";
  const aspectRatio = options?.imageAspectRatio || "4:5";
  const imageCount = options?.imageCount === 2 ? 2 : 1;
  const lang = options?.language || pkg.businessProfile.preferredLanguage || "hi-en";
  const voice = options?.voiceGender && options.voiceGender !== "AUTO" ? options.voiceGender : "FEMALE or MALE (pick best fit)";
  const style = options?.creativeStyle && options.creativeStyle !== "AUTO" ? options.creativeStyle : "Choose best original cinematic/animated style";
  const objective = options?.marketingObjective || "Lead generation & brand trust";
  const targetDur = options?.targetDurationSec === 30 ? 30 : 32;
  const smallIdea = options?.smallIdea?.trim() || "Create a fresh, high-retention campaign grounded in the business services and research.";

  const imageTemplate = {
    concept: "string",
    marketingObjective: objective,
    headline: "short punchy headline",
    supportingText: "concise supporting line",
    cta: "clear CTA",
    exactImageText: "exact text to render inside image (or NONE for clean visual)",
    artDirection: "commercial photography / 3D / modern graphic design direction",
    composition: "foreground, focal point, negative space, visual hierarchy",
    typography: "bold sans-serif headline + clean body pairing",
    colors: "palette aligned with brand",
    lighting: "natural/studio lighting notes",
    requiredReferenceAssets: ["optional asset filenames"],
    prompt: `Complete Gemini Nano Banana Pro image-generation prompt in ${aspectRatio} aspect ratio`,
    aspectRatio,
    caption: "engaging social media caption",
    hashtags: ["#tag"],
    altText: "accessible descriptive alt text",
    publishingTitle: "string",
  };

  const schemaObj: Record<string, unknown> = {
    schemaVersion: "1.0",
    campaignConcept: "string",
    targetAudience: "string",
    mainMessage: "string",
    creativeHook: "string",
    researchPrinciplesUsed: ["string"],
  };

  if (contentType === "IMAGE" || contentType === "BOTH") {
    schemaObj.promotionalImage = imageTemplate;
    if (imageCount === 2) {
      schemaObj.educationalImage = { ...imageTemplate, concept: "Distinct educational concept (different headline & layout)" };
    }
  }

  if (contentType === "VIDEO" || contentType === "BOTH") {
    schemaObj.videoReel = {
      concept: "string",
      creativeCategory: "Cinematic Story | Visual Metaphor | Product Demo | Customer Question | Humorous Situation",
      durationSeconds: 32,
      language: lang,
      voiceGender: options?.voiceGender === "MALE" ? "MALE" : "FEMALE",
      masterScript: "Complete connected 4-part spoken script written first",
      sharedCharacterProfile: "Locked character appearance, age, outfit, hair, props",
      sharedVoiceProfile: "Locked voice gender, warm tone, natural accent, speaking speed",
      sharedVisualStyle: "Locked lighting, color palette, camera lens, 9:16 framing",
      removableFinalTwoSecondHold: targetDur === 30,
      fourFinalPrompts: [
        "Part 1 standalone generation prompt (includes locked character, clothing, lighting, voice, and exact dialogue)",
        "Part 2 standalone generation prompt",
        "Part 3 standalone generation prompt",
        "Part 4 standalone generation prompt (with clean 2s visual hold at 6s-8s)",
      ],
      narratorInstructions: "string",
      pronunciationNotes: "string",
      audioDirection: "string",
      soundEffects: "string",
      cameraMovement: "string",
      sceneTransitions: "string",
      localAnimationInstructions: "optional minimal branding/caption notes",
      requiredReferenceAssets: ["string"],
      caption: "string",
      hashtags: ["#tag"],
      publishingTitle: "string",
      cta: "string",
      fullScript: "same as masterScript",
      scenes: [
        {
          sceneNumber: 1,
          partName: "Hook",
          startSec: 0,
          endSec: 8,
          productionMode: "AI_VIDEO",
          destination: "FLOW",
          visualPrompt: "string",
          finalPrompt: "Complete standalone 8s prompt with locked character, clothing, lighting, voice, and dialogue",
          entryFrame: "Opening visual state",
          exitFrame: "Closing visual state connecting to Part 2",
          motionDesignInstructions: "string",
          cameraMovement: "string",
          transition: "Clean cut",
          spokenDialogue: "14-18 words max",
          dialogueTiming: "0.5s-7.2s",
          subtitleText: "Line 1\nLine 2",
          subtitlePhrases: ["Line 1", "Line 2"],
          soundEffects: "string",
        },
      ],
    };
  }

  const roleHeader =
    contentType === "IMAGE"
      ? "Act as a Master Social Media Image Creative Director (combining Marketing Strategist, Commercial Art Director, Graphic Designer, Typography Specialist, and Copywriter)."
      : "Act as a Master AI Video & Social Media Creative Director (combining Marketing Strategist, Scriptwriter, Cinematographer, Character & Voice Continuity Director, Art Director, and Audio Director).";

  return [
    roleHeader,
    "",
    "CREATIVE BRIEF:",
    `- Business: ${pkg.businessProfile.name} (${pkg.businessProfile.industry})`,
    `- Content Type: ${contentType}${contentType !== "VIDEO" ? ` (Image Aspect Ratio: ${aspectRatio}, Images: ${imageCount})` : ""}`,
    `- Small Idea: ${smallIdea}`,
    `- Language: ${lang}`,
    ...(contentType !== "IMAGE"
      ? [
          `- Voice Preference: ${voice}`,
          `- Target Video Output: Four connected 8-second AI video scenes (32s total${targetDur === 30 ? "; reserve the final 2 seconds of Part 4 [30s-32s] as a clean removable visual hold so an exact 30-second version can be trimmed cleanly" : ""}).`,
        ]
      : []),
    `- Creative Style: ${style}`,
    `- Marketing Objective: ${objective}`,
    "",
    "STRICT RULES:",
    "1. Do NOT repeat hooks/headlines/compositions in `previouslyGeneratedHooksAndTitles`. Strictly obey `approvedServices`, `approvedOffers`, and `forbiddenClaims`.",
    ...(contentType !== "IMAGE"
      ? [
          "2. For `videoReel`: first write ONE complete `masterScript`, then divide into FOUR connected 8-second scenes (Hook, Development, Solution, Ending). Repeat locked `sharedCharacterProfile`, `sharedVoiceProfile`, and `sharedVisualStyle` inside every scene's `finalPrompt`. Specify `entryFrame`, `exitFrame`, `dialogueTiming`, and max 2 subtitle lines.",
        ]
      : []),
    ...(contentType !== "VIDEO"
      ? [
          "3. For image posts: specify `headline`, `supportingText`, `exactImageText`, `artDirection`, `composition`, `typography`, `colors`, `lighting`, `altText`, `publishingTitle`, `cta`, and a complete Gemini `prompt`.",
        ]
      : []),
    "4. Output ONLY valid JSON matching `schemaVersion: \"1.0\"` (no markdown fences, no commentary outside JSON).",
    "",
    "REQUIRED JSON SCHEMA (`schemaVersion: \"1.0\"`):",
    JSON.stringify(schemaObj, null, 2),
    "",
    "RESEARCH PACKAGE:",
    JSON.stringify(pkg, null, 2),
  ].join("\n");
}

export function validateProductionPackage(
  rawInput: string | unknown,
  opts?: {
    contentType?: "IMAGE" | "VIDEO" | "BOTH";
    fourPartMode?: boolean;
    businessProfileId?: string;
    requireExact30Hold?: boolean;
  }
): {
  valid: boolean;
  errors: string[];
  data: ChatGPTProductionPackageV1 | null;
} {
  const errors: string[] = [];
  let parsed: any = rawInput;

  if (typeof rawInput === "string") {
    const cleaned = rawInput
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();
    try {
      parsed = JSON.parse(cleaned);
    } catch (e: any) {
      return { valid: false, errors: [`Invalid JSON: ${e?.message || "parse error"}`], data: null };
    }
  }

  if (!parsed || typeof parsed !== "object") {
    return { valid: false, errors: ["Package must be a JSON object."], data: null };
  }

  if (parsed.schemaVersion !== "1.0") errors.push('schemaVersion must be "1.0".');
  for (const k of ["campaignConcept", "targetAudience", "mainMessage", "creativeHook"]) {
    if (typeof parsed[k] !== "string" || !parsed[k].trim()) errors.push(`Missing string field "${k}".`);
  }
  if (!Array.isArray(parsed.researchPrinciplesUsed) || parsed.researchPrinciplesUsed.length === 0) {
    errors.push("researchPrinciplesUsed must be a non-empty string array.");
  }

  const reel = parsed.videoReel;
  const hasAnyImage = Boolean(parsed.promotionalImage || parsed.educationalImage);
  const inferredType: "IMAGE" | "VIDEO" | "BOTH" =
    opts?.contentType ||
    (hasAnyImage && reel ? "BOTH" : hasAnyImage && !reel ? "IMAGE" : "VIDEO");

  const needImage = inferredType === "IMAGE" || inferredType === "BOTH";
  const needVideo = inferredType === "VIDEO" || inferredType === "BOTH";

  const isFourPart = Boolean(
    needVideo &&
      (opts?.fourPartMode ||
        reel?.masterScript ||
        reel?.fourFinalPrompts ||
        (Array.isArray(reel?.scenes) && reel.scenes.length === 4 && reel.scenes[0]?.endSec === 8))
  );

  for (const imgKey of ["promotionalImage", "educationalImage"] as const) {
    const img = parsed[imgKey];
    if (img) {
      if (!img.prompt || typeof img.prompt !== "string") errors.push(`${imgKey}.prompt is required.`);
      if (!img.caption || typeof img.caption !== "string") errors.push(`${imgKey}.caption is required.`);
      if (!img.publishingTitle || typeof img.publishingTitle !== "string") errors.push(`${imgKey}.publishingTitle is required.`);
      if (img.aspectRatio && !["4:5", "1:1", "9:16"].includes(img.aspectRatio)) {
        errors.push(`${imgKey}.aspectRatio must be 4:5, 1:1, or 9:16.`);
      }
    }
  }
  if (needImage && !parsed.promotionalImage && !parsed.educationalImage) {
    errors.push('Image package requires "promotionalImage" or "educationalImage".');
  }

  if (needVideo && (!reel || typeof reel !== "object")) {
    errors.push('Missing "videoReel" object.');
  } else if (reel && typeof reel === "object") {
    if (!["en", "hi-en", "hi", "mr"].includes(reel.language)) errors.push("videoReel.language must be en, hi-en, hi, or mr.");
    if (!Array.isArray(reel.scenes) || reel.scenes.length < 2) {
      errors.push("videoReel.scenes must contain scenes.");
    } else {
      const hasMotionOrAiVideo = reel.scenes.some(
        (s: any) => s?.productionMode === "AI_VIDEO" || s?.productionMode === "LOCAL_MOTION"
      );
      if (!hasMotionOrAiVideo) {
        errors.push("videoReel.scenes cannot be static-image-only; include AI_VIDEO and/or LOCAL_MOTION scenes.");
      }

      if (isFourPart) {
        if (reel.scenes.length !== 4) {
          errors.push(`Four-part Reel requires exactly 4 scenes (found ${reel.scenes.length}).`);
        } else {
          const seenDialogues = new Set<string>();
          reel.scenes.forEach((s: any, idx: number) => {
            const expectedNum = idx + 1;
            if (Number(s.sceneNumber) !== expectedNum) {
              errors.push(`Scene order error: position ${expectedNum} has sceneNumber ${s.sceneNumber}.`);
            }
            const dur = Number(s.endSec) - Number(s.startSec);
            if (dur !== 8) {
              errors.push(`Part ${expectedNum} duration must be 8 seconds (found ${dur}s: ${s.startSec}s-${s.endSec}s).`);
            }
            const dlg = String(s.spokenDialogue || "").trim();
            if (!dlg) {
              errors.push(`Part ${expectedNum} is missing spokenDialogue.`);
            } else {
              const wordCount = dlg.split(/\s+/).filter(Boolean).length;
              if (wordCount > 26) {
                errors.push(`Part ${expectedNum} dialogue has ${wordCount} words, which exceeds plausible 8-second speech timing (max ~24 words).`);
              }
              const norm = dlg.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();
              if (seenDialogues.has(norm)) {
                errors.push(`Part ${expectedNum} repeats spokenDialogue from an earlier scene.`);
              }
              seenDialogues.add(norm);
            }
            if (!String(s.entryFrame || "").trim() || !String(s.exitFrame || "").trim()) {
              errors.push(`Part ${expectedNum} must specify entryFrame and exitFrame for visual continuity.`);
            }
            if (!String(s.finalPrompt || s.visualPrompt || "").trim()) {
              errors.push(`Part ${expectedNum} is missing finalPrompt / visualPrompt.`);
            }
          });
        }

        if (!String(reel.sharedCharacterProfile || "").trim()) {
          errors.push("videoReel.sharedCharacterProfile is required for 4-part continuity.");
        }
        if (!String(reel.sharedVoiceProfile || "").trim()) {
          errors.push("videoReel.sharedVoiceProfile is required for 4-part voice continuity.");
        }
        if (opts?.requireExact30Hold && !reel.removableFinalTwoSecondHold) {
          errors.push("Exact 30s mode requires videoReel.removableFinalTwoSecondHold = true.");
        }
      }

      for (const s of reel.scenes) {
        if (!["AI_VIDEO", "AI_IMAGE", "LOCAL_MOTION", "WEBSITE_RECORDING", "BUSINESS_ASSET"].includes(s?.productionMode)) {
          errors.push(`Unsupported productionMode in scene ${s?.sceneNumber ?? "?"}`);
        }
        if (!["GEMINI", "FLOW", "LOCAL_BANG_MOTION"].includes(s?.destination)) {
          errors.push(`Unsupported destination in scene ${s?.sceneNumber ?? "?"}`);
        }
      }
    }

    if (opts?.businessProfileId) {
      try {
        const bp = getDb().prepare("SELECT forbidden_claims_json FROM brand_profiles WHERE id = ?").get(opts.businessProfileId) as any;
        const forbidden = safeJson<string[]>(bp?.forbidden_claims_json, []);
        const combinedText = `${reel.masterScript || ""} ${reel.fullScript || ""} ${(reel.scenes || []).map((s: any) => s.spokenDialogue || "").join(" ")}`.toLowerCase();
        for (const claim of forbidden) {
          if (claim && combinedText.includes(claim.toLowerCase())) {
            errors.push(`Script includes forbidden business claim: "${claim}".`);
          }
        }
      } catch {
        /* ignore optional DB check */
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: errors.length === 0 ? (parsed as ChatGPTProductionPackageV1) : null,
  };
}

export function createResearchPromptPackage(
  businessProfileId: string,
  options?: CreativeInputOptions
): {
  packageId: string;
  researchPackage: CompactResearchPackage;
  masterPrompt: string;
} {
  const researchPackage = buildCompactResearchPackage(businessProfileId);
  const masterPrompt = buildChatGPTMasterPrompt(researchPackage, options);
  const packageId = randomUUID();
  const now = new Date().toISOString();

  getDb()
    .prepare(
      `INSERT INTO creative_production_packages (
        id, business_profile_id, schema_version, status, research_package_json,
        master_prompt_text, created_at, updated_at
      ) VALUES (?, ?, '1.0', 'PROMPT_READY', ?, ?, ?, ?)`
    )
    .run(packageId, businessProfileId, JSON.stringify(researchPackage), masterPrompt, now, now);

  return { packageId, researchPackage, masterPrompt };
}

export function importChatGPTProductionPackage(params: {
  businessProfileId: string;
  packageId?: string;
  rawInput: string | unknown;
}): {
  ok: boolean;
  errors: string[];
  packageId?: string;
  imported?: ChatGPTProductionPackageV1;
  createdJobIds?: string[];
  createdDailyItemIds?: string[];
} {
  const validation = validateProductionPackage(params.rawInput, {
    businessProfileId: params.businessProfileId,
  });
  if (!validation.valid || !validation.data) {
    return { ok: false, errors: validation.errors };
  }

  const pkg = validation.data;
  const db = getDb();
  const now = new Date().toISOString();
  const targetDate = now.slice(0, 10);
  const packageId = params.packageId || randomUUID();

  const createdJobIds: string[] = [];
  const createdDailyItemIds: string[] = [];

  const createDraftAndJob = (opts: {
    format: "IMAGE_POST" | "REEL";
    jobType: "IMAGE" | "VIDEO";
    destination: "GEMINI" | "FLOW";
    aspectRatio: string;
    durationSeconds: number | null;
    title: string;
    headline: string;
    caption: string;
    hashtags: string[];
    cta: string;
    promptText: string;
    storyboardJson: Record<string, unknown>;
    briefJson: Record<string, unknown>;
  }) => {
    const postId = randomUUID();
    const dciId = randomUUID();
    const jobId = randomUUID();

    db.prepare(
      "INSERT INTO posts (id, title, master_content, status, tags, created_at, updated_at) VALUES (?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?)"
    ).run(postId, opts.title, opts.caption, JSON.stringify(["chatgpt-planned", opts.format.toLowerCase()]), now, now);

    db.prepare(
      `INSERT INTO daily_content_items (
        id, business_profile_id, post_id, target_date, format, category, topic,
        headline, caption, hashtags_json, search_keywords_json, cta, media_ids_json,
        metadata_json, generation_status, publishing_method, publishing_status,
        fingerprint, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 'GENERATING', 'CHROMIUM', 'PENDING_APPROVAL', ?, ?, ?)`
    ).run(
      dciId,
      params.businessProfileId,
      postId,
      targetDate,
      opts.format,
      pkg.videoReel?.creativeCategory || "Campaign",
      pkg.campaignConcept,
      opts.headline,
      opts.caption,
      JSON.stringify(opts.hashtags || []),
      JSON.stringify(pkg.researchPrinciplesUsed || []),
      opts.cta || "",
      JSON.stringify({ packageId, source: "CHATGPT_PRODUCTION_PACKAGE" }),
      `pkg-${packageId}-${opts.format}-${randomUUID().slice(0, 8)}`,
      now,
      now
    );

    db.prepare(
      `INSERT INTO gemini_generation_jobs (
        id, business_profile_id, daily_content_item_id, post_id, job_type, creative_mode,
        status, prompt_text, video_storyboard_json, aspect_ratio, duration_seconds,
        creative_brief_json, destination, audio_mode, visual_style, story_structure,
        error_category, provenance_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'CHATGPT_PLANNED', 'PROMPT_READY', ?, ?, ?, ?, ?, ?, 'CINEMATIC_NARRATION', ?, ?, 'NONE', ?, ?, ?)`
    ).run(
      jobId,
      params.businessProfileId,
      dciId,
      postId,
      opts.jobType,
      opts.promptText,
      JSON.stringify(opts.storyboardJson),
      opts.aspectRatio,
      opts.durationSeconds,
      JSON.stringify(opts.briefJson),
      opts.destination,
      pkg.campaignConcept,
      pkg.creativeHook,
      JSON.stringify({ packageId, schemaVersion: pkg.schemaVersion }),
      now,
      now
    );

    createdJobIds.push(jobId);
    createdDailyItemIds.push(dciId);
  };

  if (pkg.promotionalImage) {
    createDraftAndJob({
      format: "IMAGE_POST",
      jobType: "IMAGE",
      destination: "GEMINI",
      aspectRatio: pkg.promotionalImage.aspectRatio || "4:5",
      durationSeconds: null,
      title: pkg.promotionalImage.publishingTitle,
      headline: pkg.promotionalImage.headline || pkg.promotionalImage.concept,
      caption: pkg.promotionalImage.caption,
      hashtags: pkg.promotionalImage.hashtags || [],
      cta: pkg.promotionalImage.cta,
      promptText: pkg.promotionalImage.prompt,
      storyboardJson: {},
      briefJson: {
        packageId,
        kind: "promotional",
        concept: pkg.promotionalImage.concept,
        headline: pkg.promotionalImage.headline || "",
        supportingText: pkg.promotionalImage.supportingText || "",
        exactImageText: pkg.promotionalImage.exactImageText || "",
        artDirection: pkg.promotionalImage.artDirection || "",
        composition: pkg.promotionalImage.composition || "",
        typography: pkg.promotionalImage.typography || "",
        colors: pkg.promotionalImage.colors || "",
        lighting: pkg.promotionalImage.lighting || "",
        altText: pkg.promotionalImage.altText || "",
      },
    });
  }

  if (pkg.educationalImage) {
    createDraftAndJob({
      format: "IMAGE_POST",
      jobType: "IMAGE",
      destination: "GEMINI",
      aspectRatio: pkg.educationalImage.aspectRatio || "4:5",
      durationSeconds: null,
      title: pkg.educationalImage.publishingTitle,
      headline: pkg.educationalImage.headline || pkg.educationalImage.concept,
      caption: pkg.educationalImage.caption,
      hashtags: pkg.educationalImage.hashtags || [],
      cta: pkg.educationalImage.cta,
      promptText: pkg.educationalImage.prompt,
      storyboardJson: {},
      briefJson: {
        packageId,
        kind: "educational",
        concept: pkg.educationalImage.concept,
        headline: pkg.educationalImage.headline || "",
        supportingText: pkg.educationalImage.supportingText || "",
        exactImageText: pkg.educationalImage.exactImageText || "",
        artDirection: pkg.educationalImage.artDirection || "",
        composition: pkg.educationalImage.composition || "",
        typography: pkg.educationalImage.typography || "",
        colors: pkg.educationalImage.colors || "",
        lighting: pkg.educationalImage.lighting || "",
        altText: pkg.educationalImage.altText || "",
      },
    });
  }

  // Create one REEL draft + 4 per-scene VIDEO jobs if videoReel is present
  if (pkg.videoReel) {
    const reel = pkg.videoReel;
    const reelPostId = randomUUID();
    const reelDciId = randomUUID();
    db.prepare(
      "INSERT INTO posts (id, title, master_content, status, tags, created_at, updated_at) VALUES (?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?)"
    ).run(reelPostId, reel.publishingTitle, reel.caption, JSON.stringify(["chatgpt-planned", "reel", "four-part"]), now, now);

    db.prepare(
      `INSERT INTO daily_content_items (
        id, business_profile_id, post_id, target_date, format, category, topic,
        headline, caption, hashtags_json, search_keywords_json, cta, media_ids_json,
        metadata_json, generation_status, publishing_method, publishing_status,
        fingerprint, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'REEL', ?, ?, ?, ?, ?, ?, ?, '[]', ?, 'GENERATING', 'CHROMIUM', 'PENDING_APPROVAL', ?, ?, ?)`
    ).run(
      reelDciId,
      params.businessProfileId,
      reelPostId,
      targetDate,
      reel.creativeCategory || "Campaign",
      pkg.campaignConcept,
      pkg.creativeHook,
      reel.caption,
      JSON.stringify(reel.hashtags || []),
      JSON.stringify(pkg.researchPrinciplesUsed || []),
      reel.cta || "",
      JSON.stringify({
        packageId,
        source: "CHATGPT_PRODUCTION_PACKAGE",
        masterScript: reel.masterScript || reel.fullScript,
      }),
      `pkg-${packageId}-reel-${randomUUID().slice(0, 8)}`,
      now,
      now
    );
    createdDailyItemIds.push(reelDciId);

    const partLabels = ["Hook", "Development", "Solution", "Ending"] as const;
    reel.scenes.forEach((scene, idx) => {
      const sceneJobId = randomUUID();
      const partName = scene.partName || partLabels[idx] || `Part ${idx + 1}`;
      const promptText =
        scene.finalPrompt ||
        reel.fourFinalPrompts?.[idx] ||
        `${scene.visualPrompt} | Camera: ${scene.cameraMovement} | Dialogue: "${scene.spokenDialogue}"`;

      db.prepare(
        `INSERT INTO gemini_generation_jobs (
          id, business_profile_id, daily_content_item_id, post_id, job_type, creative_mode,
          status, prompt_text, video_storyboard_json, aspect_ratio, duration_seconds,
          creative_brief_json, destination, audio_mode, visual_style, story_structure,
          error_category, provenance_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'VIDEO', 'CHATGPT_PLANNED', 'PROMPT_READY', ?, ?, '9:16', ?, ?, ?, 'CINEMATIC_NARRATION', ?, ?, 'NONE', ?, ?, ?)`
      ).run(
        sceneJobId,
        params.businessProfileId,
        reelDciId,
        reelPostId,
        promptText,
        JSON.stringify({ scene, fullScript: reel.fullScript }),
        Math.max(4, (scene.endSec || 8) - (scene.startSec || 0)),
        JSON.stringify({
          packageId,
          sceneNumber: scene.sceneNumber || idx + 1,
          partName,
          spokenDialogue: scene.spokenDialogue,
          entryFrame: scene.entryFrame || "",
          exitFrame: scene.exitFrame || "",
          language: reel.language,
          voiceGender: reel.voiceGender,
        }),
        scene.destination === "GEMINI" ? "GEMINI" : "FLOW",
        pkg.campaignConcept,
        partName,
        JSON.stringify({ packageId, schemaVersion: pkg.schemaVersion, sceneNumber: scene.sceneNumber || idx + 1, partName }),
        now,
        now
      );
      createdJobIds.push(sceneJobId);
    });
  }

  const existingPkg = db.prepare("SELECT id FROM creative_production_packages WHERE id = ?").get(packageId);
  if (existingPkg) {
    db.prepare(
      `UPDATE creative_production_packages
       SET status = 'IMPORTED', imported_package_json = ?, campaign_concept = ?,
           gemini_job_ids_json = ?, daily_content_item_ids_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      JSON.stringify(pkg),
      pkg.campaignConcept,
      JSON.stringify(createdJobIds),
      JSON.stringify(createdDailyItemIds),
      now,
      packageId
    );
  } else {
    db.prepare(
      `INSERT INTO creative_production_packages (
        id, business_profile_id, schema_version, status, research_package_json,
        master_prompt_text, imported_package_json, campaign_concept,
        gemini_job_ids_json, daily_content_item_ids_json, created_at, updated_at
      ) VALUES (?, ?, '1.0', 'IMPORTED', '{}', '', ?, ?, ?, ?, ?, ?)`
    ).run(
      packageId,
      params.businessProfileId,
      JSON.stringify(pkg),
      pkg.campaignConcept,
      JSON.stringify(createdJobIds),
      JSON.stringify(createdDailyItemIds),
      now,
      now
    );
  }

  return {
    ok: true,
    errors: [],
    packageId,
    imported: pkg,
    createdJobIds,
    createdDailyItemIds,
  };
}
