# Vikunja v2.8.0 Field Proof & Hardening Case Study (`agentic-solid-qe` `v0.56.0`)

A from-scratch, black-box field proof of **`agentic-solid-qe` `v0.56.0`** (*First-Time-Right Tri-Layer Oracles, Edit-Ready `<= 400`-tok Context Packs, Semantic Invariant Cloning, Indexed `--pick` Gates & Passive CLI Token Telemetry*) executed against a fresh, self-hosted **Vikunja `v2.8.0`** (Vue 3 SPA + REST API v2 + SQLite) Docker instance (`vikunja/vikunja:latest`, digest `sha256:35d937baf3b5d5803bed6b9e11d007448b7b536df9e4346dc35551e1072636c3`).

---

## 1. Headline Results (Strict Enterprise Bar)

| Metric | Result |
| :--- | :--- |
| **Suite Scale** | **53 tests** (51 functional / API / RBAC / NFR specs + 2 persona auth setup steps) across **8 modules** (`auth`, `projects`, `tasks`, `views`, `labels`, `filters`, `settings`, `teams`) |
| **3 Consecutive Full Runs (`retries: 0`, `workers: 4`)** | **Run #1:** `53/53` (`1.8m`) · **Run #2:** `53/53` (`1.9m`) · **Run #3:** `53/53` (`1.8m`) → **159 / 159 (100.0%, 0 flakes, 0 retries)** |
| **Enterprise Test-Depth Score (`cortex gaps`)** | **`100 / 100`** (`shallow=4%` · `crud=38` · `neg=9` · `rbac=5` · `nfr=4` · `gaps=[none]`) |
| **SOLID & Quality Gate (`npm run verify:fast`)** | **`0` `audit:solid` findings**, **`0` `.audit-solid.json` suppressions**, **`0` assertion-quality violations** (`~2.5s`) |
| **Cold-Start Blind Subagent Proof (Module 8: Teams)** | **`392` tokens** (`cortex context --route /teams`, `37ms`), **6/6 tests passed (`retries: 0`)**, **0 `audit:solid` findings**, **0 leftover DB entities** |
| **Passive CLI Token Telemetry (`token-usage.jsonl`)** | **34 CLI calls** · **`4,465` total stdout tokens** · **`131` tokens/call average** (`context`: `392` tok/call, `verify:fast`: `78` tok/call, `orchestrate:compact`: `221` tok/call) |
| **Core Fixes Landed Live (PR #127)** | **10 Core hardening fixes** + **6 new regression tests** (`219/219` `test:engine`, `44/44` `test:e2e` across Tiers 1–7) |

---

## 2. Module Breakdown (51 Spec Tests + 2 Auth Setup = 53 Total)

| Module | Spec File | Tests | Key Coverage |
| :--- | :--- | :---: | :--- |
| **Auth Setup** | `tests/auth.setup.ts` | 2 | SPA-hydrated `.auth/standard.json` (`qaadmin`) & `.auth/admin.json` (`qacolleague`) with TTL cache |
| **1. Auth** | `tests/auth/auth.spec.ts` | 6 | Valid login (`POST /api/v2/login`), invalid password rejection, blank submit guard, unique registration + logout, protected route redirect, login↔register nav |
| **2. Projects** | `tests/projects/projects.spec.ts` | 8 | UI create (`POST /api/v2/projects` 201), empty title disabled guard, cancel flow, rename (`PUT` 200), delete (`DELETE` 204), list + Show Archived toggle, `@api-contract` CRUD + 404, multi-persona RBAC isolation |
| **3. Tasks** | `tests/tasks/tasks.spec.ts` | 9 | Overview quick-add, project list add + reload, empty title disabled guard, task detail + Back nav, mark done (`PATCH` 200), delete (`DELETE` 204), Upcoming due view, `@api-contract` priority CRUD, global quick search |
| **4. Project Views** | `tests/views/views.spec.ts` | 6 | 4-view switching (List/Gantt/Table/Kanban), Kanban bucket creation (`POST /buckets` 201), Table view rows, List Sort/Filters controls, dated Gantt timeline, Kanban→List roundtrip |
| **5. Labels** | `tests/labels/labels.spec.ts` | 5 | UI create (`POST /api/v2/labels` 201), empty title disabled guard, seeded list render, `@api-contract` create/list/delete, multi-persona private label RBAC isolation |
| **6. Saved Filters** | `tests/filters/filters.spec.ts` | 5 | UI create (`POST /api/v2/filters` 201), empty filter guard, default `My Open Tasks` view, `@api-contract` create/delete, seeded filter sidebar render |
| **7. Settings & NFR** | `tests/settings/settings.spec.ts` | 6 | General Settings display-name update + revert, API Tokens view, `@a11y` WCAG AA fallback DOM gate, `@perf` web vitals budget, `@security` hygiene baseline, `@nfr` zero horizontal layout overflow |
| **8. Teams *(Cold-Agent Blind Proof)*** | `tests/teams/teams.spec.ts` | 6 | Authored blind by a fresh cold-start subagent: UI create, empty name disabled guard, seeded list→detail, autocomplete add member (`qacolleague`), delete with confirmation, `@api-contract` CRUD |

---

## 3. Core Friction Surfaced & Fixed Live in PR #127

Every blocker encountered during the fix-as-you-go build was fixed directly in `agentic-solid-qe` and locked in with regression tests (`scripts/tests/v56-vikunja-field-hardening.test.mjs`):

1. **SPA Auth Setup Race & Rate-Limit Resilience (`scripts/lib/init-scaffolds.mjs`):** `auth.setup.ts` previously saved empty unauthenticated `.auth/*.json` on Vue/React SPAs because it did not wait for login inputs to hydrate or for post-login navigation, and re-logged in on every run. Fixed with visibility wait, transition `Promise.race`, and fresh `storageState` caching (`AUTH_STATE_MAX_AGE_MS`, `FORCE_AUTH_REFRESH=1`).
2. **`orchestrate --pick` Deterministic Allowlist & Word-Boundary Ellipsis (`scripts/lib/gate-options-compact.mjs`, `scripts/orchestrate.mjs`):** `--pick 1` failed on `npx cortex orchestrate --bootstrap --discover-shards`. Added safe deterministic `orchestrate` flags (`--bootstrap`, `--discover-shards`, `--ci-init`, `--context`, `--reuse`, `--verify`, `--loop`, `--heal-action`) + `context`/`reuse`/`ontology`/`learn` to the allowlist while blocking `--explore`/`--pick`/`--resume-gate`, and ellipsized long labels cleanly.
3. **Duplicate `expectedRoute()` / `expectedAriaSnapshot()` Builder Methods (`scripts/compile-tape.mjs`, `scripts/lib/compile-oracle-helpers.mjs`):** Eliminated `TS2393` duplicate method emissions in synthesized and extended Data Builders.
4. **Invalid `page.url.page()` & Missing `page` Fixture (`scripts/lib/compile-oracle-helpers.mjs`):** `toHaveURL` on `targetComponent === 'page'` now injects `page` and emits `await expect(page).toHaveURL(...)`.
5. **Correlated `MutationReceipt` Wrapping (`scripts/compile-tape.mjs`, `scripts/lib/compile-oracle-helpers.mjs`):** Triggering UI steps now wrap in `captureMutationReceipt(page, { urlPattern, method }, ...)` and assert `expect(mutationReceiptStepN.status).toBe(...)` instead of falling through to undefined `apiClient.executeRequest("/api/v1/resource")`.
6. **Same-Origin `goto` Route & DIP Magic-String Cleanliness (`scripts/lib/compile-oracle-helpers.mjs`):** Preserves pathnames from same-origin absolute URLs as `Page.open(routePath = ...)` defaults so compiled specs call `.open()` with zero DIP Magic String Ban findings.
7. **Post-Action `waitForUrl` & Stale Pre-Click ARIA Prevention (`scripts/explore-session.mjs`, `scripts/lib/oracle-synthesizer.mjs`):** Stamps live post-action `waitForUrl` (normalized to strip dynamic numeric/UUID IDs), skips stale pre-click `toMatchAriaSnapshot` when a submit navigated to a new route without a post-action snapshot excerpt, and filters `.webmanifest` static assets.
8. **Semantic Invariant Clone Hygiene (`scripts/lib/tape-semantic-clone.mjs`):** Strips inherited happy-path `waitForUrl` from cloned negative/boundary steps.
9. **Audit & CLI Ergonomics (`scripts/audit-solid.mjs`, `scripts/lib/audit-solid-rules.mjs`, `scripts/lib/verify-helpers.mjs`):** Exempts dynamically interpolated synthetic passwords (`Qe!${uniqueSuffix()}9A`) in Secret Hygiene Gate, recognizes domain-named `*Api` / `*ApiClient` fixtures in `[API/Seeder Advisory]`, and accepts positional `.spec.ts` arguments in `npx cortex verify`.

### Follow-Up Ergonomic Notes Observed by Cold-Start Subagent
- `cortex explore refresh --scope main` returns delta-only (`+0`) when `explore start` truncated `main` behind sidebar nav refs; a `--full` option or auto-printing scoped refs would remove the need to call `agent-browser snapshot -s main`.
- Adding a `type` (keystroke-by-keystroke) action to `cortex explore act` would streamline debounced autocomplete comboboxes like Vikunja's `Team Members` search.

---

## 4. How to Reproduce

```bash
# 1. Start self-hosted Vikunja v2.8.0
cd case-studies/vikunja
docker compose up -d

# 2. Create the three local QA personas inside the container
docker exec vikunja-sut /app/vikunja/vikunja user create --username qaadmin --email qaadmin@vikunja.local --password <your-pass>
docker exec vikunja-sut /app/vikunja/vikunja user create --username qacolleague --email qacolleague@vikunja.local --password <your-pass>
docker exec vikunja-sut /app/vikunja/vikunja user create --username qalogout --email qalogout@vikunja.local --password <your-pass>

# 3. Overlay this case study into a fresh `cortex init` workspace
npx cortex init /tmp/vikunja-repro --url http://localhost:3456 --name "Vikunja"
cp -r case-studies/vikunja/src/* /tmp/vikunja-repro/src/
cp -r case-studies/vikunja/tests/* /tmp/vikunja-repro/tests/
cp -r case-studies/vikunja/.agents/domain/* /tmp/vikunja-repro/.agents/domain/
cp -r case-studies/vikunja/.exploratory/tapes/* /tmp/vikunja-repro/.exploratory/tapes/
cp case-studies/vikunja/.env.example /tmp/vikunja-repro/.env  # fill in passwords

# 4. Run static gate + full zero-retry suite
cd /tmp/vikunja-repro
npm install --ignore-scripts && npx playwright install chromium
npm run verify:fast
npx playwright test --project=chromium --workers=4 --retries=0
```
