# Vikunja Real App-Upgrade Drift Protocol (`v1.1` Paired A/B)

**Purpose:** Replace synthetic proxy-label proof with a reproducible, CTO-credible **paired A/B study** across real pinned Vikunja release tags (`v2.8.0` → `v2.9.1`, with an optional wider jump such as `v2.7.1` → `v2.9.1` if `v2.8.0` → `v2.9.1` produces few organic breaks).

**Related roadmap:** `docs/ROADMAP.md` (`Next — v1.1`) · **Baseline proof:** [`../v1-rc1-live-proof/REPORT.md`](../v1-rc1-live-proof/REPORT.md)

---

## 1. Study Design (Identical Both Arms)

- **Arm A (`agentic-solid-qe`):** Fresh workspace initialized with `agentic-solid-qe` (`v1.0.0`), existing 8-module Vikunja suite (`auth`, `filters`, `labels`, `projects`, `settings`, `tasks`, `teams`, `views`).
- **Arm B (Steel-man Vanilla Playwright TS):** Functionally equivalent Playwright TypeScript suite using clean POM/fixtures (no `cortex` CLI, no Session Tapes, no `audit:solid`, no `heal-drift`).
- **Same model, runtime, and hardware** for both arms; retries off (`--workers=4 --retries=0`).
- **Sample size:** Start at **`n=1`** with explicit directional variance disclaimer; **`n=3` runs per arm** recommended before quoting statistical deltas externally.
- **Strict honesty rule:** Separate **organic upstream upgrade breaks** from any **supplemental fault-injection checks** (`drift-proxy.mjs`). Never blend the two in headline numbers.

---

## 2. Environment Setup (Pinned Tags)

[`docker-compose.yml`](docker-compose.yml) defaults to `vikunja/vikunja:2.9.1` and accepts `VIKUNJA_VERSION` (Docker Hub omits the leading `v`):

```bash
# Baseline (OLD tag — matches original v0.56/v0.57 Vikunja case study)
VIKUNJA_VERSION=2.8.0 docker compose -f case-studies/vikunja/docker-compose.yml up -d

# On a brand-new named volume, Vikunja (uid 1000) needs write ownership once:
# docker run --rm -v vikunja_vikunja-files:/data alpine chown -R 1000:0 /data && docker restart vikunja-sut

# Wait until healthy, seed the 3 QA personas (see README.md section 4),
# and record clean green baseline on BOTH Arm A and Arm B.

# Upgrade in-place to NEW tag (preserve SQLite volume to mirror real upgrades)
VIKUNJA_VERSION=2.9.1 docker compose -f case-studies/vikunja/docker-compose.yml up -d
```

> **Optional wider delta:** Repeat with `OLD=2.7.1` → `NEW=2.9.1` (or `2.6.0` → `2.9.1`) if `2.8.0` → `2.9.1` yields limited UI/DOM churn. Record exact tags, image digests, and date in the published report.

---

## 3. Mandatory 5-Class Failure Matrix

Every upgrade report must classify every observed failure (and any supplemental probe) into one of these five classes:

| # | Failure Class | Source | Pass Requirement |
| :---: | :--- | :--- | :--- |
| 1 | **Genuine upstream version-bump breaks** | Real `OLD → NEW` release delta (e.g., `v2.8.0 → v2.9.1` bulk-edit UI & 26 security fixes) | Document every real breakage verbatim; fix or file defect |
| 2 | **DOM structure, locator strategy & multi-step flows** | Organic change or labeled supplemental check (beyond button label text) | Healed cleanly in component/page layer with zero assertion weakening |
| 3 | **Form validation, error messages & data contracts** | Organic or labeled supplemental API/field change | Classified as contract drift (`GATE_OPTIONS`), never silently auto-mutated |
| 4 | **Auth/session expiry, RBAC & SPA timing/hydration** | Expired `.auth/*.json`, cross-persona access, cold-start hydration | Clean recovery or explicit auth diagnostic; zero flaky retries |
| 5 | **False-heal prevention (regressions vs. redesigns)** | Real bug or `drift-proxy.mjs` `FAULT_MODE=bug\|mixed` (`HTTP 500`) | **0% false-heals / 0% false greens** — defect filed in `defects/DEFECT-*.md`, spec untouched |

---

## 4. Execution Commands (Both Arms)

1. **Before upgrade (`OLD` tag):**
   - Run full suite on Arm A & Arm B (`npx playwright test --project=chromium --workers=4 --retries=0`).
   - Confirm clean green baseline; snapshot `time-to-first-green` only for initial setup/onboarding measurements:
     ```bash
     node scripts/time-to-first-green.mjs --mark initStart
     node scripts/time-to-first-green.mjs --mark firstGreen
     node scripts/time-to-first-green.mjs --report
     ```
2. **After upgrade (`NEW` tag):**
   - **Arm A:** Run full suite → `npx cortex triage` / `npx cortex heal --compact` → approve gates / apply safe heals → `npx cortex verify --affected` → re-run full suite.
   - **Arm B:** Run full suite → repair with the exact same LLM agent seat/model and identical task prompt → re-run full suite.
   - Record every manual/agent intervention, wall-clock duration, token breakdown (cached vs. non-cached), defects filed, and any weakened/skipped assertions.
3. **Effectiveness aggregation:**
   ```bash
   node scripts/effectiveness-report.mjs results/runs.json --title "Vikunja v2.8.0 -> v2.9.1 Paired A/B"
   ```
   Missing telemetry must be recorded as a data gap, never defaulted to `0`.

---

## 5. CTO Scorecard Template (Copy Into Final Report)

| KPI | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Notes / Data Gaps |
| :--- | :---: | :---: | :--- |
| **False-heal / false-green rate** *(hard floor: `0%`)* | `TBD` | `TBD` | Count of bugs silently masked or assertions weakened |
| **Maintenance interventions / upgrade** | `TBD` | `TBD` | Human + agent repair cycles to restore green |
| **Defect yield `%`** (actionable `DEFECT-*.md` / real or injected bugs) | `TBD` | `TBD` | Separate organic vs. proxy-injected bugs |
| **Total `$/run` (non-cached / cached tokens)** | `TBD` | `TBD` | Same model pricing table both arms |
| **CI wall-clock time** (`--workers=4 --retries=0`) | `TBD` | `TBD` | Include full verify + soak time separately |
| **Time-to-first-green** (onboarding baseline) | `TBD` | `TBD` | From `time-to-first-green.mjs` |

---

## 6. Exit Gate for `v1.1`

- Report published in `case-studies/vikunja/UPGRADE-REPORT.md` and linked from `docs/benchmarks.md`.
- **False-heal / false-green rate = `0%`** across all regression/false-heal checks.
- Every bug discovered in `agentic-solid-qe` during the upgrade fixed with deterministic CI regression tests.
