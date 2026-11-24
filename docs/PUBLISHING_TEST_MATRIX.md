# Publishing Engine & Worker Test Matrix

**Document Version**: 1.0.0  
**Status**: VERIFIED TEST SUITE SPECIFICATION  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  
**Test Suite**: 79 Vitest Tests + 26 Playwright E2E Tests (100% Passing)

---

## 1. Overview & Verification Summary

Milestone 3 implements an exhaustive, multi-layered verification strategy encompassing deterministic provider mock simulations, atomic lease manager unit tests, multi-worker concurrency race tests, disk crash persistence tests, and full-stack Playwright browser tests.

```mermaid
flowchart TD
    Unit["Unit Tests (Vitest)<br/>• Retry Policy & Backoff<br/>• Error Classification<br/>• Fencing Tokens"]
    Mock["Provider Mock Tests (Vitest)<br/>• 8 Simulation Scenarios<br/>• Override Injections<br/>• Reconciliation Logic"]
    Integ["Integrity Tests (Vitest)<br/>• Multi-Variant Rollup<br/>• Process Crash Recovery<br/>• Job Cancellation"]
    Conc["Concurrency Tests (Vitest)<br/>• Multi-Worker Parallel Claims<br/>• Stale Fencing Rejection<br/>• Single-Job Race Condition"]
    E2E["Browser E2E Tests (Playwright)<br/>• Publishing Queue Table<br/>• Attempts Modal Inspection<br/>• Interactive Cancellation<br/>• Reconcile Modal Workflow"]
```

---

## 2. Deterministic Mock Provider Simulation Scenarios

Tested in [`tests/publishing/mock-provider.test.ts`](file:///D:/Hermes/social-control-center/tests/publishing/mock-provider.test.ts) (9 tests passing):

| # | Simulation Scenario | Expected HTTP | Canonical Error Code | `isRetryable` | Job Status Transition | Verifying Test Case |
| :- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | `SUCCESS` | 200 | `null` | `false` | `PROCESSING` $\to$ `SUCCEEDED` | `should publish successfully in default SUCCESS scenario` |
| **2** | `NETWORK_ERROR` | 503 | `NETWORK_ERROR` | `true` | `PROCESSING` $\to$ `RETRY_WAIT` | `should return retryable NETWORK_ERROR scenario` |
| **3** | `RATE_LIMITED` | 429 | `RATE_LIMITED` | `true` | `PROCESSING` $\to$ `RETRY_WAIT` | `should return retryable RATE_LIMITED scenario with retryAfterMs` |
| **4** | `AUTH_EXPIRED` | 401 | `AUTH_EXPIRED` | `false` | `PROCESSING` $\to$ `NEEDS_ATTENTION` | `should return non-retryable AUTH_EXPIRED scenario` |
| **5** | `INVALID_CONTENT`| 422 | `INVALID_CONTENT` | `false` | `PROCESSING` $\to$ `NEEDS_ATTENTION` | `should return non-retryable INVALID_CONTENT scenario` |
| **6** | `TIMEOUT` | 504 | `TIMEOUT` | `true` | `PROCESSING` $\to$ `RETRY_WAIT` | `should return retryable TIMEOUT scenario` |
| **7** | `OUTCOME_UNKNOWN`| 0 | `OUTCOME_UNKNOWN` | `false` | `PROCESSING` $\to$ `OUTCOME_UNKNOWN` | `should return non-retryable OUTCOME_UNKNOWN scenario` |
| **8** | `DELAYED_SUCCESS`| 503 $\to$ 200 | `NETWORK_ERROR` $\to$ `null` | `true` $\to$ `false` | `RETRY_WAIT` $\to$ `SUCCEEDED` | `should fail first and succeed on subsequent attempt for DELAYED_SUCCESS` |
| **9** | Per-Request Override | 429 | `RATE_LIMITED` | `true` | Dynamic routing | `should allow per-request simulationScenario override` |

---

## 3. Mathematical Retry Policy & Exponential Backoff

Tested in [`tests/worker/retry-policy.test.ts`](file:///D:/Hermes/social-control-center/tests/worker/retry-policy.test.ts) (7 tests passing):

| Feature | Formula / Condition | Test Expectation | Status |
| :--- | :--- | :--- | :--- |
| **Initial Backoff** | $T_1 = T_{\text{base}} \cdot 2^0 \pm 20\%$ | Within $[0.8 \cdot T_{\text{base}}, 1.2 \cdot T_{\text{base}}]$ | PASS |
| **Exponential Scaling** | $T_n = \min(T_{\text{max}}, T_{\text{base}} \cdot 2^{n-1}) \pm 20\%$ | Monotonically increasing delays with attempt count | PASS |
| **Cap at Max Delay** | $T_n \le 1.2 \cdot T_{\text{max}}$ | Delays at attempt 10 do not exceed configured ceiling | PASS |
| **Explicit Retry-After**| HTTP header `Retry-After: 45` | Direct usage of provider `retryAfterMs` | PASS |
| **Max Attempts Ceiling**| `attempts >= maxAttempts` (3) | Transition to `PERMANENTLY_FAILED` | PASS |
| **Fatal Classification**| `AUTH_EXPIRED`, `INVALID_CONTENT` | Direct transition to `NEEDS_ATTENTION` without retry | PASS |
| **Ambiguity Isolation** | `OUTCOME_UNKNOWN` | Direct transition to `OUTCOME_UNKNOWN` without automated retry | PASS |

---

## 4. Concurrency & Fencing Token Guarantees

Tested in [`tests/worker/concurrency.test.ts`](file:///D:/Hermes/social-control-center/tests/worker/concurrency.test.ts) (4 tests passing):

| Test Case | Scenario Description | Expected Outcome | Verification |
| :--- | :--- | :--- | :--- |
| **Multi-Worker Claim** | 3 independent `LeaseManager` instances claiming 10 queued jobs. | Exactly 10 jobs claimed; 0 duplicate claims; unique lease owners. | PASS |
| **Parallel Race on 1 Job**| 15 simultaneous `claimDueJob` calls on a single due job. | Exactly 1 worker wins; 14 receive `null`. | PASS |
| **Stale Fencing Token** | Worker A lease expires; Worker B reclaims (token $\to$ 2); Worker A attempts write with token 1. | Worker A write returns `false` (fenced out); Worker B write returns `true`. | PASS |
| **Duplicate Invocation**| 2 `WorkerRunner` instances execute `pollAndExecute` concurrently. | Provider `publish()` method invoked exactly once. | PASS |

---

## 5. Data Integrity & State Rollup

Tested in [`tests/worker/integrity.test.ts`](file:///D:/Hermes/social-control-center/tests/worker/integrity.test.ts) (4 tests passing):

| Test Case | Scenario Description | Expected Outcome | Verification |
| :--- | :--- | :--- | :--- |
| **Partial Success Rollup** | Post with 3 variants: 2 succeed, 1 fails permanently. | Parent post status rolls up to `PARTIALLY_PUBLISHED`. | PASS |
| **All Variants Succeed** | Post with 2 variants: both complete successfully. | Parent post status rolls up to `PUBLISHED`. | PASS |
| **Job Cancellation** | Scheduled job cancelled via `JobService.cancelJob()`. | Worker polling ignores cancelled job; 0 dispatches. | PASS |
| **Crash Persistence** | Real disk database abruptly closed mid-cycle and re-opened. | All attempts, external IDs, and job states preserved intact. | PASS |

---

## 6. Playwright E2E Browser Test Matrix

Tested in [`tests/e2e/publishing-queue.spec.ts`](file:///D:/Hermes/social-control-center/tests/e2e/publishing-queue.spec.ts) across Desktop Chromium & Mobile Safari (10 tests passing):

| # | Spec | Browser Projects | Validated UI Assertions | Result |
| :- | :--- | :--- | :--- | :--- |
| **1** | Queue Navigation & Telemetry | Chromium, Safari | Heading, `MOCK MODE ACTIVE` banner, `.worker-pill` status badge, stat cards. | PASS |
| **2** | Filtering & Registry Table | Chromium, Safari | Table headers, row rendering, platform filter dropdown (`linkedin` vs `ALL`). | PASS |
| **3** | Execution Attempts Modal | Chromium, Safari | Click "Attempts" $\to$ Modal opens $\to$ Attempt #1, HTTP 200, 45ms, payload JSON. | PASS |
| **4** | Reconcile Ambiguous Outcome | Chromium, Safari | Click "Reconcile" on `OUTCOME_UNKNOWN` $\to$ Radio options rendered $\to$ Close modal. | PASS |
| **5** | Interactive Cancel Action | Chromium, Safari | Click "Cancel" on queued job $\to$ Dialog accepted $\to$ Status becomes `.pill-cancelled`. | PASS |
