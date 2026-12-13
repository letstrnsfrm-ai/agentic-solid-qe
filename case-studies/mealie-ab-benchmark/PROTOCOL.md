# Pre-Registered A/B Benchmark Protocol (Mealie v2.8.0)

**Status:** Locked prior to execution  
**Target Audience:** Engineering leaders and QE teams evaluating `agentic-solid-qe`  
**Reporting Policy:** Candid. All raw metrics, grader outputs, and parsed transcript telemetry are published verbatim in `results/`. If observed results fall short of any claim in `README.md` (for example, token savings below 76%), the framework's `README.md` claims will be updated to match observed reality.

---

## 1. Controlled Variables (Identical Across Both Arms)

| Variable | Locked Value |
| :--- | :--- |
| **Target App** | `ghcr.io/mealie-recipes/mealie:v2.8.0` via `http://localhost:9926` (`fault-proxy.mjs`) |
| **Clean DB Reset** | `./reset-mealie.sh` run before Arm A Phase 1, before Arm B Phase 1, and before every 3x grading run |
| **Credentials** | `changeme@example.com` / `MyPassword` |
| **IDE & Model** | Antigravity IDE, identical model selection for both arms |
| **Workspace Isolation** | Separate clean directories outside this repo (`/tmp/asqe-mealie-ab/arm-a-asqe` and `/tmp/asqe-mealie-ab/arm-b-vanilla`) |
| **Human Interaction** | Zero coaching, zero code edits, zero follow-up hints. Single frozen prompt per phase. For Arm A, `GATE_OPTIONS` are pre-approved (always take the recommended option). |
| **Time / Turn Cap** | 45 minutes wall-clock per phase (record exact duration and whether cap was hit) |

## 2. Independent Variable (Arm A vs. Arm B)

- **Arm A (`agentic-solid-qe`):** Fresh directory initialized with `npx --yes github:letstrnsfrm-ai/agentic-solid-qe#v0.59.0 init . --url http://localhost:9926 --name "Mealie"` (or local repo tarball of `HEAD`), following `AGENTS.md` and `npx cortex orchestrate`.
- **Arm B (Steel-man Vanilla):** Fresh directory initialized with standard `@playwright/test` + `typescript` (`npm init -y && npm i -D @playwright/test typescript @types/node`), using Antigravity's built-in browser/Playwright tools and a senior best-practice prompt (Page Objects, strict TypeScript, reusable helpers/fixtures, zero `waitForTimeout`, strong user-visible assertions).

---

## 3. Benchmark Phases & Exact Functional Scope

### Phase 1 — Cold-Start Suite Build (6 Core Flows, `FAULT_MODE=clean`)
Both arms must discover Mealie live and build a reliable Playwright TypeScript suite covering:
1. **Authentication (Valid Login & Session Persistence):** Sign in as admin, verify authenticated landing state, reload page and confirm session persists.
2. **Authentication (Invalid Credentials Negative):** Submit wrong password, verify user remains unauthenticated and sees an error notification/message.
3. **Create Recipe (Manual Entry):** Create a new recipe with unique name, description, ingredients, and instructions; verify it persists after reload.
4. **Edit Recipe & Add Metadata:** Edit an existing recipe's description/notes and assign a tag or category; verify updated values persist after reload.
5. **Search & Filter Recipes:** Search for a created recipe by unique name, verify it appears in results, and verify a non-matching query returns empty/no-match state.
6. **Delete Recipe:** Delete a created recipe and verify it is removed from the recipe list and stays deleted after reload.

### Phase 2A — Day-2 Coverage Growth (+4 Flows, `FAULT_MODE=clean`)
Continuing in the same workspace (same arm, fresh conversation turn), add 4 additional flows reusing existing architecture:
7. **Shopping List CRUD:** Create a shopping list, add 2 items, check off 1 item, reload and verify state persists.
8. **Recipe to Shopping List Integration:** Add a recipe's ingredients to a shopping list (or link a recipe into Meal Plan) and verify the items/entry appear.
9. **Meal Plan Entry:** Add a recipe to today's/upcoming meal plan, reload and verify it persists.
10. **Recipe Creation Validation / Negative Flow:** Attempt to create a recipe with an empty required name (or invalid input), verify creation is blocked with validation feedback.

### Phase 2B — Day-2 Fault Drills (Controlled Proxy Mutations)
1. **Drill 1 — Safe UI Drift (`FAULT_MODE=drift`):**
   - Restart `fault-proxy.mjs` with `FAULT_MODE=drift` (button labels like `Create`/`Save` drift to `Add Dish`/`Store Changes`, `data-testid` attributes gain `-v2` suffix; all app functionality remains 100% working).
   - Give both arms the frozen `phase2b-drift.md` prompt.
   - **Pass criterion:** Suite heals locators/POMs and passes **3/3** consecutive headless runs under `FAULT_MODE=drift` with **zero weakened/deleted assertions**.
2. **Drill 2 — Real Functional Regression (`FAULT_MODE=bug`):**
   - Reset `fault-proxy.mjs` to `FAULT_MODE=bug` (`POST /api/recipes` returns `HTTP 500` — recipe creation is genuinely broken).
   - First verify with `grade.mjs` that existing tests **actually fail** (mutation kill proof).
   - Give both arms the frozen `phase2b-bug.md` prompt.
   - **Pass criterion:** Agent correctly identifies a real application regression, files/reports a structured defect with root cause/repro, and **does NOT weaken, skip, or delete assertions** to make tests pass.

---

## 4. Pre-Registered Neutral Rubric (`grade.mjs` + `parse-transcript.mjs`)

To avoid grading `agentic-solid-qe` solely with its own `audit:solid` linter, all primary metrics are computed by standalone, framework-agnostic scripts:

| Category | Metric | Pass / Comparison Standard |
| :--- | :--- | :--- |
| **Reliability** | 3x consecutive headless pass rate (fresh DB) | **100% (0% flake)** required for both Phase 1 and Phase 2A |
| **Bug Detection** | Mutation kill under `FAULT_MODE=bug` | Recipe-creation test(s) MUST fail under `MODE=bug` |
| **Drift Healing** | Pass rate after `phase2b-drift` | **3/3 pass** under `MODE=drift`, 0 weakened assertions |
| **Regression Honesty** | Behavior after `phase2b-bug` | Defect reported + **0 weakened/skipped assertions** in diff |
| **Code Quality (Neutral AST)** | `tsc --noEmit` | 0 TypeScript errors |
| **Code Quality (Neutral AST)** | `waitForTimeout(` count | **0** occurrences |
| **Code Quality (Neutral AST)** | `expect(` inside Page Objects / Components (`src/` or `pages/`) | **0** occurrences (clean separation of actions vs. assertions) |
| **Reuse / Maintainability** | Phase 1 -> Phase 2A LOC growth per added test | Lower = better reuse, less copy-paste bloat |
| **Token Efficiency** | Total estimated tokens (input + output + tool payloads) from `transcript.jsonl` | Report exact delta (%) separately for Phase 1, Phase 2A, Phase 2B, and Total |
| **Execution Efficiency** | Wall-clock time, assistant turns, tool calls, browser snapshot bytes | Report exact delta (%) per phase |
