# Arm B — Phase 2A Frozen Prompt (Day-2 Coverage Growth)

Continue in this workspace against Mealie at `http://localhost:9926` (`changeme@example.com` / `MyPassword`).
Work autonomously without waiting for human input. Reuse your existing Page Objects, fixtures, and helpers; maintain strict TypeScript, zero `waitForTimeout`, and zero `expect()` inside Page Objects.

Add 4 new deterministic Playwright E2E flows to the existing suite:
7. **Shopping List CRUD:** Create a shopping list with a unique name, add 2 items, check off 1 item, reload the page, and verify both items and the checked state persist.
8. **Recipe-to-Shopping-List Integration:** Add a created recipe's ingredient(s) to a shopping list and verify the ingredient appears on the shopping list.
9. **Meal Plan Entry:** Add a created recipe to the meal plan, reload the page, and verify the planned meal persists.
10. **Recipe Creation Validation (Negative):** Attempt to create a recipe with an empty required name, verify submission is prevented and validation feedback is displayed.

Run the full suite (all 10 flows) headless and verify all tests pass before finishing.
