# Feature Shard: Admin user logs in and reaches Dashboard

- **Owner Squad:** `@org/unassigned`
- **Last Verified:** `2026-11-29`
- **Published Capabilities:** `OrangehrmLoginP0DataBuilder`, `LoginSectionComponent`, `OrangehrmLoginP0Page`
- **Source Tape:** `.exploratory/tapes/orangehrm-login-p0.json`

## Routes
- `/web/index.php/auth/login`

## Component & API Client Candidates
- `LoginSectionComponent`

## Observed Backend API Contracts
- `GET /web/index.php/auth/login` (Expected: `200`)
- `GET /web/index.php/core/i18n/messages` (Expected: `200`)
- `POST /web/index.php/auth/validate` (Expected: `302`)
- `GET /web/index.php/dashboard/index` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/7` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/time-at-work` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/action-summary` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/shortcuts` (Expected: `200`)
- `GET /web/index.php/api/v2/buzz/feed` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/leaves` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/subunit` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/locations` (Expected: `200`)
- `POST /web/index.php/events/push` (Expected: `200`)
