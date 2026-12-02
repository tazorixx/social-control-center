import { synthesizeWithZeroCostAI } from "@/lib/growth/ai-synthesizer";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { VideoLanguage } from "@/lib/video/types";

export interface PlatformMetadataBundle {
  generationEngine: "hermes-local" | "deterministic-local";
  instagram: {
    openingLine: string;
    caption: string;
    hashtags: string[];
    searchKeywords: string[];
    cta: string;
    coverText: string;
    altText: string;
  };
  facebook: {
    headline: string;
    postText: string;
    description: string;
    hashtags: string[];
    cta: string;
    link?: string;
  };
  youtube: {
    title: string;
    description: string;
    tags: string[];
    hashtags: string[];
    categoryId: string;
    thumbnailText: string;
    madeForKids: boolean;
    containsSyntheticMedia: boolean;
  };
}

function conciseSubject(topic: string, brandName: string): string {
  const cleaned = topic.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 42) return cleaned;
  // Extract core phrase before "for" or truncate cleanly at word boundary
  const beforeFor = cleaned.split(/\s+for\s+/i)[0];
  if (beforeFor && beforeFor.length >= 12 && beforeFor.length <= 48) {
    return beforeFor;
  }
  return cleaned.slice(0, 42).replace(/\s+\S*$/, "") || brandName;
}

function buildLanguageOpening(
  lang: VideoLanguage,
  subject: string,
  category: string,
  brandName: string,
  headline?: string
): string {
  const hookBase = headline && headline.length < 90 ? headline : subject;
  if (lang === "hi") {
    return `${hookBase} — ${brandName} के साथ अपने स्थानीय व्यवसाय की डिजिटल उपस्थिति मजबूत करें।`;
  }
  if (lang === "mr") {
    return `${hookBase} — ${brandName} सोबत तुमच्या स्थानिक व्यवसायाची ऑनलाइन ओळख वाढवा.`;
  }
  if (lang === "hi-en") {
    if (category === "promotional" || category === "website_showcase") {
      return `${hookBase} — Apne local business ko online customers ke liye 24x7 ready banayein.`;
    }
    if (category === "myths_facts" || category === "customer_questions") {
      return `${hookBase} — Local business owners aksar ye galti karte hain. Yeh raha clear solution:`;
    }
    return `${hookBase} — Har growing local business ke liye practical steps:`;
  }
  if (category === "promotional" || category === "website_showcase") {
    return `${hookBase} — Turn local searches into real calls and WhatsApp inquiries.`;
  }
  return `${hookBase} — Practical growth checklist for local businesses.`;
}

function buildConciseHashtags(
  brandName: string,
  industry: string,
  category: string,
  recentHashtags: string[]
): string[] {
  const brandTag = `#${brandName.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20)}`;
  const pool: string[] = [
    brandTag,
    "#LocalBusiness",
    "#WebsiteDesign",
    "#DigitalMarketing",
    "#SmallBusinessIndia",
    "#LocalSEO",
    "#BusinessGrowth",
    "#LeadGeneration",
  ];
  if (category === "educational" || category === "customer_questions") {
    pool.push("#MarketingTips", "#WebsiteTips");
  }
  if (industry.toLowerCase().includes("web")) {
    pool.push("#WebDevelopment");
  }

  const recentSet = new Set(recentHashtags.map((h) => h.toLowerCase()));
  const fresh = pool.filter((h) => h.length <= 24 && !recentSet.has(h.toLowerCase()));
  const rest = pool.filter((h) => h.length <= 24 && recentSet.has(h.toLowerCase()));
  return Array.from(new Set([brandTag, ...fresh, ...rest])).slice(0, 5);
}

export async function generatePlatformMetadata(params: {
  brandProfileId?: string | null;
  topic: string;
  headline?: string;
  category?: string;
  language?: VideoLanguage;
  keyPoints?: string[];
  evidenceSummary?: string;
  ctaOverride?: string;
  recentHashtags?: string[];
}): Promise<PlatformMetadataBundle> {
  const profiles = BrandProfileService.listProfiles();
  const brand =
    (params.brandProfileId ? profiles.find((b) => b.id === params.brandProfileId) : null) ||
    profiles[0];
  const brandName = brand?.name || "TAZORIXX";
  const approvedOffer = brand?.approvedOffers?.[0];
  const cta = params.ctaOverride || approvedOffer || brand?.ctaPreferences || `DM ${brandName} for details`;
  const lang = params.language || brand?.preferredLanguage || "en";
  const category = params.category || "educational";
  const pts = (params.keyPoints || []).filter(Boolean);
  const subject = conciseSubject(params.topic, brandName);

  const deterministicFallback = (): Omit<PlatformMetadataBundle, "generationEngine"> => {
    const opening = buildLanguageOpening(lang, subject, category, brandName, params.headline);
    const bulletsText =
      pts.length > 0
        ? pts.map((p, i) => `${i + 1}. ${p}`).join("\n")
        : lang === "hi-en"
        ? `1. 3-second mein clear service value\n2. Fast mobile-first layout\n3. Direct WhatsApp & call button`
        : `1. Clear 3-second value proposition\n2. Fast mobile-first layout\n3. Direct WhatsApp & call CTA`;

    const igHashtags = buildConciseHashtags(
      brandName,
      brand?.industry || "Digital Marketing",
      category,
      params.recentHashtags || []
    );

    const searchKeywords = [
      subject,
      brandName,
      brand?.location || "India",
      "local business website",
      "digital marketing",
    ].filter(Boolean);

    return {
      instagram: {
        openingLine: opening,
        caption: `${opening}\n\n${bulletsText}\n\n${cta}`,
        hashtags: igHashtags,
        searchKeywords,
        cta,
        coverText: (params.headline || subject).slice(0, 48),
        altText: `${params.headline || subject} — ${category} graphic by ${brandName}`,
      },
      facebook: {
        headline: `${params.headline || subject} — ${brandName}`,
        postText: `${opening}\n\n${bulletsText}\n\n${cta}`,
        description: `${category.replace(/_/g, " ")} update by ${brandName} for ${brand?.targetAudience || "local businesses"}.`,
        hashtags: igHashtags.slice(0, 4),
        cta,
        link: brand?.website || undefined,
      },
      youtube: {
        title: `${params.headline || subject} | ${brandName}`.slice(0, 100),
        description: `${opening}\n\n${bulletsText}\n\n${cta}\n\n${igHashtags.slice(0, 3).join(" ")}`,
        tags: searchKeywords,
        hashtags: igHashtags.slice(0, 3),
        categoryId: "22",
        thumbnailText: (params.headline || subject).slice(0, 36),
        madeForKids: false,
        containsSyntheticMedia: true,
      },
    };
  };

  const synth = await synthesizeWithZeroCostAI({
    systemPrompt:
      "Generate grounded Instagram, Facebook, and YouTube metadata JSON. Write natural concise copy without repeating the full topic string or combining long hashtags. Never invent pricing, discounts, or testimonials.",
    userPrompt: `Brand: ${brandName}\nIndustry: ${brand?.industry || ""}\nAudience: ${brand?.targetAudience || ""}\nCategory: ${category}\nHeadline: ${params.headline || subject}\nTopic: ${subject}\nLanguage: ${lang}\nPoints: ${pts.join("; ")}\nApproved CTA: ${cta}`,
    deterministicFallback,
  });

  return {
    generationEngine: synth.engine,
    ...synth.data,
  };
}
