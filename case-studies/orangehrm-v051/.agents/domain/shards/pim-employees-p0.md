# Feature Shard: Admin opens PIM Employee List and navigates to Add Employee

- **Owner Squad:** `@org/unassigned`
- **Last Verified:** `2026-11-29`
- **Published Capabilities:** `PimEmployeesP0DataBuilder`, `ViewEmployeeListSectionComponent`, `PimEmployeesP0Page`
- **Source Tape:** `.exploratory/tapes/pim-employees-p0.json`

## Routes
- `/web/index.php/pim/viewPimModule`
- `/web/index.php/pim/viewEmployeeList`

## Component & API Client Candidates
- `ViewEmployeeListSectionComponent`

## Observed Backend API Contracts
- `GET /` (Expected: `302`)
- `GET /web/index.php/auth/login` (Expected: `302`)
- `GET /web/index.php/dashboard/index` (Expected: `200`)
- `GET /web/index.php/core/i18n/messages` (Expected: `200`)
- `GET /web/index.php/pim/viewPimModule` (Expected: `302`)
- `GET /web/index.php/pim/viewPhoto/empNumber/7` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/time-at-work` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/action-summary` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/shortcuts` (Expected: `200`)
- `GET /web/index.php/api/v2/buzz/feed` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/leaves` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/subunit` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/locations` (Expected: `200`)
- `POST /web/index.php/events/push` (Expected: `200`)
- `GET /web/index.php/pim/viewEmployeeList` (Expected: `200`)
- `GET /web/index.php/api/v2/pim/employees` (Expected: `200`)
- `GET /web/index.php/api/v2/admin/employment-statuses` (Expected: `200`)
- `GET /web/index.php/api/v2/admin/job-titles` (Expected: `200`)
- `GET /web/index.php/api/v2/admin/subunits` (Expected: `200`)
- `GET /web/index.php/pim/addEmployee` (Expected: `200`)
