import crypto, { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";

const TELEMETRY_PATTERNS = [
  "logging_client_events",
  "/api/v1/qp/",
  "falco",
  "graphql_telemetry",
];

export function isTelemetryPayload(val: string): boolean {
  const low = (val || "").toLowerCase();
  return TELEMETRY_PATTERNS.some((p) => low.includes(p));
}

export function canonicalizeInstagramUrl(rawUrl: string): string {
  try {
    const p = new URL(rawUrl.trim());
    const cleanParams = new URLSearchParams();
    p.searchParams.forEach((v, k) => {
      if (!k.toLowerCase().startsWith("utm_") && k.toLowerCase() !== "igshid") {
        cleanParams.set(k, v);
      }
    });
    const qs = cleanParams.toString();
    return `${p.protocol}//${p.hostname.toLowerCase()}${p.pathname.replace(/\/+$/, "") || "/"}${qs ? `?${qs}` : ""}`;
  } catch {
    return rawUrl.trim();
  }
}

export function extractInstagramShortcode(url: string): string | null {
  const m = url.match(/instagram\.com\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

export interface ImportedInstagramRecord {
  url: string;
  payloadName?: string;
  creatorHandle?: string;
  caption?: string;
  title?: string;
  hashtags?: string[];
  audioTitle?: string;
  contentType?: "reel" | "post" | "carousel" | "ad_library";
  sourceType?: string;
  isPaidAd?: boolean;
  publishedAt?: string | null;
  metrics?: {
    views?: number | null;
    likes?: number | null;
    comments?: number | null;
    shares?: number | null;
  } | null;
}

export interface InstagramScoreBreakdown {
  topicRelevance: number;
  audienceMatch: number;
  freshness: number;
  engagementEvidence: number;
  sourceReliability: number;
  opportunityStrength: number;
  scoreCompleteness: number;
  personalizedExploreCaveat: boolean;
}

export function scoreInstagramRecord(
  rec: ImportedInstagramRecord,
  queryContext: string
): InstagramScoreBreakdown {
  const text = `${rec.title || ""} ${rec.caption || ""} ${(rec.hashtags || []).join(" ")}`.toLowerCase();
  const qTokens = (queryContext.toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => t.length > 2);
  const topicRelevance = qTokens.length
    ? Number((qTokens.filter((t) => text.includes(t)).length / qTokens.length).toFixed(2))
    : 0.5;

  const audKeywords = ["india", "pune", "business", "salon", "real estate", "marketing", "small business"];
  const audienceMatch = Number(
    (audKeywords.filter((a) => text.includes(a)).length / 3).toFixed(2)
  );

  let freshness = 0.5;
  if (rec.publishedAt) {
    const ageDays = Math.max(0, (Date.now() - new Date(rec.publishedAt).getTime()) / 86_400_000);
    if (Number.isFinite(ageDays)) {
      freshness = ageDays <= 7 ? 1.0 : ageDays <= 30 ? 0.8 : 0.4;
    }
  }

  const m = rec.metrics || {};
  const known = ["views", "likes", "comments", "shares"].filter((k) => (m as any)[k] !== null && (m as any)[k] !== undefined).length;
  const engagementEvidence = Number((known / 4).toFixed(2));
  const isExplore = rec.sourceType === "personalized_explore";
  const sourceReliability = isExplore ? 0.55 : 0.85;
  const opportunityStrength = Number(
    (topicRelevance * 0.4 + freshness * 0.3 + sourceReliability * 0.3).toFixed(2)
  );
  const scoreCompleteness = Number(((known + (rec.publishedAt ? 1 : 0)) / 5).toFixed(2));

  return {
    topicRelevance,
    audienceMatch: Math.min(1, audienceMatch),
    freshness,
    engagementEvidence,
    sourceReliability,
    opportunityStrength,
    scoreCompleteness,
    personalizedExploreCaveat: isExplore,
  };
}

export class InstagramResearchProvider {
  static importRecords(
    records: ImportedInstagramRecord[],
    sourceMethod: string = "manual_import",
    queryContext: string = ""
  ) {
    const db = getDb();
    const now = new Date().toISOString();
    let importedNew = 0;
    let skippedDuplicates = 0;
    let rejectedTelemetry = 0;

    for (const rec of records) {
      const rawUrl = (rec.url || "").trim();
      if (!rawUrl || isTelemetryPayload(rawUrl) || isTelemetryPayload(rec.payloadName || "")) {
        rejectedTelemetry++;
        continue;
      }

      const canonicalUrl = canonicalizeInstagramUrl(rawUrl);
      const urlHash = crypto.createHash("sha256").update(canonicalUrl).digest("hex").slice(0, 24);
      const shortcode = extractInstagramShortcode(canonicalUrl);

      const existing = db
        .prepare("SELECT id FROM instagram_content WHERE url_hash = ? OR (shortcode IS NOT NULL AND shortcode = ?)")
        .get(urlHash, shortcode) as { id: string } | undefined;

      if (existing) {
        skippedDuplicates++;
        continue;
      }

      const contentId = randomUUID();
      const caption = (rec.caption || rec.title || "").trim();
      const hashtags = rec.hashtags || (caption.match(/#[A-Za-z0-9_]+/g) ?? []);
      const contentType = rec.isPaidAd ? "ad_library" : rec.contentType || "reel";

      db.prepare(`
        INSERT INTO instagram_content (
          id, shortcode, canonical_url, url_hash, content_type, caption,
          hashtags_json, audio_title, is_paid_ad, published_at, fetched_at, review_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW')
      `).run(
        contentId,
        shortcode,
        canonicalUrl,
        urlHash,
        contentType,
        caption,
        JSON.stringify(hashtags),
        rec.audioTitle || null,
        rec.isPaidAd ? 1 : 0,
        rec.publishedAt || null,
        now
      );

      db.prepare(`
        INSERT INTO instagram_content_fts (content_id, caption, hashtags_json, audio_title)
        VALUES (?, ?, ?, ?)
      `).run(contentId, caption, JSON.stringify(hashtags), rec.audioTitle || "");

      if (rec.metrics) {
        db.prepare(`
          INSERT INTO instagram_metric_snapshots (
            id, content_id, views_count, likes_count, comments_count, shares_count, source_method, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          randomUUID(),
          contentId,
          rec.metrics.views ?? null,
          rec.metrics.likes ?? null,
          rec.metrics.comments ?? null,
          rec.metrics.shares ?? null,
          sourceMethod,
          now
        );
      }

      const scores = scoreInstagramRecord(rec, queryContext || caption);
      db.prepare(`
        INSERT INTO instagram_evidence (
          id, content_id, reference_url, source_type, source_status, score_breakdown_json, checked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        contentId,
        canonicalUrl,
        rec.sourceType || sourceMethod,
        "VERIFIED_IMPORT",
        JSON.stringify(scores),
        now
      );

      importedNew++;
    }

    db.prepare(`
      INSERT INTO instagram_research_runs (id, query_text, status, sources_json, duration_ms, created_at)
      VALUES (?, ?, 'COMPLETED', ?, 0, ?)
    `).run(randomUUID(), queryContext || sourceMethod, JSON.stringify([sourceMethod]), now);

    return { importedNew, skippedDuplicates, rejectedTelemetry };
  }

  static analyzeComments(rawText: string, format: "json" | "csv" | "text" = "text") {
    const db = getDb();
    const now = new Date().toISOString();
    const lines: Array<{ author?: string; text: string; timestamp?: string }> = [];

    if (format === "json") {
      const parsed = JSON.parse(rawText);
      const arr = Array.isArray(parsed) ? parsed : parsed.comments || [];
      for (const item of arr) {
        if (item?.text) lines.push({ author: item.author, text: String(item.text), timestamp: item.timestamp });
      }
    } else if (format === "csv") {
      const rows = rawText.split(/\r?\n/).slice(1);
      for (const row of rows) {
        const parts = row.split(",");
        if (parts.length >= 2 && parts[1].trim()) {
          lines.push({ author: parts[0].trim(), text: parts[1].trim(), timestamp: parts[2]?.trim() });
        }
      }
    } else {
      for (const line of rawText.split(/\r?\n/)) {
        if (line.trim()) lines.push({ text: line.trim() });
      }
    }

    const questions: string[] = [];
    const objections: string[] = [];
    const problems: string[] = [];
    const sentiment = { POSITIVE: 0, NEGATIVE: 0, NEUTRAL: 0 };

    for (const l of lines) {
      const clean = l.text.replace(/@[A-Za-z0-9_.-]+/g, "@user");
      const low = clean.toLowerCase();
      const authorHash = l.author
        ? `usr_${crypto.createHash("sha256").update(l.author).digest("hex").slice(0, 8)}`
        : "anon";

      let sent: "POSITIVE" | "NEGATIVE" | "NEUTRAL" = "NEUTRAL";
      if (/(great|love|helpful|best|super|mast|badiya|chan)/.test(low)) {
        sent = "POSITIVE";
        sentiment.POSITIVE++;
      } else if (/(bad|worst|fake|waste|mahag|mehenga|bekar)/.test(low)) {
        sent = "NEGATIVE";
        sentiment.NEGATIVE++;
      } else {
        sentiment.NEUTRAL++;
      }

      let cat = "general";
      if (clean.includes("?") || /(how |what |price|cost|kaise|kaha|kitna|kasa)/.test(low)) {
        cat = "question";
        questions.push(clean);
      } else if (/(mahag|mehenga|expensive|scam|fake)/.test(low)) {
        cat = "objection";
        objections.push(clean);
      } else if (/(problem|issue|dikkat|samasya|adchan|stuck)/.test(low)) {
        cat = "problem";
        problems.push(clean);
      }

      db.prepare(`
        INSERT INTO instagram_comments (id, author_hash, comment_text, sentiment, category, comment_timestamp, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(randomUUID(), authorHash, clean, sent, cat, l.timestamp || null, now);
    }

    return {
      totalAnalyzed: lines.length,
      sentiment,
      questions: questions.slice(0, 5),
      objections: objections.slice(0, 5),
      problems: problems.slice(0, 5),
    };
  }

  static getOverview(query?: string) {
    const db = getDb();
    let contentRows: any[];
    if (query && query.trim()) {
      const tokens = (query.trim().match(/[A-Za-z0-9]+/g) || []).filter((t) => t.length > 1);
      if (tokens.length > 0) {
        const ftsQ = tokens.map((t) => `"${t}"`).join(" OR ");
        contentRows = db
          .prepare(`
            SELECT c.*, e.score_breakdown_json, e.source_type, m.views_count, m.likes_count, m.comments_count
            FROM instagram_content_fts f
            JOIN instagram_content c ON c.id = f.content_id
            LEFT JOIN instagram_evidence e ON e.content_id = c.id
            LEFT JOIN instagram_metric_snapshots m ON m.content_id = c.id
            WHERE instagram_content_fts MATCH ?
            ORDER BY bm25(instagram_content_fts) ASC
            LIMIT 30
          `)
          .all(ftsQ) as any[];
      } else {
        contentRows = [];
      }
    } else {
      contentRows = db
        .prepare(`
          SELECT c.*, e.score_breakdown_json, e.source_type, m.views_count, m.likes_count, m.comments_count
          FROM instagram_content c
          LEFT JOIN instagram_evidence e ON e.content_id = c.id
          LEFT JOIN instagram_metric_snapshots m ON m.content_id = c.id
          ORDER BY c.fetched_at DESC
          LIMIT 30
        `)
        .all() as any[];
    }

    const comments = db
      .prepare("SELECT * FROM instagram_comments ORDER BY created_at DESC LIMIT 30")
      .all() as any[];
    const runs = db
      .prepare("SELECT * FROM instagram_research_runs ORDER BY created_at DESC LIMIT 20")
      .all() as any[];

    return {
      content: contentRows.map((r) => ({
        ...r,
        hashtags: JSON.parse(r.hashtags_json || "[]"),
        scores: r.score_breakdown_json ? JSON.parse(r.score_breakdown_json) : null,
      })),
      comments,
      runs,
    };
  }
}
