# Agentic-SOLID-QE — Human Guide & Proof

> **Want to start immediately?** Give your IDE AI agent (`Antigravity`, `Claude Code`, `GitHub Copilot`, `Cursor`, or `Windsurf`) this repository URL and your QE goal — see [`README.md`](../README.md) for the agent-native protocol.

[How It Works](#how-it-works) · [What It Generates](#what-it-generates) · [100-Test OrangeHRM Showcase](#real-world-proof-100-test-orangehrm-showcase) · [Measured Token Efficiency](#measured-token-efficiency) · [Core Capabilities](#core-capabilities) · [4 Adoption Tracks](#4-adoption-tracks) · [What to Ask Your Agent](#what-to-ask-your-ide-agent)

---

## How It Works

**Operating Model:** **Human = Direction & Review** (states QE goals, approves scenario/triage/PR gates, completes interactive MFA/CAPTCHA). **Agent = Autonomous Executor** (routes commands and structured `GATE_OPTIONS` questions through `npx cortex orchestrate`).

```mermaid
flowchart LR
  H["Human QE Goal"] --> O["/agentic-solid-qe<br/>cortex orchestrate --loop --compact"]
  O --> B["Bootstrap & Ontology<br/>--bootstrap --discover-shards<br/>cortex ontology --seed"]
  B --> CTX["Scoped Context & Reuse<br/>--context (<=400 tok) / --reuse"]
  CTX --> E["Live Exploration<br/>--explore (CDP resume + NFRs)"]
  E --> C["SOLID Compile & Variants<br/>--compile / --tape clone|patch"]
  C --> V["Fast Gate + Passive NFRs<br/>--verify [--fast]"]
  V -- "Fail" --> T["Triage & Heal<br/>cortex triage / cortex heal"]
  T -- "Real App / NFR Bug" --> D["defects/DEFECT-*.md<br/>(linked traceability)"]
  T -- "Safe UI / Auth Drift" --> V
  V -- "Pass" --> CI["Sharded CI & Dual-Persona Map<br/>--ci-init / cortex map"]
```

---

## What It Generates

### 1. Declarative, SOLID Playwright Specs (Zero Inline Selectors, Zero `waitForTimeout`)

Compiled by your agent from a recorded Session Tape into [`tests/e2e-checkout.spec.ts`](../tests/e2e-checkout.spec.ts) with fixture DI, typed Data Builders, and business-domain `test.step()`:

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

### 2. Token-Compact Telemetry Consumed Under the Hood

Instead of flooding an agent's context window with raw logs and multi-file reads, `cortex` emits dense, structured gap reports and `GATE_OPTIONS` cards:

```text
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

See a complete, clean-room enterprise suite inside this repository at [`case-studies/orangehrm/`](../case-studies/orangehrm/README.md):

| Dimension | OrangeHRM OS 5.9 Reference Showcase ([`case-studies/orangehrm/`](../case-studies/orangehrm/README.md)) |
| :--- | :--- |
| **Coverage** | **100 Playwright TypeScript tests** across **12 modules** (`14` spec files + `auth.setup.ts`) |
| **SOLID Architecture** | **13 Pages** (`≤ 250`L), **6 SRP Components** (`≤ 150`L), **4 Data Builders**, **DI fixtures** (`app.fixture.ts`) |
| **Seeding & NFRs** | Dynamic API client & `StateSeederContract` (`orangehrm.seeder.ts`) + passive **NFR `runtimeGuard`** & collectors |
| **Defect Traceability** | **4 structured defect reports** filed under `case-studies/orangehrm/defects/DEFECT-*.md` linked to explicit skips |
| **Candid Empirical Audit** | Full 3-run stability logs ([`RUN-SUMMARY.md`](../case-studies/orangehrm/RUN-SUMMARY.md)) and unvarnished build report ([`orangehrm-hands-on-report.md`](../case-studies/orangehrm/orangehrm-hands-on-report.md)) — including real friction findings that directly drove `v0.51` pit-of-success audit and triage hardening |

---

## Measured Token Efficiency

Measured deterministically with [`scripts/audit-solid.mjs`](../scripts/audit-solid.mjs) and [`scripts/lib/cli-output.mjs`](../scripts/lib/cli-output.mjs):

- **`-76.6%` always-on prompt overhead:** `AGENTS.md` is **579 tokens** (down from `2,477`), keeping every agent turn lean.
- **`-93%` to `-95%` context-gathering cost:** `npx cortex context` packs matching shards, `src/` signatures, compact tapes, and blast-radius `IMPACT` into **1 call (`≤ 400` tok)** instead of 5–8 file reads (`~5,900` tok).
- **`-92.9%` coverage-gap reporting & `~90%+` test feedback savings:** `cortex gaps --compact` (**134 tok**, 5 lines) and `npm run verify:fast` (**~27 tok**, 1 line on pass; zero-ANSI excerpts on fail).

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

---

## Core Capabilities

| Problem in Ad-Hoc AI Test Automation | How `agentic-solid-qe` Solves It |
| :--- | :--- |
| **Token Burn & Context Rot** (giant prompts, raw DOM dumps, 10+ file reads per turn) | **5-Pillar Token Efficiency:** Lean `AGENTS.md` (`≤ 600` tok), `≤ 500`-tok progressive skills, `≤ 800`-tok lazy references & sharded `.agents/overrides/<topic>.md` team policies, 1-call `≤ 400`-tok `cortex context` packs, `cortex tape` DSL, pruned `-i` browser deltas, and failure-only `verify:fast`. |
| **Brittle, Unmaintainable Generated Specs** (inline selectors, `waitForTimeout`, `expect()` everywhere) | **Deterministic SOLID Compiler (`cortex compile`):** Generates SRP Components (`≤ 150`L), Pages (`≤ 250`L), zero `expect()` in `src/`, Fixture DI (`app.fixture.ts`), typed Data Builders, and contracts (`IdentifiableComponent`, `WizardStepContract`, `ApiClientContract`, `StateSeederContract`, `FlowContract`). |
| **Blind Route Coverage & Missing Business Rules** | **Operational QE Ontology & Dual-Persona Map:** `cortex ontology` models domain Entities, Actions, State Transitions, and Invariants (bound via `cortex tape patch --bind-*`), flags uncovered semantic gaps, and `cortex map` renders both an Engineering architecture graph and a Stakeholder business coverage view. |
| **Unfamiliar Company Domains & Exploration Risk** | **Human-in-the-Loop Domain Learning (`npx cortex learn`):** Runtime-enforced tiered safety policy (`observe-only` default, `sandbox-mutate`, `full-e2e`), headed watch + live note distillation (`cortex learn watch\|note`), gray-box OpenAPI (JSON/YAML)/PRD/HAR ingestion (`cortex learn ingest`), epistemic ontology provenance + hypotheses interview queue, and Day-2 contradiction feedback (`cortex heal --record-contradiction`, `cortex triage --dispute\|--from-anomalies`). |
| **Slow Re-Exploration of Deep Flows** | **Spec-First Reuse & Resume-First `cortex explore`:** Evaluates `cortex reuse` (`SPEC_REUSE` ➔ `RESUME_EXPLORE` ➔ `FRESH_EXPLORE`) before browser recon, reusing existing specs (`--from-spec`), `<1s` browser checkpoints (`--checkpoint`), or API seeders (`--from-seed`) with batched actions and enterprise proxy/TLS support (`PLAYWRIGHT_PROXY`, `IGNORE_HTTPS_ERRORS`). |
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

   Decomposes oversized `.cursorrules`, `CLAUDE.md`, prompts, and `.sh`/`.js`/`.ts`/`.py` helpers into `< 500`-tok skills, secret-redacted `references/`, Session Tapes, and `.agents/overrides/` policies.
3. **2,000-Test Enterprise Java & C#/.NET Legacy Migration (`/05-skill-migrator` + `cortex wave`):**
   > *"Use `/05-skill-migrator` to scan `../legacy-dotnet-suite` for the `motor-b2c` squad, scaffold shared Wave-0 seeders and flows, migrate in verified micro-batches of 5, and render the parity dashboard."*

   Handles Selenium `@FindBy`/`[FindsBy]`, God Page Object auto-splitting, `[OneTimeSetUp]`/`BaseTest`, SpecFlow/Reqnroll BDD, RestAssured/RestSharp/HttpClient APIs, and `@DataProvider`/`[TestCase]` builders.
4. **Multi-Squad Federated Brain (100+ Engineers) & Patterns A–D:**
   > *"Use `/agentic-solid-qe` to partition this repo into isolated federated squads for `motor-b2c` and `agent-portal`."*

   Isolates each squad in `.agents/domain/domains/<squad>/` and `src/domains/<squad>/`, supporting **Pattern A** (Conditional Wizards + `RelativeDateHelper`), **Pattern B** (`ApiClientContract` + `AuthTokenBridge`), **Pattern C** (Cross-Portal Multi-Actor Handoffs), and **Pattern D** (Composable `StateSeederContract` auto-teardown).

---

## What to Ask Your IDE Agent

| QE Goal | Example Prompt in Your IDE | What Your Agent Runs Under the Hood |
| :--- | :--- | :--- |
| **Identify coverage & ontology gaps** | *"Use `/agentic-solid-qe` to find our highest-priority route and business-rule coverage gaps and recommend what to test next."* | `cortex orchestrate --compact`, `cortex gaps --compact`, `cortex ontology --gaps` |
| **Grow coverage (1 vertical slice)** | *"Use `/agentic-solid-qe` to explore the next uncovered flow, compile it into SOLID Playwright code, and verify until green."* | `cortex reuse`, `cortex context`, `cortex explore`, `cortex compile --apply`, `cortex verify --fast` |
| **Add boundary, negative & persona tests** | *"Use `/agentic-solid-qe` to extend our checkout coverage with negative validation and locked-out user variants."* | `cortex tape clone\|patch`, `cortex compile --apply`, `cortex verify --fast` |
| **Teach domain rules & safety guardrails** | *"Use `/agentic-solid-qe` to ingest our OpenAPI spec / PRD, configure exploration safety rules, and review domain hypotheses with me."* | `cortex learn safety\|ingest\|hypotheses\|watch` |
| **Triage failures & heal locator drift** | *"Use `/03-drift-healer` to triage our failing checkout tests — file real regressions in `defects/` and heal safe locator drift."* | `cortex triage`, `cortex heal --apply --verify-affected` |
| **Run autonomous / goal-driven coverage** | *"Use `/agentic-solid-qe` in autonomous mode to cover our core auth and billing flows with 1h check-in digests."* | `cortex orchestrate --autonomous start --goal ... --interval 1h`, `cortex goal`, `cortex promote` |
| **Set up sharded CI & coverage map** | *"Use `/04-ci-pipeline` to tag our suite, generate a sharded CI workflow, and render the dual-persona coverage map."* | `cortex orchestrate --ci-init`, `cortex map`, `cortex ci-summary` |
| **Non-destructive framework upgrade** | *"Use `/agentic-solid-qe` to check for framework upgrades, preview any config patches, and apply a non-destructive upgrade."* | `cortex upgrade --check`, `cortex upgrade --diff`, `cortex upgrade` |

---

## Related Docs

- [`README.md`](../README.md) — Agent-native execution protocol & human/agent boundary
- [`docs/CLI-REFERENCE.md`](CLI-REFERENCE.md) — Full `cortex` CLI & progressive-disclosure skills reference
- [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) — Enforced SOLID/token/security guardrails, repo layout & Cortex Cloud
