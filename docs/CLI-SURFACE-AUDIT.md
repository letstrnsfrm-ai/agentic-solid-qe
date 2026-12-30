# CLI Surface & npm Packaging Audit (`v1.2`)

**Date:** 30 December 2026  
**Scope:** Audit of all 29 top-level `scripts/*.mjs` files (28 baseline + `defect-yield-harness.mjs`) and `npm pack --dry-run` readiness for moving off `github:` tag installs.

---

## 1. npm Registry Packaging Readiness (`npm pack --dry-run`)

| Check | Status | Details |
| :--- | :---: | :--- |
| Package name & version | **Ready** | `agentic-solid-qe@1.0.0-rc.1` (bump to `1.0.0` at GA) |
| `bin` entrypoints | **Ready** | `cortex`, `asqe`, `agentic-solid-qe` → `./scripts/sync-skills.mjs` |
| `files` allowlist | **Ready** | Explicit allowlist; excludes `case-studies/`, tests output, and `.auth/` |
| Tarball size | **OK** | `938.1 kB` compressed / `3.6 MB` unpacked (`309` files) |
| `private` flag | **Not set** | Ready to publish when maintainer runs `npm publish` with npm auth token |
| Node engine | **Ready** | `>=20.12.0` |

> **Action required at publish time (human):** Run `npm login` / configure trusted publisher OIDC token on GitHub Actions release workflow, then publish `v1.0.0` from a clean CI tag.

---

## 2. Top-Level Script Consolidation Matrix (`scripts/*.mjs`)

| Tier | Count | Scripts | `v1.2` Policy |
| :--- | :---: | :--- | :--- |
| **Core CLI (keep)** | 17 | `analyze-coverage`, `audit-solid`, `build-domain-graph`, `build-system-map`, `compile-tape`, `context-pack`, `explore-session`, `export-auth-state`, `heal-drift`, `impact-graph`, `orchestrate`, `sync-skills`, `system-map-reporter`, `tape-cli`, `upgrade-framework`, `validate-tapes`, `verify-fast` | Active maintenance; internal helpers stay under `scripts/lib/` |
| **Proof & Diagnostics (keep)** | 4 | `defect-yield-harness`, `effectiveness-report`, `self-test`, `time-to-first-green` | Active for KPI & CI regression gates |
| **Maintainer Release (keep)** | 1 | `generate-release-notes` | Maintainer/CI only |
| **Frozen Legacy Migration (pruning candidate)** | 4 | `dotnet-enterprise-analyzer`, `legacy-test-migrator`, `migrate-skill`, `migration-wave-factory` | Move to optional package or `scripts/legacy/` after `v1.2` deprecation notice |
| **Frozen Cloud / Enterprise (out-of-scope)** | 3 | `auth-vault`, `report-cloud`, `runner-daemon` | Keep frozen until `agentic-solid-qe-cloud` returns to active scope |

**Safe next consolidation step (non-breaking):** Keep all current `package.json` script aliases working, then introduce a single deprecation warning cycle before moving the 4 legacy migration scripts out of top-level `scripts/`.
