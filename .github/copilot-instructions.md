# GitHub Copilot Instructions — `agentic-solid-qe`

Route all Quality Engineering tasks through `.agents/skills/agentic-solid-qe/SKILL.md` (`/agentic-solid-qe`).

## Token-Efficient Execution Rules
1. **Single Entry (`npx cortex orchestrate`):** Run `--loop --compact` (or `--autonomous`) to diagnose Stage 0–4, auto-drain safe steps, and surface `GATE_OPTIONS`. Route via `--bootstrap`, `--reuse`, `--explore`, `--tape`, `--heal-action`, `--ci-init`, `--context`, `--verify` + `cortex learn`.
2. **Context & Spec-First Reuse:** Run `--context` (`≤ 400` tok) or `--reuse` first: `SPEC_REUSE` (`--tape clone|patch`/extend spec) ➔ `RESUME_EXPLORE` (`--checkpoint`/`--from-seed`/`--from-spec`) ➔ `FRESH_EXPLORE`.
3. **Lazy Skills & Refs:** Never bulk-read multiple `SKILL.md` files upfront; open only the active `SKILL.md` (`≤ 500` tok) or `references/*.md` (`≤ 800` tok) when needed.
4. **Write-Routing:** Never edit core `SKILL.md` for app/team rules; route quirks ➔ `.agents/domain/`, team policies ➔ `.agents/overrides/<topic>.md` (`**Scope:**`, `≤ 800` tok; split, never summarize).

## Skill Map (`.agents/skills/`)
- `agentic-solid-qe/SKILL.md`: Entry point, Auto-Drain, gates, onboarding & upgrades.
- `00-env-bootstrap/SKILL.md`: `baseUrl`, `.auth/<persona>.json`, route shards (`--bootstrap --discover-shards`).
- `01-cli-explorer/SKILL.md`: `--explore` / `agent-browser` recon, oracles, defects, Tapes.
- `02-solid-architect/SKILL.md`: `--loop` / `cortex compile` (`≤ 150`L components, zero `expect()` in `src/`, builders + fixtures + `test.step()`).
- `03-drift-healer/SKILL.md`: `--heal-action dry-run|apply` live triage (bug ➔ `defects/` vs. healed drift).
- `04-ci-pipeline/SKILL.md`: `@p0`/`@smoke`/`@regression` tags & sharded CI (`--ci-init`).
- `05-skill-migrator/SKILL.md`: `npm run migrate:skill -- --discover` & legacy/wave onboarding.
- `agent-browser/SKILL.md`: Compact browser CLI syntax.

## Verification
Run `verify:fast -- --specs <spec>` (1-call check+run) during edits and `--heal-action apply --verify-affected` during drift healing.
