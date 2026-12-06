# Friction points for the agentic-solid-qe dev team — OrangeHRM case-study repeat, v0.53.0

For Abhinav to share with the dev team himself. Every point below is
evidenced from the from-scratch rebuild on 5 Dec 2026 (101 tests, 3 full
runs, audit + verify:fast + test:engine all run). Each point notes whether
it was already in the v1 draft feedback issue
(draft-framework-feedback-issue.md) or is new in v0.53.0.

## FIXED in v0.53.0

### 1. Audit suppression / override affordance now exists — v1 friction point #1, CLOSED
- Was in v1 draft issue: yes, as the #1 point (audit false positives with no override).
- Evidence: the v2 suite's first audit run had 3 findings (2 DIP Data Builder Rule on read-only specs, 1 Defect Traceability on a skip). All three were resolved with framework-sanctioned mechanisms — reviewed suppressions in `.audit-solid.json` (each with a justification) and an `@skip-reason:` defect reference — and the second run passed with 0 findings + 36 warnings. `verify:fast` passed in 6.9 s, the first time in this case study's history.
- Note for the team: the affordance works, but it creates a new discipline question — an unjustified suppression is worse than a failing gate. Consider documenting the review standard for suppressions (who reviews, what a good justification looks like).

### 2. Read-only-spec and stateless-helper audit heuristics fixed — was in v1 draft issue
- Was in v1 draft issue: yes (the 9 read-only-spec DIP findings and the 2 stateless-helper LSP findings).
- Evidence: the audit now exempts stateless helpers via `StatelessHelperContract` and reads specs via a `specCreatesOrMutatesData` heuristic. The v2 suite has zero read-only-spec DIP findings and zero stateless-helper LSP findings. The only 2 DIP findings were genuine heuristic edge cases (specs that call `.fill()` without creating domain data — Buzz's discard-probe string, Performance's no-match search name), and those were resolved with reviewed suppressions.

## NEW in v0.53.0

### 3. `sync init` does not copy `.audit-solid.json` — breaks the PR #71 self-test in suppression-using workspaces
- Was in v1 draft issue: no (new — the suppression file did not exist in v0.50.0).
- Evidence: `npm run test:engine` in the fresh workspace: 64 pass, 1 fail, 3 skipped. The failure is the "PR #71 review: audit-solid fetch() pattern" self-test. Reproduced manually in /tmp/fetch-gate2: `sync init --demo` clones the host workspace into a temp dir, then the test runs audit-solid there expecting exit 0. The audit of the clone fails on the 2 DIP findings because `sync init` does not copy `.audit-solid.json` into the clone, so the 2 reviewed suppressions are lost. The fetch pattern itself is fine — 0 Direct Network findings on the repro; it correctly ignores `orderApi.fetch(id)`.
- Suggested fix: carry `.audit-solid.json` (and any other dotfile audit config) through `sync init`, or have the self-test use a pristine fixture instead of cloning a workspace whose specs legitimately need suppressions. A framework whose own self-test fails in exactly the situation its suppression feature creates will confuse adopters.

### 4. Learn safety policy has no bridge into Playwright specs
- Was in v1 draft issue: no (learn tooling is new in v0.53.0).
- Evidence: `cortex learn safety init --mode observe-only` created a policy protecting the Admin persona and its My Info personal details. `safety check` for editing the Admin persona's middle name returns `allowed=false`, rule=`protected-record`. The suite's one deliberate persona mutation (My Info middle-name edit + in-test revert) is exactly what observe-only would forbid — and the suite does it anyway, enforced only by an in-test revert and a code comment. The policy and the suite disagree, and nothing reconciles them.
- Suggested fix: a documented pattern for the sanctioned exception (e.g. a `--confirm-action`-style marker the spec can carry, or a policy exemption the audit can verify), so the tension is resolved by the tooling rather than by a comment.

### 5. Learn CLI ergonomics — closed `--source` enum, truncated hypothesis ids
- Was in v1 draft issue: no (learn CLI is new in v0.53.0).
- Evidence: `--source` rejects free text (closed enum: show-me/probe/openapi/docs/source-scan/triage/heal/human); free-text provenance must go in `--evidence`, which is not discoverable from the flag name. Hypothesis ids are auto-truncated to 80 chars, so `hypotheses resolve` needs the exact truncated id from `hypotheses list` — a copy-paste step that fails silently with a wrong id.
- Suggested fix: accept free-text `--source` with a warning, or surface the enum in `--help` more prominently; print the full id alongside the truncated one in `hypotheses list`.

## CARRIED from v1 (still present in v0.53.0)

### 6. Locator Strength advisory noise — was in v1 draft issue (as part of the audit findings)
- Evidence: 31 Locator Strength warnings in the v2 audit, all on OrangeHRM CSS-class locators (`.oxd-*`) for which the app exposes no roles or test-ids. The warnings are honest and do not fail the gate, but a gate that always warns trains teams to skim — and skimming warnings is how a real finding gets missed. The app, not the framework, is at fault; the framework-side question is whether the advisory should distinguish "no better anchor exists" from "a better anchor was available but not used".

### 7. Scaffold gaps on a from-scratch `cortex init` — was in v1 draft issue (partially; scaffold friction)
- Evidence: the v0.53.0 scaffold shipped `tests/auth.setup.ts` as a stub that never logged in (rewritten during the build); `src/data/user.builder.ts` had only `standardUser()` (extended with `adminUser()` + `newUserPassword()`); there was no `src/shared/unique.ts` (added). A from-scratch user hits all three in the first hour. Small individually, but they are the first impression of the framework.

### 8. No healing exercised — was in v1 draft issue (as a limitation, not a defect)
- Evidence: two case studies, zero locator drift, so the heal workflow (`cortex heal`, drift-healer) is still unproven by this work. Every failure in both studies was data drift, not selector drift. This is not a framework bug — it is a coverage gap in the evidence base. A dedicated locator-drift exercise (e.g. a fixture app with deliberately renamed selectors) would close it.

## Deliberately NOT filed as friction
- The shared-demo flakiness (12.9% run-to-run churn, dataset replaced wholesale between probes, run-3 slowness episode) is an environment property, not a framework defect. No framework can isolate a demo it does not control.
- Watch-mode distillation (HAR → tapes) and gray-box ingestion were not exercised on this build, so no friction points are claimed for them either way.
