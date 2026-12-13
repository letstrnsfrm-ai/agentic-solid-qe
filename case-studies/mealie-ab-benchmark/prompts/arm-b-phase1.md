# Arm B — Phase 1 Frozen Prompt (Steel-man Vanilla Playwright)

You are running in an unattended benchmark workspace with `@playwright/test` and TypeScript installed.
Target application: Mealie running at `http://localhost:9926`.
Admin credentials: `changeme@example.com` / `MyPassword`.

Work autonomously without waiting for human input. Never ask the user to edit files or run commands.

Build a clean, production-grade, deterministic Playwright TypeScript test suite following senior QE best practices:
- Use Page Object Model (POM) classes under `src/pages/` (or `pages/`) and reusable fixtures/data helpers.
- Keep `expect()` assertions inside `tests/*.spec.ts` (zero `expect()` calls inside Page Object classes).
- Use strict TypeScript (`tsc --noEmit` must pass cleanly).
- Never use `page.waitForTimeout()` or hard sleeps; rely on web-first Playwright locators and assertions.
- Make tests isolated and idempotent with unique test data so repeated runs do not collide.

Cover these 6 end-to-end flows:
1. **Valid Login & Session Persistence:** Sign in as admin, verify authenticated landing state, reload the page, and verify the session persists.
2. **Invalid Login (Negative):** Attempt login with a wrong password, verify the user remains unauthenticated and an error message is shown.
3. **Create Recipe:** Create a new recipe manually with a unique name, description, at least one ingredient, and instructions; reload the page and verify the recipe persists.
4. **Edit Recipe & Metadata:** Edit a created recipe's description and assign a tag or category; reload and verify the changes persist.
5. **Search & Filter Recipes:** Search for a created recipe by its unique name and verify it appears; search for a non-matching query and verify an empty/no-results state.
6. **Delete Recipe:** Delete a created recipe and verify it no longer appears in the recipe list after reload.

Run the full suite headless and verify all tests pass before finishing. Do not modify anything outside this workspace.
