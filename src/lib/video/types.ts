export type VideoPlatform = "instagram" | "facebook" | "youtube" | "linkedin";
export type VideoLanguage = "en" | "hi" | "mr" | "hi-en";
export type VideoFingerprint =
  | "kinetic-camera-world"
  | "editorial-split-journey"
  | "metric-spotlight-continuous";

export interface VideoExportPreset {
  id: string;
  label: string;
  platform: VideoPlatform;
  aspectRatio: "9:16" | "4:5" | "1:1" | "16:9";
  width: number;
  height: number;
  fps: number;
  maxDurationSeconds: number;
  videoBitrate: string;
  audioBitrate: string;
}

export const VIDEO_EXPORT_PRESETS: VideoExportPreset[] = [
  {
    id: "instagram-reels",
    label: "Instagram Reels (9:16)",
    platform: "instagram",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    fps: 30,
    maxDurationSeconds: 90,
    videoBitrate: "4M",
    audioBitrate: "128k",
  },
  {
    id: "instagram-feed-portrait",
    label: "Instagram Feed Portrait (4:5)",
    platform: "instagram",
    aspectRatio: "4:5",
    width: 1080,
    height: 1350,
    fps: 30,
    maxDurationSeconds: 60,
    videoBitrate: "3.5M",
    audioBitrate: "128k",
  },
  {
    id: "instagram-feed-square",
    label: "Instagram Feed Square (1:1)",
    platform: "instagram",
    aspectRatio: "1:1",
    width: 1080,
    height: 1080,
    fps: 30,
    maxDurationSeconds: 60,
    videoBitrate: "3M",
    audioBitrate: "128k",
  },
  {
    id: "facebook-reels",
    label: "Facebook Reels (9:16)",
    platform: "facebook",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    fps: 30,
    maxDurationSeconds: 90,
    videoBitrate: "4M",
    audioBitrate: "128k",
  },
  {
    id: "facebook-feed",
    label: "Facebook Feed Video (16:9)",
    platform: "facebook",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    fps: 30,
    maxDurationSeconds: 240,
    videoBitrate: "5M",
    audioBitrate: "128k",
  },
  {
    id: "youtube-shorts",
    label: "YouTube Shorts (9:16)",
    platform: "youtube",
    aspectRatio: "9:16",
    width: 1080,
    height: 1920,
    fps: 30,
    maxDurationSeconds: 60,
    videoBitrate: "5M",
    audioBitrate: "192k",
  },
  {
    id: "youtube-standard",
    label: "YouTube Standard (16:9)",
    platform: "youtube",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    fps: 30,
    maxDurationSeconds: 600,
    videoBitrate: "6M",
    audioBitrate: "192k",
  },
  {
    id: "linkedin-feed",
    label: "LinkedIn Feed Video (16:9)",
    platform: "linkedin",
    aspectRatio: "16:9",
    width: 1920,
    height: 1080,
    fps: 30,
    maxDurationSeconds: 300,
    videoBitrate: "4.5M",
    audioBitrate: "128k",
  },
];

export function getPresetById(presetId: string): VideoExportPreset {
  return (
    VIDEO_EXPORT_PRESETS.find((p) => p.id === presetId) ??
    VIDEO_EXPORT_PRESETS[0]
  );
}

export interface BrandProfileRecord {
  id: string;
  name: string;
  description: string;
  website: string | null;
  industry: string;
  targetAudience: string;
  brandVoice: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  logoUrl: string | null;
  typography: string;
  preferredDirection: VideoFingerprint;
  forbiddenClaims: string[];
  ctaPreferences: string;
  socialProfiles: Record<string, string>;
  approvedMediaIds: string[];
  location: string;
  preferredLanguage: VideoLanguage;
  competitors: string[];
  productsServices: string[];
  marketingObjectives: string[];
  contactInfo: Record<string, string>;
  approvedOffers: string[];
  approvedPricing: string[];
  approvedTestimonials: string[];
  contentPillars: string[];
  visualStyle: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoryboardScene {
  id: string;
  index: number;
  label: string;
  startSec: number;
  endSec: number;
  narration: string;
  onScreenHeadline: string;
  visualFocus: string;
  cameraMotion: string;
}

export interface VideoConceptCandidate {
  id: string;
  title: string;
  angle: string;
  fingerprint: VideoFingerprint;
  rationale: string;
}

export interface VideoQualityReport {
  passed: boolean;
  antiPptPassed: boolean;
  forbiddenClaimsClean: boolean;
  streamVerified: boolean;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  keyframePaths: string[];
  checkedAt: string;
}

export interface VideoProjectRecord {
  id: string;
  brandProfileId: string | null;
  trendId: string | null;
  title: string;
  platform: VideoPlatform;
  presetId: string;
  aspectRatio: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  language: VideoLanguage;
  styleDirection: VideoFingerprint;
  styleApproved: boolean;
  conceptCandidates: VideoConceptCandidate[];
  selectedConcept: VideoConceptCandidate;
  hooks: string[];
  selectedHook: string;
  scriptText: string;
  storyboard: StoryboardScene[];
  htmlSource: string;
  audioPath: string | null;
  subtitleSrt: string | null;
  mp4Path: string | null;
  thumbnailPath: string | null;
  qualityReport: VideoQualityReport;
  researchSources: string[];
  aiUsage: {
    provider: string;
    model: string;
    requests: number;
    estimatedCostUsd: number;
    fallbackUsed: boolean;
  };
  status: "DRAFT" | "STYLE_PENDING" | "READY_FOR_REVIEW" | "APPROVED" | "REJECTED";
  contentStudioPostId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type VideoJobStatus =
  | "PENDING"
  | "RESEARCHING"
  | "SCRIPTING"
  | "STORYBOARDING"
  | "ASSET_PREPARATION"
  | "RENDERING"
  | "QUALITY_CHECK"
  | "READY_FOR_REVIEW"
  | "APPROVED"
  | "FAILED"
  | "CANCELLED";

export interface VideoJobRecord {
  id: string;
  videoProjectId: string;
  status: VideoJobStatus;
  progressPct: number;
  attemptsCount: number;
  maxAttempts: number;
  idempotencyKey: string;
  lockedBy: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
