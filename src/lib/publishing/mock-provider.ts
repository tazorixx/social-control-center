import { SocialPlatform } from "@/lib/services/post";
import {
  IPublishingProvider,
  PublishingRequest,
  PublishingResponse,
  PublishingErrorCode,
} from "@/lib/publishing/provider";
import { randomUUID } from "node:crypto";

export type MockOutcomeMode =
  | "SUCCESS"
  | "TRANSIENT_NETWORK_ERROR"
  | "RATE_LIMITED"
  | "AUTH_FAILURE"
  | "INVALID_CONTENT"
  | "MEDIA_UNSUPPORTED"
  | "TIMEOUT"
  | "AMBIGUOUS_OUTCOME"
  | "DELAYED_SUCCESS";

export interface MockProviderOptions {
  platform?: SocialPlatform;
  defaultMode?: MockOutcomeMode;
  delayMs?: number;
  retryAfterSeconds?: number;
}

export class MockPublishingProvider implements IPublishingProvider {
  readonly platform: SocialPlatform;
  readonly isMock: boolean = true;
  private defaultMode: MockOutcomeMode;
  private delayMs: number;
  private retryAfterSeconds: number;
  private jobOverrides: Map<string, MockOutcomeMode> = new Map();
  private publishedPosts: Map<string, PublishingRequest> = new Map();

  constructor(options?: MockProviderOptions) {
    this.platform = options?.platform ?? "x";
    this.defaultMode = options?.defaultMode ?? "SUCCESS";
    this.delayMs = options?.delayMs ?? 10;
    this.retryAfterSeconds = options?.retryAfterSeconds ?? 30;
  }

  setMode(mode: MockOutcomeMode): void {
    this.defaultMode = mode;
  }

  setJobOutcome(jobId: string, outcome: MockOutcomeMode): void {
    this.jobOverrides.set(jobId, outcome);
  }

  clearOverrides(): void {
    this.jobOverrides.clear();
    this.publishedPosts.clear();
  }

  getPublishedRequest(idempotencyKey: string): PublishingRequest | undefined {
    return this.publishedPosts.get(idempotencyKey);
  }

  async publish(request: PublishingRequest): Promise<PublishingResponse> {
    const startTime = Date.now();
    const mode = this.jobOverrides.get(request.jobId) ?? this.defaultMode;

    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }

    const durationMs = Date.now() - startTime;

    switch (mode) {
      case "SUCCESS":
      case "DELAYED_SUCCESS": {
        const extId = `mock-ext-${randomUUID().slice(0, 12)}`;
        const permalink = `https://${this.platform}.com/mock-status/${extId}`;
        this.publishedPosts.set(request.idempotencyKey, request);

        return {
          success: true,
          externalPostId: extId,
          externalUrl: permalink,
          httpStatus: 200,
          rawResponse: {
            id: extId,
            url: permalink,
            platform: this.platform,
            mockTimestamp: new Date().toISOString(),
          },
          durationMs,
          isRetryable: false,
        };
      }

      case "TRANSIENT_NETWORK_ERROR": {
        return {
          success: false,
          httpStatus: 503,
          errorCode: "TRANSIENT_NETWORK_ERROR",
          errorMessage: "Simulated 503 Service Unavailable / Socket Reset",
          rawResponse: { error: "service_unavailable", retryable: true },
          durationMs,
          isRetryable: true,
        };
      }

      case "RATE_LIMITED": {
        return {
          success: false,
          httpStatus: 429,
          errorCode: "RATE_LIMITED",
          errorMessage: `Simulated 429 Rate Limit Exceeded. Retry after ${this.retryAfterSeconds}s`,
          rawResponse: { error: "rate_limited", retry_after: this.retryAfterSeconds },
          durationMs,
          isRetryable: true,
          retryAfterSeconds: this.retryAfterSeconds,
        };
      }

      case "AUTH_FAILURE": {
        return {
          success: false,
          httpStatus: 401,
          errorCode: "AUTH_EXPIRED",
          errorMessage: "Simulated 401 Unauthorized: Access token expired or revoked",
          rawResponse: { error: "invalid_token", account_id: request.accountId },
          durationMs,
          isRetryable: false,
          requiresAttention: true,
        };
      }

      case "INVALID_CONTENT": {
        return {
          success: false,
          httpStatus: 400,
          errorCode: "INVALID_CONTENT",
          errorMessage: "Simulated 400 Bad Request: Post caption violates platform constraints",
          rawResponse: { error: "validation_failed" },
          durationMs,
          isRetryable: false,
        };
      }

      case "MEDIA_UNSUPPORTED": {
        return {
          success: false,
          httpStatus: 415,
          errorCode: "MEDIA_UNSUPPORTED",
          errorMessage: "Simulated 415 Unsupported Media Type for platform destination",
          rawResponse: { error: "unsupported_media_type" },
          durationMs,
          isRetryable: false,
        };
      }

      case "TIMEOUT": {
        return {
          success: false,
          httpStatus: 408,
          errorCode: "TIMEOUT",
          errorMessage: "Simulated 408 Gateway Timeout after in-flight read deadline",
          rawResponse: { error: "gateway_timeout" },
          durationMs,
          isRetryable: true,
        };
      }

      case "AMBIGUOUS_OUTCOME": {
        // Simulates connection broken while response was in transit
        return {
          success: false,
          httpStatus: 504,
          errorCode: "OUTCOME_UNKNOWN",
          errorMessage: "Simulated 504 Ambiguous Outcome: Request was sent but response stream severed",
          rawResponse: { error: "ambiguous_outcome", idempotencyKey: request.idempotencyKey },
          durationMs,
          isRetryable: false,
          outcomeUnknown: true,
        };
      }

      default:
        throw new Error(`Unhandled mock mode: ${mode}`);
    }
  }

  async reconcile(idempotencyKey: string): Promise<PublishingResponse> {
    const existing = this.publishedPosts.get(idempotencyKey);
    if (existing) {
      const extId = `reconciled-ext-${idempotencyKey}`;
      return {
        success: true,
        externalPostId: extId,
        externalUrl: `https://${this.platform}.com/reconciled/${extId}`,
        httpStatus: 200,
        rawResponse: { reconciled: true, idempotencyKey },
        durationMs: 5,
        isRetryable: false,
      };
    }
    return {
      success: false,
      httpStatus: 404,
      errorCode: "INVALID_CONTENT",
      errorMessage: "Post was not found on remote provider during reconciliation",
      rawResponse: { reconciled: false, found: false },
      durationMs: 5,
      isRetryable: false,
    };
  }
}
