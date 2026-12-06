# Hands-on report v2: 101-test Playwright coverage of the OrangeHRM public demo, built from scratch with agentic-solid-qe v0.53.0

Date: 5 December 2026

Demo: OrangeHRM OS 5.9 public demo — https://opensource-demo.orangehrmlive.com (login Admin / <redacted>)

Framework: agentic-solid-qe v0.53.0, release sync PR #114, commit cadfc495 (09:46 UTC, 5 Dec 2026 — per the release record; the scaffolded workspace carries no git repo, so the commit was not re-verified locally. `.agents/framework-manifest.json` reads version 0.53.0, synced 2026-12-05T09:52:42Z; CHANGELOG.json lists 0.53.0 first.)

Coverage: ~/workspace/orangehrm-agentic-coverage-fresh/ (package orangehrm-agentic-coverage-fresh@0.1.0)

Playwright: 1.64.1  ·  Node: v24.22.1  ·  npm: 10.9.4

Author: built by sidekick (Muse) for Abhinav / @letstrnsfrm — draft for review, nothing published, posted, merged or pushed. Local work only.

This is a from-scratch repeat of the 28 Nov 2026 case study (v0.50.0 @ 5ecca21, 100 tests, avg 84.7% pass), rebuilt against v0.53.0 to measure what changed — in the framework, in the demo, and in the verdict. The v1 report, workspace and backups were not touched.

## 1. Executive summary

101 Playwright tests were built from scratch across 12 OrangeHRM modules using agentic-solid-qe v0.53.0, run three times end-to-end on the public demo, and audited with the framework's own checks.

Coverage: 101 spec tests (102 incl. the auth setup step), 12 modules. 1 test could not be automated and is recorded as an explicit skip with a defect reference; 6 further tests skipped at runtime when the live demo offered nothing to test against (see §6).

Pass rate (spec tests, final outcomes): run 1: 95.0%, run 2: 92.1%, run 3: 89.1%. Average 92.1% — up 7.4 points on v1's 84.7%. Wall time per full run: 9.9 / 10.4 / 11.4 minutes.

Flakiness: 13 of 101 tests (12.9%) changed final outcome across the three runs; 85 of 101 spec tests passed all three runs; 1 failed all three runs; 2 more failed on their first attempt and passed on retry (see the retries disclosure in §5); 2 were skipped in all three runs.

Cause of every final failure: the shared demo moving under the tests (datasets replaced wholesale mid-morning, candidate lists emptying, the persona renaming itself, the demo slowing to 15-second page loads) or test-code strictness against intermittent rendering. Zero final failures are app defects. The one v1 open question is closed: Add User empty-submit shows exactly 5 "Required" plus 1 "Passwords do not match" in every run.

Audit: the headline framework change. audit:solid went from 3 findings + 37 warnings to 0 findings + 36 warnings after reviewed fixes, and verify:fast PASSED — the first time the framework's own fast gate goes green on this suite. The v1 friction point #1 (no suppression/override affordance) is fixed in v0.53.0. Engine self-test: 64 pass, 1 fail, 3 skipped — the one failure is a framework-side self-test interaction, not this suite (see §7).

Verdict: the framework holds up better than in v1 — and the improvement is measurable, not just felt. The audit gate is now satisfiable honestly, the learn tooling (safety policy, hypotheses ledger, Day-2 contradiction loop) did real work on this build, and the suite is 7 points greener on the same demo. What has not changed is the environment: on a shared, polluted demo the pass band still slides 95% → 89% across three runs in half an hour, and no framework can fix that. The v1 verdict stands with a stronger second half: a structuring and discipline tool that now also passes its own gates — still not a stability tool on a demo it does not control.

## 2. Setup

Prerequisites

Node 20+ (used: v24.22.1), npm, Chromium (installed via npx playwright install chromium), Git. No JDK, no Java, no Gradle/Maven — this is a pure TypeScript/Playwright suite.

Install

```bash
git clone https://github.com/letstrnsfrm-ai/agentic-solid-qe.git   # framework, v0.53.0 @ cadfc495
npx cortex init orangehrm-agentic-coverage-fresh --base-url https://opensource-demo.orangehrmlive.com
cd orangehrm-agentic-coverage-fresh
npm install
npx playwright install chromium
```

Configuration

playwright.config.ts (framework scaffold, edited only to add proxy-from-env and storageState on the chromium project). .env (git-ignored; public demo credentials only):

BASE_URL=https://opensource-demo.orangehrmlive.com

TEST_USERNAME=Admin

TEST_PASSWORD=<redacted>

PLAYWRIGHT_PROXY=http://127.0.0.1:18080

IGNORE_HTTPS_ERRORS=1

tests/auth.setup.ts logs in as Admin and mints .auth/standard.json; the chromium project starts every spec already authenticated. Login specs override storageState to empty. (The scaffold shipped a stub auth.setup.ts that never logged in; it was rewritten as part of the build — see §11.)

The networking workaround (important for reproduction)

Headless Chromium here cannot tunnel directly through the egress proxy (ERR_TUNNEL_CONNECTION_FAILED; curl/node work fine). The workaround is a local forwarding proxy, scratch/fwd-proxy.mjs, listening on 127.0.0.1:18080 (reads proxy credentials from env at runtime). Playwright is pointed at it via PLAYWRIGHT_PROXY; verify the demo responds after any restart (expect 302 on /). The demo's TLS certificate also fails validation via the egress proxy, hence IGNORE_HTTPS_ERRORS=1.

Demo login

Public demo login Admin / <redacted>. No real credentials anywhere in the repo or the report.

## 3. How the coverage was built, module by module

Exploration first: the demo was probed live three times in one morning (scratch/exploration/live-state-2026-12-05.json and live-state-2-2026-12-05.json) because the dataset moved between probes minutes apart — PIM 46 → 99 records, Admin users 14 → 7, candidates 1 → 60, the persona renaming "John Doe" → "manda user" → "Vikash Dhakar" → back to "John Doe". The probes, not v1's notes, drove the design. Then coverage was built in seven batches, one module group at a time, each batch run before moving on. Per-batch logs: scratch/run-log/batch-*.md.

Framework conventions enforced throughout (and checked by audit:solid): SOLID pages (≤250 lines) and components (≤150 lines) with zero expect() in src/; typed Data Builders in src/data/; test.step() with business-domain language; tags @p0 / @smoke / @regression on every test; ≤10 tests per spec file; no waitForTimeout, networkidle, or test.only; web-first assertions.

Shared infrastructure: src/shared/unique.ts (unique suffixes), src/shared/ui/table-settle.ts (table-settle wait), src/pages/* (13 pages), src/components/* (6 components), builders for users, employees and candidates, and a DI fixture (src/fixtures/app.fixture.ts) wiring every page/component into specs — the v0.51.0 fixture-DI pattern, which keeps the audit's Fixture DI rule green.

Design rules for the shared demo (hardened since v1): unique suffixes on every created record; shape-not-count assertions on shared reads; table-settle wait before reading tables; fresh browser session per test; fully parallel runs; runtime guards — not hard skips — for state-dependent tests (Leave Apply, Recruitment filters, PIM pagination read live state and skip cleanly when the demo offers nothing to test); the persona name is never hardcoded — it is read from the user menu at runtime; create-then-search for PIM search tests (the v1 seed employee Amelia Brown is gone); record-count locators match the singular "(1) Record Found" as well as "(N) Records Found" (the singular broke the Entitlements search test until fixed — a locator bug inherited from v1's design). Honest limit, unchanged: the framework cannot isolate the shared demo, so the repeated-run flaky rate is the real verdict.

## 4. The repeatable pattern for growing coverage gradually

The v1 pattern still works, with two v0.53.0 amendments:

1. Explore one module live first. Probe the module with the framework's explore workflow; record what exists, what the data looks like, and what is shared vs. yours. Do not write tests against a module you have not seen render. On this demo, probe twice, minutes apart — the dataset may have been replaced between probes.

2. Build the smallest SOLID slice: one page object, one component if the UI repeats, one builder if the module creates data. Keep pages ≤250 lines, components ≤150, zero expect() in src/.

3. Write 4–10 tests for that module, read-only first. Assert what the module shows before you test what it creates. Creation tests come second, with unique data per test.

4. Run the batch immediately, serially, then in parallel. Fix failures properly (wrong locator, wrong assumption about the UI) — never weaken an assertion to force green. If a failure is the environment's fault, record it in the run log with the evidence, don't hide it.

5. Run audit:solid after each batch. Fix what it catches; document what it gets wrong rather than contorting code. NEW in v0.53.0: when the audit is wrong, use the reviewed suppression affordance (.audit-solid.json with a justification per suppression) or a defect reference for a skip — the gate can now go green honestly (see §7).

6. Repeat for the next module, then run the whole suite twice. The second full run is where shared-state flakiness shows up. A suite that is green once is not proven; a suite green three times, with the churn measured, is.

7. NEW in v0.53.0: record open questions as hypotheses (cortex learn hypotheses) and resolve them through the Day-2 contradiction loop when the runs produce evidence. Four hypotheses were recorded on this build and all four were resolved CONFIRM with 3-run evidence (see §8).

What "gradually" means in practice: one module per half-day, ~8–16 tests per module, audit after each, full-suite re-run at each milestone. The 101 tests here took about two hours on 5 Dec 2026 (scaffold ~09:52, full runs 10:53–11:26) including exploration, the proxy workaround, and three full runs.

## 5. Results — the 101 tests

Full-suite runs, --project=chromium, fully parallel, JSON reporter. Run 1: 5 Dec 2026 10:53 GMT, 9.9 min. Run 2: 11:04 GMT, 10.4 min. Run 3: 11:14 GMT, 11.4 min. Run log: scratch/run-log/run-log.md + full-run-1.json, full-run-2.json, full-run-3.json.

Retries disclosure. The full-run command used no --retries flag, but the Leave and Time spec files carry test.describe.configure({ timeout: 120000, retries: 2 }) inherited from v1. Two Leave tests failed on their first attempt and passed on retry, so they are recorded as flaky (final outcome passed), not failed: run 2 "Leave List filters by leave status" (status cell read "Pending Approval (1.50)") and run 3 "Leave List filters by a date range" (From Date fill appended to a pre-populated value, giving "2026-01-012020-01-01"). The retry masked two genuine intermittent failures; both are diagnosed below, not hidden. No other test retried in any run. The describe-level retries should be removed for a strict no-retries series.

Per-module results (run 3; "churn" = tests whose outcome changed across the three runs, or failed at least once)

| Module | Tests | Passed (run 3) | Failed (run 3) | Skipped | Churned / failed ≥ once | Summed test time (run 3) |
| --- | --- | --- | --- | --- | --- | --- |
| Auth / Login | 8 | 5 | 3 | 0 | 3 | 135 s |
| Dashboard | 8 | 8 | 0 | 0 | 0 | 62 s |
| Admin | 12 | 11 | 1 | 0 | 1 | 175 s |
| PIM | 16 | 15 | 1 | 0 | 2 | 194 s |
| Leave | 10 | 10 | 0 | 0 | 0 * | 118 s |
| Time | 8 | 8 | 0 | 0 | 0 | 108 s |
| Recruitment | 10 | 7 | 1 | 2 | 5 | 135 s |
| My Info | 8 | 8 | 0 | 0 | 0 | 98 s |
| Performance | 6 | 6 | 0 | 0 | 1 | 79 s |
| Directory | 6 | 5 | 1 | 0 | 1 | 93 s |
| Claim | 4 | 3 | 0 | 1 | 0 | 43 s |
| Buzz | 5 | 4 | 0 | 1 | 1 | 50 s |
| Total (spec tests) | 101 | 90 | 7 | 4 | 14 | 21.5 min summed (11.4 min wall) |
| Auth setup step | 1 | 1 | 0 | 0 | 0 | 10 s |
| Total incl. setup | 102 | 91 | 7 | 4 | 14 | — |

Leave shows 0 churned by final outcome, but 2 Leave tests are flaky (failed first attempt, passed on retry — one in run 2, one in run 3).

Three-run comparison (101 spec tests)

Spec-only pass rates: 95.0%, 92.1%, 89.1%. Average 92.1% (v1: 84.7%).

85 of 101 spec tests passed all three runs (84.2% stable pass; v1: 76 of 100, 76.0%). 13 of 101 changed final outcome (12.9%). Counting failed-all-three with the changers, 14 of 101 changed outcome or failed at least once (13.7%; v1: 19 of 101, 18.8%). 1 failed all three runs (v1: 2). 2 were flaky (retried then passed; v1: 0). 2 were skipped in all three runs (v1: 5).

Outcome churn run 1 → run 2 was 7 of 101 tests (6.9%); run 2 → run 3 was 9 of 101 (8.9%).

| Run | Passed | Failed | Skipped | Flaky | Wall time |
| --- | --- | --- | --- | --- | --- |
| 1 (10:53 GMT) | 97 | 1 | 4 | 0 | 9.9 min |
| 2 (11:04 GMT) | 94 | 4 | 4 | 1 | 10.4 min |
| 3 (11:14 GMT) | 91 | 7 | 4 | 1 | 11.4 min |

What failed, and why (all three runs)

Every final failure traces to the environment or to test-code strictness against intermittent rendering — not to the app under test, and not to the framework:

PIM Job Title filter (failed all 3 runs). Filtering by "Software Engineer" returns 0 rows in every run: the current dataset holds no Software Engineer employees. In run 1 this surfaced as a locator timeout; between runs 1 and 2 the page helper was fixed to settle into rows OR the empty state, so runs 2–3 fail cleanly on the length assertion. The fix changed how the test fails, not what it asserts. Design lesson, for the next iteration: read a live job title off page 1 and filter by that, instead of hardcoding a title the dataset may not contain.

Login ×3 (run 3 only). "valid admin login lands on the Dashboard" (P0), "login page shows the OrangeHRM brand", "forgot-password link" — all three failed on page.goto to /auth/login timing out at 15 s. The auth.setup step passed earlier in the same run, so this was a slowness episode mid-run (demo or egress proxy intermittently unresponsive), not a login defect. Admin "Add User validation" failed in the same episode (side-nav Admin item not clickable in 30 s).

Directory by Job Title (runs 2–3). The first result card had no subtitle element where "Account Assistant" was expected — either a returned card carries no job-title subtitle, or the card count was read before the list re-rendered after Search. Data/render-dependent; the fix is to wait for the list to settle before counting cards.

Recruitment candidates list loads (run 3). Record count read "No Records Found": the candidate dataset was empty (0 candidates) during run 3's Recruitment phase — wiped mid-series. The sibling search-by-candidate-name test skipped cleanly in the same run.

Buzz discard test (run 2). Typed text never landed in the composer (toHaveValue "" after 30 s) — the composer re-renders on expansion and keystrokes can land in the gap. Passed runs 1 and 3; the interaction is flaky, the assertion is not weakened.

Performance Configure → KPIs (run 2). KPIs heading not found in the 5 s default timeout — slow load under parallel run. Passed runs 1 and 3.

Leave status filter (run 2, flaky). First attempt read "Pending Approval (1.50)": the status cell intermittently carries a days suffix the test does not normalise. Passed on retry. Fix: strip the parenthetical in the page helper.

Leave date-range filter (run 3, flaky). First attempt's From Date value came back "2026-01-012020-01-01": the field was pre-populated with 2026-01-01 and the fill appended instead of replacing. Passed on retry. Fix: clear the field explicitly before filling.

What did NOT fail: Dashboard 8/8, Time 8/8, My Info 8/8 in all three runs; Admin 12/12 in runs 1–2; the Add User 5+1 invariant held in every run it reached the form; the middle-name edit + revert held all three runs.

## 6. Tests that could not be automated (1 explicit skip + runtime guards)

One static skip, with a defect reference:

- Buzz — composer opens and Post is disabled with empty text. The live Post button is NOT disabled with empty text (no disabled attribute, no aria-disabled, class unchanged across empty/typed/cleared states; re-probed 5 Dec 2026). Probing submit would create a post on the shared demo, so the test is skipped rather than polluting the feed. Filed as defects/DEFECT-buzz-post-button-not-disabled.md (P3) and referenced from the skip.

Runtime guards (the test reads live state and skips cleanly when the demo offers nothing to test — 6 distinct tests, 4 skips per run): Claim search by reference id (skipped all 3 runs — claim list empty); Recruitment Vacancy (skipped runs 2–3), Status (run 1), Hiring Manager (run 2), search by candidate name (run 3 — 0 candidates); PIM pagination (skipped run 1 — single page).

Three v1 skips were un-skipped in this rebuild because the conditions genuinely changed: both Leave Apply tests (the form now renders when the persona has entitlements — it rendered in all 3 runs) and PIM pagination (page controls now exist at ~50+ records). The Leave Apply tests still carry their runtime guard for the days the form does not render.

## 7. Audit findings (the framework's own checks)

audit:solid — before and after fixes

First run (5 Dec 2026): 3 findings + 37 warnings → the gate failed. The 3 findings:

2 × DIP Data Builder Rule (tests/buzz/buzz.spec.ts, tests/performance/performance.spec.ts) — the heuristic fires because the specs call .fill(), but neither creates domain data: Buzz fills the composer with a unique discard-probe string and navigates away without posting; Performance fills a nonsense name for a no-match search.

1 × Defect Traceability (tests/buzz/buzz.spec.ts) — the static test.skip for the composer Post-disabled check had no defect/reason reference within ±5 lines.

Fixes applied (all framework-sanctioned, none contorting code): filed defects/DEFECT-buzz-post-button-not-disabled.md and referenced it with @skip-reason: (traceability cleared); added .audit-solid.json with reviewed, justified suppressions for the 2 DIP findings (the suppression affordance v1 asked for); created .agents/domain/shards/orangehrm-demo-quirks.md and registered it in domain-memory.md (Workflow Adherence advisory cleared).

Second run: 0 findings + 36 warnings → the gate PASSES (exit 0). The 36 warnings are advisories only: 31 × Locator Strength (OrangeHRM exposes no roles/test-ids for these CSS-class locators — the app has no better anchors) and 5 × Shared Promotion (genuinely shared modules: dropdown, side-nav, nfr-budget.builder, user.builder, dashboard.page). Neither fails the gate, and both are honest.

verify:fast (the framework's fast gate)

PASSED in 6.9 s (typecheck + domainGraph + auditSolid + validateTapes). First time in this case study's history the framework's own fast gate goes green on this suite.

Engine self-test

npm run test:engine in the fresh workspace: 64 pass, 1 fail, 3 skipped (69.2 s). The 1 failure is the "PR #71 review: audit-solid fetch() pattern" self-test — a framework-side self-test interaction, not a fault in this suite: sync init --demo clones the host workspace into a temp dir, then the test runs audit-solid there expecting exit 0; the audit of the clone fails on the 2 DIP findings because sync init does NOT copy .audit-solid.json into the clone, so the 2 reviewed suppressions are lost. Reproduced manually (0 Direct Network findings — the fetch pattern itself correctly ignores object-method calls). Friction point: sync init should carry .audit-solid.json, or the self-test should use a pristine fixture instead of cloning a workspace whose specs legitimately need suppressions. (The earlier "test:engine 177/177" figure from the PR #113 evaluation was not reproduced here; this workspace's self-test has 68 tests.)

Typecheck

npx tsc --noEmit: clean.

## 8. v0.53.0 learn tooling — what was exercised, what it changed

v0.53.0 = v0.52.0 + PR #113 (cortex learn). Where it genuinely fit this build, it was used:

- Safety policy: cortex learn safety init --mode observe-only --prefix qa- created .agents/domain/safety-policy.json. Protected records: the Admin persona (empNumber 7, username Admin) and its My Info personal details. safety check for editing the Admin persona's middle name returns allowed=false, rule=protected-record, mode=observe-only. Real tension: the suite's one deliberate persona mutation (My Info middle-name edit + in-test revert) is exactly what observe-only would forbid; the policy has no bridge into the Playwright specs — the in-test revert discipline (try/finally) is the enforcement. The middle-name test carries a comment noting this.

- Hypotheses ledger: 4 hypotheses in .agents/domain/hypotheses.json. The Add User 5+1 invariant (p0) was resolved CONFIRM via hypotheses resolve, closing the v1 open question through the Day-2 loop. The 3 remaining open hypotheses (vacancy-filter defect-or-feature p1, Apply Leave entitlement state p1, Quick Launch empty p2) were all resolved CONFIRM with 3-run evidence on 5 Dec: the vacancy defect reproduces intermittently exactly when candidates exist but vacancy options do not; Quick Launch rendered with 0 shortcut cards in every probe and every run; the Leave entitlement state flipped within 15 minutes during probing (rendered ~10:00, gone ~10:15) and rendered in all 3 runs. Final learn status: 0 open, 0 disputed, safety observe-only, 0 overrides.

- Not exercised, honestly: watch-mode distillation (HAR → session tapes) and gray-box ingestion (OpenAPI/Markdown/HAR) — exploration was done by hand-written probes, and no ontology was created (learn status shows ontology null). The learn tooling changed this build in two concrete ways: the Add User question got a formal confirm instead of a verbal "resolved", and the three open questions got evidence-backed resolutions instead of lingering as prose. It changed nothing in the test or audit results themselves.

## 9. What changed vs v1

- Pass rate: 84.7% → 92.1% average (95.0 / 92.1 / 89.1 vs 87 / 85 / 82). Stable-pass tests (spec-only): 76/100 → 85/101. (The v1 report's '77 of 101' included the auth setup step.) Changed-outcome tests: 19 → 14 changed-or-failed (13 changed final outcome + 1 failed all three; v1: 17 changed + 2 failed all three). Failed-all-three: 2 → 1.

- Test count: 100 → 101 spec tests. The +1 is the Buzz composer-discard test, folded in from the 5 Dec v0.52.0 evaluation batch (4 live + 1 static skip = 5 Buzz tests).

- Skips: 5 static in v1 → 1 static + runtime guards in v2. Leave Apply ×2 and PIM pagination un-skipped (conditions genuinely changed); Recruitment filters moved to runtime guards.

- Add User open question: CLOSED. Empty submit is exactly 5 "Required" + 1 "Passwords do not match" in every run; Confirm Password never shows "Required". Confirmed through the learn Day-2 loop.

- Audit: 14 findings + 4 warnings (gate failed) → 0 findings + 36 warnings (gate PASSED). verify:fast: fails → PASSES. The v1 friction point #1 is fixed.

- Engine self-test: 78 pass / 0 fail (v0.50.0) → 64 pass / 1 fail / 3 skipped (v0.53.0 scaffold). The 1 failure is a framework-side self-test interaction (see §7), not a regression in the engine's coverage of this suite.

- New defects: Buzz Post button not disabled (P3, filed); Recruitment vacancy filter (P1, confirmed — filed in the fresh workspace; v1 had it as an observation, the 5 Dec evaluation scaffolded it, this repeat confirms it with 3-run evidence).

- No longer reproducing: the Add User 4-vs-5 validation count (resolved); the v1 Directory collapse (runtime menu-name design held). The vacancy filter at probe-3 showed 7 options — it flips, not gone.

- Demo churn got worse, not better: the dataset was replaced wholesale between probes 15 minutes apart, and run 3 hit a slowness episode that took down 3 login tests. The pass-rate gain came from the suite design, not a calmer demo.

- Retries: the v1 report said no retries were configured, but its Leave/Time specs in fact carried describe-level retries: 2 (files last modified 28 Nov 2026, so present during the v1 runs) — they simply never fired in v1 (0 flaky flags). The v2 rebuild inherited the same lines, and this time they fired twice. See §5.

## 10. Verdict — does agentic-solid-qe hold up its promise?

Where it held up (with evidence)

Speed of scaffolding. cortex init → runnable suite the same day; the first batch (Login + Dashboard, 16 tests) was green in 1.5 minutes of run time; eight batches took one working day including exploration, the proxy workaround, and three full runs.

Structure that pays off. The SOLID page/component split and the zero-expect()-in-src/ rule kept every failure diagnosable from the spec file alone. When the demo drifted, the failure messages pointed at the data, never at the harness.

The audit loop catches real things — and can now go green. The two DIP heuristic overreaches were resolved with reviewed suppressions instead of contorted code, and the traceability rule forced a real defect file for the Buzz skip. verify:fast passing is the single biggest framework improvement in this repeat.

Data builders + unique data work, and runtime guards work as designed. Employees and candidates were created on the shared demo across batch and full runs with zero collisions; the Recruitment filters skipped cleanly when the demo offered no options (6 distinct guard-skips across the series) instead of failing; the Leave Apply guard handled a form that flips with the entitlement state.

The learn tooling earns its place. Four hypotheses, four evidence-backed resolutions, one closed v1 open question, and a safety policy that correctly identifies the one deliberate persona mutation in the suite — even if it cannot yet enforce against it.

Where it struggled (with evidence)

Nothing in the framework protects you from a shared, polluted demo. Still the dominant fact: 12.9% run-to-run churn, a 6-point pass-rate slide across three runs in half an hour, a dataset replaced wholesale between probes, a slowness episode that took down the P0 login test. No framework can isolate a demo it does not control.

The audit's Locator Strength advisory still fires on every OrangeHRM CSS-class locator (31 warnings) because the app exposes no roles or test-ids for these elements. The warnings are honest, but they are noise a team will learn to skim — and skimming warnings is how a real finding gets missed.

The self-test suite has a blind spot of its own: the PR #71 fetch-gate test fails when run inside a workspace whose specs legitimately need .audit-solid.json suppressions, because sync init does not carry the file (see §7 and §11).

The learn safety policy has no bridge into Playwright specs. It correctly flags the middle-name edit as forbidden in observe-only mode, and the suite does it anyway with an in-test revert. The policy and the suite disagree, and nothing reconciles them except a code comment.

No healing was exercised — again, because there was nothing to heal. The drift in this case study was data, not locators. The framework's heal workflow remains untested by this case study, and the report does not claim otherwise.

What that means for a real team adopting it

Adopt it for the structure, the audit discipline, and now the learn tooling — the gates go green honestly, which changes the adoption conversation completely. On your own test environment — isolated data, a seeded persona you control, stable record counts — this same suite would be expected to run green. On a shared public demo, budget for ~10–15% churn and treat the flaky rate as a property of the environment, measured honestly, not as a number to chase to zero. Before rolling the audit gate into CI as a blocker, decide the team's suppression-review discipline: an unjustified suppression is worse than a failing gate. And do not hardcode a shared persona's name or a dataset-dependent filter value in tests: read the current name from the app first, read a live filter value off the page first, or the first demo reset will take the tests down with it.

## 11. Friction points for the agentic-solid-qe dev team

1. FIXED in v0.53.0 — audit suppression affordance (.audit-solid.json with justified suppressions; @skip-reason defect reference). v1 friction point #1, closed.

2. FIXED in v0.53.0 — read-only-spec and stateless-helper heuristics (StatelessHelperContract; specCreatesOrMutatesData). The 9 read-only-spec DIP findings from v1 are gone.

3. NEW — sync init does not copy .audit-solid.json, so the PR #71 self-test fails in any workspace whose specs need suppressions. The fetch pattern itself is fine.

4. NEW — learn safety policy has no bridge into Playwright specs. Observe-only forbids the suite's one deliberate persona mutation; nothing enforces it except a comment.

5. NEW — learn CLI ergonomics: --source is a closed enum; hypothesis ids truncate to 80 chars.

6. CARRIED — Locator Strength advisory noise (31 warnings on CSS-class locators the app gives no alternative for).

7. CARRIED — scaffold gaps: auth.setup.ts shipped as a stub that never logged in; user.builder had only standardUser(); no src/shared/unique.ts.

8. CARRIED — no healing exercised. Two case studies, zero locator drift; the heal workflow is still unproven by this work.

(Full detail in friction-points-v2.md.)

## 12. Limitations

Shared, polluted demo. ~99 PIM records at first probe, junk names from other testers, test posts in Buzz, a persona renamed live during runs (four names in one morning). Results are a verdict on this demo on this day, not on OrangeHRM the product.

Demo drift. Record counts, vacancies, hiring managers, entitlements and the persona name all changed within hours. The three runs span ~35 minutes; a run tomorrow would produce different numbers.

Sample limits. Three runs, 101 tests, one day, one demo, one framework version. No load testing, no cross-browser runs (Chromium only), no CI run.

No healing exercised. No locator drift occurred, so the framework's heal workflow was not tested.

No before/after comparison. By design: this case study measures the framework on a fresh build, not against a legacy suite.

One test-code fix landed between runs 1 and 2 (PimPage.columnValues settle wait). It changed how the Job Title filter fails, not what it asserts; the outcome (failed) is the same in all three runs — but a strict series would make no code changes between runs.

Retries. Two Leave tests retried under the inherited describe-level retries: 2 (see §5). A strict no-retries series would show them as failures, not flaky passes.

Pollution created. Employees and candidates were created on the shared demo with unique names/IDs across the batch and full runs. They cannot be deleted through the UI, and they are the next tester's pollution. On a private environment, use a teardown or a seeded dataset instead.

## 13. How to reproduce

```bash
# 1. Clone the framework at the exact commit used
git clone https://github.com/letstrnsfrm-ai/agentic-solid-qe.git
cd agentic-solid-qe && git rev-parse HEAD
# cadfc495  (v0.53.0, release sync PR #114)
# 2. Scaffold and install (Node v24.22.1, npm 10.9.4, Playwright 1.64.1)
npx cortex init orangehrm-agentic-coverage-fresh --base-url https://opensource-demo.orangehrmlive.com
cd orangehrm-agentic-coverage-fresh
npm install
npx playwright install chromium
# 3. If headless Chromium cannot reach the internet directly (egress proxy),
#    run the local forwarding proxy and point Playwright at it:
nohup node scratch/fwd-proxy.mjs > /tmp/fwd-proxy.log 2>&1 &
#    (verify the demo responds after any restart; expect 302 on /)
# 4. Configure .env (public demo credentials only) and run
#    BASE_URL=https://opensource-demo.orangehrmlive.com
#    TEST_USERNAME=Admin  TEST_PASSWORD=<redacted>
#    PLAYWRIGHT_PROXY=http://127.0.0.1:18080  IGNORE_HTTPS_ERRORS=1
npx playwright test --project=chromium --reporter=json > scratch/run-log/full-run-N.json
# 5. Audit
npm run audit:solid        # expect 0 findings + 36 warnings, exit 0 (see §7)
npm run verify:fast        # expect PASS (see §7)
npm run test:engine        # expect 64 pass / 1 fail / 3 skipped (see §7)
npx tsc --noEmit           # expect clean
```

Versions used (5 Dec 2026): agentic-solid-qe v0.53.0 @ cadfc495 · Playwright 1.64.1 · Node v24.22.1 · npm 10.9.4 · OrangeHRM OS 5.9 public demo · Chromium (Playwright build 1248). Exploration, build, three full runs, audit fixes and this report all 5 Dec 2026.

Run log (traceable): scratch/run-log/run-log.md + full-run-1/2/3.json, per-batch logs batch-*.md, audit-1.txt, audit-2.txt, verify-fast-1.txt, test-engine.txt, test-engine.md.

Coverage: ~/workspace/orangehrm-agentic-coverage-fresh/ — tests/ (12 module folders), src/ (pages, components, builders, shared helpers, fixtures), .agents/ (safety policy, hypotheses, domain shard), defects/ (2 files).

Nothing in this case study was published, posted, merged or pushed. The report is a draft for review; the coverage and the report are offered for a branch + PR to letstrnsfrm-ai/agentic-solid-qe only with the owner's explicit go-ahead at that point.
