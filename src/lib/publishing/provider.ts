import { SocialPlatform } from "@/lib/services/post";

export interface PublishingMediaAttachment {
  id: string;
  storageKey?: string;
  fileName: string;
  filePath: string;
  mimeType: string;
  fileSizeBytes: number;
}

export interface PublishingRequest {
  jobId: string;
  postId: string;
  variantId: string;
  platform: SocialPlatform;
  accountId: string | null;
  content: string;
  media: PublishingMediaAttachment[];
  idempotencyKey: string;
  metadata?: Record<string, any>;
}

export type PublishingErrorCode =
  | "TRANSIENT_NETWORK_ERROR"
  | "RATE_LIMITED"
  | "AUTH_EXPIRED"
  | "PERMISSION_DENIED"
  | "INVALID_CONTENT"
  | "MEDIA_UNSUPPORTED"
  | "TIMEOUT"
  | "OUTCOME_UNKNOWN"
  | "UNKNOWN_ERROR";

export interface PublishingResponse {
  success: boolean;
  externalPostId?: string;
  externalUrl?: string;
  httpStatus: number;
  rawResponse: Record<string, any>;
  durationMs: number;
  errorCode?: PublishingErrorCode;
  errorMessage?: string;
  isRetryable: boolean;
  requiresAttention?: boolean;
  outcomeUnknown?: boolean;
  retryAfterSeconds?: number;
}

export type PublishingMode = "mock" | "live";

export function getPublishingMode(): PublishingMode {
  const raw = process.env.PUBLISHING_MODE?.trim().toLowerCase();
  if (!raw || raw === "mock") {
    return "mock";
  }
  if (raw === "live") {
    return "live";
  }
  throw new Error(`Invalid PUBLISHING_MODE "${process.env.PUBLISHING_MODE}". Must be "mock" or "live".`);
}

export class ProviderConfigurationError extends Error {
  readonly errorCode: PublishingErrorCode;
  readonly requiresAttention: boolean = true;

  constructor(message: string, errorCode: PublishingErrorCode = "PERMISSION_DENIED") {
    super(message);
    this.name = "ProviderConfigurationError";
    this.errorCode = errorCode;
  }
}

export interface IPublishingProvider {
  readonly platform: SocialPlatform;
  readonly isMock: boolean;
  publish(request: PublishingRequest): Promise<PublishingResponse>;
  reconcile?(idempotencyKey: string, accountId?: string | null): Promise<PublishingResponse>;
}
