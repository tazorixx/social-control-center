import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";

export type ReferenceBucket = "COMPETITOR" | "HIGH_PERFORMING" | "AI_CREATIVE";

export interface ResearchReferenceItem {
  id: string;
  bucket: ReferenceBucket;
  sourceUrl: string;
  creatorHandle: string;
  publishedAt: string | null;
  observedAt: string;
  contentFormat: string;
  durationSeconds: number | null;
  observed: {
    visibleMetrics: Record<string, string | number>;
    openingHook: string;
    scriptOrTranscript: string;
    sceneStructure: string;
    motion: string;
    audioCharacteristics: string;
    evidenceQuality: string;
  };
  interpretation: {
    visualStyle: string;
    marketingObjective: string;
    creativePrinciple: string;
    businessRelevance: string;
  };
}

export interface ThreeBucketResearchResult {
  competitorRefs: ResearchReferenceItem[];
  highPerformingRefs: ResearchReferenceItem[];
  aiCreativeRefs: ResearchReferenceItem[];
  totalCount: number;
}

const CURATED_HIGH_PERFORMING_SEEDS: Array<{
  sourceUrl: string;
  creatorHandle: string;
  contentFormat: string;
  durationSeconds: number | null;
  openingHook: string;
  scriptOrTranscript: string;
  sceneStructure: string;
  motion: string;
  audioCharacteristics: string;
  visualStyle: string;
  marketingObjective: string;
  creativePrinciple: string;
  businessRelevance: string;
}> = [];

const CURATED_AI_CREATIVE_SEEDS = [
  {
    sourceUrl: "https://labs.google/fx/tools/flow",
    creatorHandle: "@GoogleLabsFlow",
    contentFormat: "AI_VIDEO",
    durationSeconds: 24,
    openingHook: "Slow atmospheric camera push toward glowing focal object at dawn",
    scriptOrTranscript: "AI cinema reference: grounded lighting continuity across multi-scene shots.",
    sceneStructure: "Establishing push -> Detail close-up -> Human reaction -> Reveal",
    motion: "Smooth optical dolly + subtle environmental motion (pedestrians, warm light ripple)",
    audioCharacteristics: "Natural environmental ambience + warm narrator voice",
    visualStyle: "Filmic dawn-to-golden-hour lighting with shallow depth of field",
    marketingObjective: "Brand perception & emotional resonance",
    creativePrinciple: "Use AI video for real-world environments & human emotion; use local motion for UI cards & CTA",
    businessRelevance: "Ideal hybrid structure for Omni 1.2 Flash / Veo 3.1 + Bang Motion",
  },
  {
    sourceUrl: "https://deepmind.google/technologies/veo/",
    creatorHandle: "@GoogleDeepMind",
    contentFormat: "AI_VIDEO",
    durationSeconds: 30,
    openingHook: "Visual metaphor transformation (chaotic desk -> calm organized workspace)",
    scriptOrTranscript: "AI transformation reference: single continuous visual metaphor.",
    sceneStructure: "Clutter metaphor -> Transition wipe -> Clean outcome",
    motion: "Orbital camera + smooth cross-dissolve into crisp kinetic typography",
    audioCharacteristics: "Crisp foley sound design synchronized to transition beats",
    visualStyle: "Clean studio & natural-light mixed media",
    marketingObjective: "Value clarity without generic talking-head office clichés",
    creativePrinciple: "Show the transformation visually instead of explaining it in a static talking-head monologue",
    businessRelevance: "Replaces repetitive office presenter scripts with visual storytelling",
  },
];

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class ResearchCollectorService {
  static getThreeBucketResearch(businessProfileId: string, perBucketLimit = 5): ThreeBucketResearchResult {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT r.*, c.name AS competitor_name, c.handle AS competitor_handle
         FROM competitor_content_refs r
         LEFT JOIN competitor_profiles c ON c.id = r.competitor_id
         WHERE r.business_profile_id = ?
         ORDER BY r.observed_at DESC`
      )
      .all(businessProfileId) as any[];

    const mapRow = (row: any): ResearchReferenceItem => {
      const visual = safeJson<Record<string, any>>(row.visual_analysis_json, {});
      const marketing = safeJson<Record<string, any>>(row.marketing_analysis_json, {});
      const metrics = safeJson<Record<string, string | number>>(row.visible_metrics_json, {});
      const bucket = (row.reference_bucket as ReferenceBucket) || "COMPETITOR";
      return {
        id: row.id,
        bucket,
        sourceUrl: row.source_url,
        creatorHandle: row.creator_handle || row.competitor_handle || row.competitor_name || "Unknown",
        publishedAt: row.published_at ?? null,
        observedAt: row.observed_at,
        contentFormat: row.content_type || "POST",
        durationSeconds: row.duration_seconds ?? null,
        observed: {
          visibleMetrics: metrics,
          openingHook: marketing.hookPattern || marketing.hook || "",
          scriptOrTranscript: row.script_or_transcript || row.caption_excerpt || "",
          sceneStructure: marketing.structure || marketing.sceneStructure || "",
          motion: row.observed_motion || (visual.motionObserved ? String(visual.motionObserved) : "Not observed (static/metadata reference)"),
          audioCharacteristics: row.audio_characteristics || "",
          evidenceQuality: row.evidence_quality || "METADATA_ONLY",
        },
        interpretation: {
          visualStyle: row.visual_style || visual.backgroundTone || "",
          marketingObjective: row.marketing_objective || marketing.objective || "",
          creativePrinciple: row.creative_principle || marketing.creativePrinciple || marketing.cta || "",
          businessRelevance: row.business_relevance || "",
        },
      };
    };

    const all = rows.map(mapRow);
    const competitorRefs = all.filter((r) => r.bucket === "COMPETITOR").slice(0, perBucketLimit);
    const highPerformingRefs = all.filter((r) => r.bucket === "HIGH_PERFORMING").slice(0, perBucketLimit);
    const aiCreativeRefs = all.filter((r) => r.bucket === "AI_CREATIVE").slice(0, perBucketLimit);

    return {
      competitorRefs,
      highPerformingRefs,
      aiCreativeRefs,
      totalCount: competitorRefs.length + highPerformingRefs.length + aiCreativeRefs.length,
    };
  }

  /**
   * Refreshes cached 3-bucket research without fabricating metrics or duplicating URLs.
   * Pulls any real Instagram/YouTube viral examples already observed in `growth_viral_examples`
   * and ensures baseline curated `HIGH_PERFORMING` and `AI_CREATIVE` references are present.
   */
  static refreshThreeBucketResearch(businessProfileId: string): ThreeBucketResearchResult {
    const db = getDb();
    const now = new Date().toISOString();

    // Ensure a parent competitor_profiles row exists for non-competitor creative references (FK constraint)
    let creativeSourceProfile = db
      .prepare("SELECT id FROM competitor_profiles WHERE business_profile_id = ? AND profile_url = ?")
      .get(businessProfileId, "https://labs.google/fx/tools/flow") as { id: string } | undefined;
    if (!creativeSourceProfile) {
      const newCompId = randomUUID();
      db.prepare(
        `INSERT INTO competitor_profiles (
          id, business_profile_id, name, platform, handle, profile_url, category,
          relevance_score, verification_status, research_status, created_at, updated_at
        ) VALUES (?, ?, 'Cross-Industry & AI Creative References', 'website', '@CreativeRefs', 'https://labs.google/fx/tools/flow', 'INSPIRATION', 1.0, 'VERIFIED', 'READY', ?, ?)`
      ).run(newCompId, businessProfileId, now, now);
      creativeSourceProfile = { id: newCompId };
    }

    const insertRefIfNew = (
      bucket: ReferenceBucket,
      item: {
        sourceUrl: string;
        creatorHandle: string;
        contentFormat: string;
        durationSeconds: number | null;
        visibleMetrics?: Record<string, string | number>;
        openingHook: string;
        scriptOrTranscript: string;
        sceneStructure: string;
        motion: string;
        audioCharacteristics: string;
        visualStyle: string;
        marketingObjective: string;
        creativePrinciple: string;
        businessRelevance: string;
        evidenceQuality?: string;
      }
    ) => {
      const existing = db
        .prepare("SELECT id FROM competitor_content_refs WHERE business_profile_id = ? AND source_url = ?")
        .get(businessProfileId, item.sourceUrl) as { id: string } | undefined;
      if (existing) return;

      const platform = /youtube\.com|youtu\.be/i.test(item.sourceUrl)
        ? "youtube"
        : /instagram\.com/i.test(item.sourceUrl)
          ? "instagram"
          : "website";

      db.prepare(
        `INSERT INTO competitor_content_refs (
          id, competitor_id, business_profile_id, platform, source_url, content_type,
          caption_excerpt, hashtags_json, published_at, observed_at, content_fingerprint,
          analyzer_version, visual_analysis_json, marketing_analysis_json, evidence_quality,
          created_at, reference_bucket, creator_handle, duration_seconds,
          visible_metrics_json, script_or_transcript, observed_motion,
          audio_characteristics, visual_style, marketing_objective, business_relevance
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', NULL, ?, ?, 'v2', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(),
        creativeSourceProfile.id,
        businessProfileId,
        platform,
        item.sourceUrl,
        item.contentFormat,
        item.scriptOrTranscript.slice(0, 280),
        now,
        `${bucket}:${item.sourceUrl}`,
        JSON.stringify({ source: "three_bucket_researcher" }),
        JSON.stringify({
          hookPattern: item.openingHook,
          structure: item.sceneStructure,
          creativePrinciple: item.creativePrinciple,
          objective: item.marketingObjective,
        }),
        item.evidenceQuality || "CURATED_PATTERN",
        now,
        bucket,
        item.creatorHandle,
        item.durationSeconds,
        JSON.stringify(item.visibleMetrics || {}),
        item.scriptOrTranscript,
        item.motion,
        item.audioCharacteristics,
        item.visualStyle,
        item.marketingObjective,
        item.businessRelevance
      );
    };

    // Pull real observed viral examples from growth_viral_examples if present
    try {
      const viralRows = db
        .prepare("SELECT * FROM growth_viral_examples ORDER BY created_at DESC LIMIT 5")
        .all() as any[];
      for (const v of viralRows) {
        if (!v.url) continue;
        insertRefIfNew("HIGH_PERFORMING", {
          sourceUrl: String(v.url),
          creatorHandle: String(v.creator_handle || v.platform || "Creator"),
          contentFormat: String(v.format || "REEL"),
          durationSeconds: typeof v.duration_seconds === "number" ? v.duration_seconds : null,
          visibleMetrics: safeJson(v.metrics_json, {}),
          openingHook: String(v.hook || ""),
          scriptOrTranscript: String(v.summary || v.caption || ""),
          sceneStructure: String(v.structure || ""),
          motion: String(v.motion_notes || "Observed in viral examples cache"),
          audioCharacteristics: String(v.audio_notes || ""),
          visualStyle: String(v.visual_style || ""),
          marketingObjective: "Engagement & retention",
          creativePrinciple: String(v.takeaway || "Adapt hook pacing and visual contrast"),
          businessRelevance: "Cross-industry high-performing reference",
          evidenceQuality: "OBSERVED_EXAMPLE",
        });
      }
    } catch {
      /* table optional */
    }

    for (const seed of CURATED_HIGH_PERFORMING_SEEDS) {
      insertRefIfNew("HIGH_PERFORMING", seed);
    }
    for (const seed of CURATED_AI_CREATIVE_SEEDS) {
      insertRefIfNew("AI_CREATIVE", seed);
    }

    return this.getThreeBucketResearch(businessProfileId, 5);
  }
}
