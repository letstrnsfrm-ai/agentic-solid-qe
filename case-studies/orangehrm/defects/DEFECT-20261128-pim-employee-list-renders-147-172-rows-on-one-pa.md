# DEFECT-20261128-pim-employee-list-renders-147-172-rows-on-one-pa: PIM Employee List renders 147-172 rows on one page without pagination controls

- **Category:** `functional`
- **Status:** Open (Triaged via `npx cortex triage`)
- **Detected:** 2026-11-28
- **Affected Spec:** `tests/pim/pim.spec.ts`

## Summary
PIM Employee List renders 147-172 rows on one page without pagination controls

## Expected Behavior
Pagination controls (.oxd-pagination) render when employee count exceeds page size

## Actual Behavior
All 147-172 rows render on a single page with zero .oxd-pagination controls

## Evidence & Triage Notes
Re-probed live at 147 and 172 records on 28 Nov 2026

## Spec Traceability Link
Add this comment directly above any linked `test.skip()` or `test.fixme()`:
```ts
// See case-studies/orangehrm/defects/DEFECT-20261128-pim-employee-list-renders-147-172-rows-on-one-pa.md
```
