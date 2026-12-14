---
name: agentic-solid-qe
description: Autonomous single entry point for Agentic-SOLID-QE. Human gives direction and reviews; the agent executes diagnostics, test runs, coverage growth, compilation, drift healing, and CI setup via sub-skills.
---

# Skill `agentic-solid-qe`: Autonomous QE Orchestrator

> **Contract:** Human = direction & review; Agent = executor (`references/human-gates-and-reporting.md`). Quirks ➔ `.agents/domain/`; team rules ➔ `.agents/overrides/<topic>.md`.

## 1. Routing (`npx cortex orchestrate`)
1. **Start:** `--loop --compact` (diagnostics, heals, compile, waves).
2. **Context/Reuse (`≤ 400` tok):** `--context [--route|--entity|--tape|--spec]` | `--reuse`.
3. **Flags (`GATE_OPTIONS`):**
   - **Setup:** `--bootstrap --url <url> --name "<Name>" --discover-shards` (`00`).
   - **Coverage:** Prefer `SPEC_REUSE` (`--tape clone|patch`) over `--explore <start|batch|finish>`.
   - **Tapes:** `--tape <list|show|clone|patch>` (`--set-data`).
   - **Failures:** `--heal-action <dry-run|apply> [--verify-affected]` (`03`).
   - **Legacy:** `npx cortex wave --run --verify --workers 4` (`05`).
   - **CI/Verify:** `--ci-init` ➔ `--verify [--fast]`.
   - **Ontology:** `npx cortex ontology [--seed|--gaps|--validate]`, `impact`.
   - **Autopilot:** `--autonomous <start|loop|step|resume|status|stop|quarantine>`.
   - **Dark Factory:** `npx cortex goal <init|validate|plan|run>` & `promote` (`--publish-pr`).

## 2. Lazy References (Read ONLY When Needed)
- `references/spec-first-reuse.md` — Reuse Ladder.
- `references/master-orchestration-playbook.md` — Stage 0–4 & SOLID.
- `references/human-gates-and-reporting.md` — Gates & Blueprint.
- `references/autonomous-mode.md` — Autopilot.
- `references/dark-factory.md` — Goals, `@shadow` & `--publish-pr`.
- `references/onboarding-and-upgrade.md` — `init` & `sync`.
- `references/subagent-isolation.md` — Subagents.
- `references/recursive-self-improvement.md` — `cortex evolve`.

