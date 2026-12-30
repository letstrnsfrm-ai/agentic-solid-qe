# Mealie Real App-Upgrade Drift Protocol (`v1.2` Cross-App Expansion)

**Purpose:** Extend the Vikunja paired A/B upgrade study (`v1.1`) to **Mealie** (`ghcr.io/mealie-recipes/mealie:v2.8.0` → newer release tag; **NEW tag TBD at run time — record exact image digest**).

**Related roadmap:** `docs/ROADMAP.md` (`Later — v1.2+`) · **Existing 111-test benchmark:** [`BENCHMARK-100-REPORT.md`](BENCHMARK-100-REPORT.md)

---

## 1. Study Design (Identical Both Arms)
- **Arm A (`agentic-solid-qe`):** SOLID Mealie suite + `.agents/domain/` brain + `cortex heal --compact`.
- **Arm B (Steel-man Vanilla Playwright TS):** *TBD — create equivalent standalone vanilla suite stripped of `cortex`/`.agents/` before running.*
- **Separation rule:** Report **organic upstream upgrade breaks** strictly separately from `fault-proxy.mjs` synthetic fault-injection probes (`drift`, `bug`, `mixed`).

## 2. Environment Setup (Pinned Tags)
```bash
# Baseline (OLD tag — matches BENCHMARK-100-REPORT.md)
docker compose -f case-studies/mealie-ab-benchmark/docker-compose.yml up -d

# Record clean green baseline on BOTH arms, then bump image tag in-place to NEW release
# and re-run with --retries=0 (record exact image digests and dates).
```

## 3. Mandatory 5-Class Failure Matrix
1. **Genuine upstream version-bump breaks** (organic UI/API delta between pinned tags).
2. **DOM structure, locator strategy & multi-step flows** (Vuetify component/dialog shifts).
3. **Form validation, error messages & API contracts** (`GATE_OPTIONS`, never auto-mutated).
4. **Auth/session expiry, RBAC & SPA hydration timing**.
5. **False-heal prevention** (`fault-proxy.mjs` `FAULT_MODE=bug|mixed` `HTTP 500` → **`0%` false-heal** hard floor).

## 4. Scorecard
Use [`../../scripts/effectiveness-report.mjs`](../../scripts/effectiveness-report.mjs) and [`../../scripts/defect-yield-harness.mjs`](../../scripts/defect-yield-harness.mjs). Record missing telemetry (`$/run`, cold tokens) as explicit data gaps — never zero.
