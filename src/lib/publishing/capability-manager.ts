import { getDb } from "@/lib/db";
import { instagramBrowserManager } from "@/lib/instagram/browser-manager";
import { MediaDeliveryProvider } from "@/lib/storage/media-delivery";
import { getPublishingMode } from "@/lib/publishing/provider";

export type CapabilityEligibility =
  | "PUBLISHING_AUTHORIZED"
  | "OAUTH_CONNECTED"
  | "BROWSER_CONNECTED_ONLY"
  | "MISSING_PERMISSION"
  | "ACCOUNT_TYPE_UNSUPPORTED"
  | "REAUTHORIZATION_REQUIRED"
  | "PUBLISHING_UNAVAILABLE";

export interface PlatformCapabilityReport {
  accountId: string | null;
  platform: "instagram" | "facebook" | "youtube" | "linkedin" | "x";
  accountIdentity: string;
  accountType: string;
  tokenStatus: "VALID" | "EXPIRED" | "MISSING";
  tokenExpiry: string | null;
  grantedPermissions: string[];
  missingPermissions: string[];
  supportedMediaTypes: string[];
  publishingEligibility: CapabilityEligibility;
  schedulingEligibility: "NATIVE_AND_LOCAL" | "LOCAL_ONLY" | "UNAVAILABLE";
  availableQuota: string;
  lastVerificationTime: string | null;
  connectionHealth: "HEALTHY" | "ATTENTION_REQUIRED" | "DISCONNECTED";
  mediaDeliveryReady: boolean;
  blockers: string[];
  recommendedAction: string | null;
}

const REQUIRED_SCOPES: Record<string, string[]> = {
  instagram: ["instagram_business_basic", "instagram_business_content_publish"],
  facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"],
  youtube: ["https://www.googleapis.com/auth/youtube.upload"],
  linkedin: ["w_member_social"],
};

const SUPPORTED_MEDIA: Record<string, string[]> = {
  instagram: ["image/jpeg", "video/mp4 (Reels)", "carousel", "stories"],
  facebook: ["text", "link", "image", "multi_image", "video", "reels", "scheduled_post"],
  youtube: ["video/mp4 (Shorts)", "video/mp4 (Standard)", "thumbnail", "scheduled_publishAt"],
  linkedin: ["text", "image", "link"],
};

export class PublishingCapabilityManager {
  static evaluateAll(): {
    publishingMode: "mock" | "live";
    mediaDelivery: { ready: boolean; baseUrl: string | null; blocker: string | null };
    capabilities: PlatformCapabilityReport[];
    xDisabled: true;
  } {
    const db = getDb();
    const accounts = db
      .prepare("SELECT * FROM social_accounts ORDER BY platform ASC, created_at DESC")
      .all() as any[];

    const mediaDelivery = MediaDeliveryProvider.checkPublicHttpsReadiness();
    const igBrowser = instagramBrowserManager.getStatus();
    const capabilities: PlatformCapabilityReport[] = [];

    for (const acc of accounts) {
      if (acc.platform === "x") continue; // Keep X disabled
      const platform = acc.platform as PlatformCapabilityReport["platform"];
      const granted = (() => {
        try {
          return JSON.parse(acc.scopes || "[]") as string[];
        } catch {
          return [];
        }
      })();

      const required = REQUIRED_SCOPES[platform] || [];
      const missing = required.filter((r) => !granted.includes(r));
      const isExpired =
        acc.token_expires_at && new Date(acc.token_expires_at).getTime() < Date.now();
      const hasToken = Boolean(acc.encrypted_access_token) && acc.status === "CONNECTED";
      const tokenStatus: "VALID" | "EXPIRED" | "MISSING" = !hasToken
        ? "MISSING"
        : isExpired
        ? "EXPIRED"
        : "VALID";

      const needsHttps = platform === "instagram" || platform === "facebook";
      const mediaReady = needsHttps ? mediaDelivery.ready : true;

      const blockers: string[] = [];
      let eligibility: CapabilityEligibility = "PUBLISHING_UNAVAILABLE";
      let recommendedAction: string | null = null;

      if (platform === "instagram" && acc.account_type === "PERSONAL") {
        eligibility = "ACCOUNT_TYPE_UNSUPPORTED";
        blockers.push("Personal Instagram accounts cannot publish via API; convert to Business or Creator.");
        recommendedAction = "Convert Instagram account to Business/Creator and connect via Meta OAuth.";
      } else if (tokenStatus === "MISSING") {
        eligibility = "PUBLISHING_UNAVAILABLE";
        blockers.push("No active OAuth access token stored.");
        recommendedAction = `Connect ${platform} Publishing Account via OAuth.`;
      } else if (tokenStatus === "EXPIRED") {
        eligibility = "REAUTHORIZATION_REQUIRED";
        blockers.push("OAuth access token expired; reauthorization required.");
        recommendedAction = `Reconnect ${platform} OAuth account.`;
      } else if (missing.length > 0) {
        eligibility = "MISSING_PERMISSION";
        blockers.push(`Missing required permissions: ${missing.join(", ")}`);
        recommendedAction = `Reauthorize ${platform} with: ${missing.join(", ")}`;
      } else if (!mediaReady) {
        eligibility = "OAUTH_CONNECTED";
        blockers.push(mediaDelivery.blocker || "Public HTTPS media delivery is not configured.");
        recommendedAction = "Configure PUBLIC_BASE_URL (https://...) and MEDIA_SIGNING_SECRET.";
      } else {
        eligibility = "PUBLISHING_AUTHORIZED";
      }

      capabilities.push({
        accountId: acc.id,
        platform,
        accountIdentity: acc.account_handle || acc.account_name,
        accountType: acc.account_type || "STANDARD",
        tokenStatus,
        tokenExpiry: acc.token_expires_at ?? null,
        grantedPermissions: granted,
        missingPermissions: missing,
        supportedMediaTypes: SUPPORTED_MEDIA[platform] || [],
        publishingEligibility: eligibility,
        schedulingEligibility:
          eligibility === "PUBLISHING_AUTHORIZED"
            ? platform === "facebook" || platform === "youtube"
              ? "NATIVE_AND_LOCAL"
              : "LOCAL_ONLY"
            : "UNAVAILABLE",
        availableQuota: platform === "instagram" ? "IG Graph API (up to 50/24h)" : "Platform standard",
        lastVerificationTime: acc.last_verified_at ?? null,
        connectionHealth:
          eligibility === "PUBLISHING_AUTHORIZED"
            ? "HEALTHY"
            : tokenStatus === "MISSING"
            ? "DISCONNECTED"
            : "ATTENTION_REQUIRED",
        mediaDeliveryReady: mediaReady,
        blockers,
        recommendedAction,
      });
    }

    // Explicitly report the research browser account separately (never conflated with API publishing)
    if (igBrowser.expectedUsername) {
      const hasOAuthForTarget = capabilities.some(
        (c) =>
          c.platform === "instagram" &&
          c.accountIdentity.replace(/^@/, "").toLowerCase() ===
            igBrowser.expectedUsername!.toLowerCase() &&
          c.tokenStatus === "VALID"
      );
      if (!hasOAuthForTarget) {
        capabilities.unshift({
          accountId: null,
          platform: "instagram",
          accountIdentity: `@${igBrowser.expectedUsername}`,
          accountType: "RESEARCH_BROWSER_ONLY",
          tokenStatus: "MISSING",
          tokenExpiry: null,
          grantedPermissions: [],
          missingPermissions: REQUIRED_SCOPES.instagram,
          supportedMediaTypes: SUPPORTED_MEDIA.instagram,
          publishingEligibility: "BROWSER_CONNECTED_ONLY",
          schedulingEligibility: "UNAVAILABLE",
          availableQuota: "0 (API OAuth not connected)",
          lastVerificationTime: igBrowser.lastCheckedAt,
          connectionHealth: "ATTENTION_REQUIRED",
          mediaDeliveryReady: mediaDelivery.ready,
          blockers: [
            "Dedicated Chromium session is for research only and is NOT API publishing authorization.",
            "No Instagram Business/Creator OAuth token is connected for @rameshgaytonde7.",
            ...(mediaDelivery.ready ? [] : [mediaDelivery.blocker!]),
          ],
          recommendedAction:
            "Use 'Connect Publishing Account' with a Business/Creator Instagram account via Meta OAuth + configure PUBLIC_BASE_URL (https://...) for media delivery, or use prepared manual publishing handoff.",
        });
      }
    }

    return {
      publishingMode: getPublishingMode(),
      mediaDelivery,
      capabilities,
      xDisabled: true,
    };
  }
}
