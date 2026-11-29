# Domain Memory Index (Global Context & Shard Router)

> **Scalability Rule (Hub-and-Spoke):** Keep this index file **≤ 150 lines (< 600 tokens)**. Store only global environment config, personas, and the **Feature Shard Index**. Load and append feature-specific rules and discovered quirks inside `.agents/domain/shards/<feature>.md`.

---

## 1. Global Environment & Target Application

- **Application Name:** OrangeHRM
- **Base URL:** `https://opensource-demo.orangehrmlive.com`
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
| **Admin opens Directory and executes Search** | `@org/unassigned` | `/web/index.php/directory/viewDirectory` | `.agents/domain/shards/directory-search-p0.md` | Auto-seeded from `directory-search-p0.json` |
| **Admin opens Recruitment Candidates and navigates to Vacancies** | `@org/unassigned` | `/web/index.php/recruitment/viewRecruitmentModule`, `/web/index.php/recruitment/viewCandidates` | `.agents/domain/shards/recruitment-candidates-p0.md` | Auto-seeded from `recruitment-candidates-p0.json` |
| **Admin opens Leave List and navigates to My Leave** | `@org/unassigned` | `/web/index.php/leave/viewLeaveModule`, `/web/index.php/leave/viewLeaveList` | `.agents/domain/shards/leave-list-p0.md` | Auto-seeded from `leave-list-p0.json` |
| **Admin opens PIM Employee List and navigates to Add Employee** | `@org/unassigned` | `/web/index.php/pim/viewPimModule`, `/web/index.php/pim/viewEmployeeList` | `.agents/domain/shards/pim-employees-p0.md` | Auto-seeded from `pim-employees-p0.json` |
| **Admin searches System Users by username Admin** | `@org/unassigned` | `/web/index.php/admin/viewAdminModule`, `/web/index.php/admin/viewSystemUsers` | `.agents/domain/shards/admin-users-p0.md` | Auto-seeded from `admin-users-p0.json` |
| **Authenticated Admin sees Dashboard heading and Quick Launch widgets** | `@org/unassigned` | `/web/index.php/dashboard/index` | `.agents/domain/shards/dashboard-widgets-p0.md` | Auto-seeded from `dashboard-widgets-p0.json` |
| **Admin user logs in and reaches Dashboard** | `@org/unassigned` | `/web/index.php/auth/login` | `.agents/domain/shards/orangehrm-login-p0.md` | Auto-seeded from `orangehrm-login-p0.json` |
| **OrangeHRM Landing** | `@org/qe-core` | `/` | `.agents/domain/shards/orangehrm-landing.md` | Auto-discovered feature shard |

---

## 4. Memory Hygiene & Auto-Sharding Protocol

1. **Line Cap:** Neither `domain-memory.md` nor any `.agents/domain/shards/*.md` file may exceed **150 lines** (enforced by `npm run audit:solid`).
2. **Deduplication & Compaction:** Before appending to a shard, merge duplicate observations and remove outdated quirks.
3. **Auto-Splitting:** When a shard exceeds 120 lines, split it into sub-domain shards and update the table in Section 3.
