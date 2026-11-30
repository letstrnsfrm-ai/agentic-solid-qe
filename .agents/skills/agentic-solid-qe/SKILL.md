---
name: agentic-solid-qe
description: Autonomous single entry point for Agentic-SOLID-QE. Human gives direction and reviews; the agent executes diagnostics, test runs, coverage growth, compilation, drift healing, and CI setup via sub-skills.
---

# Skill `agentic-solid-qe`: Autonomous QE Orchestrator

> **Contract:** Human = direction & review; Agent = autonomous executor (`references/human-gates-and-reporting.md`). Route app quirks ➔ `.agents/domain/` and team rules ➔ `.agents/overrides/<topic>.md` (split, never summarize).

## 1. Routing (`npx cortex orchestrate`)
1. **Auto-Start:** `--loop --compact` (diagnostics, heals, compile, waves).
2. **Context & Reuse (`≤ 400` tok):** `--context [--route|--entity|--tape|--spec]` or `--reuse`.
3. **Gates (`GATE_OPTIONS`) & Flags:**
   - **Setup:** `--bootstrap --url <url> --name "<Name>" --discover-shards` (`00-env-bootstrap`).
   - **Coverage:** Prefer `SPEC_REUSE` (`--tape clone|patch`/extend spec) over `--explore <start|batch|finish>`.
   - **Tapes:** `--tape <list|show|clone|patch>` (`--set-data <Builder.fn().prop=val>`).
   - **Failures:** `--heal-action <dry-run|apply> [--verify-affected]` (`03-drift-healer`).
   - **Legacy:** `npx cortex wave --run --verify --workers 4` (`05-skill-migrator`).
   - **CI & Verify:** `--ci-init` ➔ `--verify [--fast]`.
   - **Ontology:** `npx cortex ontology [--seed|--gaps|--validate]`, `impact --entity <E>|--action <A>`.
   - **Autonomous:** `--autonomous <start|loop|step|resume|status|stop|quarantine>` (`--interval`).

## 2. Lazy References (Read ONLY When Needed)
- `references/spec-first-reuse.md` — 3-tier Reuse Ladder (`SPEC_REUSE` ➔ `RESUME` ➔ `FRESH`).
- `references/master-orchestration-playbook.md` — Stage 0–4 ladder & SOLID.
- `references/human-gates-and-reporting.md` — Gates & Blueprint.
- `references/autonomous-mode.md` — Autopilot & intervals.
- `references/onboarding-and-upgrade.md` — `init`, `sync` & legacy.
- `references/subagent-isolation.md` — Subagents & tiering.

