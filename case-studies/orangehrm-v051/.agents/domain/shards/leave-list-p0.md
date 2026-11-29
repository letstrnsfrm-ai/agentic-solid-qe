# Feature Shard: Admin opens Leave List and navigates to My Leave

- **Owner Squad:** `@org/unassigned`
- **Last Verified:** `2026-11-29`
- **Published Capabilities:** `LeaveListP0DataBuilder`, `ViewLeaveListSectionComponent`, `LeaveListP0Page`
- **Source Tape:** `.exploratory/tapes/leave-list-p0.json`

## Routes
- `/web/index.php/leave/viewLeaveModule`
- `/web/index.php/leave/viewLeaveList`

## Component & API Client Candidates
- `ViewLeaveListSectionComponent`

## Observed Backend API Contracts
- `GET /` (Expected: `302`)
- `GET /web/index.php/auth/login` (Expected: `302`)
- `GET /web/index.php/dashboard/index` (Expected: `200`)
- `GET /web/index.php/core/i18n/messages` (Expected: `304`)
- `GET /web/index.php/leave/viewLeaveModule` (Expected: `302`)
- `GET /web/index.php/leave/viewLeaveList` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/7` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/time-at-work` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/action-summary` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/shortcuts` (Expected: `200`)
- `GET /web/index.php/api/v2/buzz/feed` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/leaves` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/subunit` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/locations` (Expected: `200`)
- `POST /web/index.php/events/push` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/employees/leave-requests` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/leave-periods` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/workweek` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/leave-types` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/holidays` (Expected: `200`)
- `GET /web/index.php/leave/viewMyLeaveList` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/leave-requests` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/leave-types/eligible` (Expected: `200`)
