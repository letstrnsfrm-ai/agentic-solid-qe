# DEFECT-20261129-directory-reset-fails-to-clear-employee-name-aut: Directory Reset fails to clear Employee Name autocomplete

- **Category:** `functional`
- **Status:** Open (Triaged via `npx cortex triage`)
- **Detected:** 2026-11-29
- **Affected Spec:** `tests/directory/directory.spec.ts`

## Summary
Directory Reset fails to clear Employee Name autocomplete

## Expected Behavior
Employee Name autocomplete input value clears to empty string on Reset

## Actual Behavior
Input retains typed value 'Admin' after Reset (OrangeHRM 5.9 Vue autocomplete bug)

## Evidence & Triage Notes
Playwright test tests/directory/directory.spec.ts:29 failed on both attempt 1 and retry #1

## Spec Traceability Link
Add this comment directly above any linked `test.skip()` or `test.fixme()`:
```ts
// See defects/DEFECT-20261129-directory-reset-fails-to-clear-employee-name-aut.md
```
