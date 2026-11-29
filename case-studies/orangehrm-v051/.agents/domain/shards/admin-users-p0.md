# Feature Shard: Admin searches System Users by username Admin

- **Owner Squad:** `@org/unassigned`
- **Last Verified:** `2026-11-29`
- **Published Capabilities:** `AdminUsersP0DataBuilder`, `ViewSystemUsersSectionComponent`, `AdminUsersP0Page`
- **Source Tape:** `.exploratory/tapes/admin-users-p0.json`

## Routes
- `/web/index.php/admin/viewAdminModule`
- `/web/index.php/admin/viewSystemUsers`

## Component & API Client Candidates
- `ViewSystemUsersSectionComponent`

## Observed Backend API Contracts
- `GET /` (Expected: `302`)
- `GET /web/index.php/auth/login` (Expected: `302`)
- `GET /web/index.php/dashboard/index` (Expected: `200`)
- `GET /web/index.php/core/i18n/messages` (Expected: `304`)
- `GET /web/index.php/admin/viewAdminModule` (Expected: `302`)
- `GET /web/index.php/admin/viewSystemUsers` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/7` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/time-at-work` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/action-summary` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/shortcuts` (Expected: `200`)
- `GET /web/index.php/api/v2/buzz/feed` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/leaves` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/subunit` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/locations` (Expected: `200`)
- `POST /web/index.php/events/push` (Expected: `200`)
- `GET /web/index.php/api/v2/admin/users` (Expected: `200`)
