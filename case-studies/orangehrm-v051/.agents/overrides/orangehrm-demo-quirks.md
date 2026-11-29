# OrangeHRM Public Demo Quirks & Policies

**Scope:** route:/web/index.php/admin/viewSystemUsers, skill:01-cli-explorer
**Last Reviewed:** 2026-11-29

- OrangeHRM public demo resets shared DB periodically; always use `EmployeeSeeder` (`DELETE` teardown) for PIM tests.
- Keep Playwright workers `<= 2` with `navigationTimeout: 30_000` to avoid public demo rate-limit timeouts.
- Directory Reset autocomplete bug is tracked in `defects/DEFECT-20261129-directory-reset-fails-to-clear-employee-name-aut.md`.
