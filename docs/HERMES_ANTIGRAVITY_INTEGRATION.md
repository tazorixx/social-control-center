# Hermes Agent Capabilities Integration in Google Antigravity

This document outlines the integration of **38 Hermes Agent skills** into **Google Antigravity** within the `social-control-center` workspace (`D:\Hermes\social-control-center`).

---

## 1. Executive Summary & Architecture

Hermes Agent (by Nous Research) implements an extensible, prompt-and-script-based agent skills standard. Antigravity discovers workspace customizations located at `.agents/skills/<skill-name>/SKILL.md`.

### Core Migration Principles
1. **Source Preservation**: The original Hermes installation (`D:\Hermes\hermes-agent`) and user skill data (`C:\Users\ASUS\AppData\Local\hermes\skills`) remain completely untouched.
2. **Safe Workspace Import**: Exactly 38 active, Windows-compatible Hermes skills were imported into `D:\Hermes\social-control-center\.agents\skills/`.
3. **No Unsafe Secret Propagation**: Zero API keys, tokens, session databases, or `.env` credential files were copied.
4. **Targeted Adaptation**: Hermes tool names were not blindly replaced. Instead, targeted Antigravity runtime notes and mappings (`> [!NOTE]`) were added to skills requiring specific Antigravity execution instructions.
5. **No Automatic Script Execution**: All accompanying scripts (`scripts/`, `references/`, `templates/`) were safely preserved and inspected for dependencies and security implications.

---

## 2. Inventory of Imported Skills (38 Skills)

| # | Skill Name | Hermes Category | Files | Primary Capability |
|---|---|---|:---:|---|
| 1 | `claude-code` | autonomous-ai-agents | 1 | Delegate coding tasks and PRs to Claude Code CLI. |
| 2 | `codex` | autonomous-ai-agents | 1 | Delegate coding tasks and PRs to OpenAI Codex CLI. |
| 3 | `computer-use` | autonomous-ai-agents | 1 | Background desktop automation workflows. |
| 4 | `hermes-agent` | autonomous-ai-agents | 23 | Comprehensive hub to configure, inspect, and orchestrate Hermes Agent. |
| 5 | `architecture-diagram` | creative | 2 | Dark-themed SVG architecture and cloud diagrams rendered to HTML. |
| 6 | `ascii-video` | creative | 10 | Production pipeline to convert video/audio to colored ASCII animations. |
| 7 | `baoyu-infographic` | creative | 46 | Structured analysis and generation of infographics across 21 layouts and 21 visual styles. |
| 8 | `claude-design` | creative | 1 | Clean, accessible modern frontend design and UX workflows. |
| 9 | `humanizer` | creative | 1 | De-AIify writing, removing formulaic filler and robotic prose structures. |
| 10 | `manim-video` | creative | 18 | Mathematical, technical, and educational animations using Manim Community. |
| 11 | `p5js` | creative | 19 | Generative visual art, interactive graphics, and video rendering via p5.js. |
| 12 | `popular-web-designs` | creative | 41 | Design tokens, layouts, and typography inspired by 30+ top modern web apps. |
| 13 | `songwriting-and-ai-music` | creative | 1 | Songwriting craft, lyric structure, and Suno AI music prompting. |
| 14 | `email-inbox-triage` | email | 1 | Priority thread filtering and safe response drafting. |
| 15 | `himalaya` | email | 3 | Terminal IMAP/SMTP email client integration via Himalaya CLI. |
| 16 | `youtube-content` | media | 3 | Transcript extraction and transformation into summaries, chapters, threads, and articles. |
| 17 | `obsidian` | note-taking | 1 | Filesystem-first Obsidian vault note reading, searching, wikilinking, and editing. |
| 18 | `document-to-action-items` | productivity | 1 | Extract verifiable obligations, deadlines, and action items from documents. |
| 19 | `google-workspace` | productivity | 8 | Gmail, Calendar, Drive, Docs, and Sheets integration via Python/OAuth bridge. |
| 20 | `maps` | productivity | 2 | Geocoding, reverse geocoding, routing, and POI lookups via OpenStreetMap/OSRM. |
| 21 | `meeting-action-items` | productivity | 1 | Meeting note synthesis into cited decisions, owners, and tickets. |
| 22 | `microsoft-office` | productivity | 30 | Word (`.docx`), PowerPoint (`.pptx`), and Excel (`.xlsx`) creation, reading, and editing. |
| 23 | `pdf` | productivity | 21 | PDF creation, extraction, splitting, merging, watermarking, stamping, and form filling. |
| 24 | `product-price-monitor` | productivity | 1 | Contract-based product price tracking and alert scheduling. |
| 25 | `teams-meeting-pipeline` | productivity | 1 | Microsoft Teams meeting summary, replay, and Graph subscription operations. |
| 26 | `weekly-review-planning` | productivity | 1 | Weekly review reset, commitment tracking, and priority planning. |
| 27 | `arxiv` | research | 2 | Academic paper search, abstract retrieval, and PDF access via arXiv API. |
| 28 | `competitor-news-monitor` | research | 1 | Systematic news monitoring, competitive intelligence, and cited digests. |
| 29 | `grounded-citations` | research | 5 | Deterministic `[n]` citation ledger ensuring verifiable, fact-checked claims. |
| 30 | `codebase-inspection` | software-development | 1 | Codebase metrics (LOC, language breakdown, comment ratios) using `pygount`. |
| 31 | `dogfood` | software-development | 3 | Exploratory QA testing of web applications with structured defect reporting. |
| 32 | `github` | software-development | 17 | End-to-end GitHub operations via `gh` CLI (PRs, issues, reviews, repo administration). |
| 33 | `requesting-code-review` | software-development | 1 | Multi-gate code review with independent reviewer subagent. |
| 34 | `simplify-code` | software-development | 1 | Parallel 4-angle code cleanup (duplication, complexity, maintainability, tests). |
| 35 | `spike` | software-development | 1 | Structured throwaway technical experiments to validate approaches before building. |
| 36 | `systematic-debugging` | software-development | 1 | 4-phase root-cause debugging methodology. |
| 37 | `test-driven-development` | software-development | 1 | Enforced Red-Green-Refactor test-driven development workflow. |
| 38 | `blocked-page-recovery` | web | 2 | Resilient web scraping recovery (handling 403, 429, WAF, bot challenges). |

---

## 3. Tool Mapping & Adaptations

Antigravity provides a rich set of native tools and MCP servers that map cleanly to Hermes tool equivalents:

| Hermes Tool / Concept | Antigravity Native / MCP Equivalent | Operational Notes |
|---|---|---|
| `terminal` | `run_command` (pwsh on Windows) | Use PowerShell syntax on Windows. Set appropriate wait times. |
| `read_file` | `view_file` | Supports line slicing (`StartLine`, `EndLine`), line numbers, and media. |
| `patch` | `replace_file_content` | Precision drop-in replacements with exact character matching. |
| `write_file` | `write_to_file` | Creates or overwrites files. Includes artifact metadata. |
| `search_files` (names) | `find_by_name` | Fast file search with glob patterns. |
| `search_files` (content) | `grep_search` | Ripgrep-powered exact or regex text searches. |
| `web_extract` | `read_url_content` | Fast HTTP markdown converter for public web pages. |
| `web_search` | `search_web` | Web search with synthesis and citations. |
| `vision_analyze` | `view_file` (multimodal) | Antigravity models natively inspect images and media passed to `view_file`. |
| `browser_exec` | Playwright MCP / Chrome DevTools MCP | `browser_navigate`, `browser_click`, `browser_fill_form`, `browser_take_screenshot`. |
| `delegate_task` / `spawn_agent` | `invoke_subagent` / `define_subagent` | Launch concurrent subagents (`self`, `research`) with distinct prompts. |
| `image_generate` | `generate_image` | Native tool supporting 1:1, 16:9, 9:16, 4:3, 3:4 aspect ratios. |
| `cronjob` | `schedule` | Supports one-shot timers and recurring 5-field cron jobs (`CronExpression`). |

### Skills Specifically Adapted for Antigravity

1. **`requesting-code-review`**:
   - *Adaptation*: Added Antigravity subagent invocation note in Step 5. Delegate using `invoke_subagent` or pair with Antigravity's `ce-code-review` skill.
2. **`simplify-code`**:
   - *Adaptation*: Added note in Phase 2 for concurrent reviewer fan-out using `invoke_subagent` or sequential inline passes.
3. **`spike`**:
   - *Adaptation*: Added mapping for parallel comparison spikes using `invoke_subagent` with multiple entries in the `Subagents` array.
4. **`dogfood`**:
   - *Adaptation*: Documented use of Playwright MCP (`browser_navigate`, `browser_take_screenshot`) and viewing captured screenshots with `view_file`.
5. **`computer-use`**:
   - *Adaptation*: Added prominent runtime capability notice distinguishing browser web automation (supported via Playwright MCP) from OS-level GUI driving (which requires the external Hermes CLI agent or OS-specific CUA drivers).
6. **`obsidian`**:
   - *Adaptation*: Explicitly mapped vault browsing and searching to `view_file`, `find_by_name`, and `grep_search`.
7. **`product-price-monitor`**:
   - *Adaptation*: Mapped scheduled price tracking to Antigravity's native `schedule` tool (`CronExpression`).
8. **`grounded-citations`**:
   - *Adaptation*: Provided relative script path (`python .agents/skills/grounded-citations/scripts/sources.py`) and mapped web lookups to `search_web` and `read_url_content`.
9. **`google-workspace`**:
   - *Adaptation*: Provided Windows-friendly execution command (`python .agents/skills/google-workspace/scripts/setup.py`) and pointed to existing tokens in `$env:HERMES_HOME`.
10. **`baoyu-infographic`**:
    - *Adaptation*: Mapped image generation directly to Antigravity's native `generate_image` tool and `write_to_file`.
11. **`microsoft-office` & `pdf`**:
    - *Adaptation*: Replaced Linux/bash-only venv bootstrap snippets with clean Windows PowerShell instructions and required pip dependencies.
12. **`youtube-content`**:
    - *Adaptation*: Provided direct script invocation via `python .agents/skills/youtube-content/scripts/fetch_transcript.py`.
13. **`teams-meeting-pipeline`**:
    - *Adaptation*: Noted reliance on external Hermes CLI (`hermes.exe`) and Microsoft Graph configuration.

---

## 4. Hermes-Specific Features Not Yet Integrated (Excluded Skills)

### The 6 Excluded Skills

The following 6 skills from the Hermes repository were **not** imported into the active Windows Antigravity workspace:

| Skill | Category | Reason for Exclusion |
|---|---|---|
| `apple-notes` | `apple` | **Platform incompatible**: Requires macOS-only `memo` CLI and Apple Notes AppleScript API. |
| `apple-reminders` | `apple` | **Platform incompatible**: Requires macOS-only `reminders` CLI and EventKit API. |
| `findmy` | `apple` | **Platform incompatible**: Requires macOS-only FindMy private framework and local device caches. |
| `imessage` | `apple` | **Platform incompatible**: Requires macOS-only SQLite chat database access (`~/Library/Messages/chat.db`) and AppleScript. |
| `xurl` | `social-media` | **Platform incompatible**: Declared for `[linux, macos]` only; relies on Unix pipes and specific POSIX binaries. |
| `sdlc-review` | `devops` | **Runtime incompatible**: Hard-bound to Hermes internal Kanban daemon (`requires_toolsets: [kanban]`, `environments: [kanban]`). Uses `kanban_show`, `kanban_complete`, `kanban_request_changes`. |

### Unavailable Hermes Runtime Features

1. **Internal Kanban Database**:
   - Hermes includes an SQLite-backed Kanban board (`kanban.db`) with automated card dispatching. In Antigravity, task management is handled via git issues/PRs or project task lists.
2. **Hermes Gateway & Relays**:
   - Hermes features live communication bridges for Telegram, Discord, Slack, WhatsApp, Signal, and Matrix. These require the background `hermes gateway` process.
3. **CUA Background OS Desktop Automation**:
   - Hermes's `computer_use` tool leverages a local `cua-driver` service for background desktop app interaction. In Antigravity, browser tasks are run via Playwright MCP, while system tasks run via PowerShell CLI.

---

## 5. External Dependencies & Setup Guide

While many skills rely solely on Python standard libraries (e.g., `arxiv`, `maps`, `blocked-page-recovery`), several skills require external Python packages or system binaries.

### Python Packages

To use document, PDF, media, and code-inspection skills on Windows, install the required libraries:

```powershell
# Document processing (Word, Excel, PowerPoint)
pip install python-docx openpyxl python-pptx

# PDF processing and form manipulation
pip install pypdf reportlab pypdfium2 pymupdf

# Media and Codebase Analysis
pip install youtube-transcript-api pygount
```

### System Binaries (Optional)

| Binary | Used By Skills | Windows Installation (via Winget or Choco) |
|---|---|---|
| `gh` | `github` | `winget install GitHub.cli` |
| `ffmpeg` | `ascii-video`, `manim-video` | `winget install Gyan.FFmpeg` |
| `himalaya` | `himalaya` | Download from GitHub Releases or `cargo install himalaya` |
| `pandoc` | `microsoft-office`, `pdf` | `winget install JohnMacFarlane.Pandoc` |
| `soffice` (LibreOffice) | `microsoft-office` | `winget install TheDocumentFoundation.LibreOffice` |

---

## 6. How to Invoke Imported Skills in Antigravity

Antigravity uses **progressive disclosure** for skills:
- Skill names and descriptions in `.agents/skills/<skill-name>/SKILL.md` are indexed automatically.
- The complete content is loaded into the agent's context when a user request matches the skill's purpose.

### Activation Methods

1. **Conversational Intent (Recommended)**:
   Simply describe what you want done. Antigravity will match your prompt to the skill's frontmatter description:
   - *"Inspect the lines of code in this repository and give me a language breakdown"* -> Activates `codebase-inspection`.
   - *"Extract the action items and deadlines from this PDF"* -> Activates `document-to-action-items` / `pdf`.
   - *"Create an architectural diagram for our microservices in HTML"* -> Activates `architecture-diagram`.
   - *"Search arXiv for recent papers on reasoning models"* -> Activates `arxiv`.
   - *"Help me de-AIify this technical blog post"* -> Activates `humanizer`.

2. **Explicit Skill Mention**:
   You can directly request a skill in chat:
   - `Use the obsidian skill to search my notes for project ideas.`
   - `Run the requesting-code-review skill before I commit these changes.`
   - `/youtube-content https://www.youtube.com/watch?v=...`

3. **Orchestrating Existing Hermes from Antigravity**:
   To inspect or run commands in your existing Hermes setup:
   - `Use the hermes-agent skill to check the status of my Hermes CLI.`
   Antigravity will execute `hermes.exe status` via `run_command`.

---

## 7. Stage 2 Expansion & Quality Gate Verification

In Stage 2, the Antigravity workspace underwent comprehensive runtime smoke testing, custom subagent integration, GitHub skills expansion, and empirical evaluation using Google's `skill-reach` framework:

1. **48 Active Skills**:
   - 38 Foundation Hermes Skills (100% smoke tested, zero regression).
   - 10 Curated GitHub Skills imported across software engineering, security, UI/UX, and testing (`ui-ux-pro-max`, `spec-driven-development`, `web-performance-optimization`, `accessibility-engineering`, `api-and-interface-design`, `security-and-hardening`, `subagent-driven-development`, `verification-before-completion`, `playwright-testing`, `social-media-content-calendar`).
2. **Custom Subagent Integration (`.agents/agents/`)**:
   - `code-reviewer`: Independent code review specialist for `requesting-code-review` and `simplify-code`.
   - `spike-runner`: Prototype and technology evaluation specialist for `spike`.
3. **Google Skill-Reach Quality Gate**:
   - Static Pre-flight: 0 errors, 0 warnings across all 48 skills.
   - Empirical Evaluation: 100% recall, 100% accuracy, 0% misroute rate on a 48-query benchmark.
   - Overlap Analysis: `outranked_by: 0` for all skills (no eclipse or shadowing).

### Companion Documentation Suite
- [Runtime Smoke Tests Report](file:///D:/Hermes/social-control-center/docs/ANTIGRAVITY_RUNTIME_SMOKE_TESTS.md)
- [GitHub Skills Catalog & Registry](file:///D:/Hermes/social-control-center/docs/GITHUB_SKILL_CATALOG.md)
- [Skill Dependencies & Runtime Matrix](file:///D:/Hermes/social-control-center/docs/SKILL_DEPENDENCIES.md)
- [Skill Security & Hardening Audit](file:///D:/Hermes/social-control-center/docs/SKILL_SECURITY_AUDIT.md)
- [Google Skill-Reach Evaluation Report](file:///D:/Hermes/social-control-center/docs/SKILL_REACH_REPORT.md)
- [Antigravity Skills Routing Guide](file:///D:/Hermes/social-control-center/docs/SKILL_ROUTING_GUIDE.md)

