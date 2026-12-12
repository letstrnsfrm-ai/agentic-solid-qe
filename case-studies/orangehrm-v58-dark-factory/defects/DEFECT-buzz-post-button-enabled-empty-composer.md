# DEFECT: Buzz Post button enabled with empty composer

- Severity: P3
- Module: Buzz (newsfeed)
- Status: open, known since v2 study; reconfirmed 12 Dec 2026 (v0.58.0 study probes + phase-2 interaction probe)
- Evidence: `scratch/exploration/probe-interactions-2026-12-12.log`,
  `scratch/exploration/probe-apply-2026-12-12.log` — Post button visible
  and enabled while composer text is empty (feed empty and populated states).
- Expected: Post disabled (or submission blocked with guidance) until the
  composer contains text/media.
- Actual: Post is enabled with an empty composer.
- Test traceability: `tests/buzz/buzz.spec.ts` asserts current behaviour
  with a reference to this file, so a fix surfaces as a failure to re-triage.
