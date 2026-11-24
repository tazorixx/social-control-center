# Publishing Provider Adapter Contract Specification

**Document Version**: 1.0.0  
**Status**: APPROVED SPECIFICATION  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  
**Applicability**: Milestone 3 (Engine & Mock Provider) & Milestone 4 (Live Platform Adapters)

---

## 1. Architectural Purpose & Boundaries

The **Publishing Provider Adapter Interface** establishes a strict, decoupled boundary between the asynchronous background worker engine (`src/worker/`) and platform-specific social media publishing APIs (X/Twitter, LinkedIn, Instagram, Facebook, YouTube).

```mermaid
flowchart LR
    Worker["Background Worker Runner<br/>(WorkerRunner)"] --> Registry["ProviderRegistry"]
    Registry --> Adapter["IPublishingProvider"]
    Adapter --> Mode{"Active Adapter"}
    Mode -->|"Milestone 3"| Mock["MockPublishingProvider<br/>(Deterministic Simulation)"]
    Mode -->|"Milestone 4"| X["XApiV2Provider"]
    Mode -->|"Milestone 4"| LI["LinkedInProvider"]
    Mode -->|"Milestone 4"| Meta["MetaGraphProvider"]
```

### Core Design Principles
1. **Zero Provider Side-Effects in Worker Engine**: The worker manages leases, fencing tokens, transaction boundaries, and retry mathematical calculations. It does not know or care about platform endpoints, OAuth token schemas, or multipart upload protocols.
2. **Deterministic Payload Snapshots**: Providers receive immutable JSON snapshots frozen at schedule time (`payload`), ensuring changes to drafts do not mutate already-queued dispatches.
3. **Idempotency Guarantees**: Every dispatch passes an unforgeable, unique `idempotencyKey` so upstream APIs can prevent duplicate publishing.
4. **Outcome Ambiguity Isolation**: When network connections sever mid-flight, providers report `OUTCOME_UNKNOWN`, halting automated retries and quarantining the job until manual or automated verification resolves it.

---

## 2. Core TypeScript Interfaces

Defined in [`src/lib/publishing/provider.ts`](file:///D:/Hermes/social-control-center/src/lib/publishing/provider.ts):

### 2.1 Error Code Taxonomy

```typescript
export type PublishingErrorCode =
  | "NETWORK_ERROR"       // Connection refused, reset, DNS failure (Transient / Retryable)
  | "RATE_LIMITED"        // HTTP 429 Too Many Requests (Transient / Retryable with backoff)
  | "AUTH_EXPIRED"        // HTTP 401/403 Token revoked/expired (Fatal / Needs Operator Attention)
  | "INVALID_CONTENT"     // Character limit exceeded, invalid media format (Fatal / Non-retryable)
  | "TIMEOUT"             // Gateway timeout, read timeout (Transient / Retryable)
  | "OUTCOME_UNKNOWN"     // Dispatched but network dropped before ACK (Quarantined)
  | "PLATFORM_DOWN"       // HTTP 502/503 Service Unavailable (Transient / Retryable)
  | "UNKNOWN_ERROR";      // Unclassified errors
```

### 2.2 Publishing Request

```typescript
export interface PublishingRequest {
  jobId: string;
  postId: string;
  postVariantId: string;
  platform: string;
  accountId: string | null;
  idempotencyKey: string;
  caption: string;
  mediaIds?: string[];
  mediaUrls?: string[];
  platformCustomizations?: Record<string, unknown>;
  simulationScenario?: string; // Used in test environments
}
```

### 2.3 Publishing Response

```typescript
export interface PublishingResponse {
  success: boolean;
  externalPostId?: string;
  externalUrl?: string;
  errorCode?: PublishingErrorCode;
  errorMessage?: string;
  httpStatus?: number;
  durationMs: number;
  retryAfterMs?: number;      // Parsed from HTTP Retry-After header
  isRetryable: boolean;
  rawResponse?: Record<string, unknown>;
}
```

### 2.4 Adapter Contract (`IPublishingProvider`)

```typescript
export interface IPublishingProvider {
  readonly platform: string;

  /**
   * Dispatches the post to the social media platform.
   * MUST never throw unhandled exceptions; all failures MUST be caught
   * and returned as a structured PublishingResponse.
   */
  publish(request: PublishingRequest): Promise<PublishingResponse>;

  /**
   * Reconciles an ambiguous outcome (OUTCOME_UNKNOWN) by inspecting
   * remote platform state to determine if the post was actually created.
   */
  reconcileOutcome?(
    request: PublishingRequest,
    externalPostId?: string
  ): Promise<PublishingResponse>;
}
```

---

## 3. Platform HTTP Status & Error Classification Matrix

| HTTP Status | Condition | Canonical Error Code | `isRetryable` | Worker Action |
| :--- | :--- | :--- | :--- | :--- |
| **200 OK / 201 Created** | Post published successfully | `null` | `false` | Status $\to$ `SUCCEEDED`. Persist `external_post_id`, update variant, sync post rollup. |
| **400 Bad Request** | Malformed parameters | `INVALID_CONTENT` | `false` | Status $\to$ `NEEDS_ATTENTION`. Quarantine job. |
| **401 Unauthorized** | Expired/revoked OAuth token | `AUTH_EXPIRED` | `false` | Status $\to$ `NEEDS_ATTENTION`. Flag account for re-authentication. |
| **403 Forbidden** | Insufficient API scopes or policy | `AUTH_EXPIRED` | `false` | Status $\to$ `NEEDS_ATTENTION`. Do not retry automatically. |
| **422 Unprocessable** | Character limit exceeded / unsupported media | `INVALID_CONTENT` | `false` | Status $\to$ `NEEDS_ATTENTION`. Quarantine job. |
| **429 Too Many Requests** | Rate limit quota reached | `RATE_LIMITED` | `true` | Status $\to$ `RETRY_WAIT`. Schedule next retry using `retryAfterMs` or exponential backoff. |
| **500 Internal Error** | Remote server internal fault | `PLATFORM_DOWN` | `true` | Status $\to$ `RETRY_WAIT`. Exponential backoff. |
| **502 Bad Gateway** | Upstream proxy error | `PLATFORM_DOWN` | `true` | Status $\to$ `RETRY_WAIT`. Exponential backoff. |
| **503 Unavailable** | Maintenance window | `PLATFORM_DOWN` | `true` | Status $\to$ `RETRY_WAIT`. Exponential backoff. |
| **504 Gateway Timeout** | Remote server timeout | `TIMEOUT` | `true` | Status $\to$ `RETRY_WAIT`. Exponential backoff. |
| **ECONNRESET / Drop** | Request sent, connection dropped before response | `OUTCOME_UNKNOWN` | `false` | Status $\to$ `OUTCOME_UNKNOWN`. Stop automated retries to prevent duplicate publishing. |

---

## 4. Outcome Reconciliation Contract

When a job enters `OUTCOME_UNKNOWN`, automated retries are permanently blocked to prevent publishing duplicate posts to user feeds.

Operators or automated verification jobs reconcile the state using:
```typescript
reconcileOutcome(request: PublishingRequest, externalPostId?: string): Promise<PublishingResponse>
```

### Resolution Outcomes:
1. **`CONFIRM_SUCCEEDED`**: The post was verified to exist on the remote platform. The job transitions to `SUCCEEDED`, and `external_post_id` is recorded.
2. **`FORCE_RETRY`**: The post was confirmed NOT to exist on the remote platform. The job is reset to `QUEUED` with `attempts_count = 0` and `lease_token` reset, allowing clean re-dispatch.

---

## 5. Provider Registry

The [`ProviderRegistry`](file:///D:/Hermes/social-control-center/src/lib/publishing/provider-registry.ts) maintains platform singleton adapters:

```typescript
// Registration
ProviderRegistry.registerProvider("x", new MockPublishingProvider({ platform: "x" }));

// Lookup
const provider = ProviderRegistry.getProvider("x");

// Fallback behavior
// If no provider is registered, ProviderRegistry returns a default MockPublishingProvider
// running in SUCCESS mode, ensuring test environments never crash.
```

---

## 6. Implementation Checklist for Milestone 4 Live Adapters

When implementing live platform adapters in Milestone 4 (`XApiV2Provider`, `LinkedInProvider`, etc.):
- [ ] Implement `IPublishingProvider`.
- [ ] Read OAuth credentials via AES-256-GCM decrypted tokens from `social_accounts`.
- [ ] Map platform character limits and media format constraints.
- [ ] Pass `idempotencyKey` in headers (e.g. `Idempotency-Key` or client-generated unique IDs).
- [ ] Catch all network exceptions (`fetch`, Axios, SDK) and map to `PublishingResponse`.
- [ ] Parse `Retry-After` header and set `retryAfterMs`.
- [ ] Implement `reconcileOutcome` by querying recent user posts by idempotency tag or external ID.
