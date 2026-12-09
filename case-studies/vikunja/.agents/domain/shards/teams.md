# Domain Shard: Teams Management

**Routes:** `/teams`, `/teams/new`, `/teams/:id/edit`
**API Endpoints:** `GET /api/v2/teams`, `POST /api/v2/teams` (201), `GET /api/v2/teams/:id`, `DELETE /api/v2/teams/:id` (204), `POST /api/v2/teams/:id/members` (201), `DELETE /api/v2/teams/:id/members/:username` (204), `GET /api/v2/users?q=<username>`

## Components & Builders
- `TeamsPage` (`src/pages/teams.page.ts`) -> `open()`, `openNew()`, `openDetail(teamId)`
- `TeamsPanelComponent` (`src/components/teams-panel.component.ts`) -> `createTeam(name)`, `openTeam(name)`, `addMember(username)`, `deleteCurrentTeam()`, `teamLink(name)`, `memberCell(username)`
- `TeamBuilder` (`src/data/team.builder.ts`) -> `standard(prefix)`, `emptyName()`
- `TeamsApiClient` (`src/api/teams.client.ts`) -> `createTeam`, `listTeams`, `getTeam`, `addMember`, `removeMember`, `deleteTeam`

## Discovered UI & API Quirks
- Clicking `CREATE A TEAM` navigates to `/teams/new` modal dialog with `textbox "Team Name"` and `button "CREATE"` (disabled while `Team Name` is empty).
- Submitting `CREATE` calls `POST /api/v2/teams` (201) and redirects to `/teams/:id/edit`.
- Team member autocomplete (`combobox "Type to search a user…"`) requires keystroke events (`pressSequentially`, not `fill`) to trigger `GET /api/v2/users?q=<query>`. Users with `discoverable_by_name: false` (e.g., `qacolleague`) require an exact username match (`qacolleague`) to appear as `[role="option"]`.
- Deleting a team via `button "Delete the team"` opens a confirmation dialog with `button "DO IT!"`, calls `DELETE /api/v2/teams/:id` (204), and redirects to `/teams`.
