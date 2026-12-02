import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { CompetitorIntelligenceService } from "@/lib/studio/competitor-intelligence";
import { geminiBrowserManager, GoogleAiPlusCapabilities } from "@/lib/gemini/browser-manager";
import { MediaService } from "@/lib/services/media";

export type PlusProductionMode =
  | "GEMINI_PLUS_DIRECT"
  | "FLOW_ECONOMY"
  | "FLOW_OMNI"
  | "PREMIUM_HYBRID"
  | "LOCAL";

export type CreativeVarietyFormat =
  | "humanized_presenter"
  | "natural_ugc_ad"
  | "cinematic_storytelling"
  | "3d_product_animation"
  | "kinetic_typography"
  | "website_showcase"
  | "animated_infographic"
  | "before_after_demo";

export interface PresenterIdentity {
  gender: "female" | "male";
  name: string;
  appearance: string;
  clothing: string;
  environment: string;
  lighting: string;
  voiceStyle: string;
  pronunciationAndLanguage: string;
}

export const PRESENTER_IDENTITIES: Record<"female" | "male", PresenterIdentity> = {
  female: {
    gender: "female",
    name: "Ananya",
    appearance: "28-year-old Indian woman, warm confident expression, natural hair, minimal studio makeup",
    clothing: "Smart-casual deep navy blazer over a crisp off-white crew-neck top",
    environment: "Bright modern Indian digital agency studio with soft plants and subtle warm desk lamp",
    lighting: "Soft diffused key light on face, subtle warm rim light, shallow depth of field",
    voiceStyle: "Clear, conversational, trustworthy mid-tempo Indian female voice",
    pronunciationAndLanguage: "Natural Indian English / Hinglish pronunciation, crisp consonants, unhurried pauses",
  },
  male: {
    gender: "male",
    name: "Rohan",
    appearance: "30-year-old Indian man, approachable warm smile, neatly trimmed beard",
    clothing: "Tailored charcoal overshirt over a clean slate tee",
    environment: "Modern Indian creative workspace with laptop displaying clean website UI in soft bokeh",
    lighting: "Balanced natural window key light with subtle cool-warm contrast",
    voiceStyle: "Grounded, practical, friendly Indian male voice",
    pronunciationAndLanguage: "Natural Indian English / Hinglish cadence, clear numbers and brand names",
  },
};

export interface PlusScenePrompt {
  sceneNumber: number;
  durationSeconds: number;
  timeRange: string;
  objective: string;
  spokenDialogue: string;
  presenterDirection: {
    openingExpression: string;
    eyeContact: string;
    facialMovement: string;
    naturalGestures: string;
    speakingPace: string;
    emotionalDelivery: string;
    breathingAndPauses: string;
    mouthVisibility: string;
    audioAtmosphere: string;
    closingAction: string;
  };
  cameraDirection: string;
  visualAction: string;
  continuationNote: string;
  compiledPrompt: string;
}

export interface PromptQualityGateResult {
  passed: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  estimatedCreditsNote: string;
}

export class PlusCreativeDirector {
  static getNextPresenterGender(): "female" | "male" {
    try {
      const db = getDb();
      const row = db
        .prepare("SELECT last_presenter_gender FROM gemini_plus_account_state WHERE id = 'default'")
        .get() as any;
      return row?.last_presenter_gender === "female" ? "male" : "female";
    } catch {
      return "female";
    }
  }

  static recordPresenterUsed(gender: "female" | "male"): void {
    try {
      const db = getDb();
      db.prepare("UPDATE gemini_plus_account_state SET last_presenter_gender = ?, updated_at = ? WHERE id = 'default'").run(
        gender,
        new Date().toISOString()
      );
    } catch {
      /* ignore */
    }
  }

  static recommendProductionMode(params: {
    requestedMode?: PlusProductionMode;
    caps?: GoogleAiPlusCapabilities;
    needsContinuity?: boolean;
  }): { mode: PlusProductionMode; rationale: string } {
    if (params.requestedMode) {
      return {
        mode: params.requestedMode,
        rationale: `Using explicitly selected production mode ${params.requestedMode} (never silently downgraded).`,
      };
    }
    const caps = params.caps || geminiBrowserManager.getPlusCapabilities();
    if (caps.subscriptionTier === "GOOGLE_AI_PLUS") {
      if (caps.videoExtensionSupported || (caps.flowDailyCredits ?? 0) > 0) {
        return {
          mode: "FLOW_OMNI",
          rationale: "Google AI Plus detected with Flow/Omni extension support for 30s scene continuity.",
        };
      }
      return {
        mode: "PREMIUM_HYBRID",
        rationale: "Google AI Plus detected: combining Gemini Plus visuals with local FFmpeg/Bang Motion 30s assembly.",
      };
    }
    return {
      mode: "PREMIUM_HYBRID",
      rationale: "Recommended hybrid mode: prepares Plus-ready prompts & combines with local 1080x1920 assembly.",
    };
  }

  static selectCreativeFormat(category: string): CreativeVarietyFormat {
    switch (category) {
      case "website_showcase":
        return "website_showcase";
      case "educational":
        return "animated_infographic";
      case "myths_facts":
      case "case_studies":
        return "before_after_demo";
      default:
        return "humanized_presenter";
    }
  }

  static prepare30sProduction(params: {
    businessProfileId: string;
    topicOverride?: string;
    requestedMode?: PlusProductionMode;
    creativeFormat?: CreativeVarietyFormat;
    presenterGender?: "female" | "male";
  }) {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const caps = geminiBrowserManager.getPlusCapabilities();
    const { mode, rationale } = this.recommendProductionMode({
      requestedMode: params.requestedMode,
      caps,
      needsContinuity: true,
    });
    const gender = params.presenterGender || this.getNextPresenterGender();
    const presenter = PRESENTER_IDENTITIES[gender];
    const format = params.creativeFormat || "humanized_presenter";
    const topic =
      params.topicOverride?.trim() ||
      brand.contentPillars[0] ||
      "Website development and digital marketing for Indian local businesses";
    const services = brand.productsServices.slice(0, 3).join(", ") || brand.industry;
    const offer = brand.approvedOffers[0] || brand.ctaPreferences;

    // Default 3 x 10s when 10s supported; fallback 8s + 8s + 8s + 6s (30s) when 10s unavailable
    const supports10s = caps.supportedDurationsSec.includes(10) || caps.subscriptionTier === "GOOGLE_AI_PLUS";
    const durations = supports10s ? [10, 10, 10] : [8, 8, 8, 6];

    const mediaAssets = MediaService.listMedia({ type: "image" }).slice(0, 4);
    const referenceAssets = [
      ...(brand.logoUrl ? [`Brand Logo: ${brand.logoUrl}`] : []),
      ...mediaAssets.map((m) => `Media Library Asset: ${m.file_name} (${m.url})`),
      ...(brand.website ? [`Official Website: ${brand.website}`] : []),
    ];

    const continuitySpec = {
      presenterIdentity: presenter,
      environmentReference: presenter.environment,
      productReference: `${brand.name} mobile-first website & local SEO dashboard`,
      brandIdentity: {
        name: brand.name,
        website: brand.website,
        colors: [brand.primaryColor, brand.secondaryColor, brand.accentColor],
        typography: brand.typography,
      },
      visualStyle: `${brand.visualStyle || "clean-modern"} commercial 9:16 vertical`,
      cameraCharacteristics: "35mm natural lens, eye-level handheld-stabilized subtle push-in, 24fps",
      lighting: presenter.lighting,
      colorGrading: `Crisp natural skin tones with ${brand.primaryColor} shadows and ${brand.accentColor} highlights`,
      voiceCharacteristics: presenter.voiceStyle,
      motionLanguage: "Smooth 0.4s ease-out transitions, zero frantic cuts, legible mouth visibility",
      audioDirection: "Clean spoken dialogue (-14 LUFS) + subtle warm corporate lo-fi bed (-26 LUFS)",
    };

    const isHinglish = brand.preferredLanguage === "hi-en";
    const sceneTemplates =
      durations.length === 3
        ? [
            {
              objective: "Hook (0-10s): Call out why local businesses lose mobile customers",
              dialogue: isHinglish
                ? `"Kya aapka local business Google aur Instagram pe dikhta hai, par calls nahi aa rahe? Problem service mein nahi, aapke first 3 seconds mein hai."`
                : `"Is your local business getting views online, but very few real calls? The gap is usually in the first three seconds of your website."`,
              openingExpression: "Curious, raised eyebrow leaning slightly toward camera",
              gestures: "Open palm gesture on 'first 3 seconds', natural shoulder relaxation",
              pace: "Crisp 135 WPM with a 0.5s beat after the question",
              emotion: "Empathetic, observant",
              closingAction: "Slight nod while turning attention toward smartphone in hand",
              camera: "Medium close-up (chest-up), slow 5% push-in",
              visual: `${presenter.name} in ${presenter.environment} speaking directly to lens, holding smartphone showing a slow cluttered page.`,
              continuation: "Opening scene — establish presenter clothing, lighting, and studio depth.",
            },
            {
              objective: "Solution & Proof (10-20s): Show the 3-part TAZORIXX conversion system",
              dialogue: isHinglish
                ? `"${brand.name} ke saath aapki website 2 second mein load hoti hai, Google Maps pe rank karti hai, aur visitor seedha WhatsApp pe message karta hai."`
                : `"With ${brand.name}, your website loads under two seconds, connects cleanly with Google Maps, and guides visitors straight to WhatsApp or call."`,
              openingExpression: "Confident reassuring smile as phone screen transitions",
              gestures: "Counting 1-2-3 subtly on fingers while referencing mobile speed & WhatsApp",
              pace: "Steady 130 WPM, clear articulation on brand name and 'WhatsApp'",
              emotion: "Constructive, authoritative",
              closingAction: "Brings phone slightly closer showing clean inquiry button",
              camera: "Continue from Scene 1 ending frame; smooth slight arc to right showing screen clarity",
              visual: `Same ${presenter.name}, same navy/charcoal attire and lighting; over-the-shoulder / split glance showing fast clean ${brand.name} website UI.`,
              continuation: "Use Scene 1 ending frame as visual continuation reference; preserve exact lighting & face.",
            },
            {
              objective: "Offer & CTA (20-30s): Approved offer and direct next step",
              dialogue: isHinglish
                ? `"Apne business ki online growth check karne ke liye aaj hi ${brand.name} ko DM karein — ${offer}."`
                : `"Ready to turn local searches into daily inquiries? Message ${brand.name} today for ${offer}."`,
              openingExpression: "Warm inviting smile, direct eye contact",
              gestures: "Gentle downward point toward caption/bio CTA area",
              pace: "Warm 125 WPM, deliberate pause before CTA",
              emotion: "Welcoming, action-oriented",
              closingAction: "Holds steady friendly smile for 1.0s clean end-frame for local CTA card overlay",
              camera: "Slow pull-back to balanced medium shot leaving clean lower-third space",
              visual: `Same ${presenter.name} and studio; warm rim light highlights clean lower-third negative space for ${brand.name} logo & URL.`,
              continuation: "Use Scene 2 ending frame as continuation reference; hold final 1s steady for end-card.",
            },
          ]
        : [
            {
              objective: "Hook (0-8s)",
              dialogue: isHinglish
                ? `"Local business online hai par calls nahi aa rahe? Problem first 3 seconds mein hai."`
                : `"Getting views online but few real calls? The gap is in your first 3 seconds."`,
              openingExpression: "Curious leaning in",
              gestures: "Open palm emphasis",
              pace: "135 WPM",
              emotion: "Empathetic",
              closingAction: "Looks toward smartphone",
              camera: "Medium close-up push-in",
              visual: `${presenter.name} in ${presenter.environment} speaking to lens.`,
              continuation: "Establish presenter & studio.",
            },
            {
              objective: "Speed & Clarity (8-16s)",
              dialogue: isHinglish
                ? `"${brand.name} banata hai fast mobile websites jo 2 second mein value samjhayein."`
                : `"${brand.name} builds fast mobile websites that explain your value in 2 seconds."`,
              openingExpression: "Confident smile",
              gestures: "Subtle hand gesture toward screen",
              pace: "130 WPM",
              emotion: "Authoritative",
              closingAction: "Turns phone slightly",
              camera: "Smooth arc from Scene 1 end frame",
              visual: `Same ${presenter.name} showing clean mobile website layout.`,
              continuation: "Continue from Scene 1 ending frame.",
            },
            {
              objective: "Local SEO & WhatsApp Flow (16-24s)",
              dialogue: isHinglish
                ? `"Google Maps visibility aur 1-tap WhatsApp button se har visitor lead ban sakta hai."`
                : `"Google Maps visibility and 1-tap WhatsApp buttons turn visitors into inquiries."`,
              openingExpression: "Engaged nod",
              gestures: "Two-point finger count",
              pace: "130 WPM",
              emotion: "Practical",
              closingAction: "Faces camera squarely",
              camera: "Steady medium shot",
              visual: `Same ${presenter.name} in studio with clean UI overlay space.`,
              continuation: "Continue from Scene 2 ending frame.",
            },
            {
              objective: "CTA (24-30s)",
              dialogue: isHinglish
                ? `"Aaj hi ${brand.name} ko DM karein — ${offer}."`
                : `"Message ${brand.name} today — ${offer}."`,
              openingExpression: "Warm inviting smile",
              gestures: "Gentle gesture toward CTA",
              pace: "120 WPM",
              emotion: "Welcoming",
              closingAction: "Holds steady 1s smile for logo overlay",
              camera: "Gentle pull-back",
              visual: `Same ${presenter.name} with clean lower-third space for ${brand.name} CTA.`,
              continuation: "Continue from Scene 3 ending frame.",
            },
          ];

    let elapsed = 0;
    const scenes: PlusScenePrompt[] = durations.map((dur, idx) => {
      const start = elapsed;
      elapsed += dur;
      const t = sceneTemplates[idx];
      const compiledPrompt = [
        `[${dur}s Vertical 9:16 Commercial Clip — Scene ${idx + 1}/${durations.length}]`,
        `Presenter Continuity: ${presenter.name} (${presenter.appearance}, wearing ${presenter.clothing}) in ${presenter.environment}.`,
        `Lighting & Camera: ${presenter.lighting}. ${t.camera}.`,
        `Action: ${t.visual} Opening expression: ${t.openingExpression}. Gestures: ${t.gestures}. Closing: ${t.closingAction}.`,
        `Spoken Dialogue (${brand.preferredLanguage}, mouth clearly visible, natural breathing & pauses): ${t.dialogue}`,
        `Continuity: ${t.continuation} No garbled text overlays or competitor logos.`,
      ].join(" ");

      return {
        sceneNumber: idx + 1,
        durationSeconds: dur,
        timeRange: `${start}s-${elapsed}s`,
        objective: t.objective,
        spokenDialogue: t.dialogue,
        presenterDirection: {
          openingExpression: t.openingExpression,
          eyeContact: "Direct lens eye contact 90% of scene, brief glance to smartphone prop where noted",
          facialMovement: "Natural micro-expressions, relaxed brow, clear lip articulation",
          naturalGestures: t.gestures,
          speakingPace: t.pace,
          emotionalDelivery: t.emotion,
          breathingAndPauses: "Natural 0.3s breath before key offer/brand phrase",
          mouthVisibility: "Unobstructed lower-face framing for clean speech",
          audioAtmosphere: "Quiet studio room tone, zero echo",
          closingAction: t.closingAction,
        },
        cameraDirection: t.camera,
        visualAction: t.visual,
        continuationNote: t.continuation,
        compiledPrompt,
      };
    });

    const qualityGate = this.validatePromptQualityGate({
      brand,
      scenes,
      referenceAssets,
      caps,
      mode,
    });

    return {
      productionId: randomUUID(),
      brandName: brand.name,
      topic,
      services,
      totalDurationSeconds: elapsed,
      sceneDurations: durations,
      recommendedMode: mode,
      modeRationale: rationale,
      creativeFormat: format,
      presenter,
      continuitySpec,
      scenes,
      referenceAssets,
      qualityGate,
    };
  }

  static validatePromptQualityGate(params: {
    brand: { name: string; forbiddenClaims: string[] };
    scenes: PlusScenePrompt[];
    referenceAssets: string[];
    caps: GoogleAiPlusCapabilities;
    mode: PlusProductionMode;
  }): PromptQualityGateResult {
    const totalDur = params.scenes.reduce((s, sc) => s + sc.durationSeconds, 0);
    const allCompiled = params.scenes.every((sc) => sc.compiledPrompt.length > 60);
    const dialogueFits = params.scenes.every((sc) => {
      const words = sc.spokenDialogue.split(/\s+/).length;
      return words <= sc.durationSeconds * 3.2;
    });
    const forbiddenClean = !params.brand.forbiddenClaims.some((claim) =>
      params.scenes.some((sc) => sc.compiledPrompt.toLowerCase().includes(claim.toLowerCase()))
    );

    const checks = [
      { name: "30s Storyboard Complete", passed: totalDur === 30, detail: `Total duration = ${totalDur}s` },
      { name: "All Scene Prompts Compiled", passed: allCompiled, detail: `${params.scenes.length} scene prompts ready` },
      { name: "Dialogue Timing Fits Duration", passed: dialogueFits, detail: "Word count <= 3.2 words/sec per scene" },
      { name: "Reference Assets Prepared", passed: params.referenceAssets.length > 0, detail: `${params.referenceAssets.length} brand/media references` },
      { name: "Forbidden Claims Clean", passed: forbiddenClean, detail: "No forbidden claims in prompts" },
      { name: "Production Mode Supported", passed: Boolean(params.mode), detail: `Mode: ${params.mode}` },
    ];

    return {
      passed: checks.every((c) => c.passed),
      checks,
      estimatedCreditsNote:
        params.mode === "LOCAL"
          ? "0 Flow credits (local assembly)"
          : `Estimated 3-4 clips via ${params.mode}; verify displayed Flow daily (${params.caps.flowDailyCredits ?? "unknown"}) / monthly (${params.caps.flowMonthlyCredits ?? "unknown"}) credits before submitting.`,
    };
  }

  static preparePremiumImagePrompt(params: {
    businessProfileId: string;
    topicOverride?: string;
  }) {
    const brand = BrandProfileService.getProfileById(params.businessProfileId);
    if (!brand) throw new Error(`Business profile "${params.businessProfileId}" not found.`);

    const patterns = CompetitorIntelligenceService.listCreativePatterns(brand.id);
    const topic = params.topicOverride?.trim() || brand.contentPillars[0] || brand.industry;
    const offer = brand.approvedOffers[0] || brand.ctaPreferences;

    const promptText = [
      `[Nano Banana / Nano Banana Pro Commercial Image — 4:5 Vertical]`,
      `Subject: Photorealistic modern Indian local business workspace showcasing ${brand.name}'s mobile-first website on a sleek smartphone resting on a warm oak desk beside a soft-focus storefront background.`,
      `Concept: "${topic}" — visually contrasting clarity and instant WhatsApp/Google Maps inquiry readiness.`,
      `Color & Lighting: Deep slate (${brand.primaryColor}) and crisp studio daylight with subtle sky-blue (${brand.secondaryColor}) UI glow and warm amber (${brand.accentColor}) accent highlights.`,
      `Composition: Editorial rule-of-thirds layout leaving clean top-left negative space for "${brand.name}" brand mark and clean bottom banner area for CTA ("${offer}").`,
      `Quality: Sharp commercial product photography, realistic glass reflections, zero garbled text, zero watermarks, zero competitor logos.`,
    ].join(" ");

    return {
      brandName: brand.name,
      modelTarget: "Nano Banana / Nano Banana Pro",
      aspectRatio: "4:5",
      topic,
      researchPatternsReferenced: patterns.slice(0, 3).map((p) => p.title),
      promptText,
    };
  }
}
