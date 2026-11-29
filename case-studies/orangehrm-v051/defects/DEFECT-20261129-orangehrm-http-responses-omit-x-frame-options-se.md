# DEFECT-20261129-orangehrm-http-responses-omit-x-frame-options-se: OrangeHRM HTTP responses omit X-Frame-Options security header

- **Category:** `security`
- **Status:** Open (Triaged via `npx cortex triage`)
- **Detected:** 2026-11-29
- **Affected Spec:** `tests/nfr/security.spec.ts`

## Summary
OrangeHRM HTTP responses omit X-Frame-Options security header

## Expected Behavior
HTTP responses include X-Frame-Options clickjacking protection header

## Actual Behavior
X-Frame-Options header is absent on Login, Dashboard, PIM, and Admin responses

## Evidence & Triage Notes
SecurityHygieneCollector reported missing-header:x-frame-options on all 4 audited routes

## Spec Traceability Link
Add this comment directly above any linked `test.skip()` or `test.fixme()`:
```ts
// See defects/DEFECT-20261129-orangehrm-http-responses-omit-x-frame-options-se.md
```
