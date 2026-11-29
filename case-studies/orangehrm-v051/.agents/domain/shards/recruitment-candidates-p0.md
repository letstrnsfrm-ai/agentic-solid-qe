# Feature Shard: Admin opens Recruitment Candidates and navigates to Vacancies

- **Owner Squad:** `@org/unassigned`
- **Last Verified:** `2026-11-29`
- **Published Capabilities:** `RecruitmentCandidatesP0DataBuilder`, `ViewCandidatesSectionComponent`, `RecruitmentCandidatesP0Page`
- **Source Tape:** `.exploratory/tapes/recruitment-candidates-p0.json`

## Routes
- `/web/index.php/recruitment/viewRecruitmentModule`
- `/web/index.php/recruitment/viewCandidates`

## Component & API Client Candidates
- `ViewCandidatesSectionComponent`

## Observed Backend API Contracts
- `GET /` (Expected: `302`)
- `GET /web/index.php/auth/login` (Expected: `302`)
- `GET /web/index.php/dashboard/index` (Expected: `200`)
- `GET /web/index.php/core/i18n/messages` (Expected: `304`)
- `GET /web/index.php/recruitment/viewRecruitmentModule` (Expected: `302`)
- `GET /web/index.php/recruitment/viewCandidates` (Expected: `200`)
- `GET /web/index.php/pim/viewPhoto/empNumber/7` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/time-at-work` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/action-summary` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/shortcuts` (Expected: `200`)
- `GET /web/index.php/api/v2/buzz/feed` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/leaves` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/subunit` (Expected: `200`)
- `GET /web/index.php/api/v2/dashboard/employees/locations` (Expected: `200`)
- `POST /web/index.php/events/push` (Expected: `200`)
- `GET /web/index.php/api/v2/recruitment/candidates` (Expected: `200`)
- `GET /web/index.php/api/v2/admin/job-titles` (Expected: `200`)
- `GET /web/index.php/api/v2/recruitment/vacancies` (Expected: `200`)
- `GET /web/index.php/api/v2/recruitment/hiring-managers` (Expected: `200`)
- `GET /web/index.php/api/v2/recruitment/candidates/statuses` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/workweek` (Expected: `200`)
- `GET /web/index.php/api/v2/leave/holidays` (Expected: `200`)
- `GET /web/index.php/recruitment/viewJobVacancy` (Expected: `200`)
