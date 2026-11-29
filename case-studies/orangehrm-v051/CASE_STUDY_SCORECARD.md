# `agentic-solid-qe` v0.51.0 — Clean-Room 100-Test Case Study Scorecard

> **Target App:** OrangeHRM OS Public Demo (`https://opensource-demo.orangehrmlive.com`)
> **Adopter Workspace:** `/home/antigravity/orangehrm-v051-case-study` (initialized cleanly via v0.51.0 CLI, zero copying from `case-studies/orangehrm`)
> **Framework Fix Branch:** `fix/v051-case-study-findings` in `letstrnsfrm-ai/agentic-solid-qe`

## 1. Wave Progress (Target: 100 Tests)

| Wave | Scope | Tests Added | Cumulative | Status |
| :--- | :--- | ---: | ---: | :--- |
| **Stage 0** | `init`, `--bootstrap --discover-shards`, auth `storageState`, `verify` baseline | 3 | 3 | ✅ Complete |
| **Wave 1** | `@p0` vertical slices (Auth, Dashboard, Admin, PIM) + passive NFR `runtimeGuard` + `OrangeHrmApiClient` + `EmployeeSeeder` | 17 | 20 | ✅ Complete |
| **Wave 2** | Leave, Time, Recruitment, My Info + `mergeTests` modular fixtures + `leave-list-p0` & `recruitment-candidates-p0` tapes | 25 | 45 | ✅ Complete |
| **Wave 3** | Performance, Directory, Claim, Buzz, Admin Lookups + `directory-search-p0` (`mergeTests` `#78` live proof) + `cortex triage` defect | 25 | 70 | ✅ Complete |
| **Wave 4** | `@a11y` (5), `@perf` (5), `@security` (4) via `npm run test:nfr` + `@api-contract` REST v2 matrix (6) | 20 | 90 | ✅ Complete |
| **Wave 5** | Final 10 tests (Admin Org, Maintenance Gate, Support) + `cortex heal`, `cortex impact`, `cortex map`, `cortex ci-init`, `cortex report --dry-run` + PR #93 | 10 | **100** | ✅ Complete |

## 2. v0.51.0 Claims Verification Matrix

| Claim / Capability | Status | Evidence / Notes |
| :--- | :--- | :--- |
| Clean `cortex init` & zero-fail `verify --with-engine` in adopter repo | ⚠️ Partial → ✅ Fixed | `verify --with-engine` passed 65/65 out of the box; **#85** & **#89** fixed (`playwright.config.ts` baseURL + missing NFR npm scripts). |
| `cortex orchestrate --bootstrap --discover-shards` | ✅ Verified | Runs cleanly (`BOOT \| discovered:0` on unauth Vue SPA login redirect, seeds `orangehrm-landing` shard). |
| `cortex orchestrate --loop --compact` + `GATE_OPTIONS` | ✅ Verified | ~107 tok compact blueprint + structured `GATE_OPTIONS`. |
| `cortex context` (`≤ 400` tok packs) | ✅ Verified | `cortex orchestrate --context --route /` returned ~100 tok pack. |
| `cortex explore` (`start`/`batch`/`capture`/`checkpoint`/`finish`) | ⚠️ Partial → ✅ Fixed | Live `start`/`batch`/`refresh`/`checkpoint`/`--auth`/`finish` + auto-redaction + API capture worked! **#86, #87, #88** fixed & proven live. |
| `cortex tape` (`list`/`show`/`clone`/`patch` `--set-data`) | ✅ Verified | Cloned `orangehrm-login-p0` → `orangehrm-login-invalid`, patched steps/expects/`--set-data`, compiled & passed. |
| `cortex compile --apply` (SOLID TypeScript, DI fixtures, `mergeTests` `#78`, zero `expect()` in `src/`) | ✅ Verified | Compiled 8 vertical slices including live `mergeTests(base, moduleFixtures)` patching on `directory-search-p0` (`#78` proven!). |
| v0.51 Pit-of-Success Passive NFR `runtimeGuard` | ✅ Verified | Auto-attached on all 100 specs via `app.fixture.ts` (`{ auto: true }`). |
| v0.51 Fixture DI & Defect Traceability (`test.skip` ↔ `DEFECT-*.md`) Audit Gates | ✅ Verified | Fixture DI, Business Language, Secret Hygiene, DIP Magic String Ban, AND `test.skip` ↔ `DEFECT-*.md` traceability all verified live. |
| v0.51 `cortex triage --scaffold-defect` CLI | ✅ Verified | Scaffolded 3 genuine OrangeHRM 5.9 defect reports (1 functional, 1 a11y, 1 security). |
| `@api-contract` Client & Composable `StateSeederContract` | ✅ Verified | `OrangeHrmApiClient` (8 `@api-contract` tests passing in 11s) + `EmployeeSeeder` (`DELETE` auto-teardown). |
| `@a11y`, `@perf`, `@security` NFR coverage | ⚠️ Partial → ✅ Fixed | All 14 NFR tests (`npm run test:nfr`) passing & caught 2 real OrangeHRM defects (`html-has-lang`, missing `X-Frame-Options`). **#89, #91, #92** fixed! |
| Live Drift Healing (`cortex heal`) & Blast-Radius (`cortex impact`) | ✅ Verified | `cortex heal --dry-run` diagnosed simulated drift in 5 lines (`score=0.99`, `fanIn=2`, exact `loginButton` fix); `cortex impact` identified `TopbarComponent [SHARED fanIn=16]` with `CAP_EXCEEDED(10)`. |
| Dual-Persona `cortex map`, `cortex gaps`, `cortex ci-init`, `cortex report --dry-run` | ✅ Verified | `cortex map` generated 100-journey dashboard; `cortex report --dry-run` confirmed `solidPassed: true`, `violationCount: 0`, `budgetsPassed: true` (`agentsMd: 579/600`, `maxSkill: 495/500`, `maxRef: 774/800`). |

## 3. Framework Shortcomings Logged as GitHub Issues & Fixed

| Issue # | Wave Found | Summary | Why It's an Issue | Fix Status |
| :--- | :--- | :--- | :--- | :--- |
| [#85](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/85) | Stage 0 | `init` fails to replace `saucedemo.com` fallback in `resolveSafeBaseUrl()` | `init` prints `baseURL -> <target>` while silently leaving `saucedemo.com` in `playwright.config.ts`; tests without `.env` hit the wrong app. | ✅ Fixed (`ca4848b`) + regression test + synced |
| [#86](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/86) | Stage 0 | `cortex explore checkpoint save` drops all cookies (`cookies: 0`) in non-CDP headless sessions | Fallback `eval` only read `localStorage`/`sessionStorage` and hardcoded `cookies: []`, breaking `<1s` checkpoint resume on all cookie-authenticated apps (`HttpOnly` sessions). | ✅ Fixed (`a195ce8`) + regression test + synced |
| [#87](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/87) | Wave 1 | `parseSnapshotRefs()` computes unnamed role `nth` using nameless-only count instead of total role count | Playwright `getByRole(role).nth(N)` indexes across *all* (named + unnamed) elements of that role; counting only nameless elements caused compiled specs to type into the Sidebar Search box (`nth(0)`) instead of the Username filter (`nth(1)`). | ✅ Fixed (`1a9514b`) + regression test + synced |
| [#88](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/88) | Wave 1 | `finalizeDraftTape()` prepends synthetic `goto` without shifting `expectedStates[].afterStepIndex` | Inline assertions recorded right after opening a page (`afterStepIndex: 0`) stayed at `0` while steps shifted `+1`, so `compile-tape` emitted `expect().toBeVisible()` *before* `page.open()`. | ✅ Fixed (`537877a`) + regression test + synced |
| [#89](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/89) | Wave 2 | `mergeConsumerPackageJson()` omits `test:a11y`, `test:perf`, `test:security`, `test:nfr` scripts referenced by skills | Both `04-ci-pipeline/SKILL.md` and `01-cli-explorer/references/charter-nfr.md` tell adopters to run `npm run test:nfr`, which failed with `Missing script: "test:nfr"`. | ✅ Fixed (`6532b99`) + regression test + synced |
| [#90](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/90) | Wave 3 | `README.md` (`#v0.48.0`) & 3 skill onboarding/migration references (`#v0.45.0`) pin stale install tags | Agents/adopters following skill onboarding install 6-minor-versions-old releases missing v0.50/v0.51 features. | ✅ Fixed (`a459d2b`) + synced |
| [#91](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/91) | Wave 4 | `audit:solid` CI Tagging Rule rejects dedicated NFR specs tagged `@a11y`, `@perf`, `@security`, `@nfr`, `@visual` | Skills (`04-ci-pipeline`, `charter-nfr.md`) explicitly instruct tagging NFR specs with `@a11y`/`@perf`/`@security`/`@nfr`, yet `audit-solid.mjs` failed them as missing CI tags. | ✅ Fixed (`00a5695`) + regression test + synced |
| [#92](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/92) | Wave 4 | `verify-fast.mjs` truncates failed static stage output from head (`.slice(0, 2000)`), hiding `❌` errors behind `⚠️` warnings | With 10+ hygiene warnings, `verify:fast` chopped off the entire `❌ SOLID Architecture Audit Failed:` section, forcing an extra turn to re-run `audit:solid`. | ✅ Fixed (`00a5695`, PR #93) + synced |
| [#95](https://github.com/letstrnsfrm-ai/agentic-solid-qe/issues/95) | v0.51.1 Phase 2 | `cortex tape patch` lacked `--bind-entity`, `--bind-action`, `--bind-transition`, `--bind-invariant` flags | `01-cli-explorer/SKILL.md` and `session-tape.schema.json` both specify ontology tape bindings via `cortex tape patch`, yet `scripts/tape-cli.mjs` had zero flags for them, leaving ontology coverage stuck at `0/N`. | ✅ Fixed (`e84b9a9`, [PR #96](https://github.com/letstrnsfrm-ai/agentic-solid-qe/pull/96)) + modular helper + regression test + live-verified |

## 4. v0.51.1 Follow-Up Pillar Stress-Test (Phases 1–4)

| Phase | Pillar Tested | Status | Live Evidence in `orangehrm-v051-case-study` |
| :--- | :--- | :--- | :--- |
| **Phase 1** | **In-Place Upgrade (`cortex upgrade`)** | ✅ Verified | `npx cortex upgrade --check`, `--diff`, and `npx cortex upgrade` upgraded `0.51.0` → `0.51.1` (commit `247153f`) via HTTPS tarball fallback while preserving 100% of adopter specs, components, pages, tapes, and `.agents/domain/`. |
| **Phase 2** | **Operational QE Ontology** | ⚠️ Partial → ✅ Fixed | `cortex ontology --seed` inferred 14 entities, 16 links, 8 actions, 8 invariants; `--validate` passed. Filed & fixed **#95** ([PR #96](https://github.com/letstrnsfrm-ai/agentic-solid-qe/pull/96)): `cortex orchestrate --tape patch admin-users-p0 --bind-entity User --bind-action adminUsersP0 --bind-invariant inv-admin-users-p0` updated `ontology --gaps` (`entities=1/14`, `actions=1/8`, `invariants=1/8`) and `cortex impact --entity User` resolved `SPECS | tests/admin-users-p0.spec.ts`. |
| **Phase 3** | **Sharded Overrides (`.agents/overrides/`)** | ✅ Verified | Created `.agents/overrides/orangehrm-demo-quirks.md` (`**Scope:** route:/web/index.php/admin/viewSystemUsers, skill:01-cli-explorer`). Verified `--context --route /web/index.php/admin/viewSystemUsers` injected it, `--route /web/index.php/buzz/viewBuzz` excluded it, and `audit:solid` passed. |
| **Phase 4** | **Fully Autonomous Mode (`--autonomous`)** | ✅ Verified | Ran `start` → `step --skip-tests` → `quarantine --key shard:orangehrm-landing` → `step --skip-tests` (clean soft-pause + Check-In Digest when all remaining shards were quarantined) → `status` → `stop`. |

## 5. OrangeHRM App Defects / Demo Limits (`defects/DEFECT-*.md`)

| Defect ID | Module | Summary | Traceability |
| :--- | :--- | :--- | :--- |
| `DEFECT-20261129-directory-reset-fails-to-clear-employee-name-aut.md` | Directory | Clicking Reset in Directory does not clear typed Employee Name autocomplete text (`"Admin"` remains) | `test.skip` in `tests/directory/directory.spec.ts:29` |
| `DEFECT-20261129-orangehrm-html-root-omits-lang-attribute-wcag-3-.md` | Global (`@a11y`) | `<html>` omits `lang` attribute across all pages (WCAG 3.1.1 `html-has-lang` serious violation) | Linked in `src/data/wave4.builder.ts` |
| `DEFECT-20261129-orangehrm-http-responses-omit-x-frame-options-se.md` | Global (`@security`) | HTTP responses omit `X-Frame-Options` clickjacking header across all routes | Linked in `src/data/wave4.builder.ts` |
