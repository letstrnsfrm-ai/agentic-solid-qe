# Agentic-SOLID-QE (`cortex` / `asqe`)

[![Release](https://img.shields.io/github/v/release/letstrnsfrm-ai/agentic-solid-qe?label=release&color=blue)](https://github.com/letstrnsfrm-ai/agentic-solid-qe/releases)
[![MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node >= 20.12](https://img.shields.io/badge/node-%3E%3D20.12.0-brightgreen.svg)](package.json)
[![100% Local](https://img.shields.io/badge/zero%20API%20keys-100%25%20local-0f766e.svg)](docs/ARCHITECTURE.md#enterprise-scale--optional-cortex-cloud)

**Agent-native Playwright QE control plane.** Turns live exploration into maintainable SOLID TypeScript suites with deterministic verification and clustered drift triage — 100% local, zero LLM API keys, zero telemetry by default.

*Calibrated proof (`n=1` Mealie A/B):* break-even ~100 tests vs. Steel-man Vanilla (`-14.5%` total / `-22.7%` tool-output tokens at 111 tests; `76–95%` smaller snapshots via `agent-browser -i`). Small greenfield suites favor vanilla — see [10-test](case-studies/mealie-ab-benchmark/BENCHMARK-REPORT.md) and [111-test](case-studies/mealie-ab-benchmark/BENCHMARK-100-REPORT.md) reports.

---

## Quick Start (Copy-Paste into Your IDE Agent)

Paste this into Antigravity, Claude Code, Copilot, Cursor, or Windsurf:

```text
Install and run https://github.com/letstrnsfrm-ai/agentic-solid-qe (github:letstrnsfrm-ai/agentic-solid-qe#v1.0.0, at tag v1.0.0).
Read its AGENTS.md, then use `npx cortex orchestrate --loop --compact` to reach the first green Playwright test.
```

*Tip: Replace with your app URL for an existing repo, or ask to try the 60s SauceDemo sandbox.*

### Or Install from Terminal (Node `>= 20.12.0`)

```bash
# 60s SauceDemo sandbox:
mkdir asqe-demo && cd asqe-demo
npx --yes github:letstrnsfrm-ai/agentic-solid-qe#v1.0.0 init . --demo
npm install && npx playwright install chromium

# Existing repo (non-destructive; installs in e2e-playwright/ for Java/C# repos):
npx --yes github:letstrnsfrm-ai/agentic-solid-qe#v1.0.0 init . --url https://your-app-url.com --name "Your App"
npm install && npx playwright install chromium
```

## What It Does

- **Explore → Compile → Verify:** Records live flows as compact Session Tapes, compiles SOLID Playwright TypeScript (fixtures, builders, zero `expect()` in `src/`), and loops on fast checks.
- **Triage bugs vs. drift:** Real regressions go to `defects/DEFECT-*.md` (assertions are never weakened); safe locator/auth drift heals via `npx cortex heal --apply --verify-affected`.
- **Safe in real repos:** Non-destructive `init` (backs up existing `AGENTS.md`) and `npx cortex upgrade` preserve `src/`, `tests/`, `.agents/domain/`, and `.agents/overrides/`.

### Human vs. AI Agent Boundary

| You (Human QE / Engineer) | Your IDE Agent (`cortex` under the hood) |
| :--- | :--- |
| State a QE goal or paste this repo URL | Runs `init`, bootstraps `baseUrl`, `.auth/<persona>.json` & route shards |
| Approve `GATE_OPTIONS` & handle MFA/CAPTCHA | Reuses specs/tapes, explores flows, compiles SOLID TS & runs `verify:fast` |
| Review PRs & `defects/DEFECT-*.md` | Triages failures, heals safe drift & configures sharded CI (`--ci-init`) |

## Docs & v1 Proof

- **[Human Guide](docs/GUIDE.md)** · **[Benchmarks](docs/benchmarks.md)** · **[Roadmap](docs/ROADMAP.md)** · **[CLI & Skills](docs/CLI-REFERENCE.md)** · **[Architecture](docs/ARCHITECTURE.md)**
- **Proof:** [v1 Live Proof](case-studies/v1-rc1-live-proof/REPORT.md) · [Vikunja Upgrade](case-studies/vikunja/UPGRADE-REPORT.md) · [OrangeHRM (100 tests)](case-studies/orangehrm/README.md) · Mealie A/B ([10 tests](case-studies/mealie-ab-benchmark/BENCHMARK-REPORT.md) / [111 tests](case-studies/mealie-ab-benchmark/BENCHMARK-100-REPORT.md))

---

## For AI Agents

1. Read [`AGENTS.md`](AGENTS.md) (`≤ 600` tok) as the canonical skill router and load `references/*.md` or `docs/*.md` lazily.
2. Start with `npx cortex context` or `npx cortex reuse`, then drive work via `npx cortex orchestrate --loop --compact` (or `--autonomous start --goal "<goal>"`).
3. On failure, run `npx cortex triage` before editing specs; quarantine real bugs in `defects/`. Never weaken assertions or ask humans to edit SOLID files/Tapes.
4. Keep changes within `audit:solid` guardrails (zero `expect()` in `src/`, app quirks in `.agents/domain/`, team rules in `.agents/overrides/`). Upgrades: `npx cortex upgrade --check`, `--diff`, then `upgrade`.

## License

[MIT](LICENSE)
