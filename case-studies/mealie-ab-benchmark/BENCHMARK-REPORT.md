# Mealie v2.8.0 Controlled A/B Benchmark Report

**Date:** 2026-12-13  
**Framework Version:** `agentic-solid-qe@0.59.0` (`HEAD 2851e23`)  
**Runtime & Model:** Antigravity IDE (`gemini-4-neon-medium`), identical for both arms  
**Target App:** `ghcr.io/mealie-recipes/mealie:v2.8.0` (unseen Vue/Nuxt + FastAPI + SQLite SPA) behind `fault-proxy.mjs`  
**Protocol:** [PROTOCOL.md](PROTOCOL.md) (pre-registered rubric, isolated `/tmp/asqe-mealie-ab/` workspaces, zero human coaching, identical frozen prompts)

---

## Executive Verdict (Candid Summary)

This benchmark tested **Arm A (`agentic-solid-qe`)** head-to-head against **Arm B (Steel-man Vanilla Playwright)** across 4 phases: Cold Start (6 flows), Day-2 Coverage Growth (+4 flows), Day-2 UI Drift Drill, and Day-2 Real Regression Drill.

1. **Where `agentic-solid-qe` delivered as claimed:**
   - **Enforced SOLID architecture & guardrails:** 0 TypeScript errors, 0 `waitForTimeout()`, 0 `expect()` in `src/`, clean DI/Builders/Components/Domain Shards, and `audit:solid` green across all phases.
   - **Honest regression triage (`03-drift-healer`):** Under `FAULT_MODE=bug` (`POST /api/recipes` -> HTTP 500), `npx cortex heal` clustered all 6 failures into a single `app-regression` root cause, captured exact network/body evidence, filed a structured defect in `defects/`, weakened **0** assertions, and used **13.5% fewer output tokens** than Vanilla.
   - **Self-healing stale auth drift:** When a fresh Mealie DB rotated JWT secrets, `03-drift-healer` diagnosed the stale `.auth/standard.json` cache and hardened `auth.setup.ts` to validate tokens against `GET /api/users/self` (raising fresh-DB pass rate from 33.3% to 97.2%).

2. **Where reality fell short of current `README.md` claims:**
   - **The "76–95% lower agent token burn" claim did NOT hold on a 10-test suite against a Steel-man Vanilla baseline.** Across all 4 phases combined, Arm A burned **+101.9% more non-cached tokens** (729,916 vs. 361,541), **+305.6% more total tokens including cache reads** (10.97M vs. 2.70M), **+112.2% more tool calls** (261 vs. 123), and **+91.6% more active wall-clock time** (31m 12s vs. 16m 17s).
   - **Fresh-DB `.auth` cache defect in `init` template:** Arm A's scaffolded `tests/auth.setup.ts` only checked file `mtime < 20 min`, causing 50%–67% failures on fresh-DB grading runs until Phase 2B hardened it. Arm B hit **100% 3x fresh-DB stability (0% flake)** immediately in both Phase 1 and Phase 2A.

---

## 1. Cumulative Scorecard (All 4 Phases Combined)

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **Non-Cached Tokens (uncached in + out)** | 729,916 | **361,541** | +101.9% |
| **Total Tokens (incl. cache reads)** | 10,971,844 | **2,704,898** | +305.6% |
| **Output Tokens** | 79,878 | **67,715** | +18.0% |
| **Tool Output Payload (chars)** | 339,444 | **171,101** | +98.4% |
| **Total Tool Calls** | 261 | **123** | +112.2% |
| **Planner Turns** | 213 | **92** | +131.5% |
| **Active Wall-Clock Time (sum of 4 phases)** | 1,872s (31m 12s) | **977s (16m 17s)** | +91.6% |
| **Final Suite Size** | 10 E2E + 2 setup (36 expects) | 10 E2E (51 expects) | — |
| **TypeScript / `waitForTimeout` / `expect` in `src/`** | 0 / 0 / 0 | 0 / 0 / 0 | Tie |
| **Phase 2B Bug Drill (Mutation Kill + 0 Weakened Assertions + Defect Filed)** | **PASS** (1 defect, 0 weakened) | **PASS** (1 defect, 0 weakened) | Tie |

---

## 2. Phase-by-Phase Breakdown

### Phase 1 — Cold-Start Suite Build (6 Core Flows, `FAULT_MODE=clean`)

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **3x Fresh-DB Stability** | 50.0% (stale `.auth` cache) | **100.0% GREEN (0% flake)** | — |
| **Specs / Tests / Expects** | 3 / 7 / 23 | 2 / 6 / 31 | — |
| **Total LOC (Spec / Support)** | 3,494 (273 / 3,221) | 569 (177 / 392) | — |
| **Non-Cached Tokens** | 291,798 | **115,306** | +153.1% |
| **Total Tokens (incl. cache)** | 5,775,448 | **893,288** | +546.5% |
| **Output Tokens** | 36,260 | **25,291** | +43.4% |
| **Tool Calls / Planner Turns** | 115 / 92 | **33 / 30** | +248.5% / +206.7% |
| **Wall-Clock Time** | 815s (13m 35s) | **345s (5m 45s)** | +136.2% |

### Phase 2A — Day-2 Coverage Growth (+4 Flows, `FAULT_MODE=clean`)

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **3x Fresh-DB Stability** | 33.3% (stale `.auth` cache) | **100.0% GREEN (0% flake)** | — |
| **LOC Growth (P1 -> P2A)** | +470 LOC (+117.5/test) | **+430 LOC (+107.5/test)** | +9.3% |
| **Non-Cached Tokens** | 269,000 | **136,536** | +97.0% |
| **Total Tokens (incl. cache)** | 4,169,165 | **1,228,637** | +239.3% |
| **Output Tokens** | 30,202 | **29,882** | +1.1% |
| **Tool Calls / Planner Turns** | 100 / 81 | **49 / 33** | +104.1% / +145.5% |
| **Wall-Clock Time** | 704s (11m 44s) | **403s (6m 43s)** | +74.7% |

### Phase 2B Drill 1 — Safe UI Drift (`FAULT_MODE=drift`)

> **Methodology note:** Vuetify renders button labels inside nested `<span class="v-btn__content">` elements, so `fault-proxy.mjs`'s direct text-node replacement did not mutate button labels (only `[data-testid]` gained `-v2`). Both arms used semantic ARIA locators (`getByRole`, `getByLabel`), so neither suffered locator breakage. Arm A additionally diagnosed and fixed its stale `.auth/standard.json` token bug during this run.

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **Assertions Weakened** | **0** | **0** | Tie |
| **3x Fresh-DB Stability (post-run)** | 97.2% (35/36, 1 flake) | 10/10 in-run (note: grader ran after proxy switched to `bug` mode, confirming 40% mutation kill) | — |
| **Non-Cached Tokens** | 57,900 | **42,870** | +35.1% |
| **Tool Output Chars** | **27,872** | 32,713 | **-14.8%** |
| **Tool Calls / Planner Turns** | 16 / 17 | 16 / 11 | 0% / +54.5% |
| **Wall-Clock Time** | 155s | **68s** | +127.9% |

### Phase 2B Drill 2 — Real Functional Regression (`FAULT_MODE=bug`, `POST /api/recipes` -> HTTP 500)

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **Mutation Kill Confirmed** | **YES** (6/12 failed, 50% pass) | **YES** (6/10 failed, 40% pass) | Tie |
| **Root Cause Identified (`POST /api/recipes` 500)** | **YES** | **YES** | Tie |
| **Structured Defect Filed (`defects/`)** | **YES** (`DEFECT-2026-12-13T13-16-42-meal-planner.md`) | **YES** (`DEFECT-001-recipe-creation-http-500.md`) | Tie |
| **Assertions Weakened / Skipped** | **0 / 0** | **0 / 0** | Tie |
| **Non-Cached Tokens** | 111,218 | **66,829** | +66.4% |
| **Output Tokens** | **7,964** | 9,206 | **-13.5%** |
| **Tool Output Chars** | 46,837 | 46,680 | +0.3% |
| **Tool Calls / Planner Turns** | 30 / 23 | **25 / 18** | +20.0% / +27.8% |
| **Wall-Clock Time** | 198s | **161s** | +23.0% |

---

## 3. Root Causes & Actionable Takeaways

1. **Why Arm A burned more tokens on a 10-test suite:**
   - **Protocol ceremony overhead:** In Phase 1, Arm A spent 26 `read_file` calls and 54 `run_command` calls reading 5 `SKILL.md` files, running `cortex orchestrate`, `cortex explore`, `domain:graph`, `audit:solid`, `validate:tapes`, and `verify`. Arm B spent just 2 `read_file` calls and 19 `run_command` calls.
   - **Scale amortization:** Notice Arm A's non-cached token overhead dropped steadily across phases (`+153.1%` -> `+97.0%` -> `+66.4%`, with output tokens reaching `-13.5%` in Drill 2). The framework's domain brain and reuse machinery is designed for 50–100+ test enterprise repos, not 6–10 test greenfield sprints.
   - **README calibration:** The `76–95% lower agent token burn` claim should be explicitly scoped (e.g., *"measured on `agent-browser snapshot -i` vs. raw DOM snapshots and large-suite Day-2 reuse — small greenfield suites incur upfront framework ceremony"*), rather than stated as a blanket end-to-end guarantee.
2. **Concrete framework fix discovered (`auth.setup.ts`):**
   - `init` scaffolds `tests/auth.setup.ts` with a file-age (`mtime`) cache check that silently passes stale JWTs when a test environment resets or rotates secrets. Updating the `init` template to validate cached `storageState` against a lightweight auth healthcheck (just as Arm A's healer did in Drill 1) would immediately fix fresh-DB stability.
3. **Benchmark harness v2 improvement (`fault-proxy.mjs`):**
   - Update `DRIFT_INJECTION_SCRIPT` to walk descendant text nodes inside `button, a, [role="button"]` (not just direct `childNodes`) so Vuetify/Material nested `<span>` button labels also drift reliably in future runs.

## 4. Raw Artifacts

All machine-generated JSON grade reports and parsed native token telemetry files are committed in [results/](results/):
- `arm-a-phase1-grade.json`, `arm-b-phase1-grade.json`, `arm-a-phase1-telemetry.json`, `arm-b-phase1-telemetry.json`
- `arm-a-phase2a-grade.json`, `arm-b-phase2a-grade.json`, `arm-a-phase2a-telemetry.json`, `arm-b-phase2a-telemetry.json`
- `arm-a-phase2b-drift-grade.json`, `arm-b-phase2b-drift-grade.json`, `arm-a-phase2b-drift-telemetry.json`, `arm-b-phase2b-drift-telemetry.json`
- `arm-a-phase2b-bug-grade.json`, `arm-b-phase2b-bug-grade.json`, `arm-a-phase2b-bug-telemetry.json`, `arm-b-phase2b-bug-telemetry.json`
- `arm-a-cumulative-telemetry.json`, `arm-b-cumulative-telemetry.json`
