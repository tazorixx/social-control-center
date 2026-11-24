import { describe, it, expect, beforeEach } from "vitest";
import { MockPublishingProvider } from "@/lib/publishing/mock-provider";
import { ProviderRegistry } from "@/lib/publishing/provider-registry";
import { PublishingRequest } from "@/lib/publishing/provider";

describe("MockPublishingProvider & ProviderRegistry", () => {
  let provider: MockPublishingProvider;

  beforeEach(() => {
    provider = new MockPublishingProvider({ platform: "x", delayMs: 1 });
    ProviderRegistry.clear();
  });

  const sampleRequest: PublishingRequest = {
    jobId: "job-test-1",
    postId: "post-test-1",
    variantId: "var-test-1",
    platform: "x",
    accountId: "acc-1",
    content: "Test post caption",
    media: [],
    idempotencyKey: "key-12345",
  };

  it("should publish successfully by default with external ID and 200 HTTP status", async () => {
    const res = await provider.publish(sampleRequest);
    expect(res.success).toBe(true);
    expect(res.httpStatus).toBe(200);
    expect(res.externalPostId).toMatch(/^mock-ext-/);
    expect(res.externalUrl).toContain("x.com/mock-status/");
    expect(res.isRetryable).toBe(false);
  });

  it("should simulate transient network failure with retryable flag", async () => {
    provider.setMode("TRANSIENT_NETWORK_ERROR");
    const res = await provider.publish(sampleRequest);
    expect(res.success).toBe(false);
    expect(res.httpStatus).toBe(503);
    expect(res.errorCode).toBe("TRANSIENT_NETWORK_ERROR");
    expect(res.isRetryable).toBe(true);
  });

  it("should simulate rate limiting with retry-after header", async () => {
    provider = new MockPublishingProvider({ retryAfterSeconds: 45, delayMs: 1 });
    provider.setMode("RATE_LIMITED");
    const res = await provider.publish(sampleRequest);
    expect(res.success).toBe(false);
    expect(res.httpStatus).toBe(429);
    expect(res.errorCode).toBe("RATE_LIMITED");
    expect(res.isRetryable).toBe(true);
    expect(res.retryAfterSeconds).toBe(45);
  });

  it("should simulate authentication expiration requiring operator attention", async () => {
    provider.setMode("AUTH_FAILURE");
    const res = await provider.publish(sampleRequest);
    expect(res.success).toBe(false);
    expect(res.httpStatus).toBe(401);
    expect(res.errorCode).toBe("AUTH_EXPIRED");
    expect(res.requiresAttention).toBe(true);
    expect(res.isRetryable).toBe(false);
  });

  it("should simulate validation failure as permanent error", async () => {
    provider.setMode("INVALID_CONTENT");
    const res = await provider.publish(sampleRequest);
    expect(res.success).toBe(false);
    expect(res.httpStatus).toBe(400);
    expect(res.errorCode).toBe("INVALID_CONTENT");
    expect(res.isRetryable).toBe(false);
  });

  it("should simulate ambiguous outcome during network drop", async () => {
    provider.setMode("AMBIGUOUS_OUTCOME");
    const res = await provider.publish(sampleRequest);
    expect(res.success).toBe(false);
    expect(res.outcomeUnknown).toBe(true);
    expect(res.errorCode).toBe("OUTCOME_UNKNOWN");
  });

  it("should support job-specific outcome overrides", async () => {
    provider.setMode("SUCCESS");
    provider.setJobOutcome("special-job", "AUTH_FAILURE");

    const normalRes = await provider.publish(sampleRequest);
    expect(normalRes.success).toBe(true);

    const specialRes = await provider.publish({ ...sampleRequest, jobId: "special-job" });
    expect(specialRes.success).toBe(false);
    expect(specialRes.errorCode).toBe("AUTH_EXPIRED");
  });

  it("should register and retrieve providers in ProviderRegistry", () => {
    ProviderRegistry.registerProvider("x", provider);
    const retrieved = ProviderRegistry.getProvider("x");
    expect(retrieved).toBe(provider);

    ProviderRegistry.setDefaultMockProvider(provider);
    const fallback = ProviderRegistry.getProvider("linkedin");
    expect(fallback).toBe(provider);
  });

  it("should reconcile ambiguous outcome", async () => {
    // 1. Publish successfully first to record
    provider.setMode("SUCCESS");
    await provider.publish(sampleRequest);

    // 2. Reconcile known post
    const recSuccess = await provider.reconcile(sampleRequest.idempotencyKey);
    expect(recSuccess.success).toBe(true);
    expect(recSuccess.externalPostId).toContain(sampleRequest.idempotencyKey);

    // 3. Reconcile unknown post
    const recFail = await provider.reconcile("non-existent-key");
    expect(recFail.success).toBe(false);
    expect(recFail.httpStatus).toBe(404);
  });
});
