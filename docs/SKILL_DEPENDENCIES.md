# Skill Dependencies & Runtime Environment Matrix

This document provides a comprehensive dependency map for all 48 active skills in `D:\Hermes\social-control-center\.agents\skills\`. It outlines runtime requirements across Python packages, Node/npm tools, system binaries, and Model Context Protocol (MCP) servers on the Windows host.

---

## 1. Runtime Environment Baseline

| Runtime Layer | Detected Version / Path | Status | Purpose |
| :--- | :--- | :--- | :--- |
| **Operating System** | Windows 11 / Windows Server x64 | Active | Host operating system |
| **Shell** | PowerShell 7 (`pwsh`) | Active | Primary execution shell |
| **Python** | `C:\Python314\python.exe` (3.14.7) | Active | Core scripting runtime for Hermes & UI skills |
| **Python Package Manager** | `uv` 0.13.9 & `pip` 26.2.1 | Active | Dependency resolution & environment management |
| **Google Skill-Reach** | `0.1.0` (in `.venv` via `uv`) | Active | Linting, overlap analysis & empirical CI quality gate |
| **Node.js / npx** | `node` & `npx` on PATH | Active | JavaScript tooling & Playwright test runner |
| **Git** | `git` 2.x on PATH | Active | Version control & workspace state tracking |

---

## 2. Dependencies by Skill Category

### 2.1 Software Engineering & Architecture (8 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `spec-driven-development` | None (Markdown templates) | None | Standard read/write tools | **Ready** (Zero dependencies) |
| `api-and-interface-design` | None (Design references) | None | Standard read/write tools | **Ready** (Zero dependencies) |
| `web-performance-optimization`| None | None | Playwright / DevTools MCP | **Ready** |
| `security-and-hardening` | None (Checklists & guides) | None | Standard read/write tools | **Ready** (Zero dependencies) |
| `test-driven-development` | `pytest` (Optional) | `pytest` / `npm test` | Shell `run_command` | **Ready** |
| `simplify-code` | None (Subagent instructions) | `git` | Antigravity `invoke_subagent` | **Ready** (`code-reviewer` agent) |
| `subagent-driven-development` | None | None | Antigravity `invoke_subagent` | **Ready** |
| `verification-before-completion`| None | None | Shell `run_command` | **Ready** |

### 2.2 UI, Design & Frontend (5 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `ui-ux-pro-max` | Standard library (`sqlite3`, `csv`, `json`) | None | None (runs local `scripts/search.py`) | **Ready** |
| `claude-design` | None (Single-file HTML) | None | None | **Ready** |
| `popular-web-designs` | None (CSS/HTML templates) | None | None | **Ready** |
| `accessibility-engineering` | None | None | Playwright MCP (`browser_*`) | **Ready** |
| `architecture-diagram` | None (SVG generator) | None | None | **Ready** |

### 2.3 Testing & Quality Assurance (5 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `playwright-testing` | None | `npx playwright` | Playwright MCP tools | **Ready** (MCP active; `npx playwright` optional) |
| `dogfood` | None | None | Playwright MCP tools | **Ready** |
| `systematic-debugging` | None | None | Standard read/write & shell | **Ready** |
| `spike` | None | None | Antigravity `invoke_subagent` | **Ready** (`spike-runner` agent) |
| `requesting-code-review` | None | `git` | Antigravity `invoke_subagent` | **Ready** (`code-reviewer` agent) |

### 2.4 Social Media & Content Marketing (3 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `social-media-content-calendar`| None (Markdown schemas) | None | None | **Ready** |
| `youtube-content` | `yt-dlp` (Optional for media) | `yt-dlp` (Optional) | None | **Functional** (Can use transcript APIs or `pip install yt-dlp`) |
| `humanizer` | None | None | None | **Ready** |

### 2.5 Media & Creative Generation (5 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `baoyu-infographic` | None (SVG / HTML) | None | None | **Ready** |
| `manim-video` | `manim` (Optional) | `ffmpeg` | Shell `run_command` | **Requires ffmpeg** if rendering video locally |
| `ascii-video` | `opencv-python` (Optional) | `ffmpeg` | Shell `run_command` | **Requires ffmpeg** if converting video locally |
| `p5js` | None (HTML5 Canvas) | None | Browser preview | **Ready** |
| `songwriting-and-ai-music` | None | None | None | **Ready** |

### 2.6 Documents & Workflow Automation (6 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `microsoft-office` | `python-docx`, `openpyxl` | None | Shell `run_command` | **Ready** (`pip install python-docx openpyxl` when needed) |
| `pdf` | `pypdf`, `pdfplumber` | None | Shell `run_command` | **Ready** (`pip install pypdf` when needed) |
| `document-to-action-items` | None | None | None | **Ready** |
| `meeting-action-items` | None | None | None | **Ready** |
| `weekly-review-planning` | None | None | None | **Ready** |
| `teams-meeting-pipeline` | None | None | None | **Ready** |

### 2.7 Research, Intelligence & Knowledge (6 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `arxiv` | `urllib` (Standard library) | None | Web search / API | **Ready** (Verified working via `search_arxiv.py`) |
| `obsidian` | None (Markdown files) | None | Standard file tools | **Ready** |
| `grounded-citations` | Standard library | None | Web search / API | **Ready** (Verified working via `sources.py`) |
| `competitor-news-monitor` | `requests`, `beautifulsoup4` | None | Web search / API | **Ready** |
| `product-price-monitor` | `requests`, `beautifulsoup4` | None | Web search / API | **Ready** |
| `blocked-page-recovery` | `requests` (Fallback: web archive) | None | Web / curl | **Ready** (Verified working via `recover_page.py`) |

### 2.8 CLI Integration & Delegation (6 Skills)
| Skill Name | Python Packages | System Binaries | MCP Tools Required | Status / Remedy |
| :--- | :--- | :--- | :--- | :--- |
| `claude-code` | None | `claude` (Anthropic CLI) | Shell `run_command` | **Optional CLI** (If installed by user) |
| `codex` | None | `codex` (OpenAI CLI) | Shell `run_command` | **Optional CLI** (If installed by user) |
| `github` | None | `gh` (GitHub CLI) | Shell `run_command` | **Ready** (Requires `gh auth login` for authenticated actions) |
| `google-workspace` | None | `gws` (Google CLI) | Shell `run_command` | **Optional CLI** (If configured by user) |
| `himalaya` | None | `himalaya` (Email CLI) | Shell `run_command` | **Optional CLI** (If configured with IMAP/SMTP) |
| `maps` | `requests` (Standard OSM API) | None | Web / OSM API | **Ready** (Verified working via `maps_client.py`) |
| `codebase-inspection` | `pygount` | `pygount` | Shell `run_command` | **Optional CLI** (`pip install pygount`) |
| `computer-use` | `pyautogui`, `pillow` | None | Shell / Desktop | **Optional** (Host GUI access) |
| `hermes-agent` | None | `hermes` CLI | Shell `run_command` | **Ready** (Hermes CLI verified working) |

---

## 3. Configured MCP Servers & Tools

Antigravity provides direct native tool invocation for configured Model Context Protocol (MCP) servers:

### 3.1 Playwright MCP (`playwright`)
- **Active Tools**:
  - `browser_navigate`: Open any web URL.
  - `browser_click`: Click interactive elements by selector or coordinate.
  - `browser_fill_form`: Populate input forms.
  - `browser_take_screenshot`: Capture full-page or element screenshot artifacts.
  - `browser_snapshot`: Read accessibility/DOM tree snapshot.
- **Consumer Skills**: `playwright-testing`, `dogfood`, `accessibility-engineering`, `web-performance-optimization`.

### 3.2 Canva MCP (`canva`)
- **Active Tools**:
  - `generate-design`, `export-design`, `create-design`, `get-assets`, `search-designs`.
- **Consumer Skills**: `baoyu-infographic`, `claude-design`, `social-media-content-calendar`.

### 3.3 Firebase MCP (`firebase-mcp-server`)
- **Active Tools**:
  - `firestore_*`, `auth_*`, `storage_*`, `firebase_deploy`.
- **Consumer Skills**: Backend integration for the future Social Media Control Center.

---

## 4. Windows Execution Best Practices

1. **Path Formatting**: Always use forward slashes (`/`) or `pathlib.Path` in Python code and documentation to avoid escaping issues with Windows backslashes (`\`).
2. **Terminal Character Encoding**: Ensure Python scripts configure UTF-8 output when writing to console:
   ```python
   import sys
   sys.stdout.reconfigure(encoding="utf-8")
   ```
3. **Subprocess Execution**: When running Python tools via `run_command` in pwsh, invoke via `python <script_path>` with arguments wrapped in quotes if paths contain spaces.
