# Dark Factory: Declarative Goals, Autonomy Governor & Closed-Loop Execution

> **Read ONLY when using `npx cortex goal`, `npx cortex promote`, `.agents/domain/goals.json`, `.agents/domain/autonomy-policy.json`, or `goal_execution` work orders.**

## 1. Core Contracts
- **Goals (`.agents/domain/goals.json`):** Business objectives (`id`, `objective`, `routes`, `riskTier: p0|p1|p2`, `cadence`, `oracles`). P0/P1 goals require verifiable oracles (`@oracle:<id>` in compiled specs).
- **Autonomy Policy (`.agents/domain/autonomy-policy.json`):** Governs `mode` (`guided | dim | dark`), `soakRuns` (default `3`), `mergePolicy` (`pr_review | shadow_promote | auto_merge`), `budgetCaps`, and `assertionGuard.blockWeakening: true`.
- **Verdicts (`.agents/domain/verdicts/<goal>-<run>.json`):** Secret-checked JSON + Markdown digest (`passed | defect_found | quarantined | blocked_auth | budget_exceeded`), recording `oraclesVerified`, `specsCreated`, `specsHealed`, `specsPromoted`, `defectsFiled`, `autoMergeEligible`, and `prUrl`.

## 2. CLI Commands
```bash
npx cortex goal init [--mode guided]   # goals.json + autonomy-policy.json + ontology seed + publisher prereq check
npx cortex goal validate | plan [--id <goalId>] --compact | sync-ontology
npx cortex goal run (--id <id>|--all) [--mode dim|dark] [--agent-cmd "<cmd>"] [--publish-pr]
npx cortex goal <cmd> --help ; npx cortex promote [--status | --apply]
```
`run` needs `--id`/`--all` when >1 goal. No `--mode` + no policy file ⇒ `guided`. `--mode` overrides the policy file's mode/soak/merge fields. `BASE_URL` comes from env or `.env`. Output starts with a `RUN | mode | mergePolicy | soakRuns | target` header. Full manual: `docs/dark-factory.md`.

## 3. Closed-Loop Guardrails
1. **Oracles:** every declared oracle needs an `@oracle:<id>` test; any unclaimed oracle ⇒ `needsCoverage` (route-reuse specs are context only). Runs use `--grep @oracle:(ids)|@shadow`; an oracle is credited only if its test executed and passed on every repeat. Skipped ⇒ quarantine.
2. **Coverage:** with an agent seat (not `guided`) explores/compiles `@shadow` + `@oracle:<id>` specs; else fails closed.
3. **Heal:** deterministic `heal-drift` (telemetry + ARIA `error-context.md`, `verifyAffected`) then one bounded agent pass. Defects auto-file only for app/a11y/perf/security/visual regressions or guard violations.
4. **Tree Guard:** heal freezes `src/data|contracts|fixtures`, forbids new specs, bans page-object hollowing, constant/catch-fallback returns, new `audit-solid-ignore`. Violations restore byte-identically, unlink new files, and file a defect.
5. **Shadow Soak:** per-spec, per-repeat ticks in `soak-ledger.json` (`policy.shadowMinDistinctRuns`, default 1); a flake resets only that spec. `@shadow` is excluded from blocking CI (`--grep-invert @shadow`).
6. **PR Delivery (`--publish-pr`):** verdict JSON is written first; only files this run touched are staged; `auto_merge` only when `autoMergeEligible`.
