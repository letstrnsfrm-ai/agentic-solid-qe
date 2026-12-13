# Dark Factory Operator Manual (v0.59)

Complete operator reference for `npx cortex goal`, `npx cortex promote`, and closed-loop Dark Factory execution. The compact agent-facing quick-card lives in [`.agents/skills/agentic-solid-qe/references/dark-factory.md`](../.agents/skills/agentic-solid-qe/references/dark-factory.md).

## 1. JSON Contracts & Schemas

| File | Purpose | Schema |
| :--- | :--- | :--- |
| `.agents/domain/goals.json` | Business objectives, routes, risk tiers (`p0\|p1\|p2`), verifiable oracles (`oracle.expected` optional; legacy `expect` accepted in prompts) | `.agents/domain/goals.schema.json` |
| `.agents/domain/autonomy-policy.json` | `mode`, `gatePolicy`, `soakRuns`, `shadowMinDistinctRuns`, `mergePolicy`, `budgetCaps`, `assertionGuard` | `.agents/domain/autonomy-policy.schema.json` |
| `.agents/domain/soak-ledger.json` | Per-spec shadow burn-in ticks, `distinctGoalRuns`, and promotion state | `.agents/domain/soak-ledger.schema.json` |
| `.agents/domain/verdicts/<goal>-<run>.json` | Secret-checked Goal Run Verdict (written before PR commit, also posted to Cortex Cloud) | `.agents/domain/goal-verdict.schema.json` |

All four schemas are synced automatically on `npx cortex init` / `npx cortex upgrade`.

## 2. Autonomy Mode Matrix

| Mode | Routine Gates | `soakRuns` Default | `mergePolicy` Default | Closed-Loop Explore / Heal |
| :--- | :--- | :---: | :--- | :--- |
| `guided` *(fail-safe default)* | Escalates to human (`GATE_OPTIONS`) | `1` | `pr_review` | Disabled (parks cleanly) |
| `dim` | Auto-approves routine gates (`minHealConfidence: 0.75`) | `3` | `shadow_promote` | Enabled (bounded 1-pass agent fallback) |
| `dark` | Auto-approves routine gates (`minHealConfidence: 0.85`) | `3` | `shadow_promote` *(opt-in `auto_merge`)* | Enabled + auto-merge eligible if 5 invariants pass |

## 3. CLI Subcommands & Flags

Run `npx cortex goal <subcmd> --help` for per-subcommand usage.

- `npx cortex goal init [--file <path>] [--mode guided|dim|dark] [--dry-run] [--force] [--json]`
  Scaffolds `.agents/domain/goals.json`, `.agents/domain/autonomy-policy.json` (default `guided`), seeds `.agents/domain/ontology.json`, and checks `--publish-pr` prerequisites (`git`, `origin`, `gh auth status`).
- `npx cortex goal validate [--file <path>] [--json]`
  Enforces the P0/P1 verifiable oracle contract, optional `oracle.expected` (<= 240 chars), and secret guard.
- `npx cortex goal list [--file <path>] [--json]`
  Lists configured business objectives.
- `npx cortex goal plan [--id <goalId>] [--compact] [--json]`
  Maps goals to Spec-First Reuse tiers and displays `claimed` vs `unclaimed` oracles (`@oracle:<id>` tests).
- `npx cortex goal sync-ontology [--dry-run] [--json]`
  Compiles goal oracles into ontology invariants (lazily seeds a starter ontology when absent).
- `npx cortex goal run (--id <goalId> | --all) [--mode guided|dim|dark] [--agent-cmd "<cmd>"] [--publish-pr] [--base <branch>] [--dry-run] [--json]`
  Executes closed-loop verify, explore, heal, soak accounting, shadow promotion, and optional PR publishing.
- `npx cortex promote [--status | --record <spec> --passed | --apply]`
  Inspects `soak-ledger.json` and promotes `ready_to_promote` `@shadow` specs to `@smoke` (P0) or `@regression` (P1/P2).

### Selection & Precedence Rules
- More than one goal in `goals.json` **requires** `--id <goalId>` or `--all`; otherwise `goal run` fails fast and lists available goal IDs.
- Omitting `--mode` with no `autonomy-policy.json` defaults to **`guided`**. When `autonomy-policy.json` exists and `--mode` is omitted, the file is honored as-is.
- Passing `--mode <m>` overrides mode-defining fields (`mode`, `gatePolicy`, `soakRuns`, `mergePolicy`) over `autonomy-policy.json`, while preserving workspace `budgetCaps` and `assertionGuard`.
- Every `goal run` prints an effective header (`RUN | mode:... | mergePolicy:... | soakRuns:... | target:...`).

## 4. Environment Variables

| Variable | Purpose |
| :--- | :--- |
| `BASE_URL` | Target application URL. Read from `process.env.BASE_URL`, falling back to `.env` `BASE_URL` (never logged into verdicts). Emits a warning if unset. |
| `CORTEX_AGENT_CMD` | Default command for `--agent-cmd` (bounded agent-seat exploration & heal fallback). |
| `CORTEX_PUBLISH_PR` | Set to `1` or `true` to enable `--publish-pr` by default. |
| `CORTEX_REBASE_BASE` | Default base branch for `--base` when opening PRs via `gh pr create`. |

## 5. Oracles, Healing & Tree Guard

- **Strict Oracle Claims:** Every declared oracle requires an `@oracle:<id>` test. Any unclaimed oracle returns `needsCoverage: true` (`unclaimedOracles: [...]`); route-reuse specs are passed as reference context only.
- **Scoped Execution & Passed-Only Credit:** Playwright runs with `--grep "@oracle:(id1|id2)|@shadow"`. An oracle is credited in `oraclesVerified` only if its test executed and passed on every soak repeat (`0` failed, `0` flaky, `0` skipped). A skipped oracle quarantines the goal (`Oracle '<id>' was skipped at runtime`).
- **Deterministic Heal & Defect Policy:** `heal-drift` runs with `apply: true`, `verifyAffected: true`, `logDefect: false`, and `fallbackError` so `test-results/**/error-context.md` ARIA snapshots are always read first. `defects/DEFECT-*.md` is auto-filed only for regression categories (`app-regression`, `a11y-regression`, `perf-regression`, `security-regression`, `visual-regression`), Tree Guard violations, or agent-written defects. Unhealed locator/timing/data/oracle drift quarantines cleanly.
- **Whole-Tree Assertion Guard:** Before `heal`, `tests/` and `src/` are snapshotted byte-for-byte in memory (note: for very large repositories, keep `tests/` and `src/` lean of binary fixtures). During `heal`, the guard blocks edits/creations under `src/data/`, `src/contracts/`, `src/fixtures/`, new `tests/**/*.spec.ts`, removed live read-calls or new constant/catch-fallback returns anywhere in non-frozen `src/**/*.ts`, assertion deletion/weakening/tier-downgrade/wrapping in any `tests/**/*.ts`, and new `audit-solid-ignore` comments. On violation, modified files restore byte-identically, new files are unlinked, and `defects/DEFECT-<goal>-assertion-guard.md` is written.

## 6. `@shadow` Soak Lifecycle & Scoped PR Delivery

- New Dark Factory specs carry `@shadow` + `@oracle:<id>`. `audit:solid` accepts `@shadow` as an execution tag, while blocking CI jobs exclude `@shadow` via `--grep-invert "@shadow"` (with an optional non-blocking `shadow-soak` job).
- Each internal `--repeat` pass counts as one per-spec tick in `soak-ledger.json` (a clean 3/3 satisfies `soakRuns: 3`), and a flake resets only that spec. `shadowMinDistinctRuns` defaults to `1` in `dim` and `2` in `dark` / `auto_merge` so a single lucky run cannot auto-promote.
- **PR Publishing Prerequisites (`--publish-pr`):** local `git` repository, configured `origin` remote, and authenticated `gh` CLI (`gh auth status`). The verdict JSON is written before staging; only `touchedFiles ∩ dirtyPaths` (validated by `isSafeDarkFactoryPath`) are committed to `df/<goal>-<run>`; after `gh pr create`, the verdict JSON is rewritten with `prUrl`. Auto-merge (`gh pr merge --auto --squash`) runs only when `autoMergeEligible && mergePolicy === 'auto_merge'`.

## 7. Troubleshooting

- **`goal run` parks at a gate with `guided` mode:** Pass `--mode dim` (or update `.agents/domain/autonomy-policy.json`) to auto-approve routine gates.
- **`unclaimedOracles` listed in verdict:** Add `@oracle:<id>` to the matching test title (or pass `--agent-cmd` in `dim`/`dark` mode so the agent compiles coverage).
- **PR publisher skips with "not part of this goal run":** Unrelated dirty files in `tests/` or `src/` are intentionally excluded; only files created/modified by the goal run plus its verdict JSON and `soak-ledger.json` are staged.
