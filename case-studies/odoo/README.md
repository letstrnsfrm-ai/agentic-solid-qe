# Odoo 18.0 Community Enterprise ERP Field Proof & Hardening Case Study (`agentic-solid-qe`)

A from-scratch, black-box enterprise stress-test of **`agentic-solid-qe`** executed against a self-hosted **Odoo 18.0 Community ERP** (`odoo:18.0` + `postgres:16-alpine`) running **4 integrated enterprise modules** (`contacts`, `crm`, `sale_management`, `account`) with **2 RBAC personas** (`Admin` and `Salesperson — Own Documents Only`).

---

## 1. Headline Results (Strict Enterprise Bar)

| Metric | Result |
| :--- | :--- |
| **Suite Scale** | **108 tests** (`106` functional / Quote-to-Cash / RBAC / JSON-RPC / NFR specs + `2` persona auth setup steps) across **10 modules / 14 CI-balanced spec files** (`<= 10` tests/file) |
| **3 Full Zero-Retry Determinism Runs (`retries: 0`, `workers: 3`)** | **Run #1:** `108/108` (`5.1m`) · **Run #2:** `108/108` (`5.4m`) · **Run #3:** `108/108` (`5.4m`) → **324 / 324 (100.0%, 0 retries)** |
| **Enterprise Test-Depth Score (`cortex coverage --compact`)** | **`100 / 100`** (`shallow=2%` · `crud=80` · `neg=19` · `rbac=14` · `nfr=12` · `gaps=[none]`) |
| **SOLID & Quality Gate (`npm run verify:fast`)** | **`0` `audit:solid` errors**, **`0` `.audit-solid.json` suppressions**, **`0` `tsc` errors** (`2.8s`) |
| **Day-2 Chaos & Drift Healing Drill (`cortex heal --apply --all --verify-affected`)** | Diagnosed `CrmPipelinePage#wonButton` selector drift (`score=0.99`), auto-patched `src/pages/crm-pipeline.page.ts`, and passed **40/40** blast-radius tests across 5 affected specs (`status=batch-healed`) |
| **Core Framework Patches Landed Live** | **10 Core hardening fixes** + **6 new unit regression tests** (`scripts/tests/v58-odoo-enterprise-hardening.test.mjs`, **231/231** `test:engine` passing) |

---

## 2. Module Breakdown (106 Spec Tests + 2 Auth Setup = 108 Total)

| Module | Spec File(s) | Tests | Key Business-Critical Coverage |
| :--- | :--- | :---: | :--- |
| **Auth Setup** | `tests/auth.setup.ts` | 2 | Mints cached `.auth/standard.json` (`salesperson@odoo.local`) & `.auth/admin.json` (`admin`) |
| **1. Auth & Sessions** | `tests/auth/auth.spec.ts` | 8 | Admin & Salesperson UI login (`POST /web/login`), invalid password & unknown user alerts, HTML5 blank guard, `/odoo/crm` unauthenticated redirect, logout invalidation, JSON-RPC `get_session_info` |
| **2. Contacts** | `tests/contacts/contacts-crud.spec.ts`, `contacts-views.spec.ts` | 12 | Individual & Company `res.partner` CRUD (`web_save` receipt), edit + reload persistence, empty-name validation, Kanban/List toggle & search, Archive/Unarchive, Duplicate, Delete, Many2One Parent Company link, `@api-contract` |
| **3. CRM Pipeline** | `tests/crm/crm-kanban.spec.ts`, `crm-lifecycle.spec.ts` | 14 | Kanban quick-add (`web_save`), revenue/email persistence, empty title guard, full-form probability edit, stage progression (`New → Qualified → Proposition`), `Won` (`call_button`), `Lost` stacked wizard modal, `Restore`, priority stars, `New Quotation` cross-module conversion, Kanban/List/Pivot/Graph views, `@api-contract` |
| **4. Products** | `tests/products/products.spec.ts` | 10 | Service & Consumable `product.template` CRUD, price update + reload, empty-name validation, search, Kanban/List switch, Duplicate, Archive, Delete, `@api-contract` missing-name JSON-RPC error |
| **5. Sales Orders** | `tests/sales/sales-quotations.spec.ts`, `sales-lifecycle.spec.ts` | 16 | Draft Quotation with Many2One Customer + single/multi-line One2Many `order_line` tables, add/delete line recalculation, Confirm (`Draft → Sales Order`), Cancel & Reset to Quotation, Duplicate, Advance Payment Wizard modal (`Create Invoice`), Chatter Log Notes, `/odoo/orders` filter, `@api-contract` discount math & lifecycle |
| **6. Invoicing** | `tests/invoicing/invoices-crud.spec.ts`, `invoices-lifecycle.spec.ts` | 14 | Customer Invoice (`account.move`) CRUD, Post (`INV/` sequence), Register Payment stacked modal (`amount_residual === 0`), Reset to Draft, Cancel, Credit Note Reversal modal, empty-invoice HTTP-200 `UserError` dialog, posted-invoice unlink `UserError` oracle, Chatter notes, `/odoo/credit-notes`, `@api-contract` |
| **7. End-to-End Workflows** | `tests/workflows/quote-to-cash.spec.ts` | 10 | Full Quote-to-Cash (`Contact → CRM → SO → Invoice → Post → Paid`), multi-product SO→Invoice total parity, Lost→Restored→Won→Quotation, Company+Child contact billing, price-change isolation on confirmed SO, Cancel→Draft→Re-confirm, Credit Note reversal, smart-button counts, 5-module nav |
| **8. Multi-Persona RBAC** | `tests/rbac/rbac.spec.ts` | 10 | Salesperson CRM/Sales/Contacts allowed; Admin-owned Quotation hidden (Own Documents Only); Salesperson blocked with HTTP-200 `AccessError` on Admin CRM write, Admin SO delete, Accounting `account.move` create, and Settings `res.users` create; Admin oversight of Salesperson records |
| **9. JSON-RPC Contracts** | `tests/api/jsonrpc-contracts.spec.ts` | 6 | HTTP-200 `protocolOk === false` detection for unknown model, unknown method, unauthenticated `SessionExpiredException`, malformed domain operator, batch `search_count`/`unlink`, and `fields_get` schema parity |
| **10. Enterprise NFRs** | `tests/nfr/nfr.spec.ts` | 6 | `@a11y` WCAG AA fallback DOM scans (`/web/login`, `/odoo/crm`), `@perf` Web Vitals budgets (`/odoo/crm`, `/odoo/sales`), `@security` HttpOnly session cookie & hygiene audit, `@nfr` zero horizontal overflow & zero uncaught `pageerror` RuntimeGuard |

---

## 3. Core Framework Shortcomings Surfaced & Patched Live

Every real friction point uncovered while driving `agentic-solid-qe` against Odoo 18 was patched directly in core and locked in with unit regression tests (`scripts/tests/v58-odoo-enterprise-hardening.test.mjs`):

1. **Authenticated & Utility-Filtered `--discover-shards` (`scripts/orchestrate.mjs`, `scripts/lib/discovery-auth-helpers.mjs`):** Previously fetched `/` unauthenticated, got redirected to `/web/login`, and seeded 3 junk shards (`don-t-have-an-account`, `reset-password`, `manage-databases`). Now reuses matching-origin cookies from `.auth/admin.json` / `.auth/standard.json` and filters auth/utility routes.
2. **JSON-RPC & GraphQL Protocol-Aware `MutationReceipt` (`src/contracts/mutation-receipt.contract.ts`, `src/shared/api/mutation-receipt.helper.ts`):** Added `requestBodyMatch` predicate (essential for shared RPC endpoints like `/web/dataset/call_button` and `/graphql`) plus HTTP-200 error extraction (`protocolOk`, `rpcError`) so `AccessError` / `UserError` / `ValidationError` never masquerade as `ok: true`.
3. **Upgrade-Safe `RpcMutationReceipt<T>` (`src/shared/api/mutation-receipt.helper.ts`):** Extended `MutationReceipt<T>` so upgrading existing workspaces (where `src/contracts/` is preserved) compiles with zero `TS2353` errors.
4. **JSON-RPC Read-vs-Write Classification (`scripts/lib/oracle-synthesizer.mjs`, `scripts/lib/compile-oracle-helpers.mjs`, `scripts/explore-session.mjs`):** Added `isReadOnlyRpcEndpoint()` & `isMutatingNetworkContract()` so Odoo read-only `POST` queries (`get_views`, `web_read`, `web_read_group`, `/web/action/load`, `/mail/data`) are not misclassified as mutations ahead of `web_save` / `call_button`.
5. **Relative Default-Route DIP Fix (`scripts/lib/compile-oracle-helpers.mjs`):** Promoted relative `goto` routes to Page `open(routePath = ...)` defaults when `expectedRoute()` is synthesized, eliminating false `[DIP Magic String Ban]` failures on freshly compiled specs while preserving legacy `open("/auth/login")` parity.
6. **Explore `--state` Alias & SPA Shell Auto-Settle (`scripts/explore-session.mjs`):** Accepted `--state` as an alias for `--auth` (matching `agent-browser`) and expanded the initial auto-settle threshold from `0` to `<= 12` refs so persistent enterprise navbar shells settle before returning snapshots.
7. **Enterprise Login Input Selectors (`scripts/lib/init-scaffolds.mjs`):** Added `input[name="login"]` and `input[name="user"]` fallbacks to `auth.setup.ts`.
8. **Day-2 Page Object Locator Drift Healing (`scripts/heal-drift.mjs`):** `findMatchingComponentProperty()` previously scanned only `src/components/` and skipped `src/pages/*.page.ts`, causing Page Object drifts to park in `needs-human-review`. Added `src/pages/*.page.ts` and `src/domains/**/*.page.ts`, proven live on `CrmPipelinePage#wonButton`.
9. **`cortex coverage` CLI Alias (`scripts/sync-skills.mjs`):** Registered `coverage` as an alias for `gaps` (`analyze-coverage.mjs`), matching the hint printed by `audit:solid`.
10. **Ontology Internal Webclient Noise Filter (`scripts/lib/ontology/infer.mjs`):** Filtered `/web/webclient/load_menus`, `/web/webclient/translations`, `/bus/websocket_worker_bundle`, and `/web/image` from inferred ontology endpoints.

---

## 4. How to Reproduce

```bash
# 1. Start self-hosted Odoo 18.0 Community + Postgres 16
cd case-studies/odoo
docker compose up -d
# Wait for http://localhost:8069/web/health -> {"status": "pass"}

# 2. Provision the Salesperson RBAC persona & baseline catalog products
node seed-odoo.mjs

# 3. Overlay this case study into a fresh `cortex init` workspace
npx cortex init /tmp/odoo-repro --url http://localhost:8069 --name "Odoo"
cp -r case-studies/odoo/src/* /tmp/odoo-repro/src/
cp -r case-studies/odoo/tests/* /tmp/odoo-repro/tests/
cp case-studies/odoo/.env.example /tmp/odoo-repro/.env  # set ADMIN_PASSWORD & TEST_PASSWORD

# 4. Run static gates + full zero-retry suite (108 tests)
cd /tmp/odoo-repro
npm install --ignore-scripts && npx playwright install chromium
npm run verify:fast
npx playwright test --project=chromium --workers=3 --retries=0
```
