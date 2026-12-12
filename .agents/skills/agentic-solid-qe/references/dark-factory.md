# Dark Factory: Declarative Goals, Autonomy Governor & Closed-Loop Execution

> **Read ONLY when using `npx cortex goal`, `npx cortex promote`, `.agents/domain/goals.json`, `.agents/domain/autonomy-policy.json`, or `goal_execution` work orders.**

## 1. Core Contracts
- **Goals (`.agents/domain/goals.json`):** Business objectives (`id`, `objective`, `routes`, `riskTier: p0|p1|p2`, `cadence`, `oracles`). P0/P1 goals require verifiable oracles (`@oracle:<id>` in compiled specs).
- **Autonomy Policy (`.agents/domain/autonomy-policy.json`):** Governs `mode` (`guided | dim | dark`), `soakRuns` (default `3`), `mergePolicy` (`pr_review | shadow_promote | auto_merge`), `budgetCaps`, and `assertionGuard.blockWeakening: true`.
- **Verdicts (`.agents/domain/verdicts/<goal>-<run>.json`):** Secret-checked JSON + Markdown digest (`passed | defect_found | quarantined | blocked_auth | budget_exceeded`), recording `oraclesVerified`, `specsCreated`, `specsHealed`, `specsPromoted`, `defectsFiled`, `autoMergeEligible`, and `prUrl`.

## 2. CLI Commands
```bash
npx cortex goal init [--dry-run]                       # Scaffold goals.json from ontology
npx cortex goal validate                               # Enforce P0/P1 oracle contract & secret guard
npx cortex goal plan [--id <goalId>] --compact         # Map goals to SPEC_REUSE / RESUME / FRESH
npx cortex goal sync-ontology                          # Compile goal oracles into ontology invariants
npx cortex goal run [--id <id>|--all] [--mode dim|dark] [--agent-cmd "<cmd>"] [--publish-pr]
npx cortex promote [--status | --record <spec> --passed | --apply]
```

## 3. Closed-Loop Execution & Fail-Closed Guardrails
1. **Verify Existing Coverage:** Matches specs by explicit list, `@oracle:<id>`, or Spec-First Reuse, and executes `verify-fast` (`tsc` + `audit:solid` + `soakRuns`× Playwright).
2. **Missing Coverage (`needsCoverage`):** If `--agent-cmd` / agent-seat is configured (and `mode !== guided`), delegates exploration/compilation (`@shadow` + `@oracle:<id>`) and re-verifies soak. Without an agent seat, fails closed (`quarantined`).
3. **Self-Healing on Failure:** Runs deterministic `heal-drift` first; if drift remains unhealed and is **not** an `APP_BUG`, allows 1 bounded agent-seat heal pass. **Both** paths enforce `evaluateAssertionPreservation` (any assertion deletion/weakening reverts the file and emits `defect_found`).
4. **Shadow Promotion:** Specs tagged `@shadow` accumulate clean runs in `.agents/domain/soak-ledger.json` and auto-promote to `@smoke` (P0) or `@regression` (P1/P2) once `soakRuns` is satisfied under `shadow_promote`/`auto_merge`.
5. **Opt-In Git/PR Delivery:** Workspace-only by default. Pass `--publish-pr` (or `CORTEX_PUBLISH_PR=1`) to commit to `df/<goal>-<run>`, push, open a PR via `gh pr create` with the Verdict Markdown, and enable auto-merge **only** when `autoMergeEligible && mergePolicy === 'auto_merge'`.
