# Dark Factory Operator Manual (v0.59)

Full reference for `npx cortex goal`. The compact agent-facing summary lives in `.agents/skills/agentic-solid-qe/references/dark-factory.md`.

## Files
| File | Purpose | Schema |
| --- | --- | --- |
| `.agents/domain/goals.json` | Business goals + oracles (`oracle.expected` optional; legacy `expect` accepted in prompts) | `goals.schema.json` |
| `.agents/domain/autonomy-policy.json` | `mode`, `soakRuns`, `shadowMinDistinctRuns`, `mergePolicy`, `budgetCaps`, `assertionGuard` | `autonomy-policy.schema.json` |
| `.agents/domain/soak-ledger.json` | Per-spec shadow soak ticks | `soak-ledger.schema.json` |
| `.agents/domain/verdicts/<goal>-<run>.json` | Run verdict (also posted to Cloud) | `goal-verdict.schema.json` |

## Quick start
1. `npx cortex goal init` — scaffolds goals, a `guided` policy, an ontology seed and reports `--publish-pr` prerequisites (git, `origin`, `gh auth`).
2. `npx cortex goal plan --compact` — shows claimed/unclaimed oracles per goal.
3. `npx cortex goal run --id <goal> --mode dim --agent-cmd "<agent>"`.

## Run selection and policy
- More than one goal requires `--id` or `--all`; the error lists goal ids.
- No `--mode` and no policy file ⇒ `guided`. With a policy file and no `--mode`, the file is used as-is.
- `--mode` overrides mode, gate policy, `soakRuns` and `mergePolicy`; the file's `budgetCaps` and `assertionGuard` are kept.
- `BASE_URL` is read from the environment, then `.env`; a warning is printed if unset.

## Oracles
Each declared oracle must have a test titled/tagged `@oracle:<id>`. Unclaimed oracles ⇒ `needsCoverage` with `unclaimedOracles`. Playwright is run with `--grep "@oracle:(a|b)|@shadow"`. An oracle is verified only when every matching test executed and passed on every repeat; a skipped oracle quarantines the goal (`Oracle '<id>' was skipped at runtime`).

## Healing and the Tree Guard
`heal-drift` is called with `apply`, `verifyAffected`, and `fallbackError` (telemetry and `error-context.md` are always read first). Auto-filed defects: `app-regression`, `a11y-regression`, `perf-regression`, `security-regression`, `visual-regression`, guard violations, or agent-written defects. Unhealed locator/timing/data/oracle drift only quarantines.

During heal the guard snapshots `tests/` and `src/`, then rejects: edits to `src/data|contracts|fixtures`, new `tests/**/*.spec.ts`, removed live read-calls or new constant/catch-fallback returns in `src/pages|components`, assertion deletion/weakening/tier downgrade/guarded wrapping, and new `audit-solid-ignore`. On violation every file is restored byte-identically and newly created files are deleted.

## @shadow lifecycle
New specs carry `@shadow` plus `@oracle:<id>`. `audit-solid` accepts `@shadow` as an execution tag. Blocking CI jobs use `--grep-invert "@shadow"`. Each `--repeat` run counts as one soak tick per spec (3/3 satisfies `soakRuns=3`); a flaky spec resets only itself. Set `shadowMinDistinctRuns` > 1 to require multiple goal runs. `npx cortex promote --apply` retags ready specs.

## PR publishing
`--publish-pr` writes the verdict JSON first, stages only files this run touched (intersected with dirty paths and validated as safe Dark Factory paths), pushes `df/<goal>-<run>`, opens the PR, then rewrites the verdict with `prUrl`.
