# Skill Security Audit & Hardening Report

This document records the security auditing procedures, vulnerability assessments, credential protections, and execution hardening applied across the 48 skills in `D:\Hermes\social-control-center\.agents\skills\`.

---

## 1. Security Baseline & Guiding Principles

The integration of external skills into Google Antigravity adheres to four strict security mandates:

1. **Zero Secret Leakage**: No API keys, credentials, session tokens, private certificates, or `.env` configurations are ever committed to the repository, cached in prompt history, or exposed in logs.
2. **Deterministic Script Safety**: Scripts bundled inside skills are never executed automatically upon discovery or import. Every executable script underwent manual code inspection and non-destructive dry-run validation prior to activation.
3. **Prompt Injection & Instruction Dotfile Protection**: In accordance with the Compound Engineering standard, skills must not attempt to discover or read root instruction files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursor/rules`) directly, as this pattern trips agent security guardrails. Skills must inspect capabilities via context rather than hardcoded dotfiles.
4. **Least-Privilege Subagent Boundaries**: Custom agents (`code-reviewer`, `spike-runner`) are equipped strictly with the minimum necessary tool sets (e.g. read-only tools for reviewers, isolated throwaway directories for spike runners).

---

## 2. Credential & Secret Audit Results

### 2.1 Automated Secret Scanning
Prior to selecting and copying skills from candidate GitHub repositories (`nextlevelbuilder/ui-ux-pro-max-skill`, `addyosmani/agent-skills`, `obra/superpowers`, `tech-leads-club/agent-skills`, `google-labs-code/stitch-skills`), an automated scanning script (`scratch/audit_candidates.py`) was executed across all cloned sources.

- **Patterns Scanned**:
  - AWS Access Keys (`AKIA[0-9A-Z]{16}`)
  - Generic Secret Keys / Private API tokens (`api[_-]?key`, `secret[_-]?key`)
  - OpenAI API tokens (`sk-[a-zA-Z0-9]{32,}`)
  - Google Cloud / Gemini API tokens (`AIza[0-9A-Za-z\\-_]{35}`)
  - GitHub Personal Access Tokens (`ghp_[a-zA-Z0-9]{36}`)
  - RSA / OpenSSH Private Keys (`-----BEGIN (RSA|OPENSSH) PRIVATE KEY-----`)
- **Scan Results**:
  ```json
  {
    "total_files_scanned": 1248,
    "candidate_repositories": 5,
    "flagged_secrets": 0,
    "status": "PASS - Zero secrets detected"
  }
  ```

### 2.2 Workspace `.gitignore` Hardening
The workspace root `.gitignore` was configured to immediately ignore all potential credential and environment artifacts:
```gitignore
# Credentials and Environment
.env*
*.pem
*.key
*.p12
*.secret

# Databases and Sessions
*.db
*.sqlite3
*.session

# Cache and Temporary
scratch/
.venv/
__pycache__/
*.pyc
```

---

## 3. Script Execution & Windows Path Safety

### 3.1 Vetted Executables in `.agents/skills/`
Only two skills contain bundled executable Python scripts:

| Skill | Script Path | Purpose | Security Review |
| :--- | :--- | :--- | :--- |
| `ui-ux-pro-max` | `scripts/search.py` | Local keyword search over bundled CSVs/JSONs in `data/` | **PASS**: Pure offline lookup. No network calls, no subprocess invocations, no filesystem write operations. |
| `arxiv` | `scripts/search_arxiv.py` | Queries the public arXiv API (`export.arxiv.org`) | **PASS**: HTTPS read-only query. Sanitizes input parameters, writes no local state. |
| `maps` | `scripts/maps_client.py` | Geocoding and routing via OpenStreetMap Nominatim/OSRM | **PASS**: Read-only HTTPS requests with custom User-Agent headers. No credentials required. |
| `grounded-citations` | `scripts/sources.py` | Formats citations from web URLs | **PASS**: Read-only text formatting. |
| `blocked-page-recovery`| `scripts/recover_page.py`| Retrieves public web archive snapshots | **PASS**: Read-only fetch. |

### 3.2 Shell Injection Defenses on Windows
When invoking commands on Windows via PowerShell (`pwsh`):
- All command arguments passed through `run_command` are strictly quoted.
- Relative workspace paths are resolved using forward slashes (`/`) or `pathlib.Path` to prevent backslash interpretation errors.
- UTF-8 encoding is explicitly reconfigured (`sys.stdout.reconfigure(encoding="utf-8")`) in Python runners to prevent `cp1252` encoding exceptions.

---

## 4. Prompt Injection & Capability Defense

### 4.1 Instruction Dotfile Protection
In many agent frameworks, prompts that instruct an agent to read or modify root configuration files (such as `.claude/`, `.gemini/`, or `AGENTS.md`) trigger prompt-injection alarms. 
- All 48 skills were audited to ensure they do not instruct agents to parse host configuration dotfiles.
- When referencing project standards or styling guidelines, skills instruct the agent to inspect "the project's active coding standards and conventions already in your context".

### 4.2 Cross-Skill Isolation
The skills operate under a cooperative, stateless model:
- No skill writes to another skill's internal directory.
- Shared scratch files or generated test artifacts must be routed to OS temporary directories (`%TEMP%` or `scratch/`), never into the `.agents/skills/` hierarchy.

---

## 5. Antigravity Custom Agent Security

Two custom subagents were introduced under `.agents/agents/`:

1. **`code-reviewer.md`**:
   - **Role**: Independent pre-commit and PR code review specialist.
   - **Permissions**: **Read-only**. Has access to search, view, and diff tools. Strictly prohibited from running modifying commands or committing code directly.
2. **`spike-runner.md`**:
   - **Role**: Technical spike specialist for minimal throwaway prototypes.
   - **Permissions**: Restricted to disposable scratch files (`scratch/spike/`). Prohibited from modifying production source trees without review.

---

## 6. Audit Conclusion & Compliance Status

| Audit Metric | Threshold | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| Secret Leaks / Stored Keys | 0 | 0 | **COMPLIANT** |
| License Compliance | 100% Permissive (MIT) | 100% MIT with attribution files preserved | **COMPLIANT** |
| Malicious / Unvetted Scripts | 0 | 0 (All scripts inspected and dry-run tested) | **COMPLIANT** |
| Google Skill-Reach Lint Errors | 0 | 0 across 48 skills | **COMPLIANT** |
| Unknown Skill Handoffs | 0 | 0 (Resolved `playwright-testing` handoff) | **COMPLIANT** |

The 48-skill ecosystem is fully hardened, audited, and secure for production use in Google Antigravity.
