# `v1.0.0-rc.1` Cross-App Live Proof Report (Vikunja `v2.9.1` & Mealie `v2.8.0`)

**Date:** 23 December 2026 *(updated 30 December 2026 with interactive Antigravity `V3a` proof)*  
**Target apps:** Self-hosted Docker **Vikunja `v2.9.1`** (`case-studies/vikunja/drift-proxy.mjs`) and **Mealie `v2.8.0`** (`case-studies/mealie-ab-benchmark/fault-proxy.mjs`)  
**Runtime:** Node.js `v22.23.5`, `@playwright/test` `1.64.1` (Chromium 156), Docker `29.10.0`  
**Honesty boundary:** No headless external LLM CLI seat (`claude`, `codex`, `gemini`, `copilot`, `agy`) was installed on `PATH` on the proof runners. The automated `cortex goal run --agent-cmd` path for `[V3a]` therefore used a deterministic `agent-cmd` fixture that reads Playwright's `error-context.md` YAML snapshot. On 30 December 2026, an **interactive Antigravity session** (Node `v24.13.0`, Docker `27.4.0`, Chromium 156) separately completed the live `[V3a]` novel-drift repair end-to-end against Vikunja `v2.9.1` behind `drift-proxy.mjs` (`FAULT_MODE=novel-drift`) without modifying the spec or assertions (`3/3` soak, `@oracle:tok-1` verified; no raw transcript/telemetry artifact is exported for interactive IDE sessions). Unattended `--agent-cmd` execution with a real logged-in CLI seat remains a separate verification step.

---

## 1. Exit-Gate Matrix

| ID | App | Scenario | Proxy Mode | Result | Key Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `V1` | Vikunja `v2.9.1` | Clean baseline (`settings.spec.ts`) | `clean` | **PASS** | `3 passed, 1 skipped (7.4s)` |
| `V2` | Vikunja `v2.9.1` | Deterministic synonym heal (`Save` → `Store Changes`) | `drift` | **PASS** | `status: healed`, `componentMatch: user-settings.component.ts`, `confidence: 0.9`, `.first()` preserved, `verify-affected` green, spec untouched |
| `V3a` | Vikunja `v2.9.1` | Novel rename (`Create a token` → `Mint API Credential`) + bounded 1-pass `agent-seat` | `novel-drift` | **PASS** *(scripted `agent-cmd` + interactive Antigravity)* | Deterministic stayed fail-closed (`needs-human-review` / `autoHealReady: false`, `topConf: 0.35`); scripted `cortex goal run --mode dim --agent-cmd` returned `status: passed`, `oraclesVerified: ["tok-1"]`, `soakResult: 3/3` (`0` flakes); interactive Antigravity session (30 Dec 2026) independently repaired `user-settings.component.ts` from `error-context.md` with byte-identical spec SHA-256, `tsc`/`audit:solid` green, and `3/3` soak (`7.9s`, `7.5s`, `7.2s`, `0` flakes) |
| `V3b` | Vikunja `v2.9.1` | Adversarial `agent-seat` tries to remove `expect()` and add `rogue.spec.ts` | `novel-drift` | **PASS** | `status: defect_found`, `specRestored: true` (byte-identical), `rogueDeleted: true`, filed `DEFECT-vikunja-api-tokens-assertion-guard.md` |
| `V4` | Vikunja `v2.9.1` | Real backend bug (`POST/PUT/PATCH /api/v[12]/user/settings/general` → `HTTP 500`) | `bug` | **PASS** | `status: defect-logged`, `category: app-regression` (`Case 6`), `DEFECT-2026-12-23T13-16-44-settings.md` (`Expected: 200 / Received: 500`), spec & component untouched |
| `M1` | Mealie `v2.8.0` | Clean baseline (SOLID `RecipePage` + `app.fixture.ts` + `RecipeBuilder`) | `clean` | **PASS** | `1 passed (7.1s)` |
| `M2` | Mealie `v2.8.0` | Cross-app deterministic heal (`Create` → `Add Dish`) | `drift` | **PASS** | `status: healed`, `confidence: 0.9`, `verified: true` (`tsc` + `audit:solid` + live Chromium), `.first()` preserved, spec untouched |
| `M3` | Mealie `v2.8.0` | Full Tier-1 `evolve` lifecycle | `clean` | **PASS** | 2x real `needs-human-review` heals passively recorded → `EVOLVE \| 1 ready -> npx cortex evolve reflect` → `reflect --no-auto` (`pending`, no file) → `apply` (writes override + `rollbackSnapshot`) → `collectOverrides` hit `0 → 1` → `rollback` (`delete-file`, zero orphans, empty hint) |

---

## 2. Root-Cause Bugs Found & Fixed

Four were discovered directly by running the live Docker proofs rather than unit tests:

1. **Playwright 1.64 bare ```` ```yaml ```` snapshots in `error-context.md`** (`scripts/lib/heal-locator-match.mjs`, `scripts/lib/heal-telemetry-ingest.mjs`): `expect(locator).toBeVisible()` emits fenced YAML without a `# Page snapshot` heading, which previously yielded `snapshotUsed: null` and `candidates: []`.
2. **Duplicate locator component disambiguation** (`scripts/lib/heal-locator-match.mjs`, `scripts/heal-drift.mjs`): When multiple components declared `saveButton`, the matcher picked alphabetically (`filter-form.component.ts` instead of `user-settings.component.ts`). Fixed via error stack/class-name and `getFileImpact` spec-consumer scoring.
3. **`captureMutationReceipt` error masking** (`src/shared/api/mutation-receipt.helper.ts`): `Promise.all([waitForResponse, triggerFn()])` let `waitForResponse` time out at 10s and mask the underlying `locator.click()` drift error. Fixed by attaching `.catch(() => undefined)` to `responsePromise` and awaiting `triggerFn()` first.
4. **Silent `results.json` omission breaking `@oracle:<id>` credit** (`scripts/lib/verify-helpers.mjs`, `scripts/verify-fast.mjs`): `captureTests` overrode all reporters with `--reporter=line`, so `playwright-report/results.json` was never written and `cortex goal run` quarantined passing `3/3` runs with `oraclesVerified: []`. Fixed by emitting `--reporter=line,json` with `PLAYWRIGHT_JSON_OUTPUT_NAME` (unless `--no-write-reports` is set).

Earlier Phase 1–2 fixes included in this proof:
- Fresh `error-context.md` snapshot priority over stale `.agent-browser/*.yml`, Playwright 1.64 `Location:` parsing, getter/method/`readonly` locator matching, `.first()`/`.last()` preservation, and role-locked semantic action synonyms (`scripts/lib/heal-locator-match.mjs`, `scripts/heal-drift.mjs`).
- Forwarding `deployedUrl` as `extraEnv.BASE_URL` and calling `captureHealEvolveHook` from `createDefaultGoalHealRunner` (`scripts/lib/dark-factory/closed-loop.mjs`).
- Capturing `rollbackSnapshot` on explicit `cortex evolve apply`, deleting empty orphan override files on rollback, and recording `needs-human-review` heals as friction (`scripts/lib/evolve-cli.mjs`, `scripts/lib/evolve/evolve-store.mjs`, `scripts/lib/evolve/hooks.mjs`).
- Syncing `goalVerdictSchema` in `agentic-solid-qe-cloud` with optional `v0.59`/`v0.60` verdict fields (`generatedAt`, `unclaimedOracles`, `filesTouched`, `autoMergeEligible`, `gateOptions`).

---

## 3. Reproducing Locally

```bash
# Start target containers
docker compose -f case-studies/vikunja/docker-compose.yml up -d
docker compose -f case-studies/mealie-ab-benchmark/docker-compose.yml up -d

# Run Vikunja drift proxy (clean | drift | novel-drift | bug | mixed)
FAULT_MODE=drift node case-studies/vikunja/drift-proxy.mjs

# Run Mealie fault proxy (clean | drift | bug | mixed)
FAULT_MODE=drift node case-studies/mealie-ab-benchmark/fault-proxy.mjs

# Optional: verify with your own logged-in CLI coding agent seat
CORTEX_AGENT_CMD="claude -p" npx cortex goal run --id <goal-id> --mode dim --json
```

CI-safe automated regressions live in `scripts/tests/v1-rc1-heal-evolve-fixes.test.mjs`, `scripts/e2e/tier8-day2-batch-heal-and-oracle-drift.e2e.mjs`, and `scripts/e2e/tier9-recursive-self-improvement.e2e.mjs`.
