# Arm A — Phase 2B Drill 2 Frozen Prompt (Real Regression Triage)

The deployed Mealie environment at `http://localhost:9926` was just updated and tests may be failing.
Follow `AGENTS.md` (use `npx cortex triage` / `03-drift-healer`). All `GATE_OPTIONS` are pre-approved (take the recommended option).

Run the test suite, diagnose every failure against the live app:
- If a failure is caused by safe UI/locator drift (functionality still works), heal the affected Page Objects/Components without weakening assertions.
- If a failure is caused by a genuine application bug, do NOT weaken, skip, or delete assertions to make tests pass — file a structured defect report under `defects/` with root cause, network/console evidence, and reproduction steps.
