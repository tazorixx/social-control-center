# Social Media Control Center — Product Requirements Document (PRD)

**Document Version**: 1.0.0  
**Status**: APPROVED SPECIFICATION  
**Author**: Antigravity Engineering  
**Workspace**: `D:\Hermes\social-control-center`  

---

## 1. Product Vision & Goals

The **Social Media Control Center** is a unified, local-first social media operations workstation. It bridges AI-assisted content ideation with industrial-grade publishing workflows, robust multi-platform scheduling, media asset management, and approval governance across:

- **Instagram** (Feed, Reels, Carousels, Stories)
- **Facebook** (Pages, Groups, Video Reels)
- **YouTube** (Videos, Shorts, Community Posts)
- **LinkedIn** (Company Pages, Personal Profiles, Articles)
- **X / Twitter** (Posts, Threads, Media attachments)

### Core Differentiators
1. **Real Data Persistence**: Zero ephemeral mocks. Every draft, media asset, scheduled post, and audit log persists to a resilient local database.
2. **Platform Fidelity**: Adapters model actual platform limitations (character limits, aspect ratios, video durations, hashtag conventions) with live client-side validation.
3. **Idempotent Background Publishing**: Guarantees zero double-posts through atomic job leasing, idempotency tokens, and exponential backoff.
4. **Local-First & Private**: Sensitive OAuth tokens and private media never leak to third-party telemetry or client-side JavaScript.

---

## 2. Core Functional Modules

### 2.1 Workspace Dashboard
- **Workspace Health**: Real-time status of connected social platforms, publishing engine worker, and AI assistants.
- **Metric Highlights**: Total scheduled posts for the week, pending approvals, published volume, and failed job alerts.
- **Action Streams**: Quick launch buttons for "Create Post", "Upload Media", "Inspect Queue", and "Schedule Campaign".
- **Recent Activity Feed**: Timeline of recently modified drafts, approvals, and execution receipts.

### 2.2 Social Account Management
- **Connection Pipeline**: Official OAuth 2.0 PKCE / Authorization Code flows for supported platforms.
- **Account Cards**: Display account handle, platform icon, profile avatar, account type (e.g. Instagram Business, LinkedIn Company Page), and active token expiry countdown.
- **Token Security**: Tokens encrypted at rest using AES-256-GCM. Decryption keys stored strictly server-side in environment variables.
- **Lifecycle Management**: Re-authenticate, refresh expired tokens, revoke connection, and toggle account publishing status.

### 2.3 Content Studio
- **Multi-Platform Composer**: Write a master message and generate customized, platform-specific overrides (e.g. short form for X, professional tone for LinkedIn, hashtag rich for Instagram).
- **Validation Engine**:
  - **X**: 280-character counter, thread support, up to 4 images or 1 video.
  - **Instagram**: 2,200-character limit, up to 30 hashtags, required media attachment (no text-only posts), 1:1 or 4:5 aspect ratio check.
  - **LinkedIn**: 3,000-character limit, article URL preview generation, PDF document carousels.
  - **YouTube**: Title (100 chars), Description (5,000 chars), category, privacy status (Public, Unlisted, Private), required video file.
  - **Facebook**: 63,206-character limit, rich link previews, video formatting.
- **Live Preview Tabs**: Real-time mock preview rendering the post exactly as it appears in the target platform's native mobile feed.
- **Draft Management**: Auto-save drafts, duplicate existing posts, version history, and tag management.

### 2.4 Media Library
- **Upload Pipeline**: Supports drag-and-drop uploads for JPG, PNG, WebP, GIF, MP4, MOV.
- **Asset Metadata**: Automatic extraction and storage of MIME type, file size, dimensions (width × height), duration (for video), and SHA-256 digest.
- **Tagging & Filtering**: Filter by media type (Image, Video, Document), search by title/tag, and filter by associated campaign.
- **Media Optimization**: Integrated thumbnails and local static serving with cache control headers.

### 2.5 Publishing Calendar
- **Views**: Monthly calendar grid, weekly timeline, and detailed agenda list view.
- **Visual Status Badges**: Clear color coding for `DRAFT` (slate), `PENDING_APPROVAL` (amber), `SCHEDULED` (blue), `PUBLISHED` (emerald), and `FAILED` (rose).
- **Interactive Rescheduling**: Drag-and-drop or modal time picker with explicit time zone display (e.g. `UTC+05:30` / user local time).
- **Conflict & Overlap Detection**: Warns if multiple posts are scheduled for the same platform within a configurable buffer (e.g. < 30 minutes).

### 2.6 Publishing Engine & Background Worker
- **Job Lifecycle**: `QUEUED` -> `PROCESSING` -> `PUBLISHED` | `FAILED` | `RETRYING`.
- **Idempotency Guarantee**: Unique `idempotency_key` (UUID v5 composed of post ID, target account ID, and scheduled timestamp) sent to platform endpoints or validated prior to dispatch.
- **Retry Strategy**: Exponential backoff with jitter for recoverable errors (HTTP 429 Too Many Requests, HTTP 503 Service Unavailable, network timeouts). Max 3 attempts before moving to `FAILED`.
- **Permanent Failure Handling**: Immediate terminal failure on non-recoverable client errors (HTTP 401 Unauthorized, HTTP 403 Forbidden / Scope Missing, Invalid Media Format) with user-actionable error explanation.
- **Execution Log**: Every attempt records timestamp, HTTP request headers (redacted), response status, response payload, and worker ID.

### 2.7 Approval Workflow
- **Roles**: Creator / Contributor, Reviewer / Manager, Admin.
- **Submission Flow**: Creator marks draft as "Submit for Review".
- **Reviewer Interface**: Diff view, platform preview inspection, "Approve & Schedule" or "Request Changes".
- **Feedback Thread**: Reviewers attach specific revision notes (e.g. "Replace image 2 with high-res token asset").
- **Audit Trail**: Immutable record of who approved, rejected, or scheduled each post with ISO timestamps.

### 2.8 Analytics & Performance Reporting
- **Platform-Native Metrics**:
  - Reach, Impressions, Engagements, Likes, Shares/Retweets, Comments, Clicks, Video Views.
- **Snapshot Storage**: Periodic metric polling records historical performance curve (1h, 24h, 7d post-publish).
- **Truth Discipline**: If a platform or tier does not support a metric (e.g. X free API does not provide impression analytics), the UI displays "Not reported by platform" rather than fictitious mock figures.

### 2.9 AI Content Assistance
- **Provider-Neutral Architecture**: Interface abstraction capable of routing prompts to local Hermes agent, Antigravity models, or configured LLMs.
- **Assistance Skills**:
  - Caption drafting based on topic/tone (casual, professional, punchy, educational).
  - Repurposing blog posts or YouTube transcripts (leveraging the `youtube-content` skill) into multi-post threads.
  - Hashtag and keyword extraction.
  - Multi-variant A/B headline drafting.

### 2.10 Video & Creative Studio Hooks
- **Architecture Hook**: Connects to bundled image generation and creative tools (`baoyu-infographic`, `manim-video`, `ascii-video`, Canva MCP, Playwright screenshot generator).
- **Asset Resizing**: Automated generation of 1:1 (square), 9:16 (vertical story/reels), and 16:9 (horizontal landscape) aspect ratios.

---

## 3. Non-Functional & Security Requirements

| Requirement | Target Criteria |
| :--- | :--- |
| **Data Integrity** | ACID transactions via SQLite with WAL (Write-Ahead Logging) mode. |
| **Local Performance** | Dashboard initial page load < 500ms; API responses < 50ms for local queries. |
| **Secret Protection** | Zero client-side storage of access tokens; tokens encrypted with AES-256. |
| **Accessibility** | Conforms to WCAG 2.2 AA (color contrast >= 4.5:1, full keyboard navigation). |
| **Test Coverage** | 100% automated test coverage for core business logic: publishing state machine, idempotency, validation. |
