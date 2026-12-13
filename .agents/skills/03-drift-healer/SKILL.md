---
name: 03-drift-healer
description: Diagnoses failing Playwright .spec.ts tests against live deployed environments via agent-browser to separate genuine application regressions from UI, wizard, API contract, or auth session drift.
---

# Skill 03: Live Drift Healer & Failure Triage

## 1. Zero-Prompt Auto-Start: Clustered Triage (`v0.57`)
1. Run `npx cortex heal --compact` (auto-ingests `reports/.failure-telemetry.json`, `error-context.md`, `results.json`, `trace.zip`; clusters *N* failures into *K* root causes in `≤ 400` tok).
2. For single-spec context, run `npx cortex context --spec <spec>` (`≤ 400` tok).

## 2. Live `agent-browser` Inspection (If Needed)
Attach via `npx agent-browser --session heal --cdp 9222 snapshot -i` (or `open <baseUrl>`), capture `.agent-browser/page-heal.yml`, `location.href`, `console`, `errors`, and compare against `npx cortex tape show <id>`.

## 3. Root-Cause Classification & Action
- **Expired Auth (`401/403`):** Short-circuits batch heal; refresh via `00-env-bootstrap` / `--project=setup` first.
- **UI/Race/Data Drift:** Run `npx cortex heal --apply --all --verify-affected` (per-cluster transactional heal + auto-rollback, zero `expect()` weakening). Verify **affected specs only** (`--verify-affected` / `verify:fast -- --specs <affected>`); never re-run full large suites locally during healing.
- **Tri-Layer Oracle Drift (`api-contract-drift`/`route-drift`/`aria-snapshot-drift`):** Gate-required. Review `GATE_OPTIONS`, then run `--cluster <id> --apply --accept-contract-drift --verify-affected` or `--log-defect`.
- **App / NFR Regression:** Never weaken `expect()` or `NfrBudgetBuilder`. Logs deduplicated `defects/DEFECT-*.md`; mark `test.fixme()`/`test.fail()`.

## 4. Lazy References (Read ONLY When Needed)
- `references/healing-playbook.md` — 11-Way Diagnosis Matrix (Cases #1–#11).
- `references/drift-patch-and-verify.md` — Batch heal, gated oracle updates, rollback & verify.
