# Mealie Controlled A/B Benchmark (`agentic-solid-qe` vs. Steel-man Vanilla)

Reproducible, pre-registered head-to-head proof evaluating **Arm A (`agentic-solid-qe`)** against **Arm B (Steel-man Vanilla Playwright)** on an unseen, locally-hosted Vue/Nuxt + FastAPI SPA (**Mealie v2.8.0**).

> **Why Mealie?** Mealie is not in any prior `agentic-solid-qe` case study (unlike OrangeHRM, Odoo, Vikunja, or Conduit). It runs in a single Docker container with SQLite for instant clean-DB resets and exercises modern SPA hydration, auth, multi-entity CRUD, search/filtering, and API persistence.

## Layout

- `PROTOCOL.md` — Pre-registered rubric, isolation rules, exact Phase 1 / 2A / 2B flows, and candid reporting commitment.
- `docker-compose.yml` + `reset-mealie.sh` — Pinned Mealie v2.8.0 container and clean SQLite reset.
- `fault-proxy.mjs` — Zero-dependency reverse proxy (`http://localhost:9926` -> `127.0.0.1:9925`) with `FAULT_MODE=clean | drift | bug`.
- `prompts/` — Frozen verbatim prompts for Arm A and Arm B across all phases.
- `grade.mjs` — Neutral standalone grader (3x headless stability, `tsc --noEmit`, AST quality checks, assertion-weakening diff check).
- `parse-transcript.mjs` — Extracts turn counts, tool calls, payload bytes, estimated tokens, and wall-clock duration from Antigravity `transcript.jsonl` logs.

## Quick Start

```bash
# 1. Start fresh Mealie container on 127.0.0.1:9925
chmod +x reset-mealie.sh
./reset-mealie.sh

# 2. Start the fault-injection proxy on http://localhost:9926 (clean mode for Phase 1 & 2A)
FAULT_MODE=clean node fault-proxy.mjs

# 3. Create isolated clean workspaces OUTSIDE this repo
mkdir -p /tmp/asqe-mealie-ab/arm-a-asqe /tmp/asqe-mealie-ab/arm-b-vanilla

# 4. Run each arm in its own fresh Antigravity conversation using prompts/arm-*.md
#    (Follow PROTOCOL.md strictly: reset DB between arms, zero coaching/hints)

# 5. Grade each workspace neutrally
node grade.mjs --workspace /tmp/asqe-mealie-ab/arm-a-asqe --runs 3 --out results/arm-a-phase1.json
node grade.mjs --workspace /tmp/asqe-mealie-ab/arm-b-vanilla --runs 3 --out results/arm-b-phase1.json

# 6. Extract transcript telemetry
node parse-transcript.mjs --transcript /path/to/transcript.jsonl --out results/arm-a-telemetry.json
```
