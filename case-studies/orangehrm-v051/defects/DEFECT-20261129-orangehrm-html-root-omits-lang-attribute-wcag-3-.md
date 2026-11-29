# DEFECT-20261129-orangehrm-html-root-omits-lang-attribute-wcag-3-: OrangeHRM HTML root omits lang attribute (WCAG 3.1.1 html-has-lang)

- **Category:** `a11y`
- **Status:** Open (Triaged via `npx cortex triage`)
- **Detected:** 2026-11-29
- **Affected Spec:** `tests/nfr/accessibility.spec.ts`

## Summary
OrangeHRM HTML root omits lang attribute (WCAG 3.1.1 html-has-lang)

## Expected Behavior
Document <html> element includes a valid lang attribute (WCAG 2.1 AA)

## Actual Behavior
<html> element has no lang attribute across Login, Dashboard, PIM, Leave, and Recruitment

## Evidence & Triage Notes
AccessibilityCollector dom-fallback reported html-has-lang (serious:1) on all 5 audited routes

## Spec Traceability Link
Add this comment directly above any linked `test.skip()` or `test.fixme()`:
```ts
// See defects/DEFECT-20261129-orangehrm-html-root-omits-lang-attribute-wcag-3-.md
```
