# Domain Memory Index (Global Context & Shard Router)

> **Scalability Rule (Hub-and-Spoke):** Keep this index file **≤ 150 lines (< 600 tokens)**. Store only global environment config, personas, and the **Feature Shard Index**. Load and append feature-specific rules and discovered quirks inside `.agents/domain/shards/<feature>.md`.

---

## 1. Global Environment & Target Application

- **Application Name:** Vikunja
- **Base URL:** `http://localhost:3456`
- **Custom Test ID Attribute:** `data-testid` (`testIdAttribute` in `playwright.config.ts`)
- **Session Mechanism:** Browser cookies / `localStorage` / `sessionStorage`

---

## 2. Global Personas (Mapped to `src/data/user.builder.ts`)

| Persona Key | Builder Method | Global Behaviour |
| :--- | :--- | :--- |
| `standard` | `UserBuilder.standardUser()` | Default authenticated user for P0 Golden Path flows. |
| `unauthenticated` | `N/A` | Anonymous visitor for public routes and auth redirect checks. |

---

## 3. Federated Domain & Feature Shard Index (Progressive Disclosure)

> **Agent Instruction:** Read **only** the shard(s) matching the route or feature under test. When discovering new behaviours, append them to the matching shard (or create a new `.agents/domain/shards/<feature>.md` ≤ 150 lines and register it below).

| Bounded Context / Feature | Owner Squad | Routes | Shard / Sub-Hub Path | Published Capabilities & Summary |
| :--- | :--- | :--- | :--- | :--- |
| **Authentication & Session Lifecycle** | `@qa/core` | `/login`, `/register` | `.agents/domain/shards/auth.md` | `AuthPage`, `LoginFormComponent`, `RegisterFormComponent`, `HeaderBarComponent`, `UserBuilder` |
| **Projects CRUD & Lifecycle** | `@qa/core` | `/projects`, `/projects/new`, `/projects/:id/settings/edit` | `.agents/domain/shards/projects.md` | `ProjectsPage`, `ProjectListComponent`, `ProjectFormComponent`, `ProjectBuilder`, `VikunjaApiClient` |
| **Tasks & Subtasks** | `@qa/core` | `/`, `/tasks/:id`, `/tasks/by/upcoming` | `.agents/domain/shards/tasks.md` | `TasksPage`, `TaskQuickAddComponent`, `TaskDetailComponent`, `TaskBuilder`, `VikunjaApiClient` |
| **Project Views (List, Kanban, Table, Gantt)** | `@qa/core` | `/projects/:id/:viewId` | `.agents/domain/shards/views.md` | `ViewsPage`, `ProjectViewsComponent`, `TaskQuickAddComponent`, `TaskBuilder` |
| **Labels Management** | `@qa/core` | `/labels` | `.agents/domain/shards/labels.md` | `LabelsPage`, `LabelsPanelComponent`, `LabelBuilder`, `VikunjaApiClient` |
| **Saved Filters** | `@qa/core` | `/filters/new`, `/projects/-2` | `.agents/domain/shards/filters.md` | `FiltersPage`, `FilterFormComponent`, `FilterBuilder`, `VikunjaApiClient` |
| **User Settings & NFR Baselines** | `@qa/core` | `/user/settings/general`, `/user/settings/api-tokens` | `.agents/domain/shards/settings.md` | `SettingsPage`, `UserSettingsComponent`, `SettingsBuilder`, `NfrBudgetBuilder` |
| **Teams Management** | `@qa/core` | `/teams`, `/teams/new`, `/teams/:id/edit` | `.agents/domain/shards/teams.md` | `TeamsPage`, `TeamsPanelComponent`, `TeamBuilder`, `TeamsApiClient` |

---

## 4. Memory Hygiene & Auto-Sharding Protocol

1. **Line Cap:** Neither `domain-memory.md` nor any `.agents/domain/shards/*.md` file may exceed **150 lines** (enforced by `npm run audit:solid`).
2. **Deduplication & Compaction:** Before appending to a shard, merge duplicate observations and remove outdated quirks.
3. **Auto-Splitting:** When a shard exceeds 120 lines, split it into sub-domain shards and update the table in Section 3.
