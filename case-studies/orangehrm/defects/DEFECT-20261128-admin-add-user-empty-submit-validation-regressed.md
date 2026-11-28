# DEFECT-20261128-admin-add-user-empty-submit-validation-regressed: Admin Add User empty submit validation regressed from 5 to 4 Required messages

- **Category:** `validation`
- **Status:** Open (Triaged via `npx cortex triage`)
- **Detected:** 2026-11-28
- **Affected Spec:** `tests/admin/admin.spec.ts`

## Summary
Admin Add User empty submit validation regressed from 5 to 4 Required messages

## Expected Behavior
Empty submit displays 5 Required errors and password mismatch validation

## Actual Behavior
Live form displays 4 Required errors (User Role, Employee Name, Status, Username) and omits Password / Confirm Password validation

## Evidence & Triage Notes
Reproduced across Run 3 and two standalone live probes on 28 Nov 2026

## Spec Traceability Link
Add this comment directly above any linked `test.skip()` or `test.fixme()`:
```ts
// See case-studies/orangehrm/defects/DEFECT-20261128-admin-add-user-empty-submit-validation-regressed.md
```
