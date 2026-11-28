# OrangeHRM case study — run summary

**Date:** 28 Nov 2026
**Demo:** OrangeHRM OS 5.9 public demo — https://opensource-demo.orangehrmlive.com
**Framework:** agentic-solid-qe v0.50.0, commit `5ecca21` (live `main` at the time)
**Playwright:** 1.64.1 · **Node:** v24.22.1 · **Runs:** `--project=chromium`, 2 workers, no retries

## Three full runs (101 tests incl. the auth setup step)

| Run | Time (GMT) | Passed | Failed | Skipped | Wall time |
|---|---:|---:|---:|---:|---:|
| 1 | 15:19 | 88 | 8 | 5 | 9.4 min |
| 2 | 15:29 | 86 | 9 | 6 | 10.7 min |
| 3 | 15:42 | 83 | 13 | 5 | 11.0 min |

Spec-only pass rates: **87% → 85% → 82%**, average **84.7%**.

## Stability across runs

- 77 of 101 tests passed all three runs (76.2% stable pass).
- 19 of 101 (18.8%) changed outcome or failed at least once.
- 2 failed all three runs: Recruitment Status filter, My Info middle-name edit.
- 0 Playwright "flaky" (retried) flags in any run — no retries are configured, so churn is measured run-to-run, the stricter measure.
- Outcome churn run 1 → run 2: 13 of 101 (12.9%).

Every failure traces to shared-demo state moving (the shared Admin persona renamed live, seed employees vanishing in demo resets, candidate/vacancy/manager lists emptying, record counts swinging 147 → 172 in a day). Zero failures were test-logic bugs and zero were framework bugs — with one open question below.

## Per-module results (run 3)

| Module | Tests | Passed | Failed | Skipped | Churned / failed ≥ once |
|---|---:|---:|---:|---:|---:|
| Auth / Login | 8 | 8 | 0 | 0 | 0 |
| Dashboard | 8 | 8 | 0 | 0 | 0 |
| Admin | 12 | 11 | 1 | 0 | 3 |
| PIM | 16 | 12 | 3 | 1 | 3 |
| Leave | 10 | 8 | 0 | 2 | 0 |
| Time | 8 | 8 | 0 | 0 | 0 |
| Recruitment | 10 | 7 | 2 | 1 | 6 |
| My Info | 8 | 7 | 1 | 0 | 1 |
| Performance | 6 | 5 | 1 | 0 | 1 |
| Directory | 6 | 1 | 5 | 0 | 5 |
| Claim | 4 | 4 | 0 | 0 | 0 |
| Buzz | 4 | 3 | 0 | 1 | 0 |
| **Total (spec tests)** | **100** | **82** | **13** | **5** | **19** |
| Auth setup step | 1 | 1 | 0 | 0 | 0 |
| **Total incl. setup** | **101** | **83** | **13** | **5** | **19** |

5 tests are explicit skips with reasons in the report (§6): PIM pagination, Recruitment vacancy filter, Buzz composer Post-disabled, Leave Apply form + validation.

## Audit (the framework's own checks)

- `audit:solid`: 20 findings + 5 warnings → **14 findings + 4 warnings** after fixes. The remaining 14 are heuristic false positives (documented in the report §7): 2 LSP on stateless dropdown helpers, 9 DIP Data Builder Rule on read-only specs, 3 DIP Magic String on `'Admin'` as a module name / role value.
- `verify:fast`: **fails** at the static audit stage on the same 14 findings — the framework's own gate cannot go green on this suite without a suppression/override affordance.
- Engine self-test (framework @ `5ecca21`): **78 pass, 0 fail**.
- Typecheck (`tsc --noEmit`): **clean**.

## Open question

Admin Add User empty-submit validation showed 5 "Required" messages in runs 1–2 and 4 in run 3, and the 4 was reproduced standalone. Cause undetermined (the form's password-section validation is inconsistent on the live demo). The test was deliberately not weakened. Needs a look at the form's validation rules, not a test change.

## Verdict (one paragraph)

The framework holds up as a structuring and discipline tool — scaffolding, SOLID page/component rules, typed data builders and the audit loop all did real work. It does not hold up as a stability tool on a shared, polluted demo, because no framework can isolate a demo it does not control: the 18.8% churn is a property of the environment, measured honestly. The one genuine framework gap is the audit gate's false-positive heuristics with no suppression/override affordance. Full reasoning in `orangehrm-hands-on-report.md` §8.

## What is in this folder

- `tests/` — 100 Playwright spec tests across 12 modules, plus `tests/auth.setup.ts`.
- `src/` — the page objects, components, data builders and shared helpers written for this case study.
- `playwright.config.ts`, `package.json`, `package-lock.json`, `.env.example`, `README.md`.
- `orangehrm-hands-on-report.md` — the full hands-on report.
- This file — the run summary.

Framework files identical to agentic-solid-qe v0.50.0 (`scripts/`, `.agents/` skills, `.claude/`, `.github/`, `tsconfig.json`, `AGENTS.md`) are intentionally not duplicated here; the repo root already has them. `node_modules/`, `.auth/`, `test-results/`, `.env` and generated reports are excluded. The full per-test JSON logs (787 KB) were not committed.
