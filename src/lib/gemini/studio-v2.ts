import { createHash, randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { BrandProfileRecord, VideoLanguage } from "@/lib/video/types";
import { geminiBrowserManager } from "@/lib/gemini/browser-manager";
import {
  CreativeResearchService,
  SelectedReferenceAsset,
} from "@/lib/gemini/creative-research";
import { CompetitorIntelligenceService } from "@/lib/studio/competitor-intelligence";
import { PRESENTER_IDENTITIES, PlusCreativeDirector } from "@/lib/gemini/plus-director";

export type CreativeStyleV2 =
  | "impossible_advertising"
  | "surreal_cinematic"
  | "commercial_photography"
  | "humanized_presenter"
  | "natural_ugc"
  | "3d_product_animation"
  | "miniature_world"
  | "claymation"
  | "stop_motion"
  | "editorial_animation"
  | "paper_cut"
  | "mixed_media"
  | "kinetic_typography"
  | "website_ui_demo"
  | "cinematic_story"
  | "emotional_storytelling"
  | "problem_solution"
  | "product_transformation"
  | "visual_metaphor"
  | "asmr_motion"
  | "luxury_ad"
  | "animated_infographic"
  | "first_person_demo"
  | "humorous_situation";

export type ContentObjectiveV2 =
  | "service_promotion"
  | "educational_tips"
  | "business_awareness"
  | "product_demo"
  | "customer_questions"
  | "relatable_humor"
  | "industry_info"
  | "creative_entertainment"
  | "common_mistakes"
  | "case_studies"
  | "website_showcase"
  | "seasonal"
  | "approved_offers"
  | "audience_engagement";

export type StoryStructureV2 =
  | "A_HOOK_PROBLEM_SOLUTION_PAYOFF"
  | "B_UNEXPECTED_TRANSFORMATION_REVEAL"
  | "C_QUESTION_DEMO_EXPLANATION"
  | "D_CHARACTER_CHALLENGE_RESOLUTION"
  | "E_CINEMATIC_METAPHOR_ESCALATION_REVEAL"
  | "F_EDUCATIONAL_SEQUENCE_ANIMATION";

export type AudioModeV2 =
  | "TALKING_PRESENTER"
  | "CINEMATIC_NARRATION"
  | "MOTION_GRAPHICS"
  | "SILENT_SFX";

const SPEAKING_RATE_WPS: Record<VideoLanguage, number> = {
  en: 2.4,
  "hi-en": 2.3,
  hi: 2.1,
  mr: 2.0,
};

export interface CampaignConceptV2 {
  id: string;
  title: string;
  businessObjective: ContentObjectiveV2;
  targetAudience: string;
  audienceProblem: string;
  marketingMessage: string;
  visualConcept: string;
  openingHook: string;
  storyStructure: StoryStructureV2;
  creativeStyle: CreativeStyleV2;
  audioMode: AudioModeV2;
  environment: string;
  presenterGender?: "female" | "male";
  requiredAssets: string[];
  audioDirection: string;
  cta: string | null;
  researchProvenance: string[];
  feasibility: string;
  expectedResourceUsage: string;
  readinessHeuristicScore: number;
  planningMethod: "local-structured-planner" | "gemini-plus-reasoning";
  fingerprint: string;
}

export interface ArtDirectedImageSpecV2 {
  mainCreativeIdea: string;
  subject: string;
  environment: string;
  composition: string;
  focalPoint: string;
  lighting: string;
  cameraPerspective: string;
  materialQualities: string;
  colorRelationships: string;
  visualStyle: string;
  brandingPlacement: string;
  negativeSpace: string;
  approvedHeadline: string;
  supportingMessage: string;
  aspectRatio: "4:5" | "1:1" | "9:16" | "16:9";
  outputPurpose: string;
  compiledPrompt: string;
}

export interface DirectorSceneV2 {
  sceneNumber: number;
  startSec: number;
  endSec: number;
  durationSeconds: number;
  sceneObjective: string;
  subject: string;
  action: string;
  cameraFraming: string;
  cameraMotion: string;
  subjectMotion: string;
  environmentMotion: string;
  lighting: string;
  visualContinuity: string;
  dialogue: string | null;
  narration: string | null;
  soundEffects: string;
  transition: string;
  requiredAssets: string[];
  endingComposition: string;
  compiledPrompt: string;
}

export interface ValidationResultV2 {
  passed: boolean;
  hardBlockers: string[];
  checks: Array<{ name: string; passed: boolean; detail: string }>;
}

function computeConceptFingerprint(concept: {
  creativeStyle: string;
  storyStructure: string;
  visualConcept: string;
  openingHook: string;
}): string {
  const norm = [
    concept.creativeStyle,
    concept.storyStructure,
    concept.visualConcept.toLowerCase().replace(/[^a-z0-9\s]/g, "").slice(0, 60),
    concept.openingHook.toLowerCase().replace(/[^a-z0-9\s]/g, "").slice(0, 60),
  ].join("|");
  return createHash("sha256").update(norm).digest("hex").slice(0, 20);
}

export class AdvertisingStudioV2 {
  static getRecentHistory(businessProfileId: string) {
    const db = getDb();
    const cutoff30d = new Date(Date.now() - 30 * 86400_000).toISOString();
    const jobs = db
      .prepare(
        "SELECT visual_style, story_structure, creative_concept_json, created_at FROM gemini_generation_jobs WHERE business_profile_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 20"
      )
      .all(businessProfileId, cutoff30d) as any[];

    const recentStyles = jobs.map((j) => j.visual_style).filter(Boolean) as string[];
    const recentFingerprints = new Set<string>();
    for (const j of jobs) {
      try {
        const c = JSON.parse(j.creative_concept_json || "{}");
        if (c.fingerprint) recentFingerprints.add(c.fingerprint);
      } catch {
        /* ignore */
      }
    }
    return { recentStyles, recentFingerprints };
  }

  static generateCampaignConcepts(params: {
    businessProfileId: string;
    topicOverride?: string;
    preferredStyle?: CreativeStyleV2;
  }): {
    campaignId: string;
    concepts: CampaignConceptV2[];
    selectedConcept: CampaignConceptV2;
  } {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const sources = CreativeResearchService.seedAdvertisingSources();
    const compPatterns = CompetitorIntelligenceService.listCreativePatterns(brand.id);
    const { recentStyles, recentFingerprints } = this.getRecentHistory(brand.id);
    const lastStyle = recentStyles[0] || null;
    const presenterGender = PlusCreativeDirector.getNextPresenterGender();
    const approvedOffer = brand.approvedOffers[0] || null;
    const focusTopic =
      params.topicOverride?.trim() ||
      brand.contentPillars[0] ||
      `${brand.industry} for ${brand.targetAudience}`;

    const rawCandidates: Array<Omit<CampaignConceptV2, "id" | "fingerprint" | "readinessHeuristicScore">> = [
      {
        title: "The Invisible Shopfront — Cinematic Visual Metaphor",
        businessObjective: "business_awareness",
        targetAudience: brand.targetAudience,
        audienceProblem: "Strong offline reputation that remains invisible when local customers search on their phones",
        marketingMessage: `${brand.name} bridges offline craft with clear digital discoverability`,
        visualConcept:
          "A quiet, warmly lit traditional local storefront at dawn where passing pedestrians walk past in soft focus until luminous architectural light trails unfold from the doorway into a handheld phone screen",
        openingHook: "Overhead crane shot of a bustling Indian street where one shop glows softly behind frosted glass",
        storyStructure: "E_CINEMATIC_METAPHOR_ESCALATION_REVEAL",
        creativeStyle: "visual_metaphor",
        audioMode: "CINEMATIC_NARRATION",
        environment: "Dawn Indian neighborhood market street transitioning to warm studio macro",
        requiredAssets: ["Brand mark / official URL for final reveal"],
        audioDirection: "Gentle ambient street dawn SFX (footsteps, distant bell) -> warm cello/synth swell + calm single narrator",
        cta: approvedOffer ? `${brand.name} — ${approvedOffer}` : `Explore ${brand.website || brand.name}`,
        researchProvenance: [
          "Google Small Brief (single clear product truth + visual metaphor)",
          "Telekom AI Campaign (human connection & consistent lighting)",
          ...compPatterns.slice(0, 1).map((p) => p.title),
        ],
        feasibility: "High — no talking-head lip-sync required; clean 3-clip cinematic narration",
        expectedResourceUsage: "3-4 clips (30s total) + local narration & brand end-card",
        planningMethod: "local-structured-planner",
      },
      {
        title: "Tactile Miniature City — 3D / Stop-Motion Workbench",
        businessObjective: "service_promotion",
        targetAudience: brand.targetAudience,
        audienceProblem: "Fragmented social pages, broken maps, and slow sites scatter customer attention",
        marketingMessage: `Unify website, local search, and direct inquiries with ${brand.name}`,
        visualConcept:
          "Miniature handcrafted clay-and-paper local shops (bakery, clinic, studio) sitting on a warm wooden architect desk; glowing amber fiber threads smoothly assemble and connect them to a clean glass smartphone frame",
        openingHook: "Macro lens reveal of a tiny clay storefront sign snapping cleanly into place on a sunlit workbench",
        storyStructure: "B_UNEXPECTED_TRANSFORMATION_REVEAL",
        creativeStyle: "miniature_world",
        audioMode: "SILENT_SFX",
        environment: "Sunlit tactile miniature maker workbench with shallow macro depth of field",
        requiredAssets: ["Brand palette (#0f172a, #38bdf8, #f59e0b)", "Verified brand logo for end reveal"],
        audioDirection: "Crisp ASMR tactile Foley (clay click, paper slide, soft chime) + minimal kinetic text captions",
        cta: approvedOffer || brand.ctaPreferences,
        researchProvenance: [
          "Google Creative Lighthouse (miniature-world scroll-stopping ad)",
          "Google Veo Prompting Guide (Subject + Action + Camera + Audio)",
          "Meta Reels Creative Guidance (9:16 hook + safe margins)",
        ],
        feasibility: "High — pure visual motion + SFX + crisp local kinetic typography",
        expectedResourceUsage: "3-4 clips (30s total) + local kinetic captions",
        planningMethod: "local-structured-planner",
      },
      {
        title: "Real Customer Question — Shopfront Walk-and-Talk",
        businessObjective: "educational_tips",
        targetAudience: brand.targetAudience,
        audienceProblem: "Local business owners wonder whether an Instagram page alone is enough without a website",
        marketingMessage: "Social discovery builds awareness; an owned website captures high-intent searchers",
        visualConcept:
          "Natural handheld walk-and-talk outside a real sunlit neighborhood cafe/storefront answering one genuine owner question with zero sales pitch",
        openingHook: `"Ek client ne kal pucha: Instagram page chal raha hai, toh website ki kya zaroorat?"`,
        storyStructure: "C_QUESTION_DEMO_EXPLANATION",
        creativeStyle: "humanized_presenter",
        audioMode: "TALKING_PRESENTER",
        environment: "Sunlit outdoor Indian neighborhood storefront (not an office desk)",
        presenterGender,
        requiredAssets: ["Fictional presenter continuity spec", "Verified brand website URL"],
        audioDirection: "Natural outdoor ambient tone + clear conversational voice (no hard sales pitch)",
        cta: null, // Educational post: no forced sales pitch
        researchProvenance: [
          "Google Gemini Omni Prompting (explicit dialogue + ambient separation)",
          "Competitor OCR Insight (Conversion Thesis: website vs social page)",
        ],
        feasibility: "Medium-High — requires synchronized native speech or Whisper-checked narration fallback",
        expectedResourceUsage: "3-4 clips (30s total) + Whisper dialogue verification",
        planningMethod: "local-structured-planner",
      },
    ];

    const scored: CampaignConceptV2[] = rawCandidates.map((c) => {
      const fp = computeConceptFingerprint(c);
      let score = 82;
      if (!recentFingerprints.has(fp)) score += 8;
      if (lastStyle && c.creativeStyle !== lastStyle) score += 6;
      if (params.preferredStyle && c.creativeStyle === params.preferredStyle) score += 10;
      if (c.audioMode === "CINEMATIC_NARRATION" || c.audioMode === "SILENT_SFX") score += 3;
      return {
        ...c,
        id: randomUUID(),
        fingerprint: fp,
        readinessHeuristicScore: Math.min(99, score),
      };
    });

    scored.sort((a, b) => b.readinessHeuristicScore - a.readinessHeuristicScore);
    const selectedConcept = scored[0];
    const campaignId = randomUUID();

    getDb()
      .prepare(`
        INSERT INTO creative_campaigns (
          id, business_profile_id, campaign_name, concepts_json, selected_concept_id,
          diversity_fingerprints_json, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'PLANNED', ?)
      `)
      .run(
        campaignId,
        brand.id,
        `${brand.name} — ${focusTopic.slice(0, 48)}`,
        JSON.stringify(scored),
        selectedConcept.id,
        JSON.stringify(scored.map((s) => s.fingerprint)),
        new Date().toISOString()
      );

    void sources;
    return { campaignId, concepts: scored, selectedConcept };
  }

  static prepareArtDirectedImageSpec(params: {
    businessProfileId: string;
    concept: CampaignConceptV2;
    aspectRatio?: "4:5" | "1:1" | "9:16" | "16:9";
  }): ArtDirectedImageSpecV2 {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const aspectRatio = params.aspectRatio || "4:5";
    const isMiniature = params.concept.creativeStyle === "miniature_world";
    const spec: ArtDirectedImageSpecV2 = {
      mainCreativeIdea: params.concept.title,
      subject: isMiniature
        ? "Handcrafted miniature clay-and-paper local shops connected by subtle glowing amber light threads into a sleek glass smartphone"
        : "Warm architectural storefront doorway casting a clean pathway of light toward a modern smartphone held in natural daylight",
      environment: params.concept.environment,
      composition: "Rule-of-thirds hero subject in center-right with clean breathing room at top and bottom",
      focalPoint: "Illuminated connection between physical storefront and mobile screen",
      lighting: "Golden-hour directional key light with crisp soft shadows and subtle cyan UI rim reflection",
      cameraPerspective: isMiniature ? "45-degree macro tilt-shift lens (f/2.8)" : "35mm eye-level editorial lens",
      materialQualities: isMiniature
        ? "Matte sculpted clay, textured warm oak wood, brushed anodized aluminum"
        : "Brushed glass, warm terracotta brick, soft morning mist",
      colorRelationships: `Grounded in ${brand.primaryColor} shadows, ${brand.secondaryColor} cool highlights, and ${brand.accentColor} warm accents`,
      visualStyle: isMiniature ? "Tactile 3D miniature commercial photography" : "Cinematic editorial brand photography",
      brandingPlacement: `Top-left clean negative space reserved for ${brand.name} wordmark; bottom band reserved for CTA`,
      negativeSpace: "Upper 18% and lower 18% kept uncluttered for exact local typography overlay",
      approvedHeadline: params.concept.title.split("—")[0].trim(),
      supportingMessage: params.concept.marketingMessage,
      aspectRatio,
      outputPurpose: `${params.concept.businessObjective} campaign hero visual`,
      compiledPrompt: "",
    };

    spec.compiledPrompt = [
      `[Nano Banana Commercial Art Direction — ${aspectRatio}]`,
      `Style: ${spec.visualStyle}. Subject: ${spec.subject}.`,
      `Environment & Materials: ${spec.environment}; ${spec.materialQualities}.`,
      `Camera & Lighting: ${spec.cameraPerspective}, ${spec.lighting}.`,
      `Composition & Palette: ${spec.composition}. ${spec.colorRelationships}. ${spec.negativeSpace}.`,
      `Strict Rules: No fake UI screenshots, no competitor logos, no garbled text, no watermarks.`,
    ].join(" ");

    return spec;
  }

  static prepare30sDirectorProduction(params: {
    businessProfileId: string;
    concept: CampaignConceptV2;
    campaignId?: string;
    destination?: "GEMINI" | "FLOW";
  }) {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const caps = geminiBrowserManager.getPlusCapabilities();
    const refs = CreativeResearchService.selectRelevantReferences({
      businessProfileId: brand.id,
      conceptStyle: params.concept.creativeStyle,
      maxAssets: 3,
    });

    // Model-aware timeline: only use 10s or 15s if confirmed; otherwise safe 8+8+8+6=30s
    const durations = caps.supportedDurationsSec.includes(15)
      ? [15, 15]
      : caps.supportedDurationsSec.includes(10)
      ? [10, 10, 10]
      : [8, 8, 8, 6];

    const lang = brand.preferredLanguage || "en";
    const wps = SPEAKING_RATE_WPS[lang] || 2.3;
    const isTalking = params.concept.audioMode === "TALKING_PRESENTER";
    const presenter = isTalking
      ? PRESENTER_IDENTITIES[params.concept.presenterGender || PlusCreativeDirector.getNextPresenterGender()]
      : null;

    const sceneBlueprints =
      durations.length === 2
        ? [
            {
              objective: "Setup & Escalation (0-15s)",
              action: `${params.concept.openingHook}; camera glides smoothly into the core visual metaphor.`,
              dialogueOrNarration:
                lang === "hi-en"
                  ? `"Har local business ki ek kahani hoti hai — par jab log phone pe dhoondhte hain, kya aapka business saaf dikhta hai?"`
                  : `"Every local business has real craft behind it — when customers search on their phone, does your presence reflect it?"`,
              cameraMotion: "Slow controlled 15% push-in",
              sfx: "Warm ambient room tone + subtle transition whoosh",
              ending: "Subject centered in upper two-thirds, warm light rim.",
            },
            {
              objective: "Transformation & Brand Reveal (15-30s)",
              action: `Visual transformation resolves cleanly into ${brand.name}'s unified digital presence with lower-third negative space.`,
              dialogueOrNarration:
                params.concept.cta || `${brand.name} — ${brand.industry} built for local clarity.`,
              cameraMotion: "Gentle pull-back to balanced 9:16 reveal frame",
              sfx: "Soft uplifting harmonic chord + clean tactile click",
              ending: "Clean steady 1.2s end-frame for verified brand logo and CTA.",
            },
          ]
        : durations.length === 3
        ? [
            {
              objective: "Opening Hook (0-10s)",
              action: params.concept.openingHook,
              dialogueOrNarration:
                lang === "hi-en"
                  ? `"Offline bharosa mazboot hai — par online pehli nazar mein kya dikhta hai?"`
                  : `"Your offline reputation is strong — what do local customers see online first?"`,
              cameraMotion: "Controlled macro push-in",
              sfx: "Ambient street/studio texture",
              ending: "Establish primary subject & light direction.",
            },
            {
              objective: "Escalation & Visual Proof (10-20s)",
              action: params.concept.visualConcept,
              dialogueOrNarration:
                lang === "hi-en"
                  ? `"${brand.name} aapki website aur local search ko ek saaf system mein jodta hai."`
                  : `"${brand.name} connects your website and local search into one clear experience."`,
              cameraMotion: "Smooth lateral parallax tracking",
              sfx: "Tactile connection chime",
              ending: "Hero object aligned for seamless match-cut.",
            },
            {
              objective: "Payoff & Brand Reveal (20-30s)",
              action: `Clean reveal of ${brand.name} identity with generous lower-third safe zone.`,
              dialogueOrNarration: params.concept.cta || `${brand.name} — ${brand.website || brand.industry}.`,
              cameraMotion: "Slow pull-back to steady final frame",
              sfx: "Warm resolving tone",
              ending: "Hold steady 1.2s for local brand overlay.",
            },
          ]
        : [
            {
              objective: "Hook (0-8s)",
              action: params.concept.openingHook,
              dialogueOrNarration:
                lang === "hi-en"
                  ? `"Offline bharosa hai, par phone screen pe pehli impression kaisi hai?"`
                  : `"Strong offline trust — how does your first impression look on mobile?"`,
              cameraMotion: "Slow controlled push-in",
              sfx: "Ambient dawn / tactile room tone",
              ending: "Subject framed in center-third.",
            },
            {
              objective: "Visual Escalation (8-16s)",
              action: params.concept.visualConcept,
              dialogueOrNarration:
                lang === "hi-en"
                  ? `"Bikhre hue links ki jagah ek saaf, fast digital storefront."`
                  : `"Replace scattered links with one clear, fast digital storefront."`,
              cameraMotion: "Smooth lateral tracking shot",
              sfx: "Subtle motion swoosh + warm pulse",
              ending: "Consistent lighting & color continuity.",
            },
            {
              objective: "Transformation (16-24s)",
              action: "Elements align cleanly into a cohesive mobile experience.",
              dialogueOrNarration: `${brand.name} — ${brand.productsServices[0] || brand.industry}.`,
              cameraMotion: "Controlled 15-degree orbit",
              sfx: "Crisp harmonic chime",
              ending: "Hero centered with clean top/bottom margins.",
            },
            {
              objective: "Brand Reveal (24-30s)",
              action: `Steady 9:16 reveal leaving safe space for ${brand.name} logo and CTA.`,
              dialogueOrNarration: params.concept.cta || `Visit ${brand.website || brand.name}.`,
              cameraMotion: "Gentle pull-back, static hold final 1s",
              sfx: "Resolving warm chord",
              ending: "Uncluttered lower-third for verified brand overlay.",
            },
          ];

    let elapsed = 0;
    const scenes: DirectorSceneV2[] = durations.map((dur, idx) => {
      const startSec = elapsed;
      elapsed += dur;
      const bp = sceneBlueprints[idx];
      const dialogue = params.concept.audioMode === "TALKING_PRESENTER" ? bp.dialogueOrNarration : null;
      const narration =
        params.concept.audioMode === "CINEMATIC_NARRATION" || params.concept.audioMode === "MOTION_GRAPHICS"
          ? bp.dialogueOrNarration
          : null;

      const compiledPrompt = [
        `[Scene ${idx + 1}/${durations.length} · ${dur}s · 9:16 Vertical · ${params.concept.creativeStyle}]`,
        presenter ? `Presenter: ${presenter.name} (${presenter.appearance}, ${presenter.clothing}).` : `Subject: ${params.concept.visualConcept}.`,
        `Environment: ${params.concept.environment}.`,
        `Action: ${bp.action}`,
        `Camera: ${bp.cameraMotion}. Transition: ${idx === 0 ? "Clean fade-in" : "Match-cut from previous ending composition"}.`,
        dialogue ? `Spoken Dialogue (${lang}, mouth visible): ${dialogue}` : `Audio/SFX: ${bp.sfx} (no on-screen speaker).`,
        `Ending: ${bp.ending} No garbled text or competitor logos.`,
      ].join(" ");

      return {
        sceneNumber: idx + 1,
        startSec,
        endSec: elapsed,
        durationSeconds: dur,
        sceneObjective: bp.objective,
        subject: presenter ? presenter.name : params.concept.title,
        action: bp.action,
        cameraFraming: "9:16 vertical full-screen with 15% top/bottom safe margins",
        cameraMotion: bp.cameraMotion,
        subjectMotion: isTalking ? "Natural conversational hand & head micro-movement" : "Smooth purposeful object motion",
        environmentMotion: "Subtle natural light & atmospheric depth",
        lighting: presenter ? presenter.lighting : "Directional golden-hour / studio contrast",
        visualContinuity: idx === 0 ? "Establish palette & lens" : `Continue exact palette & lighting from Scene ${idx}`,
        dialogue,
        narration,
        soundEffects: bp.sfx,
        transition: idx === 0 ? "Fade in" : "Smooth match-cut (0.3s)",
        requiredAssets: refs.map((r) => `${r.fileName} (${r.role})`),
        endingComposition: bp.ending,
        compiledPrompt,
      };
    });

    const validation = this.validateProductionV2({
      brand,
      concept: params.concept,
      scenes,
      wps,
      refs,
    });

    return {
      productionId: randomUUID(),
      campaignId: params.campaignId || null,
      correlationId: `corr-${randomUUID().slice(0, 12)}`,
      destination: params.destination || "GEMINI",
      brandName: brand.name,
      totalDurationSeconds: elapsed,
      durations,
      audioMode: params.concept.audioMode,
      presenter,
      scenes,
      referenceAssets: refs,
      validation,
    };
  }

  static validateProductionV2(params: {
    brand: BrandProfileRecord;
    concept: CampaignConceptV2;
    scenes: DirectorSceneV2[];
    wps: number;
    refs: SelectedReferenceAsset[];
  }): ValidationResultV2 {
    const hardBlockers: string[] = [];
    const totalDur = params.scenes.reduce((s, sc) => s + sc.durationSeconds, 0);
    if (totalDur !== 30) hardBlockers.push(`Timeline is ${totalDur}s instead of 30s.`);

    for (const sc of params.scenes) {
      const spoken = sc.dialogue || sc.narration || "";
      if (spoken) {
        const words = spoken.split(/\s+/).filter(Boolean).length;
        const maxWords = Math.floor((sc.durationSeconds - 0.8) * params.wps);
        if (words > maxWords) {
          hardBlockers.push(`Scene ${sc.sceneNumber} spoken words (${words}) exceed ${maxWords} for ${sc.durationSeconds}s at ${params.wps} wps.`);
        }
      }
    }

    for (const claim of params.brand.forbiddenClaims) {
      if (params.scenes.some((sc) => sc.compiledPrompt.toLowerCase().includes(claim.toLowerCase()))) {
        hardBlockers.push(`Forbidden claim "${claim}" detected in prompt.`);
      }
    }

    const checks = [
      { name: "Exact 30s Master Timeline", passed: totalDur === 30, detail: `${totalDur}s` },
      { name: "Language-Specific Speech Timing", passed: !hardBlockers.some((b) => b.includes("spoken words")), detail: `Rate <= ${params.wps} wps with 0.8s pause buffer` },
      { name: "Reference Assets Clean (No Smoke/Test Files)", passed: params.refs.every((r) => !r.fileName.includes("smoke-import")), detail: `${params.refs.length} validated asset(s)` },
      { name: "Approved Claims & Offers Only", passed: !hardBlockers.some((b) => b.includes("Forbidden")), detail: "Clean" },
    ];

    return {
      passed: hardBlockers.length === 0,
      hardBlockers,
      checks,
    };
  }

  static recordFeedback(input: {
    businessProfileId: string;
    jobId?: string;
    itemId?: string;
    qualityScore: number;
    usabilityScore: number;
    originalityScore: number;
    visualConsistencyScore: number;
    speechQualityScore: number;
    promptAdherenceScore: number;
    correctionsNeeded?: string;
    accepted: boolean;
    notes?: string;
  }) {
    const db = getDb();
    const id = randomUUID();
    db.prepare(`
      INSERT INTO creative_feedback (
        id, business_profile_id, job_id, item_id, quality_score, usability_score,
        originality_score, visual_consistency_score, speech_quality_score,
        prompt_adherence_score, corrections_needed, accepted, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.businessProfileId,
      input.jobId ?? null,
      input.itemId ?? null,
      input.qualityScore,
      input.usabilityScore,
      input.originalityScore,
      input.visualConsistencyScore,
      input.speechQualityScore,
      input.promptAdherenceScore,
      input.correctionsNeeded || "",
      input.accepted ? 1 : 0,
      input.notes || "",
      new Date().toISOString()
    );
    return { id };
  }
}
