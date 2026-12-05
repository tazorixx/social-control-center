# Content Approval & Editorial Workflow

## Executive Summary
This document specifies the multi-tier editorial approval state machine, mandatory feedback enforcement, audit logging architecture, and local development identity model for the Hermes Social Media Control Center.

---

## 1. Approval State Machine & Transitions

```
                 +-------------------+
                 |       DRAFT       | <-------------------+
                 +-------------------+                     |
                           |                               |
                   [submit | save]                         | [edit / cancel]
                           v                               |
                 +-------------------+                     |
+--------------> | PENDING_APPROVAL  |                     |
|                +-------------------+                     |
|                   |             |                        |
|        [approve]  |             | [reject + reason]      |
|                   v             v                        |
|           +------------+   +------------+                |
|           |  APPROVED  |   |  REJECTED  |                |
|           +------------+   +------------+                |
|                 |                |                       |
|      [schedule] |                | [resubmit]            |
|                 v                +-----------------------+
|           +------------+
+---------- | SCHEDULED  |
 [cancel]   +------------+
                  |
        [publish] |
                  v
            +------------+
            | PUBLISHED  |
            +------------+
```

---

## 2. Transition Rules Matrix

| Current State | Allowed Action | Next State | Required Payload | Guard Conditions |
|---|---|---|---|---|
| `DRAFT` | `submit` | `PENDING_APPROVAL` | `actor` (optional) | Post must have valid title & content. |
| `PENDING_APPROVAL` | `approve` | `APPROVED` | `actor` (optional) | Populates `approved_by` and `approved_at`. |
| `PENDING_APPROVAL` | `reject` | `REJECTED` | `reason` (**strictly required**) | Rejection reason must be non-empty string. |
| `REJECTED` | `resubmit` | `PENDING_APPROVAL` | `actor` (optional) | Clears `rejection_reason`. |
| `APPROVED` | `schedule` | `SCHEDULED` | `scheduled_at` | `scheduled_at` must be a future timestamp. |
| `SCHEDULED` | `cancel` | `DRAFT` or `APPROVED` | None | Queued publishing jobs are marked `CANCELLED`. |

---

## 3. Mandatory Rejection Feedback Enforcement

Reviewers cannot reject a post without explaining why.
1. **API Guard**: `ApprovalService.rejectPost(id, reason, actor)` validates `reason.trim().length > 0`. Throws HTTP 400 `"A rejection reason is strictly required when rejecting a post."` if missing.
2. **UI Enforcement**: In the Reject Modal, the "Confirm Rejection ✕" button is disabled until the reviewer enters explanatory text.
3. **Relational Storage**: The reason is persisted in `posts.rejection_reason` and embedded into `audit_logs.details`.
4. **Author Remediation**: In the Content Studio, the author sees a prominent red banner with the exact rejection reason and a one-click "Resubmit for Review ↻" button.

---

## 4. Immutable Audit Trail (`audit_logs`)

Every workflow transition is captured in SQLite in the append-only `audit_logs` table:

```sql
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,       -- SUBMIT_APPROVAL, APPROVE, REJECT, RESUBMIT, RESCHEDULE, etc.
  entity_type TEXT NOT NULL,  -- post, media, job
  entity_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT "{}",
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
```

Authors and reviewers can click "Audit Trail 📋" in Content Studio to inspect the chronological timeline of actions, actor identities, and revision notes.

---

## 5. Local Development Identity Model

To enable friction-free local and air-gapped development without requiring external OAuth provider servers:
- **Default Identity**: `"Local Dev (Owner)"` is used as the default actor identity if no session token is provided.
- **Header Override**: API clients can supply `x-user-id` header or pass `actor` in the request body.
- **Production Extension**: Ready for NextAuth / JWT / session tokens by reading the authenticated user ID in route handlers.

---

## 6. API Reference

### 6.1 Get Post Approval History
```http
GET /api/posts/{id}/approval
```
**Response 200**:
```json
{
  "history": [
    {
      "id": "uuid",
      "action": "REJECT",
      "actor_id": "Reviewer",
      "details": "Rejection reason: Caption needs compliance disclaimer.",
      "created_at": "2026-11-24T17:00:00.000Z"
    }
  ]
}
```

### 6.2 Execute Workflow Action
```http
POST /api/posts/{id}/approval
Content-Type: application/json

{
  "action": "submit" | "approve" | "reject" | "resubmit",
  "reason": "String (required for reject)",
  "actor": "Optional actor name"
}
```
**Response 200**:
```json
{
  "post": { "id": "...", "status": "APPROVED", ... },
  "history": [ ... ]
}
```

---

## Update: Phase 1 publishing rules (2026-12-05)

The owner's rules now decide whether approval is required. See `src/lib/services/publishing-policy.ts`:

- **Direct scheduling (`approvalMode = DIRECT`, default):** a post created or edited with a schedule becomes `SCHEDULED` immediately, and a `DIRECT_SCHEDULE` audit entry is written. With `REQUIRED` it becomes `PENDING_APPROVAL` and keeps its time. Approval then creates the jobs.
- **Auto-publish daily content (default ON):** `DailyAutoPublisher` (`src/lib/services/daily-auto-publisher.ts`) approves finished daily items as *Auto-publish (daily content policy)* after a media check.
- **What a client can set:** `PATCH /api/posts/[id]` can only set `DRAFT`, `SCHEDULED` or `ARCHIVED`, or keep the current status. Anything else returns `409`.
- **Pending approval means no jobs:** `submitForApproval` cancels queued jobs.
- **Worker check:** the worker skips jobs whose post is `DRAFT`, `PENDING_APPROVAL`, `REJECTED` or `ARCHIVED`.

