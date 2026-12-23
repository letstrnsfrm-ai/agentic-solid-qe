# Benchmarks and case-study evidence

One page for every published number, with its methodology and its limits.
If a number is not on this page with a source, we do not claim it.

## OrangeHRM repeat studies (shared public demo)

From-scratch ~101-test Playwright suites across 12 modules, three full runs
each, retries off. Pass rates are spec tests only. The demo is shared and
polluted — other users rename personas and reset data mid-run — so churn
measures the environment as much as the framework.

| Study | Framework | Pass rates (3 runs) | Mean | Source |
| --- | --- | --- | ---: | --- |
| v1 (28 Nov 2026) | v0.50.0 | 87% / 85% / 82% | 84.7% | `case-studies/orangehrm/RUN-SUMMARY.md` |
| v2 (5 Dec 2026) | v0.53.0 | 95.0% / 92.1% / 89.1% | 92.1% | `case-studies/orangehrm/orangehrm-hands-on-report-v2.md` |
| v4 Dark Factory (12 Dec 2026) | v0.58.0 | 85.1% / 84.2% / 82.2% | 83.8% | `case-studies/orangehrm/orangehrm-hands-on-report-v4.md` |

Boundaries, stated plainly:

- v3 (v0.55.0, 77.2% mean after a mid-series dataset reset) was a local,
  unpublished study; it is mentioned in the v4 report but has no published
  suite here, so treat it as context, not evidence.
- Zero final failures in v2/v4 were application defects; failures trace to
  shared-demo state and demo slowness. One standing defect (Buzz Post button
  enabled with an empty composer, P3) persisted across studies and is
  asserted as current behaviour with a defect reference.
- v4 verdict: goal/oracle/governor/shadow-promotion machinery fails closed
  end-to-end — "trusted to stop, not yet to repair". The heal contract,
  whole-tree assertion guard, oracle credit, scoped publisher and
  `cortex evolve` have since been fixed/merged in code and tests
  (v0.59.0, PRs #139–#143, #152–#154). In the 19 Dec 2026 OrangeHRM
  re-test, the whole-tree guard, oracle credit, and scoped publisher were
  proven at harness level, `evolve` was partial, and `heal` stayed
  fail-closed with no repair. Until `heal` repair (and `evolve`
  apply/rollback) are live-proven, we do not claim "trusted to repair".

## Mealie A/B benchmark (agent cost)

Identical suites, same model/runtime both arms; Arm A with
agentic-solid-qe, Arm B steel-man vanilla Playwright TypeScript.
**Single run per arm (n=1) — directional, not statistical.**

| Scale | Result | Source |
| --- | --- | --- |
| 10 tests, greenfield | Vanilla won decisively (+305.6% total tokens for agentic-solid-qe) | `case-studies/mealie-ab-benchmark/BENCHMARK-REPORT.md` |
| 111 tests, maintenance + growth | agentic-solid-qe −14.5% total tokens, −22.7% tool-output payload, −3.0% tool calls; non-cached tokens tied (−0.1%); wall-clock +15.4% slower | `case-studies/mealie-ab-benchmark/BENCHMARK-100-REPORT.md` |

Small suites favour vanilla; the framework's overhead pays back at
enterprise scale. The 76–95% figures elsewhere in the README are
micro-benchmarks (e.g. compact browser snapshots vs raw DOM dumps), not
end-to-end comparisons — the Mealie report says so itself.

## Measuring your own effectiveness

Pass rate is vanity; defect yield and false greens are effectiveness.

```bash
# Defect yield / false-green rate / pass rate from recorded runs
node scripts/effectiveness-report.mjs runs.json --title "My study"

# Time from init to first passing meaningful test
node scripts/time-to-first-green.mjs --mark initStart
# ... init, write first test, first green run ...
node scripts/time-to-first-green.mjs --mark firstGreen
node scripts/time-to-first-green.mjs --report
```

Missing data is reported as a data gap, never defaulted to zero.

## Reproducing

Case-study suites live under `case-studies/` with their own reports and
protocols (Mealie: `case-studies/mealie-ab-benchmark/PROTOCOL.md`).
OrangeHRM studies run against the public demo, so exact pass rates will
differ run to run — that variance is part of the finding, not a flaw in
the reproduction.
