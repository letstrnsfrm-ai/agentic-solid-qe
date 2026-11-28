# Feature Shard: OrangeHRM Core UI & Shared-Demo Invariants

- **Route:** `/web/index.php/dashboard/index`
- **Last Verified:** 2026-11-28
- **Owner:** OrangeHRM Case Study

## UI Primitives & Quirks
- **OXD Custom Dropdowns:** OrangeHRM uses Vue `.oxd-select-text` / `.oxd-select-option` widgets instead of native `<select>`. Use `Dropdown` or `SelectDropdown` (`implements StatelessHelperContract`).
- **Async Table Loading:** List views show `.oxd-loading-spinner` and settle rows asynchronously; always wait via `@shared/ui/table-settle` before reading row counts.
- **Shared Public Demo State:** Other testers mutate the Admin persona's name, delete seed employees, and post in Buzz concurrently. Never hardcode persona/employee names (`"John Mike Doe"`, `"Amelia Brown"`); read live state via `OrangeHrmSeeder` (`GET /web/index.php/api/v2/pim/employees`, `GET /web/index.php/api/v2/directory/employees`).

## Known Open Defects (`defects/`)
- `defects/DEFECT-20261128-recruitment-vacancy-filter-dropdown-shows-no-rec.md` — Vacancy UI dropdown empty despite API returning published vacancies.
- `defects/DEFECT-20261128-admin-add-user-empty-submit-validation-regressed.md` — Add User empty-submit validation dropped from 5 to 4 Required messages.
- `defects/DEFECT-20261128-buzz-post-button-remains-enabled-when-composer-t.md` — Buzz Post button enabled with empty text.
- `defects/DEFECT-20261128-pim-employee-list-renders-147-172-rows-on-one-pa.md` — PIM Employee List lacks pagination controls at 147–172 rows.
