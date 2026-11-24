# GitHub Skills Catalog & Expansion Registry

This catalog documents the selective expansion of the Antigravity agent skills ecosystem in `D:\Hermes\social-control-center\.agents\skills\`. Building upon the 38 foundation skills imported from Hermes Agent in Stage 1, Stage 2 introduced **10 high-value, non-overlapping GitHub skills** across software engineering, UI/UX, security, testing, and social media workflows.

---

## 1. Catalog Summary

| Category | Skill Name | Source Repository | Author / Maintainer | License | Primary Value Proposition |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UI & Design** | `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | Next Level Builder | MIT | 80 UI styles, 194 product palettes, font pairings, GSAP presets, and token design system intelligence via local search. |
| **Software Engineering** | `spec-driven-development` | `addyosmani/agent-skills` | Addy Osmani | MIT | PRD and functional specification authoring before coding; capability maps and phased milestone management. |
| **Software Engineering** | `web-performance-optimization`| `addyosmani/agent-skills` | Addy Osmani | MIT | Core Web Vitals (LCP, INP, CLS) diagnosis, bundle reduction, query profiling, and frontend/backend latency tuning. |
| **Software Engineering** | `accessibility-engineering` | `addyosmani/agent-skills` | Addy Osmani | MIT | WCAG 2.2 AA auditing, screen reader semantics, keyboard traps, ARIA roles, and accessibility remediation. |
| **Software Engineering** | `api-and-interface-design` | `addyosmani/agent-skills` | Addy Osmani | MIT | Public REST and GraphQL endpoint contracts, TypeScript schema definitions, and robust frontend/backend boundaries. |
| **Security** | `security-and-hardening` | `addyosmani/agent-skills` | Addy Osmani | MIT | OWASP Top 10 mitigation, auth & session protection, CORS/CSP policy configuration, and input sanitization audits. |
| **Orchestration** | `subagent-driven-development` | `obra/superpowers` | Jesse Vincent | MIT | Independent subagent task delegation loop, execution isolation, and staged plan completion in Antigravity. |
| **Quality Gate** | `verification-before-completion`| `obra/superpowers` | Jesse Vincent | MIT | Hard discipline gate requiring empirical test outputs and build evidence before making completion claims. |
| **Testing** | `playwright-testing` | `tech-leads-club/agent-skills` | Tech Leads Club | MIT | End-to-end browser automation, interactive test scripts, UI regression screenshots, and responsive layout verification. |
| **Social Media** | `social-media-content-calendar` | `Nous Research / Hermes Community` | Nous Research Community | MIT | Multi-platform social campaign schedules, multi-format post generation, and calendar planning for marketing. |

---

## 2. Detailed Skill Profiles

### 2.1 `ui-ux-pro-max`
- **Location**: `.agents/skills/ui-ux-pro-max/`
- **Source**: `https://github.com/nextlevelbuilder/ui-ux-pro-max-skill`
- **License**: MIT (`.agents/skills/ui-ux-pro-max/LICENSE.txt`)
- **Key Capabilities**:
  - Contains rich local datasets (`data/` containing CSVs and JSONs of styles, color palettes, fonts, chart setups, UX guidelines).
  - Provides a standalone Python CLI (`scripts/search.py`) for querying UI tokens and aesthetic guides offline:
    ```bash
    python .agents/skills/ui-ux-pro-max/scripts/search.py "glassmorphism dashboard"
    ```
- **Antigravity Adaptation**:
  - Adapted command examples to use relative workspace paths (`python .agents/skills/ui-ux-pro-max/scripts/search.py`).
  - Works with standard Python 3.14 on Windows; zero external pip dependencies required.

### 2.2 `spec-driven-development`
- **Location**: `.agents/skills/spec-driven-development/`
- **Source**: `https://github.com/addyosmani/agent-skills`
- **License**: MIT (`.agents/skills/spec-driven-development/LICENSE`)
- **Key Capabilities**:
  - Implements a rigorous specification workflow before any code is generated.
  - Generates Product Requirement Documents (PRDs), capability maps, user stories, acceptance criteria, and API contracts.
  - Integrates seamlessly with `api-and-interface-design` and `test-driven-development`.
- **Antigravity Adaptation**:
  - Preserved complete instructions and reference guides (`references/`).
  - Added Antigravity-native orchestration notes for pairing with `ce-plan` and subagent delegation.

### 2.3 `web-performance-optimization`
- **Location**: `.agents/skills/web-performance-optimization/`
- **Source**: `https://github.com/addyosmani/agent-skills`
- **License**: MIT (`.agents/skills/web-performance-optimization/LICENSE`)
- **Key Capabilities**:
  - Systematic performance diagnostics: Frontend (Core Web Vitals, bundle bloat, DOM size), Backend (N+1 queries, async I/O, cache invalidation).
  - Step-by-step profiling methodologies with measurable targets (LCP < 2.5s, INP < 200ms, CLS < 0.1).
- **Antigravity Adaptation**:
  - Integrated with Antigravity tool ecosystem (Chrome DevTools MCP, Playwright MCP, and terminal benchmarking).

### 2.4 `accessibility-engineering`
- **Location**: `.agents/skills/accessibility-engineering/`
- **Source**: `https://github.com/addyosmani/agent-skills`
- **License**: MIT (`.agents/skills/accessibility-engineering/LICENSE`)
- **Key Capabilities**:
  - Conformance checklist for WCAG 2.2 Levels A & AA.
  - Audit procedures for keyboard navigation, focus trap prevention, accessible form controls, color contrast (>= 4.5:1), and ARIA attributes.
- **Antigravity Adaptation**:
  - Paired with Antigravity browser tools and `playwright-testing` for automated accessibility scans.

### 2.5 `api-and-interface-design`
- **Location**: `.agents/skills/api-and-interface-design/`
- **Source**: `https://github.com/addyosmani/agent-skills`
- **License**: MIT (`.agents/skills/api-and-interface-design/LICENSE`)
- **Key Capabilities**:
  - Design guidelines for public and private interfaces: RESTful resource hierarchies, GraphQL mutations, JSON:API error formats.
  - Strict TypeScript schema typing (Zod, Pydantic) to create unbreakable contracts between frontend components and backend services.
- **Antigravity Adaptation**:
  - Fully compatible; provides standard markdown references and templates.

### 2.6 `security-and-hardening`
- **Location**: `.agents/skills/security-and-hardening/`
- **Source**: `https://github.com/addyosmani/agent-skills`
- **License**: MIT (`.agents/skills/security-and-hardening/LICENSE`)
- **Key Capabilities**:
  - Threat modeling and defensive programming: OWASP Top 10 vulnerabilities, parameterized SQL, XSS prevention, CSRF tokens, strict CSP headers.
  - Safe credential and secrets management practices.
- **Antigravity Adaptation**:
  - Cleaned and tuned to work in local developer workspaces without requiring external security SaaS connectors.

### 2.7 `subagent-driven-development`
- **Location**: `.agents/skills/subagent-driven-development/`
- **Source**: `https://github.com/obra/superpowers`
- **License**: MIT (`.agents/skills/subagent-driven-development/LICENSE`)
- **Key Capabilities**:
  - Subagent lifecycle management: dispatching distinct child agents with targeted prompts, scoped file write permissions, and automated status aggregation.
  - Perfect architectural fit for Antigravity's `invoke_subagent` and `send_message` primitives.
- **Antigravity Adaptation**:
  - Adapted invocation instructions to target Antigravity's native `invoke_subagent` tool and custom agents in `.agents/agents/`.

### 2.8 `verification-before-completion`
- **Location**: `.agents/skills/verification-before-completion/`
- **Source**: `https://github.com/obra/superpowers`
- **License**: MIT (`.agents/skills/verification-before-completion/LICENSE`)
- **Key Capabilities**:
  - Anti-hallucination verification rule: Agents MUST NOT announce "task complete" or commit code without executing verification commands and inspecting output.
  - Requires explicit verification logs: unit test exit code 0, lint pass, build artifact generated.
- **Antigravity Adaptation**:
  - Enforced across all Antigravity workflow plans and feature execution steps.

### 2.9 `playwright-testing`
- **Location**: `.agents/skills/playwright-testing/`
- **Source**: `https://github.com/tech-leads-club/agent-skills`
- **License**: MIT (`.agents/skills/playwright-testing/LICENSE`)
- **Key Capabilities**:
  - End-to-end browser automation workflows: automated test script generation, form handling, responsive layout testing, click-through flows.
  - Supports headless local test execution or browser automation.
- **Antigravity Adaptation**:
  - Aligned with Antigravity Playwright MCP server tools (`browser_navigate`, `browser_click`, `browser_take_screenshot`).
  - Tuned description to ensure zero routing self-repulsion in Google `skill-reach` evaluations.

### 2.10 `social-media-content-calendar`
- **Location**: `.agents/skills/social-media-content-calendar/`
- **Source**: `Nous Research / Hermes Community`
- **License**: MIT (`.agents/skills/social-media-content-calendar/LICENSE`)
- **Key Capabilities**:
  - Strategic social media calendar planning: content pillar distribution, cadence optimization, multi-platform adaptation (Twitter/X, LinkedIn, YouTube, Instagram).
  - Directly supports the future Social Media Control Center application roadmap.
- **Antigravity Adaptation**:
  - Preserved templates and calendar schemas; verified clean routing against `youtube-content`.

---

## 3. Rejected & Deferred Candidates

To maintain a clean, collision-free skill catalog, candidate skills from surveyed repositories were subjected to strict evaluation gates. Candidates that duplicated existing capabilities, had missing platform dependencies, or lacked open licenses were rejected or deferred:

| Candidate Skill | Source Repo | Decision | Specific Rejection / Deferral Rationale |
| :--- | :--- | :--- | :--- |
| `remotion` | `google-labs-code/stitch-skills` | **Deferred** | Requires the `stitch:*` MCP server (`stitch:create_composition`, `stitch:render`), which is not part of this Antigravity setup. Using Remotion directly via Node.js CLI can be evaluated in a later phase. |
| `code-simplification` | `addyosmani/agent-skills` | **Rejected** | Direct functional duplicate of Hermes foundation skill `simplify-code` (4-agent parallel code cleanup). Importing it would cause severe lexical collision and routing degradation. |
| `debugging-and-error-recovery` | `addyosmani/agent-skills` | **Rejected** | Direct duplicate of Hermes skill `systematic-debugging` (4-phase root cause debugging loop). |
| `test-driven-development` | `obra/superpowers` | **Rejected** | Exact name and functional duplicate of Hermes skill `test-driven-development` (RED-GREEN-REFACTOR cycles). |
| `systematic-debugging` | `obra/superpowers` | **Rejected** | Exact name duplicate of Hermes foundation skill `systematic-debugging`. |
| `fullstack-feature-planner` | `tech-leads-club/agent-skills` | **Rejected** | Overlaps heavily with both `spec-driven-development` and Antigravity's built-in `ce-plan`. |
| `git-workflow-pro` | `tech-leads-club/agent-skills` | **Rejected** | Redundant with Antigravity native Git capabilities, GitHub CLI skill (`github`), and `ce-commit-push-pr`. |

---

## 4. Total Ecosystem Summary

With these 10 curated additions, the Antigravity workspace now hosts **48 production-ready skills**:
- **38 Foundation Hermes Skills**: Covering CLI delegation (`claude-code`, `codex`), document workflows (`microsoft-office`, `pdf`), research (`arxiv`, `obsidian`, `grounded-citations`), multimedia (`manim-video`, `ascii-video`, `p5js`, `baoyu-infographic`), and desktop automation.
- **10 GitHub Skills**: Providing enterprise-grade software engineering, security hardening, accessibility testing, UI token systems, and campaign planning.
- **0 Conflicts / 0 Overlaps**: Confirmed by Google `skill-reach` quality gate.
