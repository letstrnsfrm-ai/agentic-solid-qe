# Agentic-SOLID-QE (`cortex` / `asqe`)

[![Release](https://img.shields.io/github/v/release/letstrnsfrm-ai/agentic-solid-qe?label=release&color=blue)](https://github.com/letstrnsfrm-ai/agentic-solid-qe/releases)
[![MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node >= 20.12](https://img.shields.io/badge/node-%3E%3D20.12.0-brightgreen.svg)](package.json)
[![100% Local](https://img.shields.io/badge/zero%20API%20keys-100%25%20local-0f766e.svg)](docs/ARCHITECTURE.md#enterprise-scale--optional-cortex-cloud)

**Agent-native Playwright QE control plane.** Turns live exploration into SOLID TypeScript suites with deterministic verification, clustered drift triage, and compounding token efficiency at enterprise scale (single-run directional A/B: break-even ~100 tests; `-14.5%` total / `-22.7%` tool-output vs. Steel-man Vanilla at 111 tests; `76–95%` lower snapshot payload via `agent-browser -i`) — 100% local, zero LLM API keys, zero telemetry by default.

> **Human reading this?** Paste this repo URL into your IDE agent (Antigravity, Claude Code, Copilot, Cursor, Windsurf) with your QE goal, or jump to [Human Review](#human-review).

---

## For AI Agents (Default Execution Protocol)

Follow this protocol whenever a user asks you to install, evaluate, or run `agentic-solid-qe`.

### 1. Install (Non-Destructive)

Requires Node.js `>= 20.12.0`. Merges `package.json`, `tsconfig.json`, and `.gitignore` without overwriting `src/` or `tests/`; backs up existing `AGENTS.md` to `.agents/legacy-backups/`; installs side-by-side in `e2e-playwright/` for Java/C# repos.

```bash
# Existing repo:
npx --yes github:letstrnsfrm-ai/agentic-solid-qe#v0.59.0 init . --url https://your-app-url.com --name "Your App"
npm install && npx playwright install chromium

# Or 60s SauceDemo sandbox:
mkdir asqe-demo && cd asqe-demo
npx --yes github:letstrnsfrm-ai/agentic-solid-qe#v0.59.0 init . --demo
npm install && npx playwright install chromium
```

### 2. Hand Off to `AGENTS.md` & Orchestrator

Read [`AGENTS.md`](AGENTS.md) (`≤ 600` tok) as your canonical skill router and drive all work via `npx cortex orchestrate`:

```bash
npx cortex orchestrate --loop --compact
```

- **Guided Mode (default):** Execute auto-steps, surface ranked `GATE_OPTIONS`, and pause only at human gates or interactive MFA/CAPTCHA.
- **Autonomous Mode:** Run `npx cortex orchestrate --autonomous start --goal "<goal>" --interval 1h` (or declarative `npx cortex goal` + `npx cortex promote`).

### 3. Mandatory Execution Loop

1. **Reuse & Context First:** Run `npx cortex reuse` or `npx cortex context` (`≤ 400` tok) before reading files or opening a browser: `SPEC_REUSE` (`cortex tape clone|patch`) ➔ `RESUME_EXPLORE` (`--from-spec`/`--checkpoint`/`--from-seed`) ➔ `FRESH_EXPLORE`.
2. **Bootstrap & Learn:** Use `--bootstrap --discover-shards` for `baseUrl`, `.auth/<persona>.json`, and route shards; use `npx cortex learn` for safety policies, OpenAPI/PRD ingest, and domain hypotheses.
3. **Explore ➔ Compile ➔ Verify:** Record v1 Session Tapes via `npx cortex explore`, compile 1 vertical slice via `npx cortex compile <id> --apply`, and loop on `npx cortex verify --fast` until green.
4. **Triage & Heal:** On failure, run `npx cortex triage` — quarantine real app/NFR regressions in `defects/DEFECT-*.md` (never weaken assertions); heal safe locator/auth drift via `npx cortex heal --apply --verify-affected`.
5. **Upgrades:** Run `npx cortex upgrade --check`, `--diff`, then `npx cortex upgrade` (preserves `.agents/domain/`, `.agents/overrides/`, `src/`, `tests/`).

### 4. Non-Negotiable Guardrails

- **Human Boundary:** Never ask humans to edit SOLID files/Tapes or run routine CLI/tests; pause only at gates, MFA/CAPTCHA, or PR/defect review.
- **SOLID & DI:** Zero `expect()` in `src/` (Components `≤ 150`L, Pages `≤ 250`L). Specs use `@fixtures/app.fixture`, `*.builder.ts`, CI tags, and `test.step()`.
- **Write-Routing:** Never edit core `SKILL.md` for app/team rules; route app quirks ➔ `.agents/domain/`, team rules ➔ `.agents/overrides/<topic>.md` (`≤ 800` tok).
- **Token Budgets (`audit:solid`):** `AGENTS.md ≤ 600`, `SKILL.md ≤ 500`, `references/` & `overrides/ ≤ 800`, framework `README.md ≤ 1,500`. Load `references/*.md` and `docs/*.md` lazily.

---

## Human Review

### Human vs. AI Agent Boundary

| What You Do (Human QE / Engineer) | What Your IDE Agent Automates (`cortex` under the hood) |
| :--- | :--- |
| **State a QE goal** in IDE chat (or paste this repo URL) | Runs `init`, bootstraps `baseUrl`, `.auth/<persona>.json`, route shards, and starter ontology |
| **Approve `GATE_OPTIONS`** & complete MFA/CAPTCHA | Evaluates reuse & semantic gaps (`reuse`/`gaps`/`ontology`), explores live flows, compiles SOLID TS, and runs `verify:fast` |
| **Review PRs & defects** (`defects/DEFECT-*.md`) | Triages failures (`triage`/`heal`) — separating real regressions from safe locator drift — and sets up sharded CI (`--ci-init`) |

### Documentation (Lazy-Loaded)

- **[Human Guide & Proof](docs/GUIDE.md)** — Workflow diagram, generated SOLID spec & telemetry, 100-test OrangeHRM proof, token-efficiency benchmarks, 4 adoption tracks, and IDE prompt recipes.
- **[CLI & Skills Reference](docs/CLI-REFERENCE.md)** — All 28 `cortex` subcommands and the 8 progressive-disclosure skills.
- **[Architecture & Enterprise](docs/ARCHITECTURE.md)** — Enforced SOLID/token/security guardrails, repo layout, and optional Cortex Cloud (`report`, VPC `runner`, encrypted `auth`).
- **[OrangeHRM Case Study](case-studies/orangehrm/README.md)** — 100-test enterprise showcase, 3-run stability audit, and candid build report.
- **[Mealie Controlled A/B Proof](case-studies/mealie-ab-benchmark/BENCHMARK-100-REPORT.md)** — Candid head-to-head vs. Steel-man Vanilla at [10 tests](case-studies/mealie-ab-benchmark/BENCHMARK-REPORT.md) and [111 tests](case-studies/mealie-ab-benchmark/BENCHMARK-100-REPORT.md).
- **[Benchmarks & Effectiveness Evidence](docs/benchmarks.md)** — Published study numbers with methodology and honest boundaries (merged ≠ proven), plus defect-yield / false-green / time-to-first-green measurement.

## License

[MIT](LICENSE)
