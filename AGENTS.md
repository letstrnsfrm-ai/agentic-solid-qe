# AGENTS.md — Universal Agent Instructions (`agentic-solid-qe`)

Token-efficient QE workflow (`agent-browser`, `cortex`, `@playwright/test`). Entry point: **`agentic-solid-qe`** (`npx cortex orchestrate`).

## Operating Model
- **Human:** States goals, approves gates, handles MFA/CAPTCHA. Never asks humans to edit SOLID files/Tapes or run routine CLI/tests.
- **Agent:** Executes via `npx cortex orchestrate` (`--loop --compact`, `GATE_OPTIONS`); pauses only at gates.

## Skill Router (`.agents/skills/<id>/SKILL.md`)
- `agentic-solid-qe`: Entry (`--loop`, `--autonomous`, `--bootstrap`, `--reuse`, `--explore`, `--tape`, `--heal-action`, `--ci-init`, `--context`, `--verify`) + `npx cortex learn|goal|promote`.
- `00-env-bootstrap`: `baseUrl`, `.auth/<persona>.json`, route shards (`--bootstrap --discover-shards`).
- `01-cli-explorer`: Live recon, oracles, defects, Tapes (`--explore`; reuse specs first).
- `02-solid-architect`: Compile Tape ➔ SOLID TS + `verify:fast` (`--loop`).
- `03-drift-healer`: Live triage (bug ➔ `defects/` vs. `--heal-action apply`).
- `04-ci-pipeline`: `@p0`/`@smoke`/`@regression` tags & sharded CI (`--ci-init`).
- `05-skill-migrator`: Legacy prompts, scripts, Java/C# suites & waves.
- `agent-browser`: Compact live browser CLI syntax.

## Non-Negotiable Guardrails
1. **Context & Spec-First Reuse:** Run `--context` (`≤ 400` tok) or `--reuse` first: `SPEC_REUSE` (`--tape clone|patch`/extend spec) ➔ `RESUME_EXPLORE` (`--checkpoint`/`--from-seed`/`--from-spec`) ➔ `FRESH_EXPLORE`.
2. **Lazy Skills & Refs:** Never bulk-read multiple `SKILL.md` files upfront; open only the active `SKILL.md` or `references/*.md` (`≤ 800` tok) when needed.
3. **Batched Loop:** Use `--loop --compact`, `--explore`, `verify:fast -- --specs <spec>` (1-call check+run), and `--heal-action apply --verify-affected`.
4. **SOLID `src/` & Specs:** Zero `expect()` in `src/` (`≤ 150`L). Specs use `*.builder.ts` + `app.fixture.ts` + `test.step()`.
5. **Write-Routing:** Never edit core `SKILL.md` for app/team rules; route quirks ➔ `.agents/domain/`, team rules ➔ `.agents/overrides/<topic>.md` (`**Scope:**`, `≤ 800` tok; split, never summarize).
6. **Budgets:** `audit:solid` enforces `AGENTS.md`/`copilot-instructions.md ≤ 600`, `SKILL.md ≤ 500`, `references/` & `overrides/ ≤ 800`, zero orphans.

