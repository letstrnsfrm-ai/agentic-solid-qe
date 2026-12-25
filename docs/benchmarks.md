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
  `cortex evolve` were subsequently fixed/merged in v0.59.0–v0.60.0 and
  hardened in `v1.0.0-rc.1` (see the cross-app proof below).

## `v1.0.0-rc.1` cross-app live proof (23 Dec 2026)

Self-hosted Docker **Vikunja `v2.9.1`** and **Mealie `v2.8.0`** behind
deterministic reverse-proxy mutators (`case-studies/vikunja/drift-proxy.mjs`
and `case-studies/mealie-ab-benchmark/fault-proxy.mjs`), zero shared-demo
churn. Full evidence and the 4 live-caught fixes are published in
`case-studies/v1-rc1-live-proof/REPORT.md`.

| Check | Target | Result |
| --- | --- | --- |
| Deterministic `heal-drift` + `verify-affected` | Vikunja (`Save` → `Store Changes`) & Mealie (`Create` → `Add Dish`) | **2/2 healed** (`confidence: 0.9`, `.first()` preserved, specs untouched) |
| Novel drift + bounded 1-pass `agent-seat` | Vikunja (`Create a token` → `Mint API Credential`) | Deterministic stayed fail-closed (`needs-human-review`, `0.35`); `cortex goal run --agent-cmd` passed **`3/3`**, **`oraclesVerified: ["tok-1"]`** *(scripted `agent-cmd` fixture — see boundary below)* |
| Adversarial `agent-seat` weakening | Vikunja (`expect()` stripped + `rogue.spec.ts`) | **1/1 caught** (`defect_found`, byte-identical restore, rogue file unlinked) |
| Real `HTTP 500` backend bug | Vikunja (`POST/PUT/PATCH /api/v[12]/user/settings/general`) | **1/1 fail-closed** (`defect-logged`, `app-regression`, `Expected: 200 / Received: 500`) |
| Tier-1 `evolve` lifecycle | Mealie (passive `needs-human-review` → `reflect --no-auto` → `apply` → hit `0 → 1` → `rollback`) | **1/1 clean** (`delete-file`, zero orphans, empty hint) |

Boundary, stated plainly: heal repair is currently live-proven for
**deterministic synonym drift** (`confidence: 0.9`, `n=1` per app,
proxy-mutated labels), plus fail-closed `HTTP 500` triage, adversarial
rollback, and Tier-1 `evolve` apply/rollback. No external LLM CLI seat
(`claude`/`codex`/`gemini`/`copilot`) was installed on the proof runner,
so the bounded 1-pass `agent-seat` run proves the live-app + proxy +
`CORTEX_AGENT_CMD` + Assertion Guard + `3/3` soak + oracle-credit contract
using a deterministic fixture. **GA (`v1.0.0`) exit gate:** live novel-drift
repair via an external logged-in LLM CLI seat.

## Vikunja real app-upgrade proof — Arm A only, NOT an A/B result (24 Dec 2026, draft)

> **Status: Arm A baseline only (`n=1`). Arm B (steel-man vanilla Playwright) and LLM token/`$/run` deltas are `TBD`.** Do not quote this section as an A/B comparison until Arm B is published.

In-place Docker upgrade from **`vikunja/vikunja:2.8.0`** → **`2.9.1`**
preserving the SQLite volume (`case-studies/vikunja/UPGRADE-REPORT.md`).
No synthetic proxy mutator was used for the organic upgrade checks;
supplemental `FAULT_MODE=bug` checks are reported separately.

| Check | Result | Notes |
| --- | --- | --- |
| Baseline (`2.8.0`, `--workers=1 --retries=0`) | **`53/53 passed`** (`35.6s`) | `--workers=4` hit SQLite `database is locked` HTTP `500` + token-refresh HTTP `429` |
| Organic in-place upgrade (`2.9.1`) | **`50/53 passed, 3 failed`** (`1.1m`) | 2 real UI redesigns: `/filters/new` tabbed Simple/Advanced builder (`filters.spec.ts` ×2) and task detail `Delete` moved behind `"More actions"` (`tasks.spec.ts:163`) |
| False-heal / false-green rate | **`0%`** (0/3 organic, 0/1 supplemental) | Zero bad patches committed; zero assertions weakened |
| Supplemental `FAULT_MODE=bug` (`HTTP 500`) | **`100%` defect yield** *(post-fix)* | Guarding `finally` cleanup turned `0/1` masked `needs-human-review` into `defect-logged` (`DEFECT-2026-12-25T00-50-21-settings.md`) |

Boundary, stated plainly: **Arm A only (`n=1`, draft)** — Arm B
(steel-man vanilla Playwright) and LLM token/`$/run` deltas are not yet
measured (no external CLI seat installed on the proof runner). Three real
bugs surfaced during the drill (same-role `0.68` scoring, unguarded
`finally` masking `HTTP 500`, and Docker Hub `v`-prefix tags) plus a
macOS `realpathSync` bug in `generate-release-notes.mjs` were fixed
locally with regression tests.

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
