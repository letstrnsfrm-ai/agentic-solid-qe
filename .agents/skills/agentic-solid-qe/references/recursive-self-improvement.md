# Recursive Self-Improvement (`npx cortex evolve`)

Two-tier, air-gapped self-improvement loop that lets local skills/overrides and upstream framework proposals evolve from real usage without breaking `cortex upgrade` or token budgets.

## 1. Two-Tier Mutation Boundary
- **Tier 1 (Local Repo):**
  - Low-risk app/team quirks auto-evolve into `.agents/overrides/<topic>.md` (`<= 800` tok via `override-writer.mjs`) with provenance, hit-count, 30-day TTL, and a rollback snapshot in `.agents/domain/evolve-ledger.json`.
  - Reusable local code (`src/shared/*`) is never auto-edited; it is queued as a pending proposal in `.agents/improvements/`.
- **Tier 2 (Upstream Core Skills & Scripts):**
  - Never mutates `.agents/skills/` or `scripts/` in-place in consumer repos.
  - Emits sanitized, app-agnostic `.md` + `.json` proposal bundles into `.agents/improvements/` (secrets, emails, and proprietary URLs scrubbed; zero network publishing).

## 2. Capture, Recurrence & Auto-Rollback
1. **Passive Capture:** `verify`, `heal`, and `orchestrate` append deterministic friction signals to `.exploratory/telemetry/friction-signals.jsonl` (disable with `CORTEX_EVOLVE_TELEMETRY=0`).
2. **Recurrence Gate:** `npx cortex evolve reflect` promotes clusters with `>= 2` occurrences or an explicit `human-correction` signal.
3. **Regression Auto-Rollback:** If the next `verify` or `heal` run regresses after a Tier-1 auto-override, `evaluatePostRunHealth` automatically restores the previous override snapshot.
4. **Hygiene & Upgrade Reconciliation:** Zero-hit rules older than 30 days are flagged by `npx cortex evolve prune [--apply]`. `cortex upgrade` automatically retires proposals/rules incorporated by upgraded framework files.

## 3. CLI Quick Reference
- `npx cortex evolve status [--json]` — Signal count, active/stale Tier-1 rules, and pending Tier-2 proposals.
- `npx cortex evolve record --kind <k> --summary "<text>" [--layer override|shared-helper|core-skill|core-script] [--rule "<hint>"]` — Log explicit human correction or gap.
- `npx cortex evolve reflect [--min-occurrences 2] [--no-auto] [--dry-run]` — Distill recurring signals into Tier-1 overrides and Tier-2 air-gapped bundles.
- `npx cortex evolve apply|rollback <rule-id>` — Apply pending Tier-1 rule or revert an applied override.
- `npx cortex evolve prune [--days 30] [--apply]` — Preview or prune stale zero-hit rules.
- `npx cortex evolve proposals [--status pending|retired|all]` — List air-gapped `.agents/improvements/` bundles.
