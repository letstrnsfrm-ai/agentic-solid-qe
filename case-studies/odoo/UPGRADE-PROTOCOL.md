# Odoo Real App-Upgrade Drift Protocol (`v1.2` Cross-App Expansion)

**Purpose:** Validate enterprise ERP maintenance & self-healing across a real **Odoo** version jump (`odoo:18.0` → newer pinned release tag) using the same paired A/B rules as Vikunja (`v1.1`) and Mealie (`v1.2`).

**Related roadmap:** `docs/ROADMAP.md` (`Later — v1.2+`) · **Odoo setup:** [`README.md`](README.md)

---

## 1. Study Design (Identical Both Arms)
- **Arm A (`agentic-solid-qe`):** Existing Odoo SOLID suite (`case-studies/odoo/src` + `tests`) with `cortex heal --compact`.
- **Arm B (Steel-man Vanilla Playwright TS):** Functionally equivalent vanilla suite with zero framework imports.
- **Sample size:** Start at `n=1` (explicit variance disclaimer); `n=3` preferred for external claims.

## 2. Environment Setup (Pinned Tags)
```bash
# Baseline (OLD tag)
docker compose -f case-studies/odoo/docker-compose.yml up -d
node case-studies/odoo/seed-odoo.mjs

# Record clean green baseline on BOTH arms, then upgrade container tag in-place
# (preserving Postgres volume to mirror real ERP upgrades) and re-run with --retries=0.
```

## 3. Mandatory 5-Class Failure Matrix
1. **Genuine upstream version-bump breaks** (OWL widget, menu, and RPC schema shifts).
2. **DOM structure, locator strategy & multi-step flows** (kanban/form/list views, chatter, modals).
3. **Form validation, error messages & JSON-RPC data contracts** (`GATE_OPTIONS`, never auto-mutated).
4. **Auth/session expiry, multi-company RBAC & OWL hydration timing**.
5. **False-heal prevention** (`0%` false-heal / false-green hard floor; regressions filed in `defects/DEFECT-*.md`).

## 4. Scorecard
Aggregate runs with [`../../scripts/effectiveness-report.mjs`](../../scripts/effectiveness-report.mjs) and record exact Docker image digests, wall-clock duration, interventions, and any token/`$/run` data gaps honestly.
