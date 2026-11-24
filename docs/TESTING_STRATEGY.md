# Social Media Control Center — Testing Strategy & Quality Gates

**Document Version**: 1.0.0  
**Status**: APPROVED TESTING STANDARD  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  

---

## 1. Quality Philosophy & Completion Rules

In accordance with `verification-before-completion` and `test-driven-development`:

1. **Evidence Before Assertions**: A feature cannot be marked completed without executing verification commands and inspecting output.
2. **Real Data Persistence**: Tests must assert that records persist across transactions and database reconnections.
3. **Independent Assertions**: Tests must not merely mirror internal implementation variables. They must test API HTTP responses, database states, and DOM elements.
4. **Strict Status Classifications**:
   - `DONE`: Implementation complete, all unit and integration tests passing.
   - `PARTIAL`: Some functionality working, but acceptance criteria remain.
   - `BLOCKED`: A real external dependency or platform permission is missing.
   - `FAILED`: Tests demonstrate broken behavior or regression.
   - `NOT STARTED`: No implementation yet.
   - `MOCK ONLY`: Simulation behavior for CI; not a live external integration.

---

## 2. Testing Pyramid & Tooling

```mermaid
flowchart TD
    E2E["End-to-End Tests (Playwright)<br/>Browser UI, Mobile Viewport, Navigation, Visual Regression"]
    INT["Integration Tests (Vitest)<br/>API Route Handlers, SQLite Persistence, Adapter Handshakes"]
    UNIT["Unit Tests (Vitest)<br/>Character Counting, AES-256 Token Encryption, Idempotency Keys, State Transitions"]

    UNIT --> INT --> E2E
```

### 2.1 Tooling Configuration
- **Test Runner**: **Vitest** (`vitest`) for ultra-fast, native TypeScript unit and integration testing in Node.js.
- **E2E Automation**: **Playwright** (`@playwright/test` / Playwright MCP) for headless and interactive browser testing.
- **Type Checker**: TypeScript `tsc --noEmit`.
- **Linter**: Next.js / ESLint.
- **Review Specialist**: Antigravity custom subagent [`.agents/agents/code-reviewer.md`](file:///D:/Hermes/social-control-center/.agents/agents/code-reviewer.md) for independent pre-commit scan.

---

## 3. Active Test Matrix

| ID | Test Case | Target Component | Expected Result | Actual Result | Status | Test Command / Evidence |
| :---: | :--- | :--- | :--- | :--- | :---: | :--- |
| **TC-01** | TypeScript Typecheck | Full Codebase | Zero type errors | 0 errors observed | **DONE** | `npm run typecheck` |
| **TC-02** | Next.js Production Build | App Router & Turbopack | Clean build, static/dynamic routes generated | Build succeeded in 1.5s | **DONE** | `npm run build` |
| **TC-03** | Health & Readiness Route | `GET /api/health` | Returns 200 with DB status & system metrics | Pending M1 implementation | **NOT STARTED** | `vitest run tests/api/health.test.ts` |
| **TC-04** | SQLite Schema Migration | `src/lib/db/index.ts` | Initializes tables & WAL mode cleanly | Pending M1 implementation | **NOT STARTED** | `vitest run tests/db/schema.test.ts` |
| **TC-05** | Post Creation & Persistence | `PostService` & SQLite | Post & variants persist; readable across sessions | Pending M2 implementation | **NOT STARTED** | `vitest run tests/services/post.test.ts` |
| **TC-06** | Platform Character Validation | `PostService.validate` | Blocks >280 chars for X, >2200 for IG | Pending M2 implementation | **NOT STARTED** | `vitest run tests/services/validation.test.ts` |
| **TC-07** | AES-256 Token Encryption | `AccountService.encryptToken` | Encrypts with IV & auth tag; decrypts correctly | Pending M2 implementation | **NOT STARTED** | `vitest run tests/services/crypto.test.ts` |
| **TC-08** | Publishing Worker Idempotency | `PublishEngine.claimJob` | Multiple workers cannot lease the same job | Pending M4 implementation | **NOT STARTED** | `vitest run tests/queue/engine.test.ts` |
| **TC-09** | Exponential Retry Backoff | `PublishEngine.handleFailure` | HTTP 429 schedules retry with backoff | Pending M4 implementation | **NOT STARTED** | `vitest run tests/queue/retry.test.ts` |
| **TC-10** | Simulated Adapter Publish | `TestSimulatedAdapter` | Returns simulated 201 with external URL | Pending M4 implementation | **NOT STARTED** | `vitest run tests/adapters/simulated.test.ts` |
| **TC-11** | Responsive UI Layout | Desktop & Mobile Viewports | Sidebar collapses to drawer on <760px; stat grid adapts | Verified in `globals.css` code inspection | **PARTIAL** | Playwright viewport screenshot tests |

---

## 4. Pre-Commit Quality Gate Workflow

Before staging or committing any code changes:
```bash
# 1. Typecheck
npm run typecheck

# 2. Automated Unit & Integration Tests
npm test

# 3. Production Build Validation
npm run build

# 4. Independent Code Review (read-only)
# Invokes .agents/agents/code-reviewer.md
```
Any failure in steps 1–3 immediately blocks publication.
