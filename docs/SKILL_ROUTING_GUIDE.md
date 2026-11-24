# Antigravity Skills Routing & Decision Guide

This guide provides a centralized decision framework for users and AI agents to discover, select, and route tasks across the **48 production skills** and custom subagents in `D:\Hermes\social-control-center`.

---

## 1. Quick Decision Tree

```mermaid
flowchart TD
    Start["User Request"] --> Type{"What is the primary objective?"}
    
    Type -->|"Software Development"| Dev["Software & Coding"]
    Type -->|"UI / UX & Design"| UI["UI / UX Design"]
    Type -->|"Testing & QA"| QA["Testing & Debugging"]
    Type -->|"Social & Media"| Media["Social & Media Operations"]
    Type -->|"Research & Knowledge"| Res["Research & Knowledge"]
    Type -->|"Office & Productivity"| Prod["Productivity & Workflows"]
    Type -->|"External CLI / Delegation"| CLI["CLI & Agent Delegation"]

    Dev --> DevSpec{"Specification exists?"}
    DevSpec -->|"No"| S1["spec-driven-development"]
    DevSpec -->|"API Contract"| S2["api-and-interface-design"]
    DevSpec -->|"Writing Code"| DevCode{"Approach?"}
    DevCode -->|"Strict TDD"| S3["test-driven-development"]
    DevCode -->|"Subagent Team"| S4["subagent-driven-development"]
    DevCode -->|"Post-Code Cleanup"| S5["simplify-code"]
    DevCode -->|"Pre-Commit Gate"| S6["verification-before-completion"]
    DevCode -->|"Security Audit"| S7["security-and-hardening"]

    UI --> UIDec{"Design Stage?"}
    UIDec -->|"Tokens, Palettes, Styles"| U1["ui-ux-pro-max"]
    UIDec -->|"Linear/Stripe Aesthetics"| U2["popular-web-designs"]
    UIDec -->|"One-off HTML Mockup"| U3["claude-design"]
    UIDec -->|"System Architecture"| U4["architecture-diagram"]
    UIDec -->|"Accessibility Audit"| U5["accessibility-engineering"]

    QA --> QADec{"Problem Type?"}
    QADec -->|"Unknown Bug / Crash"| Q1["systematic-debugging"]
    QADec -->|"Exploratory Web QA"| Q2["dogfood"]
    QADec -->|"Automated Browser Tests"| Q3["playwright-testing"]
    QADec -->|"Tech Evaluation Spike"| Q4["spike (spike-runner agent)"]
    QADec -->|"Pre-commit Review Scan"| Q5["requesting-code-review"]

    Media --> MedDec{"Content Type?"}
    MedDec -->|"Campaign Calendar"| M1["social-media-content-calendar"]
    MedDec -->|"YouTube Video Repurposing"| M2["youtube-content"]
    MedDec -->|"AI Text Polish / Humanize"| M3["humanizer"]
    MedDec -->|"Infographic Layout"| M4["baoyu-infographic"]
    MedDec -->|"Animation"| M5["manim-video / ascii-video / p5js"]

    Res --> ResDec{"Information Source?"}
    ResDec -->|"Academic Papers"| R1["arxiv"]
    ResDec -->|"Personal Vault Notes"| R2["obsidian"]
    ResDec -->|"Web with Strict Citations"| R3["grounded-citations"]
    ResDec -->|"Market Intelligence"| R4["competitor-news-monitor / product-price-monitor"]
    ResDec -->|"Blocked HTTP Page"| R5["blocked-page-recovery"]

    Prod --> ProdDec{"Document Type?"}
    ProdDec -->|"Word docx / Excel xlsx"| P1["microsoft-office"]
    ProdDec -->|"PDF Fill / Merge / OCR"| P2["pdf"]
    ProdDec -->|"Action Items from Contract"| P3["document-to-action-items"]
    ProdDec -->|"Action Items from Meeting"| P4["meeting-action-items / teams-meeting-pipeline"]
    ProdDec -->|"Email Management"| P5["email-inbox-triage / himalaya"]
```

---

## 2. Disambiguation Guide: Rival Skill Pairs

When two skills have overlapping keywords, use this table to route accurately:

| Rival Pair | Use Skill A When... | Use Skill B When... |
| :--- | :--- | :--- |
| `claude-code` vs `codex` | You want to delegate execution specifically to Anthropic's **Claude Code CLI** (`claude`). | You want to delegate execution specifically to OpenAI's **Codex CLI** (`codex`). |
| `document-to-action-items` vs `meeting-action-items` | Extracting obligations, milestones, and deliverables from **static documents** (contracts, legal PDFs, project briefs). | Extracting action items, task owners, and next steps from **conversations or meeting minutes**. |
| `microsoft-office` vs `pdf` | Creating or modifying **Word (.docx)** and **Excel (.xlsx)** documents with data tables and formatting. | Merging, filling, extracting text from, or OCRing **PDF files**. |
| `ui-ux-pro-max` vs `popular-web-designs` | Designing a system from scratch using **comprehensive token datasets** (80 styles, 194 product palettes, font pairings, UX rules). | Implementing a page directly styled after an existing **iconic SaaS design system** (Linear, Stripe, Vercel). |
| `web-performance-optimization` vs `api-and-interface-design` | Measuring and optimizing **latency, bundle size, Core Web Vitals (LCP/CLS)**, or fixing slow database queries. | Designing the **structure, types, endpoints, and schemas** of REST/GraphQL APIs before or during implementation. |
| `social-media-content-calendar` vs `youtube-content` | Planning an overall **multi-channel social campaign calendar** with publication schedules across platforms. | Repurposing a specific **YouTube video transcript** into a thread, summary, or blog article. |
| `systematic-debugging` vs `dogfood` | Tracking down the **root cause of a specific reproducible bug or crash** via hypothesis testing. | Performing **open-ended exploratory QA** on an active web app to find visual and interactive glitches. |
| `spec-driven-development` vs `test-driven-development` | Defining **what to build** (PRD, capability maps, user stories, acceptance criteria) before coding. | Implementing **code using tests first** (RED-GREEN-REFACTOR cycle). |
| `simplify-code` vs `requesting-code-review` | Running an **automated multi-agent refactoring pass** to eliminate dead code and improve maintainability. | Running a **pre-commit quality gate scan** for security, standards compliance, and generating a review receipt. |
| `email-inbox-triage` vs `himalaya` | Reading and **triaging an inbox to prioritize emails** and draft safe replies. | Executing terminal-based **IMAP/SMTP commands** via the `himalaya` CLI. |

---

## 3. Subagent Routing & Roles (`.agents/agents/`)

Antigravity supports dispatching specialized subagents via `invoke_subagent`. Two workspace subagents are pre-configured:

### 3.1 `code-reviewer`
- **Definition**: `.agents/agents/code-reviewer.md`
- **Role**: Independent code review specialist.
- **When to Invoke**:
  - Pre-commit reviews before opening PRs.
  - Reviewing diffs produced by `simplify-code` or `requesting-code-review`.
  - Security and style conformance audits.
- **Constraints**: Read-only tools only. Prohibited from running modifying commands.

### 3.2 `spike-runner`
- **Definition**: `.agents/agents/spike-runner.md`
- **Role**: Technical spike specialist for rapid prototypes and tech evaluations.
- **When to Invoke**:
  - When comparing rival libraries or architectures (e.g. Redis vs Memcached).
  - Building throwaway probes without polluting production code.
- **Constraints**: Must isolate all output inside disposable directories (`scratch/spike/`).

---

## 4. Antigravity Slash Commands Reference

Recommend these native slash commands to the user when appropriate:

- `/goal`: Recommend for long-running, autonomous tasks (e.g. overnight test suites or deep refactoring) where the agent should not stop until the goal is fully achieved.
- `/schedule`: Recommend when setting up periodic monitors (e.g. running `competitor-news-monitor` or `product-price-monitor` every morning).
- `/browser`: Recommend when opening interactive browser sessions for visual inspection or testing.
- `/grill-me`: Recommend before creating major PRDs or architectures to align on design decisions through an interactive interview.
- `/teamwork-preview`: Recommend when orchestrating multi-agent tasks with `subagent-driven-development`.
- `/boost`: Recommend for complex architecture, deep reasoning, or strategic planning tasks.
- `/learn`: Recommend when capturing durable project learnings or custom agent rules.
