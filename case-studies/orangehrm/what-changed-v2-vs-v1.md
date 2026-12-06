# What changed: v2 (v0.53.0, 5 Dec 2026) vs v1 (v0.50.0, 28 Nov 2026)

From-scratch rebuild of the OrangeHRM case study, same demo, same shape
(101 spec tests vs 100 — the +1 is the Buzz composer-discard test folded
in from the 5 Dec v0.52.0 evaluation batch).

Counting rule used throughout: spec tests only, final outcomes (a test that
failed on first attempt and passed on retry counts as passed — it is listed
separately as flaky). The v1 report's "77 of 101 passed all three runs"
included the auth setup step; the spec-only v1 figure is 76 of 100.

## Pass rates (spec tests, final outcomes)
- v1: 87% / 85% / 82%, avg 84.7%. 76/100 passed all 3; 17 changed outcome + 2 failed all 3 (19 changed-or-failed); 0 flaky; 5 skipped all 3.
- v2: 95.0% / 92.1% / 89.1%, avg 92.1%. 85/101 passed all 3; 13 changed outcome + 1 failed all 3 (14 changed-or-failed); 2 flaky (failed first attempt, passed on retry — both Leave, under an inherited retries: 2 in those spec files); 2 skipped all 3.
- The gain came from suite design (runtime guards, live-read persona and filter values, table-settle waits), not a calmer demo — the demo churned harder in v2 (dataset replaced wholesale between probes 15 min apart; a slowness episode took down 3 login tests in run 3).

## Audit — the headline change
- v1: audit:solid 14 findings + 4 warnings, gate failed; verify:fast failed at the audit stage.
- v2: audit:solid 0 findings + 36 warnings, gate PASSED; verify:fast PASSED (6.9 s). First time the framework's own fast gate goes green on this suite.
- Cause: v0.53.0 added the reviewed-suppression affordance (.audit-solid.json with a justification per suppression) and a defect reference for skips, and fixed the read-only-spec and stateless-helper heuristics. The v1 friction point #1 is closed.

## Engine self-test
- v1: 78 pass / 0 fail (framework repo's self-test at 5ecca21).
- v2: 64 pass / 1 fail / 3 skipped (69.2 s; 68 tests in the fresh workspace's self-test). The 1 failure is a framework-side self-test interaction: sync init --demo clones the host workspace but does not copy .audit-solid.json, so the audit of the clone fails on the 2 suppressed DIP findings. The fetch pattern itself is fine (0 Direct Network findings on repro).

## Add User open question — RESOLVED
- v1: empty submit showed 5 "Required" in runs 1–2 but 4 in run 3; cause undetermined.
- v2: exactly 5 "Required" + 1 "Passwords do not match" in every run; Confirm Password never shows "Required". Confirmed through the learn Day-2 loop (hypothesis resolved CONFIRM).

## Defects
- New: Buzz Post button not disabled with empty text (P3, filed in the fresh workspace).
- Confirmed: Recruitment vacancy filter empty while candidates exist (P1, filed in the fresh workspace; v1 had it as an observation, the 5 Dec evaluation scaffolded it, this repeat confirms it with 3-run evidence — it flips: passed run 1, skipped runs 2–3).
- No longer reproducing as stated: the Add User 4-vs-5 count (resolved); the v1 Directory collapse (runtime menu-name design held).

## Skips
- v1: 5 static skips. v2: 1 static (Buzz Post-disabled) + runtime guards. Leave Apply ×2 and PIM pagination un-skipped (conditions genuinely changed); Recruitment filters moved to runtime guards.

## Learn tooling (v0.53.0, PR #113)
- Exercised: safety policy (observe-only, Admin persona protected), hypotheses ledger (4 recorded, all 4 resolved CONFIRM with evidence), Day-2 contradiction loop.
- Not exercised: watch-mode distillation (HAR → tapes), gray-box ingestion, ontology (none created).
- Tension recorded: the observe-only policy forbids the suite's one deliberate persona mutation (My Info middle-name edit + revert); the policy has no bridge into Playwright specs.

## Correction to the v1 record — retries
- The v1 report said no retries were configured. That was inaccurate: v1's Leave/Time specs in fact carried describe-level retries: 2 (files last modified 28 Nov 2026, so present during the v1 runs). They simply never fired in v1 (0 flaky flags), which is presumably why the report said "no retries". The v2 rebuild inherited the same lines, and this time they fired twice. The v2 report discloses this in §5; the describe-level retries should be removed for a strict no-retries series.

## Verdict shift
- v1: holds up as a structuring/discipline tool, not a stability tool on a shared demo; the audit gate cannot go green honestly.
- v2: same verdict on stability — and the audit-gate half is now reversed: the gate goes green honestly, verify:fast passes, and the learn tooling did real work. The framework is measurably better; the demo is measurably worse; the net result is +7.4 points.
