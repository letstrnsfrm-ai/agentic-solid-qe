# Domain Learning, Safety Policy & Co-Exploration (`npx cortex learn`)

> Read on-demand when onboarding unfamiliar company systems with engineers, configuring exploration safety tiers, running Show-Me / Gray-Box discovery, or resolving domain contradictions.

## 1. Exploration Safety Policy (`observe-only` Default)
Initialize `.agents/domain/safety-policy.json` before exploring staging/UAT systems:
```bash
npx cortex learn safety init --mode observe-only --prefix qe-syn-
npx cortex learn safety set --deny-route /admin/billing --protect seed-admin-01
npx cortex learn safety set --route /orders --mode sandbox-mutate
```
- **`observe-only`** (default): allows navigation, auth routes, and search/filter; blocks mutating inputs/clicks and non-auth `POST`/`PUT`/`PATCH`/`DELETE`.
- **`sandbox-mutate`**: allows non-destructive creates using `syntheticDataPrefix` (`qe-syn-`); blocks `DELETE` and destructive keywords unless `--confirm-action`.
- **`full-e2e`**: full mutation on disposable envs (still enforces `deniedRoutes` & `protectedRecords`).

## 2. Capturing Hypotheses & Engineer Interview
Record uncertain rules into `.agents/domain/hypotheses.json`, then run `npx cortex learn hypotheses interview`:
```bash
npx cortex learn hypotheses add --kind invariant --priority p0 --entity Order --route /orders \
  --claim "Orders > $10k require Supervisor approval" --question "Confirm $10k approval rule?"
```
- **Confirm:** `--decision confirm` promotes `proposedPatch` to `ontology.json` (`provenance.confidence = "confirmed"`).
- **Override:** `--decision override --topic <slug> --scope route:/orders` appends `.agents/overrides/<slug>.md` (`<= 800` tok; split, never summarize).
- **Defect / Env Contract:** `--decision defect` scaffolds `defects/DEFECT-*.md`; direct edits via `npx cortex ontology apply --env-contract '{...}'`.

## 3. Show-Me Watch, Gray-Box Ingest & Day-2 Feedback
- **Watch:** `npx cortex learn watch --url <url> [--auth .auth/<p>.json] [--enforce-safety] [--emit-tape] [--apply-ontology] [--apply-hypotheses]`; live notes via `npx cortex learn note "<rule>" --kind rule|protect|quirk`.
- **Ingest:** `npx cortex learn ingest [--openapi spec.yaml] [--docs docs/] [--har flow.har] [--apply-ontology] [--apply-hypotheses]` (emits `observed` drafts, never raw secrets).
- **Day-2 Contradictions:** `npx cortex heal --record-contradiction` and `npx cortex triage --dispute "<claim>"` / `--from-anomalies <file>` log `disputed` hypotheses for `defect|confirm|override` review.
