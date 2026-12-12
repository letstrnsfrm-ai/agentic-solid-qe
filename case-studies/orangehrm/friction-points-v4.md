# Friction points for the agentic-solid-qe dev team — OrangeHRM case-study repeat, v0.58.0 (Dark Factory edition)

Published with the v4 case study. Every point below is
evidenced from the from-scratch rebuild on 12 Dec 2026 (101 spec tests
+ 1 auth setup, 3 full runs, audit + verify:fast + test:engine, 6 goals
/ 15 oracles, dim/guided/dark goal runs, shadow soak to promotion, heal
and weakening drills, local-only publisher exercise). Evidence pointers
are to `case-studies/orangehrm-v58-dark-factory/` in this repo unless stated; raw run/drill evidence was kept in the study workspace and is not published.
Drills that used a stub agent or harness are labelled as such. Each
point is marked NEW in v0.58.0 or CARRIED from earlier studies.

## NEW in v0.58.0 — Dark Factory

### 1. Closed-loop heal does not heal; verdicts misreport defects filed
- Status: NEW (heal classifier misclassification was v3 point #6;
  this is the acting path, and it is worse).
- Evidence: buzz postButton locator deliberately drifted Post→Postt;
  dim claim-buzz run QUARANTINED (304s), healed=0, locator still
  broken on disk after the run. Root cause in code: healRunner passes
  logDefect:true and heal-drift logs a defect and returns before the
  locator-apply branch — goal-run healing files paperwork instead of
  healing. Separately, heal returns a defectFile field while
  closed-loop reads defectPath, so verdicts report defectsFiled=[]
  while defect files exist in defects/ (also seen in both quarantined
  dim runs; classification stringified as "[object Object]").
  Pointer: scratch/progress-notes.md (C5, C2/C3),
  scratch/dark-factory/c5-heal-drill-diff.txt, .agents/domain/verdicts/.
- Why it matters: dark mode's repair loop is currently a
  defect-filing loop, and its own verdict denies filing them. The
  agent-seat heal fallback was only reached because the field
  mismatch misclassified the outcome as non-APP_BUG.
- Suggested fix: do not short-circuit locator apply when logDefect is
  set (log AND heal, or make the flag mean log-only explicitly and
  stop passing it from the goal runner); align defectFile/defectPath;
  add an integration test that a drifted locator is repaired and the
  verdict lists the defects its run wrote.

### 2. Explore prompt tagging instruction fails the framework's own audit
- Status: NEW.
- Evidence: agent-seat explore prompt (closed-loop.mjs) instructs new
  specs tagged @shadow + @oracle:<id> with verify --fast green, but
  audit-solid CI Tagging requires a recognised CI tag (@p0/@p1/@p2/
  @smoke/@regression/@api-contract/@a11y/@perf/@security/@nfr);
  @shadow/@oracle do not count. Verified: NEW file @shadow+@oracle
  only FAILS audit exit 1; same tags inside an existing tagged file
  pass (per-file check), which hides the bug until an agent creates a
  file. Pointer: scratch/dark-factory/c4-shadow-only-newfile-audit.log,
  c4-shadow-only-audit.log; progress-notes Phase 1 friction #1, C4.
- Why it matters: agent-authored coverage — the Dark Factory headline
  — cannot pass the verify runner inside its own goal run. Workaround
  (also add @regression) puts unpromoted specs in blocking CI,
  defeating shadow isolation.
- Suggested fix: count @shadow as satisfying CI Tagging for
  shadow-tracked specs (or exempt ledger-tracked files), and align
  the explore prompt with whatever the audit accepts.

### 3. Assertion guard protects specs only — page-object weakening passes, agent-created files are invisible
- Status: NEW.
- Evidence (spec, end-to-end CLI, stub bad agent): agent deleted one
  expect() in buzz spec during heal; guard blocked it — verdict
  defect_found, "expect() count dropped from 9 to 8", guard defect
  filed, spec byte-identical after, locator restored to snapshot.
  Evidence (page object, harness probe — real executor+guard, stub
  verify/heal): bad agent made buzz headingText() return a constant;
  guard did NOT catch it (src/ check only bans introducing expect()),
  verdict PASSED, weakening persisted on disk, restored manually.
  Evidence (explore drill, CLI): agent-created
  tests/buzz/drill-explore.spec.ts survived guard restore on disk,
  unreported (specsCreated=[]); new files are outside the snapshot.
  Pointer: progress-notes C6; scratch/dark-factory/bad-agent-*.mjs,
  DEFECT-claim-buzz-engagement-assertion-guard.md, verdicts/.
- Why it matters: an agent that wants to cheat will not delete an
  expect(); it will hollow out a page object/helper, and today that
  passes with a PASSED verdict.
- Suggested fix: snapshot and diff src/ page objects/helpers for
  semantic weakening (constant returns, removed waits/reads), include
  agent-created files in snapshot/restore and in the verdict, and
  report every file the agent touched.

### 4. Reuse fallback masks missing oracle coverage on real routes
- Status: NEW.
- Evidence: unclaimed oracle + nonexistent route, dim, no agent:
  QUARANTINED in 7s, "No compiled Playwright specs matched this
  goal", soak 0/3, oraclesVerified [] — fail-closed, correct. But
  with a real route, the reuse advisor matches existing specs even
  when the goal's oracle is unclaimed by any spec, so the run
  proceeds against specs that do not verify the oracle; the explore
  drill hit this and the agent was invoked as HEAL, not explore.
  Pointer: progress-notes C8, C6 explore attempt;
  .agents/domain/verdicts/drill-missing-coverage-*.json.
- Why it matters: a goal can appear covered while its oracle has no
  spec at all — the exact gap goals/oracles exist to expose.
- Suggested fix: if any goal oracle is unclaimed, treat as missing
  coverage (explore or quarantine) regardless of route-level reuse
  matches; report unclaimed oracles in plan output.

### 5. PR publisher: safe-prefix staging sweeps unrelated files; verdict not publishable
- Status: NEW, narrowed from the #136 review medium (git add -A
  sweeping the dirty tree) — scoped staging mostly works now.
- Evidence (local only: temp copy + local bare origin, both deleted
  after; no real push, gh unauthenticated as expected, auto-merge
  never enabled): passing dim --publish-pr run created
  df/claim-buzz-engagement-… branch and committed only safe-prefix
  paths, BUT an unrelated notes file inside tests/ was swept in by
  the prefix rule; unrelated root file correctly excluded; verdict
  JSON excluded/not publishable. Pointer: progress-notes C7;
  scratch/dark-factory/c7-*.
- Why it matters: prefix granularity inside tests/ still publishes
  files the goal never touched; reviewers cannot see the verdict in
  the PR payload.
- Suggested fix: stage only created/healed/promoted spec paths plus
  named domain files (allowlist of files, not prefixes); include the
  verdict Markdown/JSON in the PR body or as a committed artifact.

### 6. Soak ledger counts goal runs, not internal repeats — promotion is expensive
- Status: NEW.
- Evidence: dual-tagged claim+buzz @shadow specs needed 7 goal runs
  (~5 min each) to promote: pass, pass, dark quarantine on a buzz
  composer flake (ledger 2/3→0/3, both specs quarantined), another
  quarantine, then 3 clean runs → promoted to @smoke, ledger 3/3,
  totalRuns=7, failures=2. The verify runner already executes each
  spec soakRuns times internally, but the ledger records one tick
  per goal run. Pointer: .agents/domain/soak-ledger.json;
  scratch/dark-factory/c4-shadow-run*-soak-ledger.json, c4-*.log.
- Why it matters: promotion cost scales with goal-run duration and
  flake resets, not evidence gathered; ~35 min to promote two
  already-green tests discourages shadow use.
- Suggested fix: record per-repeat results in the ledger (or state
  explicitly that a "pass" means a full goal run and price soakRuns
  accordingly); consider per-spec rather than per-goal reset.

### 7. Governor reporting: guided requiredRuns 0, gate options hidden, ontology seed undocumented
- Status: NEW.
- Evidence: guided claim-buzz parked correctly (exit 1, 9s, no
  verify, "Gate 'tape-clone' requires human review") but verdict
  soak requiredRuns=0 and CLI markdown printed no gate options —
  options exist only with --json. sync-ontology first attempt exit 1
  "Ontology not found. Run npx cortex ontology --seed first" (init
  does not seed; init banner does not mention it); after seed, 15
  invariants written. Coverage-gap warnings during plan/run were not
  self-explanatory. Pointer: progress-notes C1, C3, C8;
  scratch/dark-factory/c3-guided-claim-buzz.log.
- Why it matters: guided mode asks a human to decide while hiding
  the choices from the default output; first-run Dark Factory setup
  fails on a step nothing told the user to take.
- Suggested fix: print gate options in markdown output; set guided
  requiredRuns to the policy value; seed ontology at init or name
  the seed step in the init banner and error remedy.

### 8. Whole-file verify granularity blocks oracle verdicts
- Status: NEW.
- Evidence: goal verify executes matched spec FILES soakRuns times;
  an unrelated failing test in the same file quarantines the goal
  and blocks oracle credit for the tagged test (recruitment-myinfo
  and performance-directory quarantined with oraclesVerified []
  on file-level failures). Pointer: progress-notes C2/C3;
  scratch/dark-factory/c2-dim-*.log, verdicts/.
- Why it matters: oracle granularity is per-test, verify granularity
  is per-file — goals inherit every failure in the file, including
  known demo-churn failures unrelated to the oracle.
- Suggested fix: run/filter to oracle-tagged tests for oracle
  verdicts (report file-level failures separately as context), or
  document that goals should map to dedicated spec files.

## CARRIED / setup friction

### 9. No goals/policy scaffold; goal run defaults are silent traps
- Status: NEW surface, carried pattern (scaffold gaps were v3 #5).
- Evidence: init scaffolds no goals.json/autonomy-policy.json/
  soak-ledger.json and only recommends `goal init`; starter goal is
  generic (/ route, entry-route-renders, persona "standard");
  autonomy policy has no init command (defaults silently by mode).
  `goal run` without --id/--all and >1 goal silently runs only
  goal[0]; without --mode, policy file or dim default applies — easy
  to run dim when guided was intended; a stale autonomy-policy.json
  merges over requested-mode defaults. Pointer: progress-notes
  Phase 1 recon + friction #2/#3.
- Suggested fix: scaffold goals/policy templates at init (or prompt),
  require --id/--all when >1 goal, echo effective mode/policy in run
  output before executing.

### 10. BASE_URL env-only; Dark Factory docs are 25 lines for 2,710 lines of machinery
- Status: NEW.
- Evidence: goal runner forwards BASE_URL from environment only;
  .env BASE_URL is loaded by playwright.config but not goal-cli, so
  `goal run` without exported BASE_URL passes no deployedUrl and the
  agent-seat prompt omits Target URL. dark-factory.md is 25 lines;
  oracle `expect` field used in the agent prompt is in neither
  validator nor docs; verdict/ledger schemas exist only in code;
  `goal run --help` prints generic help (no --base, CORTEX_AGENT_CMD,
  CORTEX_PUBLISH_PR, CORTEX_REBASE_BASE). Publisher prerequisites
  (git repo + origin + authed gh) are absent in a fresh workspace
  and init does not warn. Pointer: progress-notes Phase 1 friction
  #4/#5/#6.
- Suggested fix: load .env in goal-cli (or warn when BASE_URL unset);
  document schemas, env vars and per-flag help; warn at init when
  publisher prerequisites are missing.

### 11. Carried advisories still firing on compliant code
- Status: CARRIED from v3 (#9 Determinism; Shared Promotion noise).
- Evidence: audit:solid exit 0, 0 findings, 15 warnings (9 Shared
  Promotion + 6 Determinism). Determinism still fires on reasoned
  runtime guard skips — the sanctioned shared-demo pattern. Learn
  also filed a duplicate Buzz defect alongside the standing P3
  (defects/ holds both). Pointer: scratch/run-log/gate-audit-solid.log;
  defects/DEFECT-buzz-post-button-*.md.
- Suggested fix: credit @guard-reason in Determinism; dedupe learn
  defect filing against existing defect files for the same claim.

## Deliberately NOT filed as friction
- Shared-demo churn (persona renamed, Quick Launch 0→6, Buzz feed
  filling/emptying, counts swinging), the service-restart run
  invalidation (discarded and rerun, documented), and the 9
  always-failing settle/slowness tests (suite craft under parallel
  load, zero app defects). Environment properties, not framework
  defects.
- Buzz Post-button P3 persists (4th study) — an app defect, filed as
  such, not framework friction. Vacancy filter confirmed working in
  probes; its oracle test guard-skipped 3/3 due to a seeder sampling
  gap in this suite, recorded as a suite follow-up.
- Real-remote PR creation, auto-merge, and agent-authored (vs
  dual-tagged human) shadow promotion were not exercised — publisher
  was local-only by design, and point #2 blocks the agent-authored
  path today. No friction claimed for them beyond points #2/#5.
