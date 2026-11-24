import { PublishingResponse, PublishingErrorCode } from "@/lib/publishing/provider";

export interface RetryPolicyOptions {
  baseDelaySeconds?: number;
  maxDelaySeconds?: number;
  minDelaySeconds?: number;
  jitterRatio?: number; // 0.20 for +/- 20%
  maxAttempts?: number;
}

export type ActionOnFailure = "RETRY_WAIT" | "NEEDS_ATTENTION" | "PERMANENTLY_FAILED" | "OUTCOME_UNKNOWN";

export class RetryPolicy {
  private baseDelaySeconds: number;
  private maxDelaySeconds: number;
  private minDelaySeconds: number;
  private jitterRatio: number;
  private maxAttempts: number;

  constructor(options?: RetryPolicyOptions) {
    this.baseDelaySeconds = options?.baseDelaySeconds ?? 10;
    this.maxDelaySeconds = options?.maxDelaySeconds ?? 900; // 15 mins
    this.minDelaySeconds = options?.minDelaySeconds ?? 2;
    this.jitterRatio = options?.jitterRatio ?? 0.20;
    this.maxAttempts = options?.maxAttempts ?? 3;
  }

  calculateBackoffSeconds(attemptNumber: number, overrideSeconds?: number): number {
    if (overrideSeconds !== undefined && overrideSeconds > 0) {
      return Math.min(this.maxDelaySeconds, Math.max(this.minDelaySeconds, overrideSeconds));
    }

    const exp = Math.max(0, attemptNumber - 1);
    const rawBackoff = Math.min(this.maxDelaySeconds, this.baseDelaySeconds * Math.pow(2, exp));

    // Jitter: +/- (jitterRatio * rawBackoff)
    const jitterRange = rawBackoff * this.jitterRatio;
    const jitter = (Math.random() * 2 - 1) * jitterRange;
    const finalSeconds = Math.round(Math.max(this.minDelaySeconds, rawBackoff + jitter));

    return Math.min(this.maxDelaySeconds, finalSeconds);
  }

  classifyFailure(
    response: PublishingResponse,
    currentAttempt: number,
    maxAttempts: number = this.maxAttempts
  ): ActionOnFailure {
    if (response.outcomeUnknown) {
      return "OUTCOME_UNKNOWN";
    }

    if (response.requiresAttention) {
      return "NEEDS_ATTENTION";
    }

    if (!response.isRetryable) {
      return "PERMANENTLY_FAILED";
    }

    if (currentAttempt >= maxAttempts) {
      return "PERMANENTLY_FAILED";
    }

    return "RETRY_WAIT";
  }

  isRetryableErrorCode(code?: PublishingErrorCode): boolean {
    if (!code) return false;
    return code === "TRANSIENT_NETWORK_ERROR" || code === "RATE_LIMITED" || code === "TIMEOUT";
  }
}
