import crypto from "node:crypto";
import { ProviderConfigurationError } from "@/lib/publishing/provider";

function getSigningSecret(): string {
  const secret =
    process.env.MEDIA_SIGNING_SECRET?.trim() ||
    process.env.APP_ENCRYPTION_KEY?.trim();
  if (!secret || secret.length < 16) {
    throw new ProviderConfigurationError(
      "MEDIA_SIGNING_SECRET (or APP_ENCRYPTION_KEY) is required to sign external media URLs.",
      "MEDIA_UNSUPPORTED"
    );
  }
  return secret;
}

/**
 * Returns the configured HTTPS public base URL required for Meta (Instagram / Facebook)
 * media ingestion. Fails closed if missing or not HTTPS.
 */
export function getPublicBaseUrl(): string {
  const raw = process.env.PUBLIC_BASE_URL?.trim();
  if (!raw) {
    throw new ProviderConfigurationError(
      "PUBLIC_BASE_URL is not configured. Live Instagram/Facebook media publishing requires a publicly reachable HTTPS URL.",
      "MEDIA_UNSUPPORTED"
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ProviderConfigurationError(
      `Invalid PUBLIC_BASE_URL "${raw}".`,
      "MEDIA_UNSUPPORTED"
    );
  }

  if (parsed.protocol !== "https:") {
    throw new ProviderConfigurationError(
      `PUBLIC_BASE_URL must use https:// for Meta media ingestion (got "${parsed.protocol}").`,
      "MEDIA_UNSUPPORTED"
    );
  }

  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

/**
 * Generates a short-lived HMAC-SHA256 signed HTTPS URL for a stored media asset.
 */
export function createSignedMediaUrl(
  storageKey: string,
  ttlSeconds: number = 900
): string {
  const baseUrl = getPublicBaseUrl();
  const secret = getSigningSecret();
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${storageKey}:${exp}`;
  const sig = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  return `${baseUrl}/api/media/serve/${encodeURIComponent(storageKey)}?exp=${exp}&sig=${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed media query string in constant time.
 */
export function verifySignedMediaParams(
  storageKey: string,
  expParam: string | null,
  sigParam: string | null
): { valid: boolean; reason?: string } {
  if (!expParam || !sigParam) {
    return { valid: false, reason: "Missing signature parameters." };
  }

  const exp = Number.parseInt(expParam, 10);
  if (!Number.isFinite(exp)) {
    return { valid: false, reason: "Invalid expiration timestamp." };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (exp < nowSec) {
    return { valid: false, reason: "Signed media URL has expired." };
  }

  const secret = getSigningSecret();
  const expectedSig = crypto
    .createHmac("sha256", secret)
    .update(`${storageKey}:${exp}`)
    .digest("base64url");

  const actualBuf = Buffer.from(sigParam, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (actualBuf.length !== expectedBuf.length) {
    return { valid: false, reason: "Invalid media signature." };
  }

  const match = crypto.timingSafeEqual(actualBuf, expectedBuf);
  return match ? { valid: true } : { valid: false, reason: "Invalid media signature." };
}

export interface MediaDeliveryResolution {
  supported: boolean;
  method: "direct_binary_upload" | "signed_https_url" | "blocked";
  publicUrl?: string;
  blocker?: string;
}

/**
 * Abstracts media delivery for official platform APIs:
 * - Direct binary/resumable upload for YouTube and supported Facebook endpoints.
 * - Scoped HMAC-signed HTTPS URLs for Meta URL-based ingestion (never localhost/file paths).
 */
export class MediaDeliveryProvider {
  static checkPublicHttpsReadiness(): { ready: boolean; baseUrl: string | null; blocker: string | null } {
    try {
      const baseUrl = getPublicBaseUrl();
      getSigningSecret();
      return { ready: true, baseUrl, blocker: null };
    } catch (err: any) {
      return {
        ready: false,
        baseUrl: null,
        blocker: err?.message || "Public HTTPS media delivery is not configured.",
      };
    }
  }

  static resolveForPlatform(
    platform: "instagram" | "facebook" | "youtube" | "linkedin" | "x",
    storageKey?: string | null,
    ttlSeconds = 900
  ): MediaDeliveryResolution {
    if (platform === "youtube") {
      return { supported: true, method: "direct_binary_upload" };
    }
    if (!storageKey) {
      return {
        supported: false,
        method: "blocked",
        blocker: "Media asset is missing storageKey.",
      };
    }
    try {
      const publicUrl = createSignedMediaUrl(storageKey, ttlSeconds);
      return { supported: true, method: "signed_https_url", publicUrl };
    } catch (err: any) {
      return {
        supported: false,
        method: "blocked",
        blocker: err?.message || "Public HTTPS URL is required for Meta media ingestion.",
      };
    }
  }
}
