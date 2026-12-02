import {
  BrandProfileRecord,
  StoryboardScene,
  VideoFingerprint,
} from "@/lib/video/types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function safeHexColor(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-fA-F]{3,8}$/.test(value.trim()) ? value.trim() : fallback;
}

function safeFontFamily(value: string | undefined): string {
  const devanagari = "'Noto Sans Devanagari', 'Nirmala UI'";
  if (!value) return `${devanagari}, Inter, system-ui, sans-serif`;
  const cleaned = value.replace(/[^a-zA-Z0-9,\s_-]/g, "").trim();
  return cleaned ? `${devanagari}, ${cleaned}, system-ui, sans-serif` : `${devanagari}, Inter, system-ui, sans-serif`;
}

function safeMediaUrl(url: string | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith("data:image/") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return null;
}

/**
 * Generates a self-contained, single-file Bang Motion HTML composition
 * that exposes `window.OPENER = { W, H, DURATION, ready, seek(t), tl }`
 * for deterministic frame-by-frame capture without slide-deck patterns.
 */
export function buildBangMotionHtml(params: {
  title: string;
  brand: BrandProfileRecord;
  storyboard: StoryboardScene[];
  width: number;
  height: number;
  durationSeconds: number;
  fingerprint: VideoFingerprint;
  mediaDataUrls?: string[];
}): string {
  const {
    brand,
    storyboard,
    width,
    height,
    durationSeconds,
    fingerprint,
    mediaDataUrls = [],
  } = params;

  const scenesJson = safeScriptJson(
    storyboard.map((s) => ({
      label: s.label,
      start: s.startSec,
      end: s.endSec,
      headline: s.onScreenHeadline,
      narration: s.narration,
      cameraMotion: s.cameraMotion,
    }))
  );

  const primary = safeHexColor(brand.primaryColor, "#0f172a");
  const secondary = safeHexColor(brand.secondaryColor, "#38bdf8");
  const accent = safeHexColor(brand.accentColor, "#f59e0b");
  const fontFamily = safeFontFamily(brand.typography);
  const isPortrait = height > width;
  const safeMedia = safeMediaUrl(mediaDataUrls[0]);
  const mediaImgTag = safeMedia
    ? `<img id="brand-media" src="${escapeHtml(safeMedia)}" alt="Brand visual" />`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(params.title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: ${primary};
    font-family: ${fontFamily};
    color: #f8fafc;
  }
  #world {
    position: relative;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: radial-gradient(circle at 20% 20%, ${escapeHtml(secondary)}33, transparent 55%),
                radial-gradient(circle at 80% 80%, ${escapeHtml(accent)}29, transparent 50%),
                ${escapeHtml(primary)};
  }
  #camera-rig {
    position: absolute;
    inset: 0;
    transform-origin: center center;
    will-change: transform;
  }
  .orb {
    position: absolute;
    border-radius: 9999px;
    filter: blur(70px);
    opacity: 0.45;
    will-change: transform;
  }
  #orb-a {
    width: ${Math.round(width * 0.65)}px;
    height: ${Math.round(width * 0.65)}px;
    background: ${escapeHtml(secondary)};
    top: -10%;
    left: -15%;
  }
  #orb-b {
    width: ${Math.round(width * 0.55)}px;
    height: ${Math.round(width * 0.55)}px;
    background: ${escapeHtml(accent)};
    bottom: -12%;
    right: -10%;
  }
  #grid-layer {
    position: absolute;
    inset: -10%;
    background-image:
      linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px);
    background-size: 72px 72px;
    will-change: transform;
  }
  #svg-ring {
    position: absolute;
    width: ${Math.round(Math.min(width, height) * 0.72)}px;
    height: ${Math.round(Math.min(width, height) * 0.72)}px;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    opacity: 0.25;
  }
  #stage-frame {
    position: relative;
    z-index: 10;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: ${fingerprint === "editorial-split-journey" ? "flex-start" : "center"};
    padding: ${isPortrait ? "180px 120px 340px 72px" : "90px 140px 160px 140px"};
    text-align: ${fingerprint === "editorial-split-journey" ? "left" : "center"};
  }
  #creative-card {
    width: 100%;
    padding: ${fingerprint === "editorial-split-journey" ? "36px 36px 36px 40px" : fingerprint === "metric-spotlight-continuous" ? "40px" : "0px"};
    border-left: ${fingerprint === "editorial-split-journey" ? `10px solid ${escapeHtml(accent)}` : "none"};
    background: ${fingerprint === "metric-spotlight-continuous" ? "rgba(15, 23, 42, 0.72)" : fingerprint === "editorial-split-journey" ? "rgba(255, 255, 255, 0.05)" : "transparent"};
    border-radius: ${fingerprint === "kinetic-camera-world" ? "0px" : "24px"};
    border: ${fingerprint === "metric-spotlight-continuous" ? `2px solid ${escapeHtml(secondary)}55` : "none"};
  }
  #headline-word-wrap {
    display: flex;
    flex-wrap: wrap;
    justify-content: ${fingerprint === "editorial-split-journey" ? "flex-start" : "center"};
    gap: ${isPortrait ? "12px 16px" : "16px 22px"};
    max-width: ${isPortrait ? "880px" : "1480px"};
  }
  .k-word {
    display: inline-block;
    font-size: ${isPortrait ? "68px" : "82px"};
    font-weight: 800;
    line-height: 1.08;
    letter-spacing: -0.025em;
    color: #ffffff;
    text-shadow: 0 10px 36px rgba(0, 0, 0, 0.45);
    will-change: transform, opacity;
  }
  .k-word.highlight {
    color: ${escapeHtml(secondary)};
  }
  #sub-label {
    margin-top: 26px;
    display: inline-block;
    padding: 8px 18px;
    border-radius: 9999px;
    background: ${escapeHtml(accent)}22;
    border: 1px solid ${escapeHtml(accent)}66;
    font-size: ${isPortrait ? "24px" : "24px"};
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: ${escapeHtml(accent)};
    will-change: transform, opacity;
  }
  #media-portal {
    margin-top: 32px;
    width: ${isPortrait ? "640px" : "560px"};
    max-height: ${isPortrait ? "420px" : "320px"};
    border-radius: 24px;
    overflow: hidden;
    border: 2px solid rgba(255,255,255,0.18);
    box-shadow: 0 28px 80px rgba(0,0,0,0.45);
    display: ${mediaDataUrls.length > 0 ? "block" : "none"};
    will-change: transform, opacity;
  }
  #brand-media {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  #brand-header {
    position: absolute;
    top: ${isPortrait ? "120px" : "44px"};
    left: ${isPortrait ? "72px" : "140px"};
    right: ${isPortrait ? "120px" : "140px"};
    display: flex;
    justify-content: space-between;
    align-items: center;
    z-index: 20;
    font-size: 24px;
    font-weight: 700;
    color: rgba(248, 250, 252, 0.92);
  }
  .brand-pill {
    display: inline-flex;
    align-items: center;
    gap: 12px;
    padding: 10px 20px;
    border-radius: 9999px;
    background: rgba(15, 23, 42, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.16);
  }
  .brand-dot {
    width: 14px;
    height: 14px;
    border-radius: 9999px;
    background: ${escapeHtml(accent)};
  }
  #caption-bar {
    position: absolute;
    bottom: ${isPortrait ? "240px" : "76px"};
    left: ${isPortrait ? "72px" : "140px"};
    right: ${isPortrait ? "120px" : "140px"};
    z-index: 25;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px 12px;
    padding: 18px 24px;
    border-radius: 18px;
    background: rgba(2, 6, 23, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.14);
  }
  .cap-word {
    font-size: ${isPortrait ? "34px" : "30px"};
    font-weight: 700;
    line-height: 1.25;
    color: rgba(248, 250, 252, 0.65);
  }
  .cap-word.active {
    color: ${escapeHtml(accent)};
    transform: scale(1.06);
  }
  .cap-word.spoken {
    color: #ffffff;
  }
  #progress-bar {
    position: absolute;
    bottom: 0;
    left: 0;
    height: 8px;
    width: 0%;
    background: linear-gradient(90deg, ${escapeHtml(secondary)}, ${escapeHtml(accent)});
    z-index: 30;
  }
</style>
</head>
<body>
  <div id="world" data-fingerprint="${escapeHtml(fingerprint)}">
    <div id="camera-rig">
      <div id="grid-layer"></div>
      <div id="orb-a" class="orb"></div>
      <div id="orb-b" class="orb"></div>
      <svg id="svg-ring" viewBox="0 0 400 400" fill="none">
        <circle cx="200" cy="200" r="185" stroke="${escapeHtml(secondary)}" stroke-width="2" stroke-dasharray="18 14" />
        <circle cx="200" cy="200" r="140" stroke="${escapeHtml(accent)}" stroke-width="1.5" stroke-dasharray="8 12" />
      </svg>
    </div>

    <div id="brand-header">
      <span class="brand-pill"><span class="brand-dot"></span>${escapeHtml(brand.name)}</span>
      <span id="scene-counter" class="brand-pill"></span>
    </div>

    <div id="stage-frame">
      <div id="creative-card">
        <div id="headline-word-wrap"></div>
        <div id="sub-label"></div>
      </div>
      <div id="media-portal">${mediaImgTag}</div>
    </div>

    <div id="caption-bar"></div>
    <div id="progress-bar"></div>
  </div>

<script>
(function() {
  const W = ${width};
  const H = ${height};
  const DURATION = ${durationSeconds};
  const FINGERPRINT = ${safeScriptJson(fingerprint)};
  const SCENES = ${scenesJson};

  const rig = document.getElementById("camera-rig");
  const grid = document.getElementById("grid-layer");
  const orbA = document.getElementById("orb-a");
  const orbB = document.getElementById("orb-b");
  const ring = document.getElementById("svg-ring");
  const wordWrap = document.getElementById("headline-word-wrap");
  const subLabel = document.getElementById("sub-label");
  const mediaPortal = document.getElementById("media-portal");
  const sceneCounter = document.getElementById("scene-counter");
  const captionBar = document.getElementById("caption-bar");
  const progressBar = document.getElementById("progress-bar");

  let lastSceneIdx = -1;

  function easeOutCubic(x) {
    return 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  }

  function renderSceneText(sceneIdx) {
    const sc = SCENES[sceneIdx] || SCENES[0];
    if (!sc) return;
    wordWrap.innerHTML = "";
    const words = String(sc.headline || "").split(/\\s+/).filter(Boolean);
    words.forEach((w, i) => {
      const span = document.createElement("span");
      span.className = "k-word" + (i === words.length - 1 || i === 0 ? " highlight" : "");
      span.textContent = w;
      wordWrap.appendChild(span);
    });
    captionBar.innerHTML = "";
    const capWords = String(sc.narration || "").split(/\\s+/).filter(Boolean).slice(0, 18);
    capWords.forEach((w) => {
      const cSpan = document.createElement("span");
      cSpan.className = "cap-word";
      cSpan.textContent = w;
      captionBar.appendChild(cSpan);
    });
    subLabel.textContent = sc.label || "";
    sceneCounter.textContent = String(sceneIdx + 1).padStart(2, "0") + " / " + String(SCENES.length).padStart(2, "0");
  }

  function seek(t) {
    const clamped = Math.max(0, Math.min(DURATION, Number(t) || 0));
    const globalPct = DURATION > 0 ? clamped / DURATION : 0;

    // Find active scene
    let sceneIdx = SCENES.findIndex((s) => clamped >= s.start && clamped < s.end);
    if (sceneIdx === -1) sceneIdx = SCENES.length - 1;
    if (sceneIdx !== lastSceneIdx) {
      renderSceneText(sceneIdx);
      lastSceneIdx = sceneIdx;
    }

    const sc = SCENES[sceneIdx] || { start: 0, end: DURATION };
    const sceneDur = Math.max(0.1, sc.end - sc.start);
    const localT = Math.max(0, Math.min(1, (clamped - sc.start) / sceneDur));

    // Continuous world camera movement (anti-PPT law: camera never stops)
    const camScale = FINGERPRINT === "metric-spotlight-continuous"
      ? 1.04 + 0.14 * Math.sin(globalPct * Math.PI)
      : 1.0 + 0.16 * globalPct;
    const camPanX = Math.sin(globalPct * Math.PI * 2) * 32;
    const camPanY = Math.cos(globalPct * Math.PI * 2) * 24;
    rig.style.transform = \`translate3d(\${camPanX.toFixed(2)}px, \${camPanY.toFixed(2)}px, 0) scale(\${camScale.toFixed(4)})\`;

    grid.style.transform = \`translate3d(\${(-camPanX * 0.6).toFixed(2)}px, \${(-camPanY * 0.6).toFixed(2)}px, 0)\`;
    orbA.style.transform = \`translate3d(\${(globalPct * 140).toFixed(1)}px, \${(Math.sin(globalPct * 4) * 60).toFixed(1)}px, 0)\`;
    orbB.style.transform = \`translate3d(\${(-globalPct * 120).toFixed(1)}px, \${(Math.cos(globalPct * 4) * 50).toFixed(1)}px, 0)\`;
    ring.style.transform = \`translate(-50%, -50%) rotate(\${(globalPct * 180).toFixed(2)}deg) scale(\${(0.92 + 0.16 * localT).toFixed(3)})\`;

    // Kinetic per-word entrance inside the scene
    const wordEls = wordWrap.querySelectorAll(".k-word");
    wordEls.forEach((el, idx) => {
      const delay = idx * 0.06;
      const p = easeOutCubic((localT - delay) / 0.35);
      const y = (1 - p) * 44;
      const scale = 0.92 + 0.08 * p;
      el.style.opacity = p.toFixed(3);
      el.style.transform = \`translate3d(0, \${y.toFixed(2)}px, 0) scale(\${scale.toFixed(3)})\`;
    });

    const subP = easeOutCubic((localT - 0.15) / 0.35);
    subLabel.style.opacity = subP.toFixed(3);
    subLabel.style.transform = \`translate3d(0, \${((1 - subP) * 24).toFixed(2)}px, 0)\`;

    if (mediaPortal) {
      const mScale = 0.96 + 0.06 * localT;
      mediaPortal.style.opacity = Math.min(1, subP * 1.1).toFixed(3);
      mediaPortal.style.transform = \`scale(\${mScale.toFixed(4)})\`;
    }

    // Word-by-word active caption highlighting synchronized to scene progress
    const capEls = captionBar.querySelectorAll(".cap-word");
    if (capEls.length > 0) {
      const activeIdx = Math.min(capEls.length - 1, Math.floor(localT * capEls.length));
      capEls.forEach((el, idx) => {
        el.className = "cap-word" + (idx === activeIdx ? " active" : idx < activeIdx ? " spoken" : "");
      });
    }

    progressBar.style.width = (globalPct * 100).toFixed(2) + "%";
  }

  window.OPENER = {
    W,
    H,
    DURATION,
    ready: true,
    seek,
    tl: {
      pause: function() {},
      time: function(t) { seek(t); },
    },
  };

  // Initialize frame 0 immediately; autoplay loop only when not ?clean=1
  seek(0);
  const isClean = window.location.search.includes("clean=1");
  if (!isClean) {
    let startTs = null;
    function tick(now) {
      if (!startTs) startTs = now;
      const elapsed = ((now - startTs) / 1000) % DURATION;
      seek(elapsed);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
})();
</script>
</body>
</html>`;
}
