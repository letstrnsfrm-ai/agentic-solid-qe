# Domain Memory Index (Global Context & Shard Router)

> **Scalability Rule (Hub-and-Spoke):** Keep this index file **≤ 150 lines (< 600 tokens)**. Store only global environment config, personas, and the **Feature Shard Index**. Load and append feature-specific rules and discovered quirks inside `.agents/domain/shards/<feature>.md`.

---

## 1. Global Environment & Target Application

- **Application Name:** OrangeHRM Agentic Coverage v0.58.0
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
| OrangeHRM demo quirks | case-study | all modules | `.agents/domain/shards/orangehrm-demo-quirks.md` | Shared-demo churn, oxd interaction patterns, validation invariants, claim/buzz/leave quirks |

---

## 4. Memory Hygiene & Auto-Sharding Protocol

1. **Line Cap:** Neither `domain-memory.md` nor any `.agents/domain/shards/*.md` file may exceed **150 lines** (enforced by `npm run audit:solid`).
2. **Deduplication & Compaction:** Before appending to a shard, merge duplicate observations and remove outdated quirks.
3. **Auto-Splitting:** When a shard exceeds 120 lines, split it into sub-domain shards and update the table in Section 3.
