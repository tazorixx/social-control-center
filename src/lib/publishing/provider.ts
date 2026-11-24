import { SocialPlatform } from "@/lib/services/post";

export interface PublishingMediaAttachment {
  id: string;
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

export interface IPublishingProvider {
  readonly platform: SocialPlatform;
  readonly isMock: boolean;
  publish(request: PublishingRequest): Promise<PublishingResponse>;
  reconcile?(idempotencyKey: string): Promise<PublishingResponse>;
}
