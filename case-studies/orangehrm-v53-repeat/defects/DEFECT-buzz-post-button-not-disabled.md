# DEFECT: Buzz composer Post button is not disabled with empty text

- **Timestamp:** 2026-12-05T10:00:00Z (re-probed; first observed 28 Nov 2026)
- **Persona:** Admin (`UserBuilder.adminUser()`)
- **URL:** https://opensource-demo.orangehrmlive.com/web/index.php/buzz/viewBuzz
- **Severity:** Low

## 1. Summary
The Buzz composer's Post button carries no disabled state when the composer
text is empty, so nothing in the UI prevents submitting an empty post. The
button has no `disabled` attribute, no `aria-disabled`, and its class
(`oxd-button oxd-button--medium oxd-button--main`) is identical before
typing, after typing and after clearing the textarea.

## 2. Reproduction Steps
1. Navigate to Buzz (`/web/index.php/buzz/viewBuzz`) as Admin.
2. Click the "What's on your mind?" composer box to expand it.
3. Observe the Post button with the textarea empty.

## 3. Expected vs. Actual Behaviour
- **Expected:** Post is disabled (or otherwise non-submittable) while the composer text is empty.
- **Actual:** Post is rendered enabled with empty text. Whether clicking it
  submits an empty post was deliberately NOT probed — submitting would
  create a post on the shared public demo feed.

## 4. Evidence & Diagnostics
- DOM probe 28 Nov 2026 (v1 case study): no `disabled`, no
  `aria-disabled`, class unchanged across empty/typed/cleared states.
- Re-probed 5 Dec 2026 (probe-1 `live-state-2026-12-05.json`):
  `buzzPostDisabledEmpty: false`, 4 posts in the feed.
- The covering test is recorded as an explicit skip in
  `tests/buzz/buzz.spec.ts` ("composer opens and Post is disabled with
  empty text"), referencing this file. The composer is instead exercised
  by the discard test (type unique text, navigate away, verify it was
  never posted) — no post is ever created.
