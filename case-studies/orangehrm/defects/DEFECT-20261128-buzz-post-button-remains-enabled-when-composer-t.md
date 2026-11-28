# DEFECT-20261128-buzz-post-button-remains-enabled-when-composer-t: Buzz Post button remains enabled when composer textarea is empty

- **Category:** `functional`
- **Status:** Open (Triaged via `npx cortex triage`)
- **Detected:** 2026-11-28
- **Affected Spec:** `tests/buzz/buzz.spec.ts`

## Summary
Buzz Post button remains enabled when composer textarea is empty

## Expected Behavior
Post button is disabled when composer text is empty

## Actual Behavior
Post button is enabled with empty textarea; submitting risks creating empty post on shared demo

## Evidence & Triage Notes
Observed live on OrangeHRM OS 5.9 Buzz feed (28 Nov 2026)

## Spec Traceability Link
Add this comment directly above any linked `test.skip()` or `test.fixme()`:
```ts
// See case-studies/orangehrm/defects/DEFECT-20261128-buzz-post-button-remains-enabled-when-composer-t.md
```
