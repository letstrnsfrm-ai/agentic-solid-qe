# Spec-First Reuse Ladder (Coverage-Aware Token Efficiency)

> Read on-demand when expanding an existing suite so token usage stays flat as coverage grows from 5 to 1,000+ specs.

## 1. The 3-Tier Reuse Ladder (`npx cortex reuse` / `npx cortex context`)
Before launching `agent-browser` or `--explore`, run `npx cortex context --route <p>` (or `npx cortex reuse --route <p>|--entity <E>|--shard <id>`). Follow its `REUSE` tier:

| Tier | Condition | Action (Do This) | Token Profile |
| :--- | :--- | :--- | :--- |
| **1. `SPEC_REUSE`** | Route/entity already covered by compiled spec(s) + SOLID Pages/Components/Builders/API clients. | **Skip browser exploration.** Clone & patch the existing Session Tape (`npx cortex orchestrate --tape clone <id> <new-id> --charter boundary-analysis` ➔ `--tape patch` ➔ `cortex compile <new-id> --apply`) OR add a `test(...)` reusing existing fixtures & builders. | `~300–500` tok |
| **2. `RESUME_EXPLORE`** | New downstream UI/branch, but checkpoint, seeder, auth state, or prerequisite spec exists. | **Never re-explore login/Point A.** Resume via `--checkpoint <name>`, `--from-seed <seeder>`, or `--from-spec <tests/existing.spec.ts> --until-step "<step>"`. | `~800–1,500` tok |
| **3. `FRESH_EXPLORE`** | Truly greenfield route/shard with zero covering specs, checkpoints, or prerequisites. | Run `npx cortex orchestrate --explore start --shard <id> --scenario <slug>` (auto-attaches `.auth/*.json` when present). | `~3,000+` tok |

## 2. How Coverage Shifts Workflows Over Time
- **Early (`explore-first`):** Uncovered shards dominate ➔ explore 1 `@p0` golden path per shard, compile to SOLID TS, save checkpoints & `.auth/*.json`.
- **Growing (`hybrid-resume`):** Mix of covered and uncovered routes ➔ reuse existing specs (`--from-spec`) and seeders (`--from-seed`) to skip login/setup preambles on new flows.
- **Mature (`spec-reuse-first`):** Most shards covered ➔ `context-pack` surfaces `REUSE`, `DO`, and top `SPECS` (`fixtures` + `test.step()` anchors) first; `orchestrate` ontology gaps default to `tape clone` / spec extension; `explore start` emits `REUSE_ADVISORY` / `REUSE_HINT` if bare `--url` targets an already-covered route.

## 3. Quick Commands
```bash
npx cortex reuse --route /checkout                          # Check tier + exact reuse command
npx cortex reuse --entity Order --scenario order-empty-form # Ontology-scoped reuse plan
npx cortex orchestrate --context --route /checkout          # <=400 tok pack with REUSE + SPECS
npx cortex orchestrate --explore start --shard checkout     # Auto-uses checkpoint/auth + advisory
```
