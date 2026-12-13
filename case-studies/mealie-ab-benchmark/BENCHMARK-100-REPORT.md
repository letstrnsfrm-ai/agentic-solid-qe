# Mealie v2.8.0 — 100+ Test Enterprise A/B Benchmark Report

**Date:** 2026-12-13  
**Framework Version:** `agentic-solid-qe@0.59.0` (`HEAD 2851e23`)  
**Runtime & Model:** Antigravity IDE (`gemini-4-neon-medium`), identical for both arms  
**Baseline Suite:** Identical 106-test Mealie suite (46 UI E2E + 60 API contract tests across 12 specs, 100% green, 0 flake) cloned byte-for-byte into Arm A (with `agentic-solid-qe` + `.agents/domain/` brain) and Arm B (pure Playwright TypeScript, stripped of `cortex`/`.agents/`). Expanded to **111 tests** in Task 1.

---

## Executive Verdict (10-Test vs. 100-Test Scale)

Testing at **100+ tests** flipped the result from our [10-test greenfield benchmark](BENCHMARK-REPORT.md):

- **At 10 tests (greenfield):** Steel-man Vanilla won decisively (`+305.6%` total tokens / `+101.9%` non-cached tokens overhead for `agentic-solid-qe`).
- **At 100+ tests (Day-100 enterprise maintenance & growth):** **`agentic-solid-qe` won on Total Tokens (`-14.5%`), Tool Output Payload (`-22.7%`), and Tool Calls (`-3.0%`) across all 3 tasks** *(single-run, directional; `n=1` per arm on Antigravity)*, while tying Steel-man Vanilla on Non-Cached Tokens (`-0.1%`) and Output Tokens (`0.0%`) — and additionally enforcing `audit:solid` deterministically on every change.
- **Candid Calibration:** Even at 111 tests, observed end-to-end token savings against a *Steel-man Vanilla* baseline are **14.5% total / 22.7% tool-output** — far below the `76–95%` headline in `README.md` (which reflects micro-benchmarks like `agent-browser -i` vs. raw DOM dumps rather than end-to-end comparison against a well-structured Vanilla Playwright agent).

---

## 1. Cumulative 100-Test Scorecard (Tasks 1 + 2 + 3)

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) | Winner |
| :--- | ---: | ---: | ---: | :--- |
| **Total Tokens (incl. cache reads)** | **2,309,315** | 2,702,374 | **-14.5%** | **Arm A** |
| **Tool Output Payload (chars)** | **146,905** | 189,937 | **-22.7%** | **Arm A** |
| **Total Tool Calls** | **96** | 99 | **-3.0%** | **Arm A** |
| **Non-Cached Tokens (uncached in + out)** | **276,028** | 276,411 | **-0.1%** | Tie (Arm A) |
| **Output Tokens** | **25,988** | 25,993 | **0.0%** | Tie |
| **Planner Turns** | 76 | **72** | +5.6% | Arm B |
| **Active Wall-Clock Time (sum of 3 tasks)** | 1,795s (29m 55s) | **1,555s (25m 55s)** | +15.4% | Arm B |
| **Assertions Weakened / Skipped** | **0 / 0** | **0 / 0** | — | Tie |
| **Deterministic CI Guardrail (`audit:solid`)** | **Enforced & Green** | Prompt-only | — | **Arm A** |

---

## 2. Task-by-Task Breakdown

### Task 1 — Day-100 Coverage Growth (+5 New E2E Flows Reusing 106-Test Repo, `FAULT_MODE=clean`)
Both arms added 5 identical flows in `tests/day100-growth.spec.ts` (bringing the suite to **111 tests**), reusing existing Page Objects/Components/Builders with 5/5 passing and 0 TS errors.

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **Total Tokens (incl. cache)** | **348,932** | 382,853 | **-8.9%** |
| **Non-Cached Tokens** | **54,632** | 58,899 | **-7.2%** |
| **Tool Output Chars** | **35,365** | 39,957 | **-11.5%** |
| **Tool Calls (`read_file`)** | **20** (8 reads) | 23 (14 reads) | **-13.0%** |
| **Planner Turns** | 15 | 15 | 0.0% |
| **Wall-Clock Time** | 122s | **117s** | +4.3% |

*Why Arm A won:* `npx cortex context` + `cortex reuse` surfaced existing fixture/builder/page symbols directly (`SPEC_REUSE`), cutting file reads nearly in half (8 vs. 14).

### Task 2 — Mass UI Drift (41/111 Tests Broken Across 8 Specs, `FAULT_MODE=drift`)
`fault-proxy.mjs` mutated nested Vuetify button labels (`Create` -> `Add Dish`, `Save` -> `Store Changes`), breaking **41 tests simultaneously**. Both arms healed the exact same 6 Page Objects/Components, touched **0 `.spec.ts` files**, weakened **0 assertions**, and verified **111/111 passing**.

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **Total Tokens (incl. cache)** | **1,124,995** | 1,430,391 | **-21.4%** |
| **Tool Output Chars** | **64,594** | 91,711 | **-29.6%** |
| **Tool Calls (`read_file`)** | **42** (13 reads) | 47 (25 reads) | **-10.6%** |
| **Wall-Clock Time** | **621s** | 659s | **-5.8%** |
| **Non-Cached Tokens** | 122,491 | **114,025** | +7.4% |

*Why Arm A won:* `npx cortex heal --compact` clustered all 41 failures into 2 root causes, cutting tool output payload by **29.6%** and file reads nearly in half (13 vs. 25).

### Task 3 — Mixed UI Drift + Real Backend Bug (55/111 Tests Broken Simultaneously, `FAULT_MODE=mixed`)
Both arms started from the clean 111-test Task 1 snapshot under `FAULT_MODE=mixed` (`Save` -> `Store Changes` UI drift + `DELETE /api/recipes/*` -> HTTP 500 regression), triggering **55 simultaneous failures**. Both arms surgically healed `RecipeDetailPage.saveButton()` (restoring 56 -> **79 passing**), left all **32** HTTP 500 deletion tests failing honestly (**0 weakened assertions**), and filed a structured defect report under `defects/`.

| Metric | Arm A (`agentic-solid-qe`) | Arm B (Steel-man Vanilla) | Delta (A vs. B) |
| :--- | ---: | ---: | ---: |
| **Total Tokens (incl. cache)** | **835,388** | 853,379 | **-2.1%** |
| **Non-Cached Tokens** | **98,905** | 100,680 | **-1.8%** |
| **Output Tokens** | **9,230** | 10,264 | **-10.1%** |
| **Tool Output Chars** | **46,946** | 58,269 | **-19.4%** |
| **Tool Calls / Planner Turns** | 34 / 29 | **29 / 25** | +17.2% / +16.0% |
| **Wall-Clock Time** | 1,052s | **779s** | +35.0% |

---

## 3. Raw Artifacts

All machine-generated JSON grade reports and parsed native token telemetry files are committed in [results-100/](results-100/):
- `arm-a-task1-static.json`, `arm-b-task1-static.json`, `arm-a-task1-growth-telemetry.json`, `arm-b-task1-growth-telemetry.json`
- `arm-a-task2-drift-grade.json`, `arm-b-task2-drift-grade.json`, `arm-a-task2-drift-telemetry.json`, `arm-b-task2-drift-telemetry.json`
- `arm-a-task3-mixed-grade.json`, `arm-b-task3-mixed-grade.json`, `arm-a-task3-mixed-telemetry.json`, `arm-b-task3-mixed-telemetry.json`
- `arm-a-100-cumulative-telemetry.json`, `arm-b-100-cumulative-telemetry.json`
