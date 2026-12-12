# OrangeHRM Test Automation Coverage — built with agentic-solid-qe

100 Playwright TypeScript tests covering the OrangeHRM OS 5.9 public demo
(https://opensource-demo.orangehrmlive.com), built with the
**agentic-solid-qe** framework (v0.50.0, commit `5ecca21`) — SOLID page
objects and components, typed data builders, fixtures, and the framework's
own `audit:solid` / `verify` gates.

This is a case-study codebase, not a fork of OrangeHRM. It is published here as a case study in the agentic-solid-qe repo; the hands-on report is `orangehrm-hands-on-report.md` in this folder, and the three-run numbers are in `RUN-SUMMARY.md`.

## What is covered (100 tests)

| Module | Tests | Spec |
|---|---|---|
| Auth / Login | 8 | `tests/auth/login.spec.ts` |
| Dashboard | 8 | `tests/dashboard/dashboard.spec.ts` |
| Admin | 12 | `tests/admin/admin.spec.ts`, `tests/admin/admin-lookups.spec.ts` |
| PIM | 16 | `tests/pim/pim.spec.ts`, `tests/pim/add-employee.spec.ts` |
| Leave | 10 | `tests/leave/leave.spec.ts` |
| Time | 8 | `tests/time/time.spec.ts` |
| Recruitment | 10 | `tests/recruitment/recruitment.spec.ts` |
| My Info | 8 | `tests/myinfo/myinfo.spec.ts` |
| Performance | 6 | `tests/performance/performance.spec.ts` |
| Directory | 6 | `tests/directory/directory.spec.ts` |
| Claim | 4 | `tests/claim/claim.spec.ts` |
| Buzz | 4 | `tests/buzz/buzz.spec.ts` |

5 tests are intentionally skipped (see "Known demo limits" below); the rest
are automated. Latest full-suite results are in the hands-on report.

## Prerequisites

- Node.js >= 20.12 (developed on v24.22.1)
- npm
- A Chromium browser for Playwright (installed below)
- Internet access to `opensource-demo.orangehrmlive.com`
- The demo login is the public Admin account whose credentials are
  printed on the demo login page — no real credentials anywhere. `.env` holds them for local runs only and is
  git-ignored; never commit `.env` or `.auth/`.

## Setup

```bash
npm install
npx playwright install chromium
cp .env.example .env   # then fill in BASE_URL, TEST_USERNAME, TEST_PASSWORD
```

`.env` variables:

| Variable | Purpose |
|---|---|
| `BASE_URL` | Demo URL, `https://opensource-demo.orangehrmlive.com` |
| `TEST_USERNAME` / `TEST_PASSWORD` | Public demo login (printed on the demo login page) |
| `PLAYWRIGHT_PROXY` | Optional HTTP proxy for the browser (sandbox use) |
| `IGNORE_HTTPS_ERRORS` | `1` when the network MITMs TLS (sandbox use) |

## Running the suite

```bash
npx playwright test --project=chromium            # full suite (default workers)
npx playwright test --project=chromium --workers=1  # serial — recommended on slow networks
npx playwright test --project=chromium tests/pim/  # one module
npx playwright test --project=chromium --grep @smoke
npx playwright test --project=chromium --grep @p0
```

How it works: `tests/auth.setup.ts` logs in once as the Admin persona and
mints `.auth/standard.json`; the `chromium` project starts every spec already
authenticated. The login specs override `storageState` to empty so they test
the login flow itself.

Other framework gates:

```bash
npx tsc --noEmit          # typecheck
npm run audit:solid       # SOLID / token-budget / security gate
npm run verify:fast       # fast gate (tsc + graph + audit + tapes + targeted tests)
npm run verify            # full gate (verify:fast + engine self-test)
npx cortex gaps           # coverage / staleness / traceability analysis
npx cortex map            # interactive system map (reports/system-map.html)
```

## Structure (framework conventions)

```text
src/
  pages/        Page orchestrators, ≤250 lines, zero expect()
  components/   SRP UI components, ≤150 lines, zero expect()
  data/         Typed Data Builders (DIP) — User, Employee, Candidate
  fixtures/     app.fixture.ts (Playwright test extension)
  shared/       unique.ts (unique suffixes), ui/table-settle.ts
  contracts/    Framework contracts (IdentifiableComponent, …)
tests/
  auth.setup.ts   Global login setup (mints .auth/standard.json)
  <module>/*.spec.ts  Declarative specs: test.step(), @p0/@smoke/@regression
.agents/        Framework skills, domain memory, session-tape schema
scripts/        Framework CLIs (audit-solid, verify-fast, …)
```

## What is (and is not) in this folder

This folder ships only the files written for the case study. Framework files identical to agentic-solid-qe v0.50.0 — `scripts/`, `.agents/` skills, `.claude/`, `.github/`, `tsconfig.json`, `AGENTS.md`, `.gitignore`, `.npmrc` — are intentionally not duplicated here; the repo root already has them. `node_modules/`, `.auth/`, `test-results/`, `.env` and generated reports are excluded.

To re-run this suite exactly as built: check out the framework at v0.50.0 (`5ecca21`), copy this folder's contents over the checkout root (replacing same-path files), remove the framework's SauceDemo demo specs (`tests/auth-and-inventory.spec.ts`, `tests/e2e-checkout.spec.ts`) so only the OrangeHRM specs run, then follow Setup above. The full hands-on report (`orangehrm-hands-on-report.md`) documents the reproduction in §10.

Rules the audit enforces: zero `expect()` outside `tests/`, components /
steps / seeders ≤150 lines, pages ≤250 lines, fixtures / builders ≤200 lines,
≤10 tests per spec file, required CI tags, no `test.only` / `waitForTimeout` /
`networkidle`, business-domain `test.step()`.

## Growing coverage gradually (the repeatable pattern)

1. **Pick one module** (one side-nav entry = one spec file, ≤10 tests).
2. **Probe the live DOM first** — never guess class names. A 20-line
   `playwright-core` script against the real page beats any assumption
   (this build caught three wrong guesses: widget classes, the Quick Launch
   click target, and the Apply Leave page state).
3. **Build the page object** (`src/pages/<module>.page.ts`): locators and
   actions only, no assertions. Shared widgets go in `src/components/`.
4. **Add a data builder** if the module creates records (`src/data/`).
   Every created record gets a unique timestamp+random suffix so parallel
   and repeated runs never collide on the shared demo.
5. **Write the spec** with `test.step()` per business step and a tag per
   test. Prefer read-only/assertive tests; create only where the flow
   itself is the coverage, and record what was created.
6. **Run it**: `npx tsc --noEmit`, then the module spec, then
   `npm run audit:solid`. Fix failures properly — never weaken an assertion
   to force green.
7. **Record it** in the run log (per-test result, duration, failures fixed).

## Known demo limits (shared public demo — read before judging a failure)

- **The demo is shared and drifts live.** During this build the Admin
  persona was renamed mid-run by another tester, record counts swung
  330 → 4 → 147, vacancies/hiring managers appeared and vanished within
  the hour, and the Buzz feed emptied. Tests therefore assert relative
  values (counts before/after filtering, first-row contents) instead of
  absolute numbers, and a few tests skip cleanly when the demo data they
  need is absent.
- **5 tests are skipped with reasons in-file:**
  - PIM pagination — the employee list renders all rows on one page; no
    pagination controls exist even at 147 records.
  - Recruitment vacancy filter — the Vacancy dropdown offers only
    "No Records Found" even though the API lists 2 published vacancies.
  - Recruitment hiring-manager filter — runs when a hiring manager exists
    on the demo, skips cleanly when none does (runtime guard).
  - Leave Apply form + validation — the Admin persona currently has no
    leave entitlements, so the Apply page shows "No Leave Types with
    Leave Balance" and no form.
  - Buzz composer Post-disabled — the live Post button is not disabled
    with empty text; probing submit would create a post, so it stays
    unverified.
- **Records created on the shared demo** (all unique, no login details):
  employees and candidates created by the create-flow tests. The UI offers
  no delete; this is recorded in the run logs.
- **My Info edits the shared Admin persona.** The edit test changes only
  the middle name and reverts it in the same test.
- **Widgets load behind spinners** (Time at Work, Buzz, Quick Launch).
  Web-first assertions absorb this; no `waitForTimeout` anywhere.
- **OrangeHRM dropdowns are custom** — click the select box, then the
  option. Closing one with `Escape` leaves the select in a state where the
  next click does not reopen it; close with an outside click instead.
- **Demo TLS** does not validate through some proxies; `IGNORE_HTTPS_ERRORS=1`
  is the framework config's documented opt-in for that case.

## Reproducing the case-study numbers

Framework commit `5ecca21` (v0.50.0), Playwright 1.64.1, Node v24.22.1,
28 Nov 2026. Full-suite runs, per-module counts, flaky rates and audit
results are in the hands-on report
(`orangehrm-hands-on-report.md` in this folder).

## Follow-up: v0.53.0 repeat (5 Dec 2026)

The case study was repeated from scratch on v0.53.0 — 101 fresh tests, three runs at 97 / 94 / 91 (92.1% average), with `audit:solid` and `verify:fast` passing for the first time. See [orangehrm-hands-on-report-v2.md](orangehrm-hands-on-report-v2.md), [what-changed-v2-vs-v1.md](what-changed-v2-vs-v1.md) and [friction-points-v2.md](friction-points-v2.md). The fresh test suite is in [../orangehrm-v53-repeat](../orangehrm-v53-repeat/).

## Follow-up: v0.58.0 Dark Factory repeat (12 Dec 2026)

The case study was repeated from scratch on v0.58.0 to measure the new
Dark Factory surface — goal specs with oracles, an autonomy governor,
`@shadow` soak and promotion, closed-loop healing under an
assertion-preservation guard, and an opt-in PR publisher. 101 fresh
tests, three runs at 86 / 85 / 83 (83.8% average, stable-pass 79/101),
gates green. Verdict: goals, governor and shadow promotion work
end-to-end and fail closed; closed-loop heal is broken and the
assertion guard protects specs only. See
[orangehrm-hands-on-report-v4.md](orangehrm-hands-on-report-v4.md),
[what-changed-v4-vs-v3.md](what-changed-v4-vs-v3.md) and
[friction-points-v4.md](friction-points-v4.md). The fresh test suite,
goal specs, soak ledger and verdicts are in
[../orangehrm-v58-dark-factory](../orangehrm-v58-dark-factory/).
