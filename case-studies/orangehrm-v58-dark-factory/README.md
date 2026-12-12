# OrangeHRM Dark Factory case study — built with agentic-solid-qe v0.58.0

101 Playwright TypeScript tests covering the OrangeHRM public demo
(https://opensource-demo.orangehrmlive.com), built from scratch with
**agentic-solid-qe v0.58.0** (main head `1a26239b`) on 12 December 2026
to measure the new Dark Factory surface: declarative goal specs with
oracles, an autonomy governor (guided | dim | dark), `@shadow` soak and
promotion, closed-loop healing under an assertion-preservation guard,
and an opt-in PR publisher.

This is the fourth from-scratch repeat of the OrangeHRM case study
(v1: v0.50.0 in [../orangehrm](../orangehrm/); v2: v0.53.0 in
[../orangehrm-v53-repeat](../orangehrm-v53-repeat/); v3: v0.55.0, report
only). The hands-on report is
[../orangehrm/orangehrm-hands-on-report-v4.md](../orangehrm/orangehrm-hands-on-report-v4.md),
with [what-changed-v4-vs-v3.md](../orangehrm/what-changed-v4-vs-v3.md)
and [friction-points-v4.md](../orangehrm/friction-points-v4.md)
alongside it.

**Headline results:** three full runs, spec-only 86/101 (85.1%),
85/101 (84.2%), 83/101 (82.2%), mean 83.8%, stable-pass 79/101, zero
flaky, retries 0 everywhere. Gates: `audit:solid` 0 findings /
15 warnings, `verify:fast` pass (static only), `test:engine`
65 pass / 0 fail / 3 skipped, `tsc --noEmit` clean. Dark Factory
verdict: goals, governor and shadow promotion work end-to-end and fail
closed; closed-loop heal is broken (it logs a defect instead of
repairing locator drift) and the assertion guard protects specs only
(a page-object weakening passed). See the report for evidence.

## What is covered (101 tests, 12 modules)

| Module | Tests |
|---|---|
| Auth | 8 |
| Dashboard | 8 |
| Admin | 12 |
| PIM | 16 |
| Leave | 10 |
| Time | 8 |
| Recruitment | 10 |
| My Info | 8 |
| Performance | 6 |
| Directory | 6 |
| Claim | 4 |
| Buzz | 5 |

15 tests carry `@oracle:<id>` tags matched by the six goals in
`.agents/domain/goals.json`. The claim and buzz specs soaked as
`@shadow` and were promoted to `@smoke` during the study; the soak
ledger (`.agents/domain/soak-ledger.json`) and goal-run verdicts
(`.agents/domain/verdicts/`) are published as evidence.

## Prerequisites

- Node.js >= 20.12 (developed on v24.22.1)
- npm, and a Chromium browser for Playwright
- Internet access to `opensource-demo.orangehrmlive.com`
- The demo login is the public Admin account whose credentials are
  printed on the demo login page. Credentials are supplied via the
  process environment only — never written to any file in this study,
  and there is no literal demo password anywhere in this folder.

## Setup and running

This folder ships only the files written for the case study. Framework
files identical to agentic-solid-qe v0.58.0 — `scripts/`,
`.agents/skills/`, `.claude/`, `.github/`, `AGENTS.md`, `.gitignore`,
`.npmrc` — are intentionally not duplicated here; the repo root
already has them. `node_modules/`, `.auth/`, `test-results/`,
`playwright-report/`, `.env` and generated reports are excluded.

To re-run exactly as built: check out the framework at v0.58.0
(`1a26239b`), copy this folder's contents over the checkout root
(replacing same-path files), remove the framework's own demo specs so
only the OrangeHRM specs run, then:

```bash
npm install
npx playwright install chromium
export BASE_URL=https://opensource-demo.orangehrmlive.com
export TEST_USERNAME=<demo username from the login page>
export TEST_PASSWORD=<demo password from the login page>
npx playwright test --project=chromium
```

`tests/auth.setup.ts` logs in once as the standard persona and mints
`.auth/standard.json`; login specs override `storageState` to empty so
they test the login flow itself. `.env.example` documents the
variables; `.env` itself must never be committed.

Framework gates:

```bash
npx tsc --noEmit
npm run audit:solid
npm run verify:fast
npm run test:engine
```

## Dark Factory

Goals live in `.agents/domain/goals.json` (6 goals, 15 oracles;
auth-dashboard-entry and claim-buzz-engagement at p0, the rest p1,
observe-only except admin-pim-people sandbox-mutate). No autonomy
policy file was authored for the study, so governor defaults applied
(dark defaults `mergePolicy` to `shadow_promote`; `auto_merge` is
explicit opt-in only).

```bash
npx cortex goal validate
npx cortex goal list
npx cortex goal plan
npx cortex ontology --seed          # required once on a fresh workspace
npx cortex goal sync-ontology
npx cortex goal run --id claim-buzz-engagement --mode dim
npx cortex goal run --id claim-buzz-engagement --mode guided
```

Always pass `--id` and `--mode` explicitly: omitting them silently
runs the first goal in dim. Export `BASE_URL` in the environment for
goal runs; the goal CLI does not read it from `.env`. Add `--json`
when you need gate options. Shadow state is in
`.agents/domain/soak-ledger.json`, verdicts in
`.agents/domain/verdicts/`, learn hypotheses in
`.agents/domain/hypotheses.json`.

## Known demo limits

The demo is shared and drifts live: personas get renamed, record
counts swing, the Buzz feed fills and empties within the hour. Tests
assert relative values and runtime-guard-skip with recorded reasons
when the demo offers nothing valid to assert (skips were 2/4/6 across
the three runs on an unchanged suite). The Buzz Post button stays
enabled with an empty composer (P3, fourth study in a row) — see
`defects/`. Pass rates here measure suite-plus-demo, not framework
quality in isolation.
