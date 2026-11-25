import { PublicSourceObservation } from "@/lib/growth/types";

export interface ResearchSourceProvider {
  readonly name: string;
  fetchTrends(query: string, geo?: string): Promise<PublicSourceObservation[]>;
  fetchCommunities?(query: string): Promise<Array<{
    name: string;
    url: string;
    description: string;
    subscribers: number | null;
    over18: boolean;
    publicRulesSummary: string;
  }>>;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit = {},
  maxRetries: number = 1
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(8000),
      });
      if (res.ok || res.status < 500) {
        return res;
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Source fetch failed");
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1]) : "";
}

/**
 * 1. Google Trends Daily RSS (Public, zero-cost, real-time trending topics)
 */
export class GoogleTrendsRssSource implements ResearchSourceProvider {
  readonly name = "Google Trends RSS";

  async fetchTrends(query: string, geo: string = "US"): Promise<PublicSourceObservation[]> {
    const safeGeo = /^[A-Z]{2}$/.test(geo.toUpperCase()) ? geo.toUpperCase() : "US";
    const url = `https://trends.google.com/trending/rss?geo=${safeGeo}`;
    const res = await fetchWithRetry(url, {
      headers: { "User-Agent": "HermesSocialControlCenter/1.0 (Public Research)" },
    });
    if (!res.ok) {
      throw new Error(`Google Trends RSS returned HTTP ${res.status}`);
    }

    const xml = await res.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
    const queryLower = query.toLowerCase();

    const parsed: PublicSourceObservation[] = [];
    for (const itemXml of items.slice(0, 20)) {
      const title = extractTag(itemXml, "title");
      const link = extractTag(itemXml, "ht:news_item_url") || extractTag(itemXml, "link") || url;
      const pubDate = extractTag(itemXml, "pubDate") || new Date().toISOString();
      const approxTraffic = extractTag(itemXml, "ht:approx_traffic");
      const newsTitle = extractTag(itemXml, "ht:news_item_title");

      if (!title) continue;
      parsed.push({
        title,
        url: link,
        sourceName: "Google Trends",
        platform: "web",
        publishedAt: new Date(pubDate).toString() === "Invalid Date" ? new Date().toISOString() : new Date(pubDate).toISOString(),
        snippet: newsTitle || `Google Trends search surge in ${safeGeo}`,
        publicMetrics: approxTraffic ? { approxSearchTraffic: approxTraffic } : null,
      });
    }

    // Prioritize items matching query keywords if any match, otherwise return top trending items clearly labeled
    const matching = parsed.filter(
      (p) =>
        p.title.toLowerCase().includes(queryLower) ||
        p.snippet.toLowerCase().includes(queryLower)
    );
    return (matching.length > 0 ? matching : parsed).slice(0, 5);
  }
}

/**
 * 2. Reddit Public JSON Search (Communities & Discussions, zero-cost, respects public endpoints)
 */
export class RedditPublicSource implements ResearchSourceProvider {
  readonly name = "Reddit Public JSON";

  async fetchTrends(query: string): Promise<PublicSourceObservation[]> {
    const url = `https://www.reddit.com/search.json?q=${encodeURIComponent(query)}&sort=hot&t=week&limit=6`;
    const res = await fetchWithRetry(url, {
      headers: { "User-Agent": "HermesSocialControlCenter/1.0 (Public Research)" },
    });
    if (!res.ok) {
      throw new Error(`Reddit search returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as any;
    const children = json?.data?.children ?? [];
    const results: PublicSourceObservation[] = [];

    for (const child of children) {
      const d = child?.data;
      if (!d || d.over_18) continue;
      results.push({
        title: String(d.title || "Reddit Discussion"),
        url: d.permalink ? `https://www.reddit.com${d.permalink}` : "https://www.reddit.com",
        sourceName: `Reddit r/${d.subreddit || "all"}`,
        platform: "reddit",
        publishedAt: d.created_utc
          ? new Date(Number(d.created_utc) * 1000).toISOString()
          : new Date().toISOString(),
        snippet: String(d.selftext || d.title || "").slice(0, 220),
        publicMetrics:
          typeof d.score === "number"
            ? { upvotes: d.score, comments: Number(d.num_comments ?? 0) }
            : null,
      });
    }
    return results;
  }

  async fetchCommunities(query: string) {
    const url = `https://www.reddit.com/subreddits/search.json?q=${encodeURIComponent(query)}&limit=6`;
    const res = await fetchWithRetry(url, {
      headers: { "User-Agent": "HermesSocialControlCenter/1.0 (Public Research)" },
    });
    if (!res.ok) {
      throw new Error(`Reddit subreddits search returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as any;
    const children = json?.data?.children ?? [];
    return children
      .map((c: any) => c?.data)
      .filter((d: any) => d && !d.over18 && d.subreddit_type !== "private")
      .map((d: any) => ({
        name: `r/${d.display_name}`,
        url: `https://www.reddit.com${d.url || `/r/${d.display_name}/`}`,
        description: String(d.public_description || d.title || "Public community").slice(0, 240),
        subscribers: typeof d.subscribers === "number" ? d.subscribers : null,
        over18: Boolean(d.over18),
        publicRulesSummary:
          "Follow subreddit sidebar rules; no unsolicited self-promotion or link-dropping without context.",
      }));
  }
}

/**
 * 3. Hacker News Algolia Public API (Zero-cost, fast, reliable real-time tech & marketing discussions)
 */
export class HackerNewsPublicSource implements ResearchSourceProvider {
  readonly name = "Hacker News Search API";

  async fetchTrends(query: string): Promise<PublicSourceObservation[]> {
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=6`;
    const res = await fetchWithRetry(url);
    if (!res.ok) {
      throw new Error(`HN Algolia returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as any;
    const hits = json?.hits ?? [];
    return hits.map((h: any) => ({
      title: String(h.title || "Industry Discussion"),
      url: String(h.url || `https://news.ycombinator.com/item?id=${h.objectID}`),
      sourceName: "Hacker News",
      platform: "web" as const,
      publishedAt: h.created_at || new Date().toISOString(),
      snippet: `Public discussion with ${Number(h.num_comments ?? 0)} comments and ${Number(h.points ?? 0)} points.`,
      publicMetrics:
        typeof h.points === "number"
          ? { points: h.points, comments: Number(h.num_comments ?? 0) }
          : null,
    }));
  }
}

/**
 * 4. Public URL Metadata Inspector (for user-provided viral posts or competitor public pages)
 * Respects HTTP errors / login walls by returning honest "Data unavailable" rather than scraping or guessing.
 */
export async function inspectPublicUrlMetadata(targetUrl: string): Promise<{
  reachable: boolean;
  title: string | null;
  description: string | null;
  publishedTime: string | null;
  statusCode: number;
}> {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { reachable: false, title: null, description: null, publishedTime: null, statusCode: 0 };
    }

    const res = await fetchWithRetry(
      targetUrl,
      {
        headers: {
          "User-Agent": "HermesSocialControlCenter/1.0 (+public-metadata)",
          Accept: "text/html,application/xhtml+xml",
        },
      },
      0
    );

    if (!res.ok) {
      return { reachable: false, title: null, description: null, publishedTime: null, statusCode: res.status };
    }

    const html = (await res.text()).slice(0, 60_000);
    const ogTitle =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
      null;
    const ogDesc =
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      null;
    const pubTime =
      html.match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
      null;

    return {
      reachable: true,
      title: ogTitle ? decodeXmlEntities(ogTitle) : null,
      description: ogDesc ? decodeXmlEntities(ogDesc) : null,
      publishedTime: pubTime,
      statusCode: res.status,
    };
  } catch {
    return { reachable: false, title: null, description: null, publishedTime: null, statusCode: 0 };
  }
}
