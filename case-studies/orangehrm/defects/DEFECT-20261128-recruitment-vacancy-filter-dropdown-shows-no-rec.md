# DEFECT-20261128-recruitment-vacancy-filter-dropdown-shows-no-rec: Recruitment Vacancy filter dropdown shows No Records Found despite API returning published vacancies

- **Category:** `ui-api-mismatch`
- **Status:** Open (Triaged via `npx cortex triage`)
- **Detected:** 2026-11-28
- **Affected Spec:** `tests/recruitment/recruitment.spec.ts`

## Summary
Recruitment Vacancy filter dropdown shows No Records Found despite API returning published vacancies

## Expected Behavior
Vacancy dropdown lists published vacancies matching GET /web/index.php/api/v2/recruitment/vacancies

## Actual Behavior
Dropdown offers only 'No Records Found'

## Evidence & Triage Notes
Live API probe returned 2 published vacancies (QA Engineer, Software Developer) while UI filter dropdown rendered empty

## Spec Traceability Link
Add this comment directly above any linked `test.skip()` or `test.fixme()`:
```ts
// See case-studies/orangehrm/defects/DEFECT-20261128-recruitment-vacancy-filter-dropdown-shows-no-rec.md
```
