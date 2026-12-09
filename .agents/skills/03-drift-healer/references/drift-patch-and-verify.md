# Safe Drift Patching & Verification Protocol

> Read on-demand when applying a drift fix (Cases #1–#5 or #8 from `references/healing-playbook.md`).

## 1. Refresh Expired Auth First (Case #4)
If `.auth/<persona>.json` expired (`401`/`403`), invoke `00-env-bootstrap` (or `npx playwright test --project=setup`) and re-run `npm run verify:fast -- --specs <spec>` before editing any code or tapes.

## 2. Deterministic Auto-Heal, Batch Clustering & Oracle Gates (`npx cortex heal`)
```bash
npx cortex heal --compact                                               # clustered dry-run (auto-ingests telemetry/JSON/trace.zip)
npx cortex heal --apply --all --verify-affected                         # per-cluster transactional batch heal (auto-rollback per cluster)
npx cortex heal --cluster C2 --apply --accept-contract-drift --verify-affected  # gate-approved Tri-Layer Oracle update
npx cortex heal --cluster C2 --apply --log-defect                       # treat oracle drift as genuine regression defect
```
- Only safe semantic Playwright locators (`getByRole`, `getByLabel`, `getByPlaceholder`, `getByTestId`, etc.) pass the locator allowlist.
- **Shared-Module & Batch Guardrails:** High-fan-in modules require `--verify-affected` (snapshots touched files and rolls back on knock-on regression). In `--apply --all`, each cluster transacts independently and `auth-drift` short-circuits before downstream edits.
- **Oracle Safety Gate:** Cases #9–#11 (`api-contract-drift`, `route-drift`, `aria-snapshot-drift`) never auto-patch under plain `--apply`; they emit `GATE_OPTIONS` and require explicit `--accept-contract-drift`.
- If `classification === 'app-regression'`, `cortex heal --apply` writes a deduplicated, secret-redacted `defects/DEFECT-<timestamp>.md` and never weakens assertions.

## 3. Manual / Complex Drift Updates
1. **Check Blast Radius First:** Run `npx cortex impact --file <src-file>` (or `npx cortex context --file <src-file>`) before editing shared Components, Pages, Flows, or Data Builders.
2. **Update Source-of-Truth Tape:** Use `npx cortex tape patch <scenarioId> ...`, then run `npm run validate:tapes` (confirming zero ephemeral `@e14` refs).
3. **Heal SOLID Layer (`src/`):** Keep components/steps/seeders `<= 150` lines with zero `expect()`, and keep squad internals isolated (`src/domains/<squad>/` cannot import another squad's internals).
4. **Update Domain Shard & Verify:** Refresh `**Last Verified:** YYYY-MM-DD`, then run `npm run verify:fast -- --specs tests/<spec>.spec.ts` (auto-expands affected specs up to cap) ➔ `npm run verify` (runs `@smoke|@p0` + affected `@regression`).
