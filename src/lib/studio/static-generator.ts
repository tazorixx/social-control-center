import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { BrandProfileService } from "@/lib/video/brand-profile";
import { MediaService, MediaAssetRecord } from "@/lib/services/media";

export type StaticPresetSize = "1080x1080" | "1080x1350" | "1080x1920" | "1280x720";

export type StaticTemplateType =
  | "educational"
  | "promotional"
  | "product_showcase"
  | "service_showcase"
  | "website_showcase"
  | "comparison"
  | "checklist"
  | "faq"
  | "myth_vs_fact"
  | "announcement"
  | "quote_card"
  | "testimonial"
  | "before_after"
  | "seasonal"
  | "carousel_slide"
  | "story"
  | "reel_cover"
  | "youtube_thumbnail";

export type StaticDesignStyle =
  | "minimal_editorial"
  | "premium_promotional"
  | "bold_typography"
  | "split_layout"
  | "product_showcase"
  | "website_mockup"
  | "numbered_guide"
  | "comparison"
  | "infographic"
  | "modern_card"
  | "brand_announcement";

export interface GenerateStaticGraphicInput {
  brandProfileId?: string | null;
  topic: string;
  headline: string;
  subheadline?: string;
  bulletPoints?: string[];
  ctaText?: string;
  template?: StaticTemplateType;
  designStyle?: StaticDesignStyle;
  presetSize?: StaticPresetSize;
  format?: "jpeg" | "png";
  slideNumber?: number;
  totalSlides?: number;
  leftColumnTitle?: string;
  rightColumnTitle?: string;
  quoteAuthor?: string;
}

export interface DynamicCompositionSpec {
  brandProfileId?: string | null;
  topic: string;
  headline: string;
  subheadline?: string;
  points: string[];
  ctaText?: string;
  badgeText?: string;
  backgroundTreatment:
    | "radial-mesh"
    | "editorial-light"
    | "asymmetric-dark"
    | "split-duotone"
    | "diagonal-accent";
  layoutStructure:
    | "bento-grid"
    | "split-left-right"
    | "hero-top-cards-bottom"
    | "diagonal-spotlight"
    | "numbered-steps"
    | "comparison-split"
    | "infographic-flow"
    | "conceptual-metaphor";
  typographyScale: "bold-display" | "editorial-clean" | "compact-tech";
  decorativeShapes: "geometric-rings" | "grid-dots" | "accent-bars" | "geometric-metaphor" | "none";
  brandPlacement: "top-pill" | "footer-bar" | "corner-badge";
  ctaStyle: "solid-pill" | "outlined-banner" | "floating-tag";
  presetSize?: StaticPresetSize;
  format?: "jpeg" | "png";
}

export interface GenerateCarouselInput {
  brandProfileId?: string | null;
  topic: string;
  coverHeadline: string;
  coverSubheadline?: string;
  slides: Array<{
    headline: string;
    subheadline?: string;
    bulletPoints?: string[];
  }>;
  ctaHeadline: string;
  ctaText?: string;
  designStyle?: StaticDesignStyle;
  presetSize?: "1080x1350" | "1080x1080";
  format?: "jpeg" | "png";
}

function esc(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseDims(preset: StaticPresetSize): { width: number; height: number } {
  const [w, h] = preset.split("x").map(Number);
  return { width: w || 1080, height: h || 1350 };
}

export function selectDesignStyleForTemplate(template: StaticTemplateType): StaticDesignStyle {
  switch (template) {
    case "educational":
    case "checklist":
      return "numbered_guide";
    case "promotional":
    case "service_showcase":
      return "premium_promotional";
    case "product_showcase":
      return "product_showcase";
    case "website_showcase":
      return "website_mockup";
    case "comparison":
    case "myth_vs_fact":
    case "before_after":
      return "comparison";
    case "announcement":
    case "seasonal":
      return "brand_announcement";
    case "quote_card":
    case "testimonial":
      return "minimal_editorial";
    case "faq":
      return "split_layout";
    case "story":
      return "bold_typography";
    case "carousel_slide":
      return "modern_card";
    default:
      return "infographic";
  }
}

function buildDesignHtml(params: {
  width: number;
  height: number;
  template: StaticTemplateType;
  style: StaticDesignStyle;
  slideBadge: string;
  input: GenerateStaticGraphicInput;
  brand: {
    name: string;
    website?: string | null;
    industry?: string;
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
    typography?: string;
    ctaPreferences?: string;
    logoUrl?: string | null;
  };
}): string {
  const { width, height, template, style, slideBadge, input, brand } = params;
  const primary = brand.primaryColor || "#0f172a";
  const secondary = brand.secondaryColor || "#38bdf8";
  const accent = brand.accentColor || "#f59e0b";
  const fontStack = `${brand.typography || "Inter"}, 'Noto Sans Devanagari', 'Nirmala UI', system-ui, sans-serif`;
  const bullets = (input.bulletPoints || []).slice(0, 5);
  const isStory = height >= 1800;
  const isLight = style === "minimal_editorial" || style === "website_mockup";
  const bg = isLight ? "#f8fafc" : primary;
  const fg = isLight ? "#0f172a" : "#f8fafc";
  const mutedFg = isLight ? "#475569" : "rgba(248,250,252,0.78)";
  const cardBg = isLight ? "#ffffff" : "rgba(255,255,255,0.06)";
  const cardBorder = isLight ? "rgba(15,23,42,0.12)" : "rgba(255,255,255,0.14)";
  const ctaText = input.ctaText || brand.ctaPreferences || `Connect with ${brand.name}`;
  const paddingCss = isStory ? "220px 80px 260px" : width >= 1280 ? "56px 72px" : "72px 72px";

  const logoHtml =
    brand.logoUrl && /^https?:\/\//i.test(brand.logoUrl)
      ? `<img src="${esc(brand.logoUrl)}" alt="${esc(brand.name)}" style="height:32px;width:32px;border-radius:8px;object-fit:cover;" />`
      : `<span class="dot"></span>`;

  let bodyContent = "";

  if (style === "comparison") {
    const half = Math.ceil(bullets.length / 2);
    const leftItems = bullets.slice(0, half);
    const rightItems = bullets.slice(half);
    const leftTitle =
      input.leftColumnTitle ||
      (template === "myth_vs_fact" ? "MYTH" : template === "before_after" ? "BEFORE" : "WITHOUT STRATEGY");
    const rightTitle =
      input.rightColumnTitle ||
      (template === "myth_vs_fact" ? "FACT" : template === "before_after" ? "AFTER" : "WITH " + brand.name.toUpperCase());

    bodyContent = `
      <div class="compare-grid">
        <div class="compare-col left">
          <div class="col-head">${esc(leftTitle)}</div>
          ${leftItems.map((b) => `<div class="col-item">✕ ${esc(b)}</div>`).join("")}
        </div>
        <div class="compare-col right">
          <div class="col-head">${esc(rightTitle)}</div>
          ${rightItems.map((b) => `<div class="col-item">✓ ${esc(b)}</div>`).join("")}
        </div>
      </div>
    `;
  } else if (style === "website_mockup") {
    bodyContent = `
      <div class="browser-frame">
        <div class="browser-bar">
          <span class="b-dot red"></span><span class="b-dot yellow"></span><span class="b-dot green"></span>
          <span class="b-url">${esc(brand.website || `https://${brand.name.toLowerCase().replace(/[^a-z0-9]/g, "")}.in`)}</span>
        </div>
        <div class="browser-body">
          <div class="b-hero">${esc(input.subheadline || "Conversion-ready mobile & desktop experience")}</div>
          <div class="b-cards">
            ${bullets
              .map(
                (b, idx) =>
                  `<div class="b-card"><span class="b-num">0${idx + 1}</span><span>${esc(b)}</span></div>`
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
  } else if (style === "minimal_editorial" && (template === "quote_card" || template === "testimonial")) {
    bodyContent = `
      <div class="quote-box">
        <div class="quote-mark">“</div>
        <div class="quote-text">${esc(input.subheadline || bullets[0] || input.headline)}</div>
        ${input.quoteAuthor ? `<div class="quote-author">— ${esc(input.quoteAuthor)}</div>` : ""}
      </div>
    `;
  } else if (style === "split_layout") {
    bodyContent = `
      <div class="split-wrap">
        <div class="split-accent">
          <div class="split-kicker">${esc(input.topic)}</div>
          <div class="split-sub">${esc(input.subheadline || "")}</div>
        </div>
        <div class="cards">
          ${bullets
            .map(
              (b, idx) =>
                `<div class="card"><span class="num">${idx + 1}</span><span>${esc(b)}</span></div>`
            )
            .join("")}
        </div>
      </div>
    `;
  } else {
    bodyContent = `
      ${input.subheadline ? `<div class="sub">${esc(input.subheadline)}</div>` : ""}
      ${
        bullets.length > 0
          ? `<div class="cards">${bullets
              .map(
                (b, idx) =>
                  `<div class="card"><span class="num">${
                    template === "checklist" ? "✓" : idx + 1
                  }</span><span>${esc(b)}</span></div>`
              )
              .join("")}</div>`
          : ""
      }
    `;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    font-family: ${fontStack};
    background: ${bg};
    color: ${fg};
  }
  .canvas {
    position: relative;
    width: 100%;
    height: 100%;
    padding: ${paddingCss};
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    background: ${
      isLight
        ? `linear-gradient(160deg, #ffffff 0%, #f1f5f9 100%)`
        : style === "bold_typography"
        ? `linear-gradient(145deg, ${primary} 0%, #020617 100%)`
        : `radial-gradient(circle at 15% 15%, ${secondary}33, transparent 52%), radial-gradient(circle at 85% 85%, ${accent}2b, transparent 50%), ${primary}`
    };
  }
  .top-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 12px 24px;
    border-radius: 9999px;
    background: ${isLight ? "rgba(15,23,42,0.06)" : "rgba(255,255,255,0.08)"};
    border: 1px solid ${cardBorder};
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.04em;
  }
  .dot {
    width: 14px;
    height: 14px;
    border-radius: 9999px;
    background: ${accent};
  }
  .tag-pill {
    padding: 10px 20px;
    border-radius: 9999px;
    background: ${accent}22;
    border: 1px solid ${accent}66;
    color: ${isLight ? primary : accent};
    font-size: 19px;
    font-weight: 700;
    letter-spacing: 0.06em;
  }
  .main {
    display: flex;
    flex-direction: column;
    gap: ${isStory ? "32px" : "24px"};
  }
  h1 {
    font-size: ${
      width >= 1280 && height <= 720
        ? "54px"
        : style === "bold_typography"
        ? "74px"
        : isStory
        ? "68px"
        : "60px"
    };
    font-weight: 900;
    line-height: 1.08;
    letter-spacing: -0.025em;
    color: ${fg};
  }
  .sub {
    font-size: 28px;
    line-height: 1.35;
    color: ${isLight ? primary : secondary};
    font-weight: 600;
  }
  .cards {
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin-top: 6px;
  }
  .card {
    display: flex;
    align-items: flex-start;
    gap: 18px;
    padding: 20px 24px;
    border-radius: 20px;
    background: ${cardBg};
    border: 1px solid ${cardBorder};
    border-left: 8px solid ${secondary};
    font-size: 26px;
    line-height: 1.32;
    font-weight: 600;
  }
  .num {
    min-width: 42px;
    height: 42px;
    border-radius: 12px;
    background: ${accent};
    color: #0f172a;
    font-weight: 900;
    font-size: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .compare-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 20px;
  }
  .compare-col {
    padding: 24px;
    border-radius: 20px;
    background: ${cardBg};
    border: 1px solid ${cardBorder};
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .compare-col.left { border-top: 6px solid #ef4444; }
  .compare-col.right { border-top: 6px solid #10b981; }
  .col-head {
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.05em;
  }
  .col-item {
    font-size: 23px;
    line-height: 1.35;
    color: ${fg};
  }
  .browser-frame {
    border-radius: 20px;
    overflow: hidden;
    border: 1px solid rgba(15,23,42,0.16);
    background: #ffffff;
    box-shadow: 0 20px 45px rgba(15,23,42,0.12);
  }
  .browser-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 18px;
    background: #e2e8f0;
  }
  .b-dot { width: 12px; height: 12px; border-radius: 9999px; display: inline-block; }
  .b-dot.red { background: #ef4444; }
  .b-dot.yellow { background: #f59e0b; }
  .b-dot.green { background: #10b981; }
  .b-url {
    margin-left: 10px;
    font-size: 18px;
    color: #334155;
    font-weight: 600;
  }
  .browser-body { padding: 24px; display: flex; flex-direction: column; gap: 14px; }
  .b-hero { font-size: 25px; font-weight: 700; color: #0f172a; }
  .b-cards { display: flex; flex-direction: column; gap: 12px; }
  .b-card {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 14px 18px;
    border-radius: 12px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    font-size: 22px;
    font-weight: 600;
    color: #0f172a;
  }
  .b-num {
    font-weight: 900;
    color: ${primary};
    background: ${accent};
    padding: 4px 10px;
    border-radius: 8px;
  }
  .quote-box {
    padding: 36px;
    border-radius: 24px;
    background: #ffffff;
    border: 1px solid rgba(15,23,42,0.12);
    border-left: 10px solid ${accent};
  }
  .quote-mark { font-size: 72px; line-height: 0.8; color: ${accent}; font-weight: 900; }
  .quote-text { font-size: 32px; line-height: 1.4; font-weight: 700; color: #0f172a; margin-top: 10px; }
  .quote-author { margin-top: 18px; font-size: 22px; font-weight: 700; color: #475569; }
  .split-wrap { display: flex; flex-direction: column; gap: 18px; }
  .split-accent {
    padding: 20px 24px;
    border-radius: 16px;
    background: ${secondary}22;
    border: 1px solid ${secondary}55;
  }
  .split-kicker { font-size: 20px; font-weight: 800; color: ${secondary}; text-transform: uppercase; }
  .split-sub { font-size: 24px; font-weight: 600; margin-top: 6px; }
  .footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-top: 20px;
    border-top: 1px solid ${cardBorder};
  }
  .cta {
    padding: 15px 26px;
    border-radius: 14px;
    background: ${accent};
    color: #0f172a;
    font-size: 22px;
    font-weight: 800;
  }
  .site {
    font-size: 21px;
    color: ${mutedFg};
    font-weight: 600;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="top-row">
      <div class="brand-pill">${logoHtml}${esc(brand.name)}</div>
      <div class="tag-pill">${esc(slideBadge)}</div>
    </div>
    <div class="main">
      <h1>${esc(input.headline)}</h1>
      ${bodyContent}
    </div>
    <div class="footer">
      <div class="cta">${esc(ctaText)}</div>
      <div class="site">${esc(brand.website || brand.industry || "")}</div>
    </div>
  </div>
</body>
</html>`;
}

export function validateAndFixCompositionSpec(spec: DynamicCompositionSpec): {
  spec: DynamicCompositionSpec;
  corrections: string[];
} {
  const corrections: string[] = [];
  const fixed: DynamicCompositionSpec = { ...spec };

  if (fixed.headline.length > 96) {
    fixed.headline = fixed.headline.slice(0, 93).replace(/\s+\S*$/, "") + "...";
    corrections.push("Clamped headline to 96 chars to prevent mobile text overflow.");
  }
  if (fixed.subheadline && fixed.subheadline.length > 120) {
    fixed.subheadline = fixed.subheadline.slice(0, 117).replace(/\s+\S*$/, "") + "...";
    corrections.push("Clamped subheadline to 120 chars for visual hierarchy.");
  }
  const cleanPoints = (fixed.points || [])
    .map((p) => String(p || "").trim())
    .filter(Boolean)
    .slice(0, 4)
    .map((p) => {
      if (p.length > 85) {
        corrections.push("Shortened bullet point to 85 chars for card readability.");
        return p.slice(0, 82).replace(/\s+\S*$/, "") + "...";
      }
      return p;
    });
  fixed.points = cleanPoints;

  if (!fixed.ctaText || !fixed.ctaText.trim()) {
    fixed.ctaText = "DM for a free consultation";
    corrections.push("Injected fallback CTA to preserve conversion focus.");
  }
  return { spec: fixed, corrections };
}

export class StaticContentGenerator {
  static async generateDynamicComposition(inputSpec: DynamicCompositionSpec): Promise<{
    asset: MediaAssetRecord;
    width: number;
    height: number;
    spec: DynamicCompositionSpec;
    corrections: string[];
  }> {
    const { spec, corrections } = validateAndFixCompositionSpec(inputSpec);
    const preset: StaticPresetSize = spec.presetSize || "1080x1350";
    const { width, height } = parseDims(preset);
    const format = spec.format || "jpeg";
    const profiles = BrandProfileService.listProfiles();
    const brand =
      (spec.brandProfileId ? profiles.find((b) => b.id === spec.brandProfileId) : null) ||
      profiles[0] || {
        id: "default",
        name: "TAZORIXX",
        description: "Digital solutions for local businesses",
        website: "",
        industry: "Digital Marketing",
        primaryColor: "#0f172a",
        secondaryColor: "#38bdf8",
        accentColor: "#f59e0b",
        logoUrl: null,
        typography: "Inter, sans-serif",
        ctaPreferences: "DM for details",
      };

    const primary = brand.primaryColor || "#0f172a";
    const secondary = brand.secondaryColor || "#38bdf8";
    const accent = brand.accentColor || "#f59e0b";
    const isLight = spec.backgroundTreatment === "editorial-light";
    const fg = isLight ? "#0f172a" : "#f8fafc";
    const muted = isLight ? "#475569" : "rgba(248,250,252,0.78)";
    const points = (spec.points || []).slice(0, 4);
    const headline = spec.headline.slice(0, 96);
    const ctaText = (spec.ctaText || brand.ctaPreferences || `Connect with ${brand.name}`).slice(0, 64);

    const bgCss =
      spec.backgroundTreatment === "editorial-light"
        ? "linear-gradient(155deg, #ffffff 0%, #f1f5f9 100%)"
        : spec.backgroundTreatment === "asymmetric-dark"
        ? `radial-gradient(circle at 88% 14%, ${accent}38 0%, transparent 45%), radial-gradient(circle at 10% 88%, ${secondary}2c 0%, transparent 50%), #020617`
        : spec.backgroundTreatment === "split-duotone"
        ? `linear-gradient(115deg, ${primary} 0%, ${primary} 52%, #020617 52%, #020617 100%)`
        : spec.backgroundTreatment === "diagonal-accent"
        ? `linear-gradient(135deg, ${primary} 0%, #0f172a 72%, ${accent}33 100%)`
        : `radial-gradient(circle at 20% 20%, ${secondary}33, transparent 50%), ${primary}`;

    const decoHtml =
      spec.decorativeShapes === "geometric-rings"
        ? `<div style="position:absolute;top:-90px;right:-90px;width:360px;height:360px;border-radius:9999px;border:2px solid ${accent}44;pointer-events:none;"></div>
           <div style="position:absolute;top:-40px;right:-40px;width:240px;height:240px;border-radius:9999px;border:2px dashed ${secondary}44;pointer-events:none;"></div>`
        : spec.decorativeShapes === "grid-dots"
        ? `<div style="position:absolute;inset:0;background-image:radial-gradient(${isLight ? "rgba(15,23,42,0.10)" : "rgba(255,255,255,0.08)"} 1.5px, transparent 1.5px);background-size:28px 28px;pointer-events:none;"></div>`
        : spec.decorativeShapes === "accent-bars"
        ? `<div style="position:absolute;left:0;top:140px;width:14px;height:220px;background:${accent};border-radius:0 8px 8px 0;"></div>`
        : spec.decorativeShapes === "geometric-metaphor"
        ? `<svg width="320" height="320" viewBox="0 0 320 320" style="position:absolute;right:40px;top:90px;opacity:0.22;pointer-events:none;">
             <circle cx="160" cy="160" r="120" fill="none" stroke="${secondary}" stroke-width="3" stroke-dasharray="10 8"/>
             <polygon points="160,55 245,215 75,215" fill="none" stroke="${accent}" stroke-width="4"/>
             <circle cx="160" cy="160" r="24" fill="${accent}"/>
           </svg>`
        : "";

    const bodyHtml =
      spec.layoutStructure === "bento-grid"
        ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
            ${points
              .map(
                (p, i) => `
              <div style="padding:24px;border-radius:22px;background:${isLight ? "#ffffff" : "rgba(255,255,255,0.07)"};border:1px solid ${isLight ? "rgba(15,23,42,0.1)" : "rgba(255,255,255,0.14)"};display:flex;flex-direction:column;gap:10px;${i === 0 && points.length === 3 ? "grid-column:1 / -1;border-left:8px solid " + accent + ";" : ""}">
                <span style="font-size:16px;font-weight:800;color:${accent};letter-spacing:0.08em;">0${i + 1}</span>
                <span style="font-size:26px;font-weight:700;line-height:1.3;color:${fg};">${esc(p)}</span>
              </div>`
              )
              .join("")}
          </div>`
        : spec.layoutStructure === "split-left-right"
        ? `<div style="display:grid;grid-template-columns:0.88fr 1.12fr;gap:24px;align-items:stretch;">
            <div style="padding:28px;border-radius:24px;background:${primary};color:#f8fafc;display:flex;flex-direction:column;justify-content:space-between;">
              <div style="font-size:18px;font-weight:800;color:${accent};letter-spacing:0.08em;">${esc(spec.badgeText || "KEY INSIGHT")}</div>
              <div style="font-size:28px;font-weight:700;line-height:1.35;">${esc(spec.subheadline || spec.topic)}</div>
              <div style="font-size:18px;color:${secondary};font-weight:700;">${esc(brand.website || brand.name)}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:14px;justify-content:center;">
              ${points
                .map(
                  (p, i) => `
                <div style="padding:20px 22px;border-radius:18px;background:#ffffff;border:1px solid rgba(15,23,42,0.1);border-left:6px solid ${secondary};display:flex;gap:14px;align-items:flex-start;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
                  <span style="min-width:36px;height:36px;border-radius:10px;background:${accent};color:#0f172a;font-weight:900;font-size:18px;display:flex;align-items:center;justify-content:center;">${i + 1}</span>
                  <span style="font-size:23px;font-weight:600;line-height:1.32;color:#0f172a;">${esc(p)}</span>
                </div>`
                )
                .join("")}
            </div>
          </div>`
        : spec.layoutStructure === "infographic-flow" || spec.layoutStructure === "conceptual-metaphor"
        ? `<div style="display:flex;flex-direction:column;gap:14px;">
            ${spec.subheadline ? `<div style="font-size:26px;color:${isLight ? primary : secondary};font-weight:700;">${esc(spec.subheadline)}</div>` : ""}
            <div style="display:flex;flex-direction:column;gap:12px;">
              ${points
                .map(
                  (p, i) => `
                <div style="display:flex;align-items:center;gap:18px;padding:22px 26px;border-radius:20px;background:${isLight ? "#ffffff" : "rgba(255,255,255,0.07)"};border:1px solid ${isLight ? "rgba(15,23,42,0.12)" : "rgba(255,255,255,0.16)"};border-left:8px solid ${i % 2 === 0 ? accent : secondary};">
                  <div style="min-width:52px;height:52px;border-radius:14px;background:${i % 2 === 0 ? accent : secondary};color:#0f172a;font-weight:900;font-size:22px;display:flex;align-items:center;justify-content:center;">0${i + 1}</div>
                  <div style="font-size:25px;font-weight:700;line-height:1.3;color:${fg};">${esc(p)}</div>
                </div>`
                )
                .join("")}
            </div>
          </div>`
        : spec.layoutStructure === "comparison-split"
        ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:18px;">
            <div style="padding:24px;border-radius:20px;background:${isLight ? "#fff1f2" : "rgba(239,68,68,0.12)"};border-top:6px solid #ef4444;display:flex;flex-direction:column;gap:12px;">
              <div style="font-size:20px;font-weight:900;color:#ef4444;">WITHOUT STRATEGY</div>
              ${points.slice(0, 2).map((p) => `<div style="font-size:22px;font-weight:600;color:${fg};">✕ ${esc(p)}</div>`).join("")}
            </div>
            <div style="padding:24px;border-radius:20px;background:${isLight ? "#ecfdf5" : "rgba(16,185,129,0.12)"};border-top:6px solid #10b981;display:flex;flex-direction:column;gap:12px;">
              <div style="font-size:20px;font-weight:900;color:#10b981;">WITH ${esc(brand.name.toUpperCase())}</div>
              ${points.slice(2, 4).map((p) => `<div style="font-size:22px;font-weight:600;color:${fg};">✓ ${esc(p)}</div>`).join("")}
            </div>
          </div>`
        : `<div style="display:flex;flex-direction:column;gap:16px;">
            ${spec.subheadline ? `<div style="font-size:28px;color:${isLight ? primary : secondary};font-weight:600;">${esc(spec.subheadline)}</div>` : ""}
            ${points
              .map(
                (p, i) => `
              <div style="padding:20px 24px;border-radius:18px;background:${isLight ? "#ffffff" : "rgba(255,255,255,0.06)"};border:1px solid ${isLight ? "rgba(15,23,42,0.12)" : "rgba(255,255,255,0.14)"};display:flex;gap:16px;align-items:center;">
                <span style="min-width:40px;height:40px;border-radius:12px;background:${accent};color:#0f172a;font-weight:900;font-size:20px;display:flex;align-items:center;justify-content:center;">${i + 1}</span>
                <span style="font-size:25px;font-weight:600;color:${fg};">${esc(p)}</span>
              </div>`
              )
              .join("")}
          </div>`;

    const h1Size =
      spec.typographyScale === "bold-display"
        ? "68px"
        : spec.typographyScale === "compact-tech"
        ? "54px"
        : "60px";

    const ctaHtml =
      spec.ctaStyle === "outlined-banner"
        ? `<div style="padding:14px 24px;border-radius:14px;border:2px solid ${isLight ? primary : accent};color:${isLight ? primary : accent};font-size:22px;font-weight:800;">${esc(ctaText)}</div>`
        : `<div style="padding:16px 28px;border-radius:9999px;background:${accent};color:#0f172a;font-size:22px;font-weight:800;">${esc(ctaText)}</div>`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;width:${width}px;height:${height}px;overflow:hidden;font-family:${brand.typography || "Inter"},'Noto Sans Devanagari','Nirmala UI',system-ui,sans-serif;color:${fg};">
  <div style="position:relative;width:100%;height:100%;padding:72px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;background:${bgCss};">
    ${decoHtml}
    <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;">
      <div style="display:inline-flex;align-items:center;gap:10px;padding:10px 22px;border-radius:9999px;background:${isLight ? "rgba(15,23,42,0.06)" : "rgba(255,255,255,0.08)"};border:1px solid ${isLight ? "rgba(15,23,42,0.14)" : "rgba(255,255,255,0.16)"};font-size:21px;font-weight:800;">
        <span style="width:12px;height:12px;border-radius:9999px;background:${accent};display:inline-block;"></span>${esc(brand.name)}
      </div>
      <div style="padding:10px 18px;border-radius:9999px;background:${accent}22;border:1px solid ${accent}66;color:${isLight ? primary : accent};font-size:18px;font-weight:800;letter-spacing:0.06em;">
        ${esc((spec.badgeText || spec.layoutStructure).toUpperCase())}
      </div>
    </div>
    <div style="position:relative;z-index:2;display:flex;flex-direction:column;gap:26px;">
      <h1 style="margin:0;font-size:${h1Size};font-weight:900;line-height:1.08;letter-spacing:-0.025em;color:${fg};">${esc(headline)}</h1>
      ${bodyHtml}
    </div>
    <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;padding-top:18px;border-top:1px solid ${isLight ? "rgba(15,23,42,0.12)" : "rgba(255,255,255,0.14)"};">
      ${ctaHtml}
      <div style="font-size:20px;font-weight:600;color:${muted};">${esc(brand.website || brand.industry || "")}</div>
    </div>
  </div>
</body>
</html>`;

    const tmpDir = path.resolve(process.cwd(), "data", "tmp_static_renders");
    fs.mkdirSync(tmpDir, { recursive: true });
    const tmpHtml = path.join(tmpDir, `${randomUUID()}.html`);
    fs.writeFileSync(tmpHtml, html, "utf8");

    const browser = await chromium.launch({ headless: true });
    let buffer: Buffer;
    try {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      await page.goto(`file://${tmpHtml.replace(/\\/g, "/")}`, { waitUntil: "domcontentloaded" });
      buffer = await page.screenshot({
        type: format,
        quality: format === "jpeg" ? 94 : undefined,
        clip: { x: 0, y: 0, width, height },
      });
    } finally {
      await browser.close().catch(() => undefined);
      try {
        fs.rmSync(tmpHtml, { force: true });
      } catch {
        /* ignore */
      }
    }

    const ext = format === "jpeg" ? "jpg" : "png";
    const asset = await MediaService.uploadMedia({
      buffer,
      fileName: `${brand.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}-dynamic-${spec.layoutStructure}-${preset}.${ext}`,
      mimeType: format === "jpeg" ? "image/jpeg" : "image/png",
      altText: `${headline} — ${brand.name}`,
      tags: ["static-generated", "dynamic-composition", spec.layoutStructure, spec.backgroundTreatment, preset],
      width,
      height,
    });

    return { asset, width, height, spec, corrections };
  }

  static async generateGraphic(input: GenerateStaticGraphicInput): Promise<{
    asset: MediaAssetRecord;
    width: number;
    height: number;
    template: StaticTemplateType;
    designStyle: StaticDesignStyle;
  }> {
    const preset: StaticPresetSize = input.presetSize || "1080x1350";
    const { width, height } = parseDims(preset);
    const template: StaticTemplateType = input.template || "educational";
    const designStyle: StaticDesignStyle = input.designStyle || selectDesignStyleForTemplate(template);
    const format = input.format || "jpeg";

    const profiles = BrandProfileService.listProfiles();
    const brand =
      (input.brandProfileId ? profiles.find((b) => b.id === input.brandProfileId) : null) ||
      profiles[0] || {
        id: "default",
        name: "TAZORIXX",
        description: "Digital solutions for local businesses",
        website: "",
        industry: "Digital Marketing",
        targetAudience: "Indian local business owners",
        brandVoice: "Clear and practical",
        primaryColor: "#0f172a",
        secondaryColor: "#38bdf8",
        accentColor: "#f59e0b",
        logoUrl: null,
        typography: "Inter, sans-serif",
        ctaPreferences: "Message us for details",
      };

    const slideBadge =
      input.slideNumber && input.totalSlides
        ? `${String(input.slideNumber).padStart(2, "0")} / ${String(input.totalSlides).padStart(2, "0")}`
        : template.replace(/_/g, " ").toUpperCase();

    const html = buildDesignHtml({
      width,
      height,
      template,
      style: designStyle,
      slideBadge,
      input,
      brand,
    });

    const tmpDir = path.resolve(process.cwd(), "data", "tmp_static_renders");
    fs.mkdirSync(tmpDir, { recursive: true });
    const tmpHtml = path.join(tmpDir, `${randomUUID()}.html`);
    fs.writeFileSync(tmpHtml, html, "utf8");

    const browser = await chromium.launch({ headless: true });
    let buffer: Buffer;
    try {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
      await page.goto(`file://${tmpHtml.replace(/\\/g, "/")}`, { waitUntil: "domcontentloaded" });
      buffer = await page.screenshot({
        type: format,
        quality: format === "jpeg" ? 94 : undefined,
        clip: { x: 0, y: 0, width, height },
      });
    } finally {
      await browser.close().catch(() => undefined);
      try {
        fs.rmSync(tmpHtml, { force: true });
      } catch {
        /* ignore */
      }
    }

    if (!buffer || buffer.byteLength < 1024) {
      throw new Error("Generated static graphic buffer is empty or invalid.");
    }

    const ext = format === "jpeg" ? "jpg" : "png";
    const slidePart = input.slideNumber ? `-slide-${input.slideNumber}` : "";
    const asset = await MediaService.uploadMedia({
      buffer,
      fileName: `${brand.name.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${template}${slidePart}-${preset}.${ext}`,
      mimeType: format === "jpeg" ? "image/jpeg" : "image/png",
      altText: `${input.headline} — ${brand.name}`,
      tags: ["static-generated", template, designStyle, preset],
      width,
      height,
    });

    return { asset, width, height, template, designStyle };
  }

  static async generateCarousel(input: GenerateCarouselInput): Promise<{
    slideAssets: MediaAssetRecord[];
    totalSlides: number;
    designStyle: StaticDesignStyle;
  }> {
    const middleSlides = input.slides || [];
    const totalSlides = 2 + middleSlides.length;
    const designStyle = input.designStyle || "modern_card";
    const presetSize = input.presetSize || "1080x1350";
    const format = input.format || "jpeg";

    const slideAssets: MediaAssetRecord[] = [];

    // Slide 1: Cover Hook
    const cover = await this.generateGraphic({
      brandProfileId: input.brandProfileId,
      topic: input.topic,
      headline: input.coverHeadline,
      subheadline: input.coverSubheadline || "Swipe to see the complete breakdown ->",
      bulletPoints: [],
      ctaText: "Swipe ->",
      template: "carousel_slide",
      designStyle,
      presetSize,
      format,
      slideNumber: 1,
      totalSlides,
    });
    slideAssets.push(cover.asset);

    // Middle slides
    for (let i = 0; i < middleSlides.length; i++) {
      const s = middleSlides[i];
      const mid = await this.generateGraphic({
        brandProfileId: input.brandProfileId,
        topic: input.topic,
        headline: s.headline,
        subheadline: s.subheadline,
        bulletPoints: s.bulletPoints || [],
        ctaText: "Keep swiping ->",
        template: "carousel_slide",
        designStyle,
        presetSize,
        format,
        slideNumber: i + 2,
        totalSlides,
      });
      slideAssets.push(mid.asset);
    }

    // Final CTA slide
    const cta = await this.generateGraphic({
      brandProfileId: input.brandProfileId,
      topic: input.topic,
      headline: input.ctaHeadline,
      subheadline: "Save this post for your team and reach out if you want help implementing it.",
      bulletPoints: [],
      ctaText: input.ctaText,
      template: "carousel_slide",
      designStyle,
      presetSize,
      format,
      slideNumber: totalSlides,
      totalSlides,
    });
    slideAssets.push(cta.asset);

    return { slideAssets, totalSlides, designStyle };
  }
}
