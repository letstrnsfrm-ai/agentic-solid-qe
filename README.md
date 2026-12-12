# Agentic-SOLID-QE

[![Latest Release](https://img.shields.io/github/v/release/letstrnsfrm-ai/agentic-solid-qe?label=release&color=blue)](https://github.com/letstrnsfrm-ai/agentic-solid-qe/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Node.js >= 20.12](https://img.shields.io/badge/node-%3E%3D20.12.0-brightgreen.svg)](package.json)
[![Agents](https://img.shields.io/badge/agents-Antigravity%20%7C%20Claude%20Code%20%7C%20Copilot%20%7C%20Cursor%20%7C%20Windsurf-6e5494.svg)](#2-minute-quick-start)
[![Zero API Keys](https://img.shields.io/badge/zero%20API%20keys-100%25%20local%20%C2%B7%20no%20telemetry-0f766e.svg)](#enterprise-scale--optional-cortex-cloud)

**Turn your IDE's AI coding agent into a disciplined Playwright QA engineer.**

Don't manually run CLI commands to hunt for coverage gaps or write boilerplate tests — **let your LLM agent inside your IDE** (Antigravity, Claude Code, Copilot, Cursor, Windsurf) drive `agentic-solid-qe` (`cortex` / `asqe`) for you. You state the QE goal and approve review gates; your agent runs `cortex` under the hood to identify coverage and ontology gaps, explore live web apps, compile repeatable **SOLID Playwright TypeScript** suites (pages, SRP components, typed data builders, DI fixtures, passive NFR guards), separate real bugs from locator drift, and cut agent token burn by **76–95%** — with **zero LLM API keys** and **zero telemetry by default**.

[You vs. Your IDE Agent](#you-vs-your-ide-agent) · [2-Minute Quick Start](#2-minute-quick-start) · [What It Generates](#what-it-generates) · [100-Test Case Study](#real-world-proof-100-test-orangehrm-showcase) · [How It Works](#how-it-works) · [Core Capabilities](#core-capabilities) · [What to Ask Your Agent](#what-to-ask-your-ide-agent) · [Guardrails](#enforced-quality-token--security-guardrails) · [Enterprise & Cloud](#enterprise-scale--optional-cortex-cloud)

---

## You vs. Your IDE Agent

`cortex` is an **agent-first control plane**, not a CLI you have to memorize or run manually every day. After a one-time install, your IDE's LLM agent drives gap discovery, exploration, compilation, verification, and drift healing automatically:

| What You Do (QE / Engineer) | What Your IDE Agent Does Automatically (`cortex` under the hood) |
| :--- | :--- |
| Run a **one-time install** (`init` + `npm install`) in your repo | Bootstraps `baseUrl`, `.auth/<persona>.json`, route shards, and starter ontology |
| **State a QE goal in IDE chat** (e.g., *"Find our coverage gaps and add the highest-priority test"*) | Analyzes route & semantic ontology gaps (`cortex orchestrate`, `cortex gaps`), pulls a `≤ 400`-tok context pack, and presents ranked `GATE_OPTIONS` |
| **Approve or pick a gate option** (and complete any interactive MFA/CAPTCHA) | Explores the live app (`cortex explore`), records a Session Tape, compiles SOLID TypeScript (`src/` + `tests/`), and runs `verify:fast` until green |
| **Review PRs and filed defect reports** (`defects/DEFECT-*.md`) | Triages failures (`cortex triage` / `cortex heal`) — quarantining real regressions in `defects/` vs. healing safe locator drift — and configures sharded CI |

---

## 2-Minute Quick Start

### Step 1: One-Time Setup in Terminal

**Option A — Add to Your Own Repository (Non-Destructive):**

```bash
# Requires Node.js >= 20.12.0
npx --yes github:letstrnsfrm-ai/agentic-solid-qe#v0.58.0 init . \
  --url https://your-app-url.com \
  --name "Your App"

npm install
npx playwright install chromium
```

- **Non-destructive:** Merges `package.json` scripts & `bin.cortex`, `tsconfig.json` `@*` path aliases, and `.gitignore` without overwriting existing `src/` or `tests/`.
- **Legacy-safe:** Backs up pre-existing `AGENTS.md` / `.github/copilot-instructions.md` to `.agents/legacy-backups/`. Inside Java (`pom.xml` / `build.gradle`) or C# (`*.sln` / `*.csproj`) repos, auto-installs side-by-side in `e2e-playwright/`.

**Option B — Try the 60-Second SauceDemo Sandbox (`--demo`):**

```bash
mkdir asqe-demo && cd asqe-demo
npx --yes github:letstrnsfrm-ai/agentic-solid-qe#v0.58.0 init . --demo
npm install && npx playwright install chromium
```

### Step 2: Open Your IDE Agent & Let It Drive

From here on, **you don't need to run `cortex` commands manually**. Open your IDE's AI coding agent (Antigravity, Claude Code, GitHub Copilot, Cursor, or Windsurf) and pick **Guided Mode** (pauses at your review gates) or **Autonomous Mode** (runs a goal-locked loop with scheduled check-in digests):

- **Guided Mode (identify gaps & grow coverage 1 vertical slice at a time):**
  > *"Use `/agentic-solid-qe` (see `AGENTS.md`) to bootstrap this repo, identify our highest-priority coverage gaps, and grow Playwright coverage one vertical slice at a time."*
- **Autonomous Mode (goal-locked loop with check-in intervals):**
  > *"Use `/agentic-solid-qe` in autonomous mode with a 1h check-in interval to cover our core auth and checkout flows, quarantining any real regressions in `defects/` while progressing."*

### Day-2 Non-Destructive Upgrades

Ask your IDE agent:
> *"Use `/agentic-solid-qe` to check for framework upgrades, preview any config patches, and apply a non-destructive upgrade."*

*(100% preserves your domain shards, `.agents/overrides/`, `src/`, and `tests/`. Prefer running it in terminal? Run `npx cortex upgrade --check`, `npx cortex upgrade --diff`, and `npx cortex upgrade`.)*

---

## What It Generates

### 1. Declarative, SOLID Playwright Specs (Zero Inline Selectors, Zero `waitForTimeout`)

Compiled by your agent from a recorded Session Tape into [`tests/e2e-checkout.spec.ts`](tests/e2e-checkout.spec.ts) with fixture DI, typed Data Builders, and business-domain `test.step()`:

```ts
import { test, expect } from '@fixtures/app.fixture';
import { UserBuilder } from '@data/user.builder';
import { ProductBuilder } from '@data/product.builder';
import { CheckoutBuilder } from '@data/checkout.builder';

test.describe('Swag Labs End-to-End Checkout [@p0 @smoke @checkout]', () => {
  test('Standard persona completes full checkout with accurate tax @p0 @smoke', async ({
    loginPage, inventoryPage, checkoutPage,
  }) => {
    const standardUser = UserBuilder.standardUser();
    const backpack = ProductBuilder.backpack();
    const customer = CheckoutBuilder.defaultCustomer();
    const expected = CheckoutBuilder.backpackOrderSummary();

    await test.step('Authenticate as standard customer', async () => {
      await loginPage.open();
      await loginPage.loginAs(standardUser);
    });

    await test.step('Select product and proceed to checkout', async () => {
      await inventoryPage.catalog.addItemToCart(backpack.name);
      await inventoryPage.header.openCart();
      await checkoutPage.cart.proceedToCheckout();
    });

    await test.step('Submit customer details and verify totals with tax', async () => {
      await checkoutPage.form.submitCustomerInfo(customer);
      await expect(checkoutPage.summary.subtotalLabel).toContainText(expected.subtotalText);
      await expect(checkoutPage.summary.totalLabel).toContainText(expected.totalText);
    });
  });
});
```

### 2. Token-Compact Telemetry Your Agent Consumes Under the Hood

Instead of flooding your IDE agent's context window with raw logs and multi-file reads, `cortex` emits dense, structured gap reports and `GATE_OPTIONS` cards that your agent reads and translates into clear choices for you:

```text
# Executed automatically by your IDE agent:
$ npx cortex orchestrate --compact
CORTEX | Swag Labs (SauceDemo Reference Sandbox) (https://www.saucedemo.com) | Stage 2 — Persona, Boundary & Resilience Expansion
HEALTH | shards:3 (uncovered:0, stale:0) | tapes:2 (uncompiled:0) | specs:2 | legacy:0r/0t | fails:0 | ci:ok
NEXT   | /agentic-solid-qe -> npx cortex orchestrate --verify [auto:yes]
WHY    | Shards covered, tapes compiled, zero drift, CI ok. Operational QE Ontology reports 4 uncovered semantic gap(s).
GATE_OPTIONS | [1] (Recommended) Cover [P1] ontology invariant 'inv-checkout-requires-customer-info' on Order -> ...
             | [2] Clone 'saucedemo-e2e-checkout' into a @p1 boundary/negative variant via cortex tape clone -> ...

$ npm run audit:solid
✅ SOLID & Federated Brain Audit Passed (8 skills < 500 tokens, 1 root hub + 3 shard(s) <= 150 lines,
   6 components <= 150 lines, 3 pages, 2 specs verified against 31 Data Builder literals,
   ontology: 4 entities (7/10 transitions, 4/5 invariants)).
```

---

## Real-World Proof: 100-Test OrangeHRM Showcase

See a complete, clean-room enterprise suite inside this repository at [`case-studies/orangehrm/`](case-studies/orangehrm/README.md):

| Dimension | OrangeHRM OS 5.9 Reference Showcase ([`case-studies/orangehrm/`](case-studies/orangehrm/README.md)) |
| :--- | :--- |
| **Coverage** | **100 Playwright TypeScript tests** across **12 modules** (`14` spec files + `auth.setup.ts`) |
| **SOLID Architecture** | **13 Pages** (`≤ 250`L), **6 SRP Components** (`≤ 150`L), **4 Data Builders**, **DI fixtures** (`app.fixture.ts`) |
| **Seeding & NFRs** | Dynamic API client & `StateSeederContract` (`orangehrm.seeder.ts`) + passive **NFR `runtimeGuard`** & collectors |
| **Defect Traceability** | **4 structured defect reports** filed under `case-studies/orangehrm/defects/DEFECT-*.md` linked to explicit skips |
| **Candid Empirical Audit** | Full 3-run stability logs ([`RUN-SUMMARY.md`](case-studies/orangehrm/RUN-SUMMARY.md)) and unvarnished build report ([`orangehrm-hands-on-report.md`](case-studies/orangehrm/orangehrm-hands-on-report.md)) — including real friction findings that directly drove `v0.51` pit-of-success audit and triage hardening |

### Measured Token-Efficiency Highlights

Measured deterministically with [`scripts/audit-solid.mjs`](scripts/audit-solid.mjs) and [`scripts/lib/cli-output.mjs`](scripts/lib/cli-output.mjs):

- **`-76.6%` always-on prompt overhead:** `AGENTS.md` is **579 tokens** (down from `2,477`), keeping every agent turn lean.
- **`-93%` to `-95%` context-gathering cost:** `npx cortex context` packs matching shards, `src/` signatures, compact tapes, and blast-radius `IMPACT` into **1 call (`≤ 400` tok)** instead of 5–8 file reads (`~5,900` tok).
- **`-92.9%` coverage-gap reporting & `~90%+` test feedback savings:** `cortex gaps --compact` (**134 tok**, 5 lines) and `npm run verify:fast` (**~27 tok**, 1 line on pass; zero-ANSI excerpts on fail).

<details>
<summary><strong>Full Measured Token-Efficiency Table (10 Surfaces)</strong></summary>

| Surface | Before | Current (`v0.58.0`) | Reduction |
| :--- | ---: | ---: | ---: |
| `AGENTS.md` *(injected on every turn)* | 2,477 tok | **579 tok** | **-76.6%** |
| `.github/copilot-instructions.md` *(zero eager reference preloads)* | 922 tok | **497 tok** | **-46.1%** |
| Worst-case `references/*.md` topic load | 4,019 tok | **774 tok** *(avg 607 tok across 25 chunks)* | **-80.7%** |
| `cortex gaps --compact` | 1,883 tok (242L) | **134 tok (5L)** | **-92.9%** |
| `cortex compile --compact` *(dry-run)* | 773 tok (118L) | **137 tok (5L)** | **-82.3%** |
| `cortex orchestrate --compact` *(incl. ontology `GATE_OPTIONS`)* | multi-step manual triage | **371 tok (6L)** | **1-call routing** |
| `cortex ontology --gaps` | raw spec/shard scan | **198 tok (5L)** | **semantic index** |
| Multi-file context read (`domain-memory` + `graph` + shard + tape + `src/`) | ~5,900 tok (5–8 turns) | **334 tok in 1 call** (`≤ 400` tok budget) | **-93% to -95%** |
| Session Tape inspection & variant cloning (raw JSON + schema) | ~6,206 tok | **42 tok (`list`) / 454 tok (`show`)** + 1-call `clone`/`patch` | **-92.7%** |
| `npm run verify:fast` *(pass)* | verbose stream | **~27 tok (1L)** *(zero-ANSI failure excerpts on fail)* | **~90%+** |

</details>

---

## How It Works

**Operating Model:** **Human = Direction & Review** (states QE goals, approves scenario/triage/PR gates, completes interactive MFA/CAPTCHA). **Agent = Autonomous Executor** (routes commands and structured `GATE_OPTIONS` questions through `npx cortex orchestrate`).

```mermaid
flowchart LR
  H["Human QE Goal"] --> O["/agentic-solid-qe<br/>cortex orchestrate --loop --compact"]
  O --> B["Bootstrap & Ontology<br/>--bootstrap --discover-shards<br/>cortex ontology --seed"]
  B --> CTX["Scoped Context Pack<br/>--context (<=400 tok)"]
  CTX --> E["Live Exploration<br/>--explore (CDP resume + NFRs)"]
  E --> C["SOLID Compile & Variants<br/>--compile / --tape clone|patch"]
  C --> V["Fast Gate + Passive NFRs<br/>--verify [--fast]"]
  V -- "Fail" --> T["Triage & Heal<br/>cortex triage / cortex heal"]
  T -- "Real App / NFR Bug" --> D["defects/DEFECT-*.md<br/>(linked traceability)"]
  T -- "Safe UI / Auth Drift" --> V
  V -- "Pass" --> CI["Sharded CI & Dual-Persona Map<br/>--ci-init / cortex map"]
```

---

## Core Capabilities

| Problem in Ad-Hoc AI Test Automation | How `agentic-solid-qe` Solves It |
| :--- | :--- |
| **Token Burn & Context Rot** (giant prompts, raw DOM dumps, 10+ file reads per turn) | **5-Pillar Token Efficiency:** Lean `AGENTS.md` (`579` tok), `≤ 500`-tok progressive skills, `≤ 800`-tok lazy references & sharded `.agents/overrides/<topic>.md` team policies, 1-call `≤ 400`-tok `cortex context` packs, `cortex tape` DSL, pruned `-i` browser deltas, and failure-only `verify:fast`. |
| **Brittle, Unmaintainable Generated Specs** (inline selectors, `waitForTimeout`, `expect()` everywhere) | **Deterministic SOLID Compiler (`cortex compile`):** Generates SRP Components (`≤ 150`L), Pages (`≤ 250`L), zero `expect()` in `src/`, Fixture DI (`app.fixture.ts`), typed Data Builders, and contracts (`IdentifiableComponent`, `WizardStepContract`, `ApiClientContract`, `StateSeederContract`, `FlowContract`). |
| **Blind Route Coverage & Missing Business Rules** | **Operational QE Ontology & Dual-Persona Map:** `cortex ontology` models domain Entities, Actions, State Transitions, and Invariants (bound via `cortex tape patch --bind-*`), flags uncovered semantic gaps, and `cortex map` renders both an Engineering architecture graph and a Stakeholder business coverage view. |
| **Unfamiliar Company Domains & Exploration Risk** | **Human-in-the-Loop Domain Learning (`npx cortex learn`):** Runtime-enforced tiered safety policy (`observe-only` default, `sandbox-mutate`, `full-e2e`), headed watch + live note distillation (`cortex learn watch\|note`), gray-box OpenAPI (JSON/YAML)/PRD/HAR ingestion (`cortex learn ingest`), epistemic ontology provenance + hypotheses interview queue, and Day-2 contradiction feedback (`cortex heal --record-contradiction`, `cortex triage --dispute\|--from-anomalies`). |
| **Slow Re-Exploration of Deep Flows** | **Resume-First `cortex explore`:** Reuses existing specs (`--from-spec`), `<1s` browser checkpoints (`--checkpoint`), or API seeders (`--from-seed`) with batched actions, enterprise proxy/TLS support (`PLAYWRIGHT_PROXY`, `IGNORE_HTTPS_ERRORS`), and `--compile --verify --emit-seeder`. |
| **Missed Accessibility, Perf & Runtime Errors** | **Pit-of-Success Built-In NFRs (`src/shared/nfr/`):** Passive `runtimeGuard` automatically captures console errors, uncaught page errors, and 5xx responses on every test, paired with zero-`expect()` Accessibility (`axe-core` WCAG), Performance (FCP/LCP/CLS), and Security Hygiene collectors (`npm run test:a11y\|perf\|security\|nfr`). |
| **Flaky CI vs. Real Regressions** | **First-Class Triage (`cortex triage`) & Differential Healing (`cortex heal`):** Distinguishes **Real App/NFR Regressions** (`cortex triage --scaffold-defect` -> secret-redacted `defects/DEFECT-*.md` with enforced `test.skip` traceability, never weakening assertions) from **Safe Locator/Auth Drift** with shared-module blast-radius rollback. |
| **2,000+ Legacy Selenium / .NET Tests & 100-Engineer Repos** | **Wave Migration Factory & Federated Brain:** `cortex wave` migrates multi-`.csproj`/Maven Java & C# suites in verified micro-batches with an HTML N:1 Parity Dashboard; `cortex sync --squad <name>` partitions 100+ engineers into conflict-free squad hubs and `src/domains/<squad>/`. |

---

## 4 Adoption Tracks

For every track, **prompt your IDE agent** and review its gates — the agent drives the underlying `cortex` commands automatically:

1. **Greenfield / Single-App (5-Stage Coverage Ladder):** Ask `/agentic-solid-qe` to advance 1 vertical slice at a time while your agent manages the ladder under the hood:
   - **Stage 0 (Foundation):** Bootstraps `baseUrl`, `.auth/<persona>.json`, route shards, and starter `ontology.json` (`00-env-bootstrap`).
   - **Stage 1 (`@p0` Baseline):** Identifies uncovered shards, explores 1 `happy-path-baseline` vertical slice at a time, compiles SOLID TypeScript, and runs `verify:fast`.
   - **Stage 2 (`@smoke`/`@regression`):** Extends existing Session Tapes (`cortex tape clone|patch`) for personas, boundaries, state interruptions, ontology invariants, and NFRs.
   - **Stage 3 (Complex Enterprise):** Introduces conditional wizards (`WizardStepContract`), typed APIs (`ApiClientContract` + `AuthTokenBridge`), cross-portal handoffs, and composable `StateSeederContract`s.
   - **Stage 4 (CI & Day-2 Operations):** Generates sharded CI (`--ci-init`), renders the dual-persona `cortex map`, and runs continuous `cortex triage` / `cortex heal`.
2. **Existing Team Prompts, Rules & Helper Scripts (`/05-skill-migrator`):**
   > *"Use `/05-skill-migrator` to discover our legacy prompts, rules, and helper scripts, then migrate `./path/to/legacy-prompt-or-script` into a lean skill (`06-billing-seeder`) for the `billing` squad and verify."*

   *(Agent runs `cortex migrate` + `verify` under the hood)* — decomposes oversized `.cursorrules`, `CLAUDE.md`, prompts, and `.sh`/`.js`/`.ts`/`.py` helpers into `< 500`-tok skills, secret-redacted `references/`, Session Tapes, and `.agents/overrides/` policies.
3. **2,000-Test Enterprise Java & C#/.NET Legacy Migration (`/05-skill-migrator` + `cortex wave`):**
   > *"Use `/05-skill-migrator` to scan `../legacy-dotnet-suite` for the `motor-b2c` squad, scaffold shared Wave-0 seeders and flows, migrate in verified micro-batches of 5, and render the parity dashboard."*

   *(Agent runs `cortex wave --scan`, `--scaffold-wave0`, `--run --verify`, and `--dashboard` under the hood)* — handles Selenium `@FindBy`/`[FindsBy]`, God Page Object auto-splitting, `[OneTimeSetUp]`/`BaseTest`, SpecFlow/Reqnroll BDD, RestAssured/RestSharp/HttpClient APIs, and `@DataProvider`/`[TestCase]` builders.
4. **Multi-Squad Federated Brain (100+ Engineers) & Patterns A–D:**
   > *"Use `/agentic-solid-qe` to partition this repo into isolated federated squads for `motor-b2c` and `agent-portal`."*

   *(Agent runs `cortex sync --squad <name>` under the hood)* — isolates each squad in `.agents/domain/domains/<squad>/` and `src/domains/<squad>/`, supporting **Pattern A** (Conditional Wizards + `RelativeDateHelper`), **Pattern B** (`ApiClientContract` + `AuthTokenBridge`), **Pattern C** (Cross-Portal Multi-Actor Handoffs), and **Pattern D** (Composable `StateSeederContract` auto-teardown).

---

## What to Ask Your IDE Agent

Instead of manually running CLI commands to find gaps or expand coverage, give your IDE's LLM agent a plain-English QE goal. Your agent invokes the right `cortex` commands under the hood and pauses only when a human decision or review gate is needed:

| QE Goal | Example Prompt in Your IDE | What Your Agent Runs Under the Hood |
| :--- | :--- | :--- |
| **Identify coverage & ontology gaps** | *"Use `/agentic-solid-qe` to find our highest-priority route and business-rule coverage gaps and recommend what to test next."* | `cortex orchestrate --compact`, `cortex gaps --compact`, `cortex ontology --gaps` |
| **Grow coverage (1 vertical slice)** | *"Use `/agentic-solid-qe` to explore the next uncovered flow, compile it into SOLID Playwright code, and verify until green."* | `cortex context`, `cortex explore`, `cortex compile --apply`, `cortex verify --fast` |
| **Add boundary, negative & persona tests** | *"Use `/agentic-solid-qe` to extend our checkout coverage with negative validation and locked-out user variants."* | `cortex tape clone\|patch`, `cortex compile --apply`, `cortex verify --fast` |
| **Teach domain rules & safety guardrails** | *"Use `/agentic-solid-qe` to ingest our OpenAPI spec / PRD, configure exploration safety rules, and review domain hypotheses with me."* | `cortex learn safety\|ingest\|hypotheses\|watch` |
| **Triage failures & heal locator drift** | *"Use `/03-drift-healer` to triage our failing checkout tests — file real regressions in `defects/` and heal safe locator drift."* | `cortex triage`, `cortex heal --apply --verify-affected` |
| **Run autonomous coverage growth** | *"Use `/agentic-solid-qe` in autonomous mode to cover our core auth and billing flows with 1h check-in digests."* | `cortex orchestrate --autonomous start --goal ... --interval 1h` |
| **Set up sharded CI & coverage map** | *"Use `/04-ci-pipeline` to tag our suite, generate a sharded CI workflow, and render the dual-persona coverage map."* | `cortex orchestrate --ci-init`, `cortex map` |

### Under the Hood: CLI & Skill Reference (Agent, CI & Power-User Use)

<details>
<summary><strong>Full <code>cortex</code> CLI Reference (All 24 Subcommands — Invoked by Your Agent or CI)</strong></summary>

| Command | Purpose |
| :--- | :--- |
| `npx cortex init <dir> [--url <url> --name <name> --demo]` | Non-destructive install/scaffold into any repo (or SauceDemo `--demo` sandbox). |
| `npx cortex sync [--squad <sq>] [--org-brain <dir>]` | Syncs framework skills/scripts or scaffolds isolated multi-squad domain hubs & folders. |
| `npx cortex orchestrate [--loop --compact]` / `status` | Unified single entry point, Smart Auto-Drain loop, `GATE_OPTIONS`, and `--resume-gate`. |
| `npx cortex orchestrate --autonomous <start\|loop\|step\|resume\|status\|stop\|quarantine>` | Goal-locked autonomous QE mode (`--goal`, `--focus`, `--routes`, `--interval 30m\|1h\|2h`) with live `AUTO-DECISION` logs, defect quarantine, and check-in digests. |
| `npx cortex context [--route\|--squad\|--tape\|--spec\|--file\|--entity\|--action]` | Single-call `≤ 400`-tok scoped Context Pack (shards, `src/` signatures, tape DSL, ontology, and blast-radius `IMPACT`). |
| `npx cortex impact [--file <path>\|--base <ref>\|--specs-only]` | Fixture-aware blast-radius & affected-spec analyzer distinguishing shared components/builders from isolated pages. |
| `npx cortex ontology [--gaps\|--validate\|--seed\|--apply]` | Operational QE Ontology CLI: infers, validates, patches (with epistemic provenance & `environmentContract`), and reports semantic gaps. |
| `npx cortex learn safety\|watch\|note\|ingest\|hypotheses\|feedback\|status` | Human-in-the-loop domain learning: tiered safety policies, Playwright watch/HAR distillation, OpenAPI/PRD ingest, hypotheses interview & Day-2 contradiction capture. |
| `npx cortex tape list\|show\|clone\|patch [--set-data] [--bind-entity\|--bind-action\|--bind-transition\|--bind-invariant]` | Inspects, clones, patches, and ontology-binds v1 Session Tapes and Data Builders without reading raw JSON. |
| `npx cortex explore start\|act\|batch\|capture\|checkpoint\|actor\|finish` | High-speed `agent-browser` runner with CDP resume, proxy/TLS env support, secret redaction, and `--compile --verify --emit-seeder`. |
| `npx cortex compile <id> [--squad <sq>] [--apply] [--compact]` | Deterministic Session-Tape-to-SOLID TypeScript compiler. |
| `npx cortex triage [--scaffold-defect "<title>"\|--dispute "<claim>"\|--from-anomalies <file>]` | First-class failure triage, runtime anomaly/domain contradiction capture & secret-redacted `defects/DEFECT-*.md` scaffolder (defaults to dry-run live triage). |
| `npx cortex heal [--spec <path>] [--apply] [--verify-affected]` | Differential live drift healer with transactional shared-module rollback. |
| `npx cortex verify [--fast] [--affected] [--specs <list>] [--with-engine]` | Parallel static + test verification gate with zero-ANSI failure excerpts. |
| `npx cortex wave [--scan <dir>] [--scaffold-wave0] [--run --verify] [--dashboard]` | 2,000-test Java & C#/.NET Squad Wave Factory with resume-safe ledger and HTML N:1 Parity Dashboard. |
| `npx cortex migrate --discover \| <path> --name <id> [--apply]` | Decomposes `.cursorrules`, `CLAUDE.md`, prompts, scripts, and legacy tests into lean skills/tapes/shards. |
| `npx cortex graph` | Compiles `.agents/domain/domain-graph.json` route, capability, and seeder index. |
| `npx cortex map [--serve]` | Renders interactive `reports/system-map.html` with Dual-Persona Engineering Architecture & Stakeholder Business Coverage views. |
| `npx cortex gaps [--compact\|--summary\|--squad <sq>]` | Coverage, staleness, traceability, ontology gap, and `handoffRecommendations` analyzer. |
| `npx cortex audit [--squad <sq>]` | Runs SOLID, Pit-of-Success DI/Defect, Ontology, Federated Brain, Token Budget, Script Ratchet, Release Sync, and Security gates. |
| `npx cortex upgrade [--check\|--diff\|--apply-patches\|--to <tag>]` | Manifest-tracked non-destructive upgrader with stale-file pruning and `.agents/upgrade-patches/`. |
| `npx cortex runner start --cloud-url <url>` | Zero-LLM-API-Key outbound pull-only VPC Runner Daemon for Cortex Cloud work orders. |
| `npx cortex auth push\|pull\|status --persona <id>` | Zero-dependency AES-256-GCM encrypted VPC Auth Vault for `.auth/<persona>.json` with strict TTL enforcement. |
| `npx cortex report [--dry-run\|--out <file>]` | Opt-in sanitized governance & `tokenFootprint` telemetry emitter for Cortex Cloud (`CORTEX_OFFLINE=1` disables automatically). |

</details>

<details>
<summary><strong>The 8 Progressive-Disclosure Skills (<code>.agents/skills/</code>)</strong></summary>

| Skill ID | Slash Command | Responsibility |
| :--- | :--- | :--- |
| `agentic-solid-qe` | `/agentic-solid-qe` | Single entry point, Smart Auto-Drain loop, 5-Stage Coverage Ladder, onboarding/upgrades & optional subagent isolation. |
| `00-env-bootstrap` | `/00-env-bootstrap` | Configures `baseUrl`, captures reusable `.auth/<persona>.json` (`storageState`) for SSO/MFA apps, and seeds route shards. |
| `01-cli-explorer` | `/01-cli-explorer` | Live `cortex explore` / `agent-browser` recon, multi-oracle checks (functional, API, boundary, NFR), defects & Session Tapes. |
| `02-solid-architect` | `/02-solid-architect` | Compiles 1 Session Tape at a time into SOLID TypeScript (`src/` + `tests/`) and iterates until `verify:fast` / `verify` is green. |
| `03-drift-healer` | `/03-drift-healer` | 8-way live root-cause triage (app/NFR bug -> `defects/DEFECT-*.md` vs. safe UI/wizard/API/auth drift healing). |
| `04-ci-pipeline` | `/04-ci-pipeline` | Curates `@p0`/`@smoke`/`@regression`/`@api-contract`/`@nfr` tags and sharded GitHub Actions / Azure DevOps CI pipelines. |
| `05-skill-migrator` | `/05-skill-migrator` | Migrates legacy rules, prompts, helper scripts, and Java/C#/.NET suites into `< 500`-tok skills, tapes, and SOLID suites. |
| `agent-browser` | `/agent-browser` | Compact Rust-backed browser CLI syntax (`open`, `--cdp`, `snapshot -i`, `a11y`, `state save`, network mocking). |

</details>

---

## Enforced Quality, Token & Security Guardrails

Running `npm run verify:fast` (inner loop) or `npm run verify` (full gate including **177 passing deterministic engine tests** across `scripts/self-test.mjs` and `scripts/tests/*.test.mjs`) enforces:

- **Token & Governance Budgets (`audit:solid`):** `AGENTS.md ≤ 600` tok, `.github/copilot-instructions.md ≤ 600` tok, `SKILL.md ≤ 500` tok, `references/*.md` & `.agents/overrides/*.md ≤ 800` tok, zero orphaned skill references, and framework script line-count ratchet.
- **SOLID & Pit-of-Success Rules (`audit:solid`):** Zero `expect()` outside `tests/*.spec.ts`, Components/Steps/Seeders `≤ 150`L, Pages `≤ 250`L, Fixtures/Builders `≤ 200`L, `≤ 10` tests/spec, **Fixture DI enforcement** (no direct `new *Page()` / `new *Component()` in specs), **Defect Traceability** on `test.skip`/`test.fixme`, Ontology integrity, scoped reviewed suppressions, required CI tags, business-domain `test.step()`, and zero `test.only`/`waitForTimeout`/`networkidle`.
- **Security Hardening:** Strict Playwright locator allowlist, secret & BiDi/Trojan-Source redaction in `DEFECT-*.md` and migrated refs, path-traversal & symlink confinement, IPv4/IPv6 SSRF & offline-egress blocking, destructive-flag stripping at subcommand boundaries, git-staged `.env`/`.auth` leak prevention, exact pinned dependencies, and `npx --no-install` in CI.
- **Release Integrity:** `package.json` ↔ `CHANGELOG.json` ↔ git tag version consistency verified automatically in `audit:solid`.

<details>
<summary><strong>Repository Architecture & File Layout</strong></summary>

```text
agentic-solid-qe/
├── AGENTS.md                           # Universal lean agent router (<= 600 tok)
├── .github/copilot-instructions.md     # Lean Copilot router (<= 600 tok, zero eager preloads)
├── Dockerfile.runner                   # Non-root Node 22 Zero-API-Key VPC Runner image
├── .agents/
│   ├── domain/
│   │   ├── domain-memory.md            # Tier 0 Root Domain Hub (<= 150 lines)
│   │   ├── domain-graph.json           # Compiled route/capability index
│   │   ├── ontology.json               # Operational QE Ontology (entities/actions/transitions/invariants)
│   │   ├── hypotheses.schema.json      # Domain Hypotheses ledger JSON Schema
│   │   ├── safety-policy.schema.json   # Tiered Exploration Safety Policy JSON Schema
│   │   ├── session-tape.schema.json    # v1 Session Tape JSON Schema
│   │   ├── shards/*.md                 # Feature shards (<= 150 lines)
│   │   └── domains/<squad>/            # Optional Tier 1/2 Federated Squad Hubs & Shards
│   ├── overrides/<topic>.md            # Sharded team policy overrides (<= 800 tok each, upgrade-safe)
│   └── skills/<id>/
│       ├── SKILL.md                    # Progressive-disclosure workflow (<= 500 tok)
│       └── references/*.md             # Lazy-loaded topic chunks (<= 800 tok each)
├── .exploratory/tapes/*.json           # Schema-validated v1 Session Tapes
├── defects/DEFECT-*.md                 # Secret-redacted regression reports
├── case-studies/orangehrm/             # 100-test clean-room OrangeHRM reference showcase & empirical report
├── src/
│   ├── contracts/                      # IdentifiableComponent, ErrorBanner, WizardStep, ApiClient, StateSeeder, Flow, StatelessHelper
│   ├── components/                     # SRP UI components (<= 150 lines, zero expect())
│   ├── pages/                          # Page orchestrators (<= 250 lines, zero expect())
│   ├── data/                           # Typed Data Builders (DIP, zero hardcoded secrets)
│   ├── fixtures/app.fixture.ts         # OCP/ISP DI fixtures + overlay handlers + explorePause CDP hook
│   └── shared/
│       ├── api/                        # AppApiClient, AuthTokenBridge
│       ├── nfr/                        # Passive runtimeGuard + Accessibility, Performance & Security collectors
│       └── ui/                         # RelativeDateHelper, explore-handshake, overlay-handler
├── tests/*.spec.ts                     # Declarative specs with business-domain test.step() & CI tags
└── scripts/
    ├── orchestrate.mjs                 # `cortex orchestrate --loop --compact | --autonomous`
    ├── context-pack.mjs                # `cortex context` (<= 400 tok single-call packs)
    ├── impact-graph.mjs                # `cortex impact` (fixture-aware blast-radius analyzer)
    ├── tape-cli.mjs                    # `cortex tape` (list/show/clone/patch/ontology bindings)
    ├── explore-session.mjs             # `cortex explore` (CDP resume, batch DSL, proxy-aware, pruned -i deltas)
    ├── compile-tape.mjs                # `cortex compile`
    ├── heal-drift.mjs                  # `cortex heal`
    ├── verify-fast.mjs                 # `cortex verify` (`verify:fast` & full `verify`)
    ├── audit-solid.mjs                 # SOLID, token budget, pit-of-success, ontology & security gate
    ├── validate-tapes.mjs              # Session Tape schema & security validator
    ├── migration-wave-factory.mjs      # `cortex wave` + dotnet-enterprise-analyzer.mjs + legacy-test-migrator.mjs
    ├── build-domain-graph.mjs          # `cortex graph` + build-system-map.mjs (`cortex map`)
    ├── sync-skills.mjs                 # `cortex init|sync` & unified CLI dispatcher
    ├── upgrade-framework.mjs           # `cortex upgrade`
    ├── runner-daemon.mjs               # `cortex runner` (Zero-API-Key VPC Runner Daemon)
    ├── auth-vault.mjs                  # `cortex auth` (AES-256-GCM VPC Auth Vault)
    ├── report-cloud.mjs                # `cortex report` (opt-in sanitized governance telemetry)
    ├── lib/                            # cli-output, ontology/, learn-cli, domain-learning/, triage-cli, autonomous-mode, audit-solid-rules, overrides
    ├── self-test.mjs                   # Core deterministic engine test harness
    └── tests/*.test.mjs                # Focused regression & feature test suites (177 engine tests total)
```

</details>

---

## Enterprise Scale & Optional Cortex Cloud

The MIT core runs **100% locally with zero LLM API keys and zero telemetry by default**. Teams scaling across multiple repositories or regulated VPC environments can optionally connect to **Cortex Cloud**:

- **Opt-In Governance Telemetry (`cortex report`):** Emits a sanitized JSON rollup (Stage 0–4 maturity, SOLID audit status, shard/tape counts, `tokenFootprint`) for cross-repo dashboards and automated GitHub/Azure DevOps PR comments. Automatically disabled whenever `CORTEX_OFFLINE=1`.
  ```bash
  npx cortex report --dry-run   # Inspect exact sanitized JSON payload before sending
  # Upload in CI when CORTEX_CLOUD_URL & CORTEX_CLOUD_TOKEN are set:
  npx cortex report
  ```
- **Zero-API-Key VPC Runner Daemon (`cortex runner` + [`Dockerfile.runner`](Dockerfile.runner)):** Outbound pull-only worker (zero bundled LLM SDKs, zero static LLM API keys) that runs inside your VPC, executes deterministic or enterprise agent-seat work orders, and parks cleanly on human approval gates (`--resume-gate`).
  ```bash
  CORTEX_CLOUD_TOKEN=<token> npx cortex runner start \
    --cloud-url https://your-cortex-cloud-host \
    --executor deterministic
  ```
- **Encrypted VPC Auth Vault (`cortex auth`):** Zero-dependency AES-256-GCM envelope encryption for `.auth/<persona>.json` Playwright `storageState` with strict TTLs so session cookies stay strictly inside your VPC vault (`file://` or `aws-sm://`) and are never sent to Cortex Cloud:
  ```bash
  npx cortex auth push --persona standard --ttl 8h --vault aws-sm://qe-auth
  ```

---

## License

[MIT](LICENSE)
