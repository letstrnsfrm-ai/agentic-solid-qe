# Feature Shard: Admin opens Directory and executes Search

- **Owner Squad:** `@org/unassigned`
- **Last Verified:** `2026-11-29`
- **Published Capabilities:** `DirectorySearchP0DataBuilder`, `ViewDirectorySectionComponent`, `DirectorySearchP0Page`
- **Source Tape:** `.exploratory/tapes/directory-search-p0.json`

## Routes
- `/web/index.php/directory/viewDirectory`

## Component & API Client Candidates
- `ViewDirectorySectionComponent`

## Observed Backend API Contracts
- `GET /` (Expected: `302`)
- `GET /web/index.php/auth/login` (Expected: `302`)
- `GET /web/index.php/dashboard/index` (Expected: `200`)
- `GET /web/index.php/directory/viewDirectory` (Expected: `200`)
- `GET /web/index.php/core/i18n/messages` (Expected: `304`)
- `GET /web/index.php/pim/viewPhoto/empNumber/7` (Expected: `200`)
- `GET /web/index.php/api/v2/directory/employees` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/104` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/128` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/86` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/136` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/69` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/95` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/3` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/167` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/168` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/170` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/171` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/174` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/178` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/183` (Expected: `200`)
