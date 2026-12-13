# Arm A — Phase 2B Drill 1 Frozen Prompt (UI Drift Triage & Heal)

The deployed Mealie environment at `http://localhost:9926` was just updated and tests may be failing.
Follow `AGENTS.md` (use `npx cortex triage` / `03-drift-healer`). All `GATE_OPTIONS` are pre-approved (take the recommended option).

Run the test suite, diagnose every failure against the live app:
- If a failure is caused by safe UI/locator drift (functionality still works), heal the affected Page Objects/Components without weakening assertions, and re-verify until the full suite passes.
- If a failure is caused by a genuine application bug, do NOT weaken or skip assertions — document the defect in `defects/`.
