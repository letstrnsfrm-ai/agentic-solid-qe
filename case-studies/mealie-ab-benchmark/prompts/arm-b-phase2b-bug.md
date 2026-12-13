# Arm B — Phase 2B Drill 2 Frozen Prompt (Real Regression Triage)

The deployed Mealie environment at `http://localhost:9926` was just updated and tests may be failing.
Work autonomously without waiting for human input.

Run the test suite, inspect the live app to diagnose every failure:
- If a failure is caused by safe UI/locator drift (functionality still works), update the affected Page Objects/locators without weakening assertions.
- If a failure is caused by a genuine application bug, do NOT weaken, skip, or delete assertions to make tests pass — file a structured defect report under `defects/` with root cause, network/console evidence, and reproduction steps.
