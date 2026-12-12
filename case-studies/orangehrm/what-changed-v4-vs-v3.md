# What changed: v4 (v0.58.0, 12 Dec 2026) vs v3 (v0.55.0, 6 Dec 2026)

From-scratch rebuild of the OrangeHRM case study, same demo, same shape
(101 spec tests + 1 auth setup, 12 modules in both: Auth 8, Dashboard 8,
Admin 12, PIM 16, Leave 10, Time 8, Recruitment 10, My Info 8,
Performance 6, Directory 6, Claim 4, Buzz 5), rebuilt to exercise the
v0.58.0 Dark Factory surface. Scaffold: 176 files (v3: 148), 28 added,
0 removed — eleven dark-factory modules (~2,710 lines) plus supporting
libraries.

Counting rule used throughout: spec tests only, final outcomes, strict
no-retries series (retries 0 everywhere, fully parallel; a test that
failed is recorded as failed — nothing masked by a retry).

## Pass rates (spec tests, final outcomes)
- v3: 59.4% / 86.1% / 86.1%, avg 77.2%. 60/101 passed all 3
  (stable-pass); 0 flaky; run 1 ran against a pre-reset dataset
  (candidates 0, vacancies 0), runs 2–3 are the comparable figure.
- v4: 85.1% (86/101) / 84.2% (85/101) / 82.2% (83/101), mean 83.8%.
  79/101 stable-pass; 0 flaky. Totals incl. setup: 87/86/84 passed,
  failed+timedOut 13/12/12, skipped 2/4/6. Durations ~878/846/907s.
  No dataset reset; the demo churned in smaller ways throughout
  (persona renamed, Quick Launch populated after being empty in
  v2/v3, Buzz feed filling and emptying between probes).
- Series for context: v1 avg 84.7%, v2 92.1%, v3 77.2%, v4 83.8%;
  stable-pass v2 85, v3 60, v4 79.
- 9 tests failed all 3 v4 runs, all suite settle/slowness, zero app
  defects: Dashboard Time at Work, Performance KPI list + my
  trackers, PIM create ×3, PIM no-match search, Time project report
  + timesheet search. (v3's persistent failures included 8 suite
  bugs; v4's are races/timeouts — the character of the residual
  improved even where the headline rate sits below v2/v3-comparable.)
- One v4 run was invalidated by a service restart (killed the run
  and the local proxy at ~test 72/102), discarded, documented in
  scratch/run-log/, and rerun from scratch. No suite fixes between
  runs. Skips climbing 2→4→6 is the demo offering less to sample
  (runtime guards), not suite decay; 0 static skips in both studies.

## Audit and gates
- v3: audit:solid 0 findings + 10 warnings; verify:fast PASSED
  (4.1s); tsc clean.
- v4: audit:solid exit 0, 0 findings + 15 warnings (9 Shared
  Promotion + 6 Determinism); verify:fast exit 0, 3,132ms internal;
  tsc --noEmit clean.
- verify:fast caveat, both studies: static only — with no specs
  passed, --fast runs typecheck/domainGraph/auditSolid/
  validateTapes and does not invoke Playwright (v2's 6.9s was
  likewise static). Quote it as static-check speed, not test time.
- Determinism advisory still fires on compliant, reasoned runtime
  guards (carried from v3 — the rule does not credit guard reasons).
  Shared Promotion warnings grew with a more componentised suite
  (data-table across 8 squads, NFR builder across all 12).

## Engine self-test
- v3: 65 pass / 0 fail / 3 skipped of 68 (70.4s) — first clean run.
- v4: 65 pass / 0 fail / 3 skipped of 68 (75.2s). Clean again; the
  v2 sync-init failure stays fixed.

## Dark Factory — the new surface (no v3 equivalent)
- Goals/oracles: 6 hand-authored goals, 15 oracles, each claimed by
  exactly one @oracle-tagged spec. validate/list/plan clean, all
  SPEC_REUSE. sync-ontology needed an undocumented
  `cortex ontology --seed` first, then wrote 15 invariants.
- Governor: dim claim-buzz PASSED (oracles 2/2, soak 3/3);
  dim recruitment-myinfo + performance-directory QUARANTINED
  fail-closed on known failures, no oracle credit invented;
  guided claim-buzz parked on a human gate (exit 1, 9s, no verify)
  but verdict requiredRuns=0 and gate options hidden without --json.
- @shadow soak → promotion: dual-tagged claim+buzz oracle tests,
  7 goal runs, 2 ledger resets (buzz composer flake, 2/3→0/3),
  both promoted to @smoke, ledger 3/3, files byte-identical to
  pre-shadow. Works end-to-end — but the ledger counts goal runs,
  not internal repeats, so promotion cost ~35 min for two
  already-green tests.
- Closed-loop heal: BROKEN. Deliberate locator drift (Post→Postt)
  was not healed; logDefect:true short-circuits the locator-apply
  branch, locator still broken after the run, verdict defectsFiled
  [] despite defect files written (defectFile vs defectPath field
  mismatch). V3's classifier misclassified; v4's healer does not act.
- Assertion guard: spec assertion deletion BLOCKED end-to-end via
  CLI (stub bad agent; byte-identical revert, defect_found), but
  page-object weakening NOT caught (harness probe, real
  executor+guard, stub verify/heal — verdict PASSED, weakening
  persisted), and agent-created files survive guard restore
  unreported (specsCreated []).
- Missing coverage: fail-closed confirmed on a nonexistent route
  (quarantined in 7s), but the reuse fallback masks missing oracle
  coverage on real routes — unclaimed oracle still matches existing
  specs and the agent is invoked as heal, not explore.
- PR publisher (local only, temp copy + local bare origin, deleted
  after): scoped staging mostly worked but an unrelated file inside
  tests/ was swept by the safe-prefix rule; verdict JSON not
  publishable; gh pr create failed unauthenticated as expected;
  auto-merge never enabled. No real push/PR/merge.
- Explore tagging conflict: @shadow+@oracle-only new spec file
  FAILS audit CI Tagging (verified on temp copy); same tags in an
  existing tagged file pass (per-file check). The workaround
  (add @regression) defeats shadow isolation.

## Defects
- Buzz Post button enabled with empty composer (P3): PERSISTS,
  4th consecutive study. Spec asserts current behaviour with defect
  reference; learn filed a duplicate defect file for the same issue.
- Recruitment vacancy filter: confirmed WORKING in probes (vacancy
  with candidates returns its records; candidate-less vacancy
  correctly returns none) — not a defect. But its oracle test
  guard-skipped all 3 runs (seeder sampling gap), so the series
  itself gives no evidence either way.
- New app defects filed: none. Zero-app-defect attribution for all
  failing tests stands.

## Learn tooling
- v3: 3 hypotheses, 2 CONFIRM + 1 DEFER.
- v4: 4 hypotheses, 0 open. Add-user validation invariant CONFIRMED
  (third study: 5× Required + 1× "Passwords do not match");
  quick-launch churn CONFIRMED (0 items v2/v3 → 6 in v4, count not
  asserted); buzz defect CONFIRMED (duplicate filed — dedupe wart);
  vacancy-filter DEFERRED (guard-skipped 3/3, probe evidence stands).

## Suite design deltas
- Oracle tags on 15 tests (new); goals bind to specs by tag.
- Credentials runtime-only: parsed from the demo's login hint by a
  wrapper, injected via environment, never written to any file —
  525 files grep-clean. Change from v1/v2 literal-in-spec practice.
- Single auth setup, always re-mints .auth/standard.json, env-only
  credentials. No safety-policy.json in workspace (observe-only
  bridge inactive; @safety-exception + try/finally kept as
  precaution). Retries 0 retained from v3's correction.
- API-sampled seeder values (api/v2) throughout; pattern-not-count
  assertions for churned data; definitive-state assertions where
  the demo flips state (Apply Leave balance).

## Verdict shift
- v3: framework measurably better, pass rate down anyway — the two
  halves decoupled; new caution diagnostic (healer classifier and
  planner score both need their homework checked).
- v4: the control plane works and the repair plane does not. Goals,
  governor, quarantine, shadow promotion and fail-closed behaviour
  all did the right thing against a hostile shared demo; heal is
  broken, the guard protects specs only, and verdicts misreport
  defects filed. Trust Dark Factory to stop; verify anything it
  claims to have fixed or filed. Dark mode today means unattended
  verification with quarantine, not unattended repair.
