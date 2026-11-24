import { describe, it, expect } from "vitest";
import { RetryPolicy } from "@/worker/retry-policy";
import { PublishingResponse } from "@/lib/publishing/provider";

describe("RetryPolicy", () => {
  const policy = new RetryPolicy({
    baseDelaySeconds: 10,
    maxDelaySeconds: 300,
    minDelaySeconds: 2,
    jitterRatio: 0.10, // +/- 10%
    maxAttempts: 3,
  });

  it("should calculate exponential backoff with jitter", () => {
    // Attempt 1: ~10s (+/- 10% -> 9s to 11s)
    const t1 = policy.calculateBackoffSeconds(1);
    expect(t1).toBeGreaterThanOrEqual(9);
    expect(t1).toBeLessThanOrEqual(11);

    // Attempt 2: ~20s (+/- 10% -> 18s to 22s)
    const t2 = policy.calculateBackoffSeconds(2);
    expect(t2).toBeGreaterThanOrEqual(18);
    expect(t2).toBeLessThanOrEqual(22);

    // Attempt 3: ~40s (+/- 10% -> 36s to 44s)
    const t3 = policy.calculateBackoffSeconds(3);
    expect(t3).toBeGreaterThanOrEqual(36);
    expect(t3).toBeLessThanOrEqual(44);
  });

  it("should respect provider retry-after override", () => {
    const t = policy.calculateBackoffSeconds(1, 60);
    expect(t).toBe(60);
  });

  it("should classify transient error as RETRY_WAIT when attempts remain", () => {
    const mockRes: PublishingResponse = {
      success: false,
      httpStatus: 503,
      isRetryable: true,
      rawResponse: {},
      durationMs: 10,
    };
    expect(policy.classifyFailure(mockRes, 1, 3)).toBe("RETRY_WAIT");
    expect(policy.classifyFailure(mockRes, 2, 3)).toBe("RETRY_WAIT");
  });

  it("should classify transient error as PERMANENTLY_FAILED when max attempts exhausted", () => {
    const mockRes: PublishingResponse = {
      success: false,
      httpStatus: 503,
      isRetryable: true,
      rawResponse: {},
      durationMs: 10,
    };
    expect(policy.classifyFailure(mockRes, 3, 3)).toBe("PERMANENTLY_FAILED");
  });

  it("should classify auth failure as NEEDS_ATTENTION regardless of attempt number", () => {
    const mockRes: PublishingResponse = {
      success: false,
      httpStatus: 401,
      isRetryable: false,
      requiresAttention: true,
      rawResponse: {},
      durationMs: 10,
    };
    expect(policy.classifyFailure(mockRes, 1, 3)).toBe("NEEDS_ATTENTION");
  });

  it("should classify non-retryable validation error as PERMANENTLY_FAILED immediately", () => {
    const mockRes: PublishingResponse = {
      success: false,
      httpStatus: 400,
      isRetryable: false,
      rawResponse: {},
      durationMs: 10,
    };
    expect(policy.classifyFailure(mockRes, 1, 3)).toBe("PERMANENTLY_FAILED");
  });

  it("should classify severed connection as OUTCOME_UNKNOWN", () => {
    const mockRes: PublishingResponse = {
      success: false,
      httpStatus: 504,
      isRetryable: false,
      outcomeUnknown: true,
      rawResponse: {},
      durationMs: 10,
    };
    expect(policy.classifyFailure(mockRes, 1, 3)).toBe("OUTCOME_UNKNOWN");
  });
});
