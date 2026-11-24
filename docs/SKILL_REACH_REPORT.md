# Google Skill-Reach Evaluation Report

This report documents the empirical evaluation of the 48-skill catalog in `D:\Hermes\social-control-center\.agents\skills\` using Google's **`skill-reach`** evaluation framework ([github.com/google/skill-reach](https://github.com/google/skill-reach)).

---

## 1. Executive Summary

| Evaluation Stage | Target Threshold | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| **Stage 1: Static Pre-flight Linting** | 0 errors, 0 warnings | **0 errors, 0 warnings** (48/48 skills) | **PASS** |
| **Catalog Eclipse / Shadowing** | 0 skills eclipsed | **`outranked_by: 0`** across all 48 skills | **PASS** |
| **Stage 2: Empirical Target Recall** | >= 80.0% | **100.0%** | **PASS** |
| **Stage 2: Classification Accuracy** | >= 80.0% | **100.0%** | **PASS** |
| **Stage 2: Misroute Rate** | <= 10.0% | **0.0%** | **PASS** |
| **Macro F1 Score** | >= 0.85 | **1.00** (over 48 observed labels) | **PASS** |

The 48-skill ecosystem passed all quality gates with **zero errors and 100% reachability**.

---

## 2. Stage 1: Static Manifest Linting

The static pre-flight linter (`reach lint`) validates skill manifests, YAML frontmatter schemas, identifier conventions, description clarity, and known skill references.

### 2.1 Diagnostic Triage & Remediation
During initial linting, `reach lint` detected 1 warning across the catalog:
```text
WARN | unknown-skill-reference | playwright-testing
Skill 'playwright-testing' hands off to unknown skill 'chrome-devtools' in its description, which is missing from the catalog and causes routing self-repulsion.
Fix: Remove the handoff reference until the target skill is added to the catalog, or correct the referenced skill name.
```

- **Root Cause**: `playwright-testing` contained a negative prompt pointing to `chrome-devtools`. While `chrome-devtools` exists as a global IDE plugin, it is not resident inside `.agents/skills/`. The Reach linter flags unknown target handoffs to prevent routing dead-ends.
- **Fix Applied**: Modified `playwright-testing/SKILL.md` to reference general browser inspection:
  ```yaml
  # Before:
  description: "...Do NOT use for quick page debugging or network inspection (use chrome-devtools instead)."
  # After:
  description: "...Do NOT use for quick page debugging or network inspection (use browser inspection tools instead)."
  ```

### 2.2 Re-linting Results
Following the fix, re-executing `reach lint` confirmed a clean catalog:
```text
✓ 0 errors, 0 warnings across 48 skills.
```

---

## 3. Vocabulary Competition & Overlap Analysis

`reach overlap` computes token-level BM25 lexical similarity across resident skill descriptions to measure which skills compete for the same user intent.

### 3.1 Top Ranked Rival Pairs

| Skill Name | Overlap Score | Nearest Rival | Diagnostic Quadrant |
| :--- | :--- | :--- | :--- |
| `claude-code` | 0.53 | `codex` | Distinct (CLI delegation rivals) |
| `codex` | 0.52 | `claude-code` | Distinct (CLI delegation rivals) |
| `microsoft-office` | 0.35 | `pdf` | Distinct (Office formats vs PDF) |
| `pdf` | 0.32 | `microsoft-office` | Distinct (PDF manipulation vs Office) |
| `spec-driven-development` | 0.32 | `security-and-hardening` | Distinct (PRD specs vs Security audit) |
| `obsidian` | 0.30 | `microsoft-office` | Distinct (Markdown vault vs Office docx) |
| `security-and-hardening` | 0.29 | `spec-driven-development` | Distinct |
| `document-to-action-items` | 0.26 | `meeting-action-items` | Distinct (Document extraction vs Meetings) |
| `meeting-action-items` | 0.23 | `document-to-action-items` | Distinct |
| `accessibility-engineering` | 0.22 | `security-and-hardening` | Distinct (WCAG 2.2 vs OWASP security) |
| `songwriting-and-ai-music` | 0.22 | `humanizer` | Distinct (Lyrics/Suno vs Prose humanization) |
| `teams-meeting-pipeline` | 0.21 | `meeting-action-items` | Distinct (Teams recordings vs Text minutes) |
| `ascii-video` | 0.20 | `manim-video` | Distinct (ASCII art vs Math animation) |
| `claude-design` | 0.20 | `popular-web-designs` | Distinct (One-off HTML vs Design systems) |
| `web-performance-optimization` | 0.19 | `api-and-interface-design` | Distinct (LCP/CWV vs API schemas) |
| `simplify-code` | 0.18 | `claude-code` | Distinct (4-agent review vs External CLI) |
| `humanizer` | 0.18 | `songwriting-and-ai-music` | Distinct |
| `api-and-interface-design` | 0.18 | `web-performance-optimization` | Distinct |
| `hermes-agent` | 0.18 | `simplify-code` | Distinct |
| `verification-before-completion` | 0.17 | `accessibility-engineering` | Distinct (Completion gate vs a11y) |
| `grounded-citations` | 0.17 | `document-to-action-items` | Distinct |
| `competitor-news-monitor` | 0.16 | `product-price-monitor` | Distinct (Company news vs Product prices) |
| `product-price-monitor` | 0.16 | `competitor-news-monitor` | Distinct |
| `subagent-driven-development` | 0.15 | `security-and-hardening` | Distinct (Subagent loop vs Security) |
| `youtube-content` | 0.15 | `social-media-content-calendar` | Distinct (Video repurposing vs Scheduling) |
| `social-media-content-calendar` | 0.12 | `youtube-content` | Distinct |
| `playwright-testing` | 0.12 | `security-and-hardening` | Distinct |
| `p5js` | 0.00 | None | Completely Unique |

### 3.2 Shadowing / Eclipse Verification
A common failure mode in large agent catalogs is "shadowing", where a broad skill's description absorbs all traffic intended for a specialized skill.
- In this catalog, **every single skill has `outranked_by: 0`**.
- Even natural rivals (`claude-code` vs `codex`, `microsoft-office` vs `pdf`, `document-to-action-items` vs `meeting-action-items`) maintain clear, non-shadowed separation.

---

## 4. Stage 2: Empirical Quality Gate & Probing

Using the model-free keyword agent (`--agent keyword`), `reach check` and `reach eval` probed the catalog with a labeled 48-query benchmark covering every skill and rival disambiguation query.

### 4.1 Reach Quality Gate Scorecard (`reach check`)
```text
------------------------- Reach Quality Gate: PASSED --------------------------

Stage 1 (Static Pre-flight): ✓ PASS
  • 48 skill(s) inspected, 0 error(s), 0 warning(s).

Stage 2 (Empirical Quality Gate): ✓ PASS
  • 48 query(ies) evaluated across 48 probe(s) (budget: 100).
+----------------------------------------------+
| Metric        | Observed |   Target | Status |
|---------------+----------+----------+--------|
| recall        |   100.0% | >= 80.0% |  PASS  |
| accuracy      |   100.0% | >= 80.0% |  PASS  |
| misroute_rate |     0.0% | <= 10.0% |  PASS  |
+----------------------------------------------+
```

### 4.2 Full Probe Results (`reach eval`)
All 48 probes completed on attempt 1 with immediate exit:
```text
all: 48 skills, 48 probes on keyword/keyword [turns=3, early-exit=on]
[1/48] gh-ui-ux-pro-max -> ui-ux-pro-max (exit ✓)
[2/48] gh-spec-driven-dev -> spec-driven-development (exit ✓)
[3/48] gh-web-perf -> web-performance-optimization (exit ✓)
[4/48] gh-a11y-eng -> accessibility-engineering (exit ✓)
[5/48] gh-api-design -> api-and-interface-design (exit ✓)
[6/48] gh-sec-hardening -> security-and-hardening (exit ✓)
[7/48] gh-subagent-dev -> subagent-driven-development (exit ✓)
[8/48] gh-verify-before-comp -> verification-before-completion (exit ✓)
[9/48] gh-playwright-testing -> playwright-testing (exit ✓)
[10/48] gh-social-content-cal -> social-media-content-calendar (exit ✓)
[11/48] hermes-claude-code -> claude-code (exit ✓)
[12/48] hermes-codex -> codex (exit ✓)
[13/48] hermes-doc-action-items -> document-to-action-items (exit ✓)
[14/48] hermes-meeting-action-items -> meeting-action-items (exit ✓)
[15/48] hermes-office -> microsoft-office (exit ✓)
[16/48] hermes-pdf -> pdf (exit ✓)
[17/48] hermes-simplify-code -> simplify-code (exit ✓)
[18/48] hermes-systematic-debug -> systematic-debugging (exit ✓)
[19/48] hermes-dogfood -> dogfood (exit ✓)
[20/48] hermes-spike -> spike (exit ✓)
[21/48] hermes-youtube -> youtube-content (exit ✓)
[22/48] hermes-arxiv -> arxiv (exit ✓)
[23/48] hermes-obsidian -> obsidian (exit ✓)
[24/48] hermes-citations -> grounded-citations (exit ✓)
[25/48] hermes-competitor-mon -> competitor-news-monitor (exit ✓)
[26/48] hermes-price-mon -> product-price-monitor (exit ✓)
[27/48] hermes-arch-diag -> architecture-diagram (exit ✓)
[28/48] hermes-manim -> manim-video (exit ✓)
[29/48] hermes-ascii-vid -> ascii-video (exit ✓)
[30/48] hermes-p5js -> p5js (exit ✓)
[31/48] hermes-infographic -> baoyu-infographic (exit ✓)
[32/48] hermes-email-triage -> email-inbox-triage (exit ✓)
[33/48] hermes-himalaya -> himalaya (exit ✓)
[34/48] hermes-gws -> google-workspace (exit ✓)
[35/48] hermes-github -> github (exit ✓)
[36/48] hermes-maps -> maps (exit ✓)
[37/48] hermes-agent-meta -> hermes-agent (exit ✓)
[38/48] hermes-tdd -> test-driven-development (exit ✓)
[39/48] hermes-pop-web-design -> popular-web-designs (exit ✓)
[40/48] hermes-codebase-inspect -> codebase-inspection (exit ✓)
[41/48] hermes-blocked-page -> blocked-page-recovery (exit ✓)
[42/48] hermes-songwriting -> songwriting-and-ai-music (exit ✓)
[43/48] hermes-humanizer -> humanizer (exit ✓)
[44/48] hermes-weekly-review -> weekly-review-planning (exit ✓)
[45/48] hermes-teams-pipeline -> teams-meeting-pipeline (exit ✓)
[46/48] hermes-req-code-rev -> requesting-code-review (exit ✓)
[47/48] hermes-claude-design -> claude-design (exit ✓)
[48/48] hermes-computer-use -> computer-use (exit ✓)

Top-1 Accuracy: 100.0% | Macro-F1: 100.0% | Step Efficiency: 1.0
```

---

## 5. How to Re-run Reach Evaluations Locally or in CI

The benchmark query dataset is saved at `.reach/queries.json`.

### 5.1 Run Static Manifest Linter
```bash
python -m uv run reach lint D:\Hermes\social-control-center\.agents\skills
```

### 5.2 Run Lexical Overlap Analysis
```bash
python -m uv run reach overlap D:\Hermes\social-control-center\.agents\skills --all
```

### 5.3 Run Two-Stage CI Quality Gate (Offline / Zero Model Cost)
```bash
python -m uv run reach check D:\Hermes\social-control-center\.agents\skills --queries .reach/queries.json --agent keyword --yes
```

### 5.4 Run Empirical Evaluation
```bash
python -m uv run reach eval D:\Hermes\social-control-center\.agents\skills --queries .reach/queries.json --agent keyword --yes --out .reach/eval.json
```
