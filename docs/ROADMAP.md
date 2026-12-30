# `agentic-solid-qe` Roadmap (Post-`v1.0.0-rc.1`)

**Date:** 30 December 2026  
**Scope:** `agentic-solid-qe` core only (`v1.0.0-rc.1` baseline)  
**Target Reader:** Engineering leaders / CTOs evaluating ROI, risk reduction, and maintenance TCO  
**Strategic Wedge:** Enterprise maintenance & self-healing (50–100+ tests). Small/greenfield suite overhead (e.g., Mealie 10-test `+305.6%` tokens) is documented honestly as a boundary.

All phases are **outcome-gated** (no artificial calendar dates). Living proof stays inside `case-studies/` and [`docs/benchmarks.md`](benchmarks.md). Default GitHub Actions CI remains deterministic-only; live LLM-seat proofs run manually on a workstation with a logged-in CLI seat.

---

## 1. Starting Point (`v1.0.0-rc.1`)

- **Proven live:** Cross-app Docker proof on Vikunja `v2.9.1` and Mealie `v2.8.0` ([`case-studies/v1-rc1-live-proof/REPORT.md`](../case-studies/v1-rc1-live-proof/REPORT.md)) — 2/2 deterministic synonym heals (`confidence: 0.9`), fail-closed `HTTP 500` defect logging, adversarial Assertion Guard byte-identical rollback, Tier-1 `evolve` apply/rollback, and `test:e2e` **53/53** green.
- **Explicit GA gap:** Scenario `V3a` (novel rename `Create a token` → `Mint API Credential`) used a scripted `CORTEX_AGENT_CMD` fixture because no external LLM CLI seat (`claude`, `codex`, `gemini`, `copilot`, `agy`) was installed on the proof runner.
- **Environment pinning note:** [`case-studies/mealie-ab-benchmark/docker-compose.yml`](../case-studies/mealie-ab-benchmark/docker-compose.yml) pins `ghcr.io/mealie-recipes/mealie:v2.8.0`, [`case-studies/odoo/docker-compose.yml`](../case-studies/odoo/docker-compose.yml) pins `odoo:18.0`, and [`case-studies/vikunja/docker-compose.yml`](../case-studies/vikunja/docker-compose.yml) pins `vikunja/vikunja:${VIKUNJA_VERSION:-v2.9.1}` (PR #159) so `v1.1` upgrade runs can swap explicit `old` and `new` release tags cleanly.
- **Current cost baseline (Mealie A/B, `n=1` directional):** 10-test greenfield favors vanilla (`+305.6%` tokens); 111-test maintenance favors `agentic-solid-qe` (`−14.5%` total tokens, `−0.1%` non-cached, `+15.4%` slower wall-clock).

---

## 2. Now — `v1.0.0` GA (Tight Exit Gate)

**Goal:** Close the `v1.0.0-rc.1` honesty boundary and eliminate minor release/docs drift without expanding scope.

| Work Item | Target | Status / Exit Criteria |
| :--- | :--- | :--- |
| Fix pre-release tag handling in release workflow | [`.github/workflows/release.yml`](../.github/workflows/release.yml) | **Done (PR #158):** Accepts valid SemVer pre-release tags safely and uses `--prerelease` instead of `--latest` for pre-releases (`generate-release-notes.mjs` continues skipping automatic pre-release publishing unless opted in) |
| Sync stale version pins & doc headers | [`README.md`](../README.md), [`docs/dark-factory.md`](dark-factory.md) | **Done (PR #158):** Install pins aligned to `v1.0.0-rc.1` (bump to `v1.0.0` at GA); evergreen manual title |
| Live `V3a` novel-drift repair with 1 primary local LLM CLI seat (e.g. `claude` or `gemini`) | [`case-studies/v1-rc1-live-proof/REPORT.md`](../case-studies/v1-rc1-live-proof/REPORT.md), [`docs/benchmarks.md`](benchmarks.md) | **Pending local CLI seat:** `cortex goal run --mode dim` passes `3/3` soak with `oraclesVerified: ["tok-1"]`, zero assertion weakening, and raw transcript/telemetry recorded |
| Cut `v1.0.0` GA release | GitHub tag + release notes | All deterministic checks (`typecheck`, `audit:solid`, `validate:tapes`, `test:engine`, `test:e2e`) green; GA tag published with honest boundaries preserved |

---

## 3. Next — `v1.1` (CTO-Credible Real App-Upgrade Proof + Surface Freeze)

**Goal:** Replace proxy-mutated button-label proofs with a **paired A/B real upstream version-bump study** on **Vikunja** (`old tag → new tag`), comparing `agentic-solid-qe` against steel-man vanilla Playwright under identical prompts and runtime.

### Mandatory Failure-Class Matrix (Vikunja Old → New Tag)
1. **Genuine upstream version-bump breaks** (organic UI/API changes between pinned release tags — not synthetic proxy renames).
2. **DOM structure, locator strategy, and multi-step flow changes** (beyond text labels).
3. **Form validation, error messaging, and state/data contract shifts.**
4. **Auth/session expiry, RBAC, and dynamic SPA timing/hydration churn.**
5. **False-heal prevention:** real or injected app regressions vs. intentional UI redesigns (verifying defects are filed rather than silently healing broken behavior).

### Companion Hygiene in `Next`
- **Feature freeze:** No new top-level features; maintain the script tier inventory below to prepare pruning in `Later`.
- **Executive-ready report format:** Combine [`scripts/effectiveness-report.mjs`](../scripts/effectiveness-report.mjs) and [`scripts/time-to-first-green.mjs`](../scripts/time-to-first-green.mjs) output into a single CTO summary inside `case-studies/vikunja/` with methodology, variance, and limits.

### Current Progress & Exit Criteria (`v1.1`)
- **Arm A baseline complete (PR #162):** Vikunja `2.8.0 → 2.9.1` in-place upgrade ran in [`case-studies/vikunja/UPGRADE-REPORT.md`](../case-studies/vikunja/UPGRADE-REPORT.md) with `0%` false-heal rate and all 3 discovered repo/suite bugs fixed + regression-tested.
- **Remaining:** Paired `n=1` Arm B (steel-man vanilla Playwright) vs Arm A re-run using the same single primary local LLM CLI seat (with honest variance disclaimers), published in `case-studies/vikunja/` and summarized in [`docs/benchmarks.md`](benchmarks.md).
- **False-heal / false-green rate = `0%`** across all intentional regression checks.
- **Documented intervention delta:** Exact count of manual/agent interventions, wall-clock time, and total `$` (cached + non-cached tokens) for `agentic-solid-qe` vs. steel-man vanilla Playwright across all 5 failure classes.
- Any real bugs discovered in `agentic-solid-qe` during the upgrade fixed with deterministic CI regression tests.

---

## 4. Later — `v1.2+` (Cross-App Depth, Cost/Speed & Compounding)

Sequenced **after** `v1.1` lands (**lead milestone: #1** — 50–100+ test TCO & speed optimization):

1. **50–100+ test cost & speed optimization (Lead `v1.2` milestone):** Attack the Mealie 111-test gap (`−0.1%` non-cached tokens, `+15.4%` wall-clock slower than vanilla) so TCO wins on non-cached spend and CI runtime too.
2. **Cross-app upgrade-drift expansion:** Repeat the paired upgrade protocol on **Mealie** (`v2.8.0` → newer tag) and **Odoo** (`18.0` → newer tag).
3. **Mutation / fault-injection defect-yield harness:** Reusable suite systematically injecting UI drift and backend/logic regressions to measure defect yield `%` and false-green `%` reproducibly.
4. **Tier-2 `cortex evolve` compounding proof:** Multi-session live proof demonstrating measurable retry/token/intervention reduction over time (with rollback safety).
5. **CLI & skill surface pruning:** Consolidate or deprecate low-value scripts from the 28-script inventory below.
6. **npm registry publishing:** Move off `github:` tag installs with a clean SemVer upgrade path (post-`v1.1`).
7. **Standalone cloud verdict upload (`cortex goal report`):** Add when `agentic-solid-qe-cloud` returns to active scope (currently `runner-daemon.mjs`-only).

---

## 5. Headline KPI Scorecard (CTO Lens)

Missing data is always reported as a data gap, never defaulted to zero.

| KPI | Why CTOs Care | Target / Direction |
| :--- | :--- | :--- |
| **False-heal / false-green rate** | Risk of shipping broken builds silently | **`0%`** hard floor |
| **Maintenance interventions / upgrade** (vs. vanilla) | Engineering hours saved per release | Lower than steel-man vanilla arm |
| **Defect yield `%`** (actionable defect reports) | Real bug-catching effectiveness | High & improving vs. baseline |
| **Total `$/run` & CI wall-clock** (50–100+ tests) | Predictable compute + LLM TCO | Beat vanilla on total + non-cached tokens; close `+15.4%` wall-clock gap |
| **Time-to-first-green** | Onboarding friction for new repos/teams | Measured & decreasing across onboarding runs |

---

## 6. Top-Level Script Inventory (28 `scripts/*.mjs` Files)

Feature-freeze classification supporting `v1.1` stability and `v1.2+` pruning. (`goal`, `promote`, `evolve`, `learn`, `ontology`, `reuse`, and `ci-summary` live under `scripts/lib/` and route via `sync-skills.mjs`.)

| Tier | Scripts | Policy |
| :--- | :--- | :--- |
| **Core (17)** | `analyze-coverage.mjs`, `audit-solid.mjs`, `build-domain-graph.mjs`, `build-system-map.mjs`, `compile-tape.mjs`, `context-pack.mjs`, `explore-session.mjs`, `export-auth-state.mjs`, `heal-drift.mjs`, `impact-graph.mjs`, `orchestrate.mjs`, `sync-skills.mjs`, `system-map-reporter.mjs`, `tape-cli.mjs`, `upgrade-framework.mjs`, `validate-tapes.mjs`, `verify-fast.mjs` | Active hardening & proof fixes only during `v1.1` |
| **Proof & Diagnostics (3)** | `effectiveness-report.mjs`, `self-test.mjs`, `time-to-first-green.mjs` | Active for `v1.1` KPI reporting & regression gates |
| **Release / Maintainer (1)** | `generate-release-notes.mjs` | Maintainer-only release automation |
| **Frozen / Maintenance-Only (7)** | `dotnet-enterprise-analyzer.mjs`, `legacy-test-migrator.mjs`, `migrate-skill.mjs`, `migration-wave-factory.mjs`, `auth-vault.mjs`, `report-cloud.mjs`, `runner-daemon.mjs` | No new feature work; security/bug fixes only until re-scoped |

---

## 7. Explicitly Frozen / Non-Goals

| Item | Status | Reason |
| :--- | :--- | :--- |
| Legacy migration tooling (`dotnet-enterprise-analyzer.mjs`, `legacy-test-migrator.mjs`, `migration-wave-factory.mjs`, `migrate-skill.mjs`) | **Frozen / Maintenance-only** | Keeps focus on enterprise maintenance & self-healing proof |
| `agentic-solid-qe-benchmark` repo (`v0.44`–`v0.56` snapshot) | **Frozen / Archive (link out)** | Living proof stays consolidated in `agentic-solid-qe/case-studies/` |
| `agentic-solid-qe-cloud` product work (Stripe, CI/CD, multi-runner) | **Out of scope** | Core reliability & proof precede scaling distribution |
| Small-suite (`~10` test) greenfield token optimization | **Explicit non-goal** | Honest boundary: vanilla wins greenfield; wedge is 50–100+ test maintenance |
| Live LLM API calls inside default GitHub Actions CI | **Explicit non-goal** | Keep CI deterministic, fast, and zero-secret |
