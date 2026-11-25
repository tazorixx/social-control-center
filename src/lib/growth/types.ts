export type GrowthPlatform = "instagram" | "facebook" | "youtube" | "linkedin" | "reddit" | "web";
export type TrendSaturationStatus = "EMERGING" | "RISING" | "PEAK" | "DECLINING";

export type HookCategory =
  | "curiosity"
  | "problem_solution"
  | "educational"
  | "storytelling"
  | "contrarian"
  | "emotional"
  | "question"
  | "mistake"
  | "before_after"
  | "number"
  | "urgency";

export type GrowthAgentName =
  | "trend-discovery"
  | "viral-content"
  | "community-research"
  | "hook-strategist"
  | "competitor-intelligence"
  | "growth-strategist";

export interface ResearchQueryInput {
  niche: string;
  industry?: string;
  targetAudience: string;
  platforms?: GrowthPlatform[];
  geo?: string;
  referenceUrls?: string[];
  forceRefresh?: boolean;
}

export interface TrendReportItem {
  id: string;
  trendName: string;
  platform: GrowthPlatform;
  industry: string;
  niche: string;
  contentFormat: string;
  evidenceUrl: string;
  sourceName: string;
  discoveredAt: string;
  publishedOrPeriod: string;
  growthEvidence: string;
  competitionLevel: "LOW" | "MEDIUM" | "HIGH";
  saturationStatus: TrendSaturationStatus;
  brandRelevance: string;
  suggestedOpportunity: string;
  confidenceScore: number;
  verifiedObservations: string[];
  aiInterpretation: string;
}

export interface ViralContentAnalysis {
  id: string;
  sourceUrl: string;
  platform: GrowthPlatform;
  contentFormat: string;
  topic: string;
  openingHook: string;
  videoStructure: string;
  storytellingPattern: string;
  durationSeconds: number | null;
  editingStyle: string;
  thumbnailDesign: string;
  captionStructure: string;
  ctaStrategy: string;
  observedMetrics: Record<string, string | number> | "Data unavailable";
  postedAt: string;
  audienceRelevance: string;
  whyItWorked: string;
  reusableTechniques: string[];
  originalOpportunity: string;
  confidenceScore: number;
}

export interface CommunityReportItem {
  id: string;
  name: string;
  platform: GrowthPlatform;
  officialUrl: string;
  topicNiche: string;
  targetAudience: string;
  memberCountEstimate: string;
  activityIndicator: string;
  communityRules: string;
  promoRestrictions: string;
  businessRelevance: string;
  participationStrategy: string;
  opportunities: string[];
}

export interface HookConceptItem {
  id: string;
  category: HookCategory;
  hookText: string;
  alternativeHooks: string[];
  headlineOptions: string[];
  structureTemplate: string;
  visualDirection: string;
  captionTemplate: string;
  ctaTemplate: string;
  hashtags: string[];
  recommendedPlatform: GrowthPlatform;
  recommendedFormat: string;
  sourceAttribution: string;
  isSaved: boolean;
}

export interface CompetitorReportItem {
  id: string;
  name: string;
  platform: GrowthPlatform;
  profileUrl: string;
  handle: string;
  postingFrequency: string;
  contentFormats: string[];
  popularTopics: string[];
  publicEngagement: string;
  repeatedThemes: string[];
  brandPositioning: string;
  audienceQuestions: string[];
  contentGaps: string[];
  lastAnalyzedAt: string;
}

export interface GrowthStrategyReport {
  id: string;
  title: string;
  periodType: "WEEKLY" | "MONTHLY";
  niche: string;
  targetAudience: string;
  executiveSummary: string;
  contentPillars: string[];
  platformPlans: Array<{
    platform: GrowthPlatform;
    frequency: string;
    primaryFormats: string[];
    focus: string;
  }>;
  publishingFrequency: Record<string, string>;
  campaignIdeas: string[];
  communityPlan: string[];
  shortVideoConcepts: string[];
  prioritizedIdeas: Array<{
    title: string;
    platform: GrowthPlatform;
    effort: "LOW" | "MEDIUM" | "HIGH";
    relevanceScore: number;
    rationale: string;
  }>;
  createdAt: string;
}

export interface ResearchRunRecord {
  id: string;
  agentName: GrowthAgentName | "orchestrator";
  queryKey: string;
  cacheHash: string;
  status: "SUCCEEDED" | "CACHED" | "FAILED";
  sourcesUsed: string[];
  costUsd: number;
  durationMs: number;
  confidenceScore: number;
  errorMessage: string | null;
  resultSummary: string;
  createdAt: string;
}

export interface PublicSourceObservation {
  title: string;
  url: string;
  sourceName: string;
  platform: GrowthPlatform;
  publishedAt: string;
  snippet: string;
  publicMetrics: Record<string, string | number> | null;
}
