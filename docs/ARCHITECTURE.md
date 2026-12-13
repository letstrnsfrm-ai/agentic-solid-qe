# Architecture, Guardrails & Enterprise Scale

---

## Enforced Quality, Token & Security Guardrails

Running `npm run verify:fast` (inner loop) or `npm run verify` (full gate including deterministic engine tests across `scripts/self-test.mjs` and `scripts/tests/*.test.mjs`) enforces:

- **Token & Governance Budgets (`audit:solid`):** `AGENTS.md ≤ 600` tok, `.github/copilot-instructions.md ≤ 600` tok, framework `README.md ≤ 1,500` tok, `SKILL.md ≤ 500` tok, `references/*.md` & `.agents/overrides/*.md ≤ 800` tok, zero orphaned skill references, and framework script line-count ratchet.
- **SOLID & Pit-of-Success Rules (`audit:solid`):** Zero `expect()` outside `tests/*.spec.ts`, Components/Steps/Seeders `≤ 150`L, Pages `≤ 250`L, Fixtures/Builders `≤ 200`L, `≤ 10` tests/spec, **Fixture DI enforcement** (no direct `new *Page()` / `new *Component()` in specs), **Defect Traceability** on `test.skip`/`test.fixme`, Ontology integrity, scoped reviewed suppressions, required CI tags, business-domain `test.step()`, and zero `test.only`/`waitForTimeout`/`networkidle`.
- **Security Hardening:** Strict Playwright locator allowlist, secret & BiDi/Trojan-Source redaction in `DEFECT-*.md` and migrated refs, path-traversal & symlink confinement, IPv4/IPv6 SSRF & offline-egress blocking, destructive-flag stripping at subcommand boundaries, git-staged `.env`/`.auth` leak prevention, exact pinned dependencies, and `npx --no-install` in CI.
- **Release Integrity:** `package.json` ↔ `CHANGELOG.json` ↔ git tag version consistency verified automatically in `audit:solid`.

---

## Repository Architecture & File Layout

```text
agentic-solid-qe/
├── AGENTS.md                           # Universal lean agent router (<= 600 tok)
├── README.md                           # Agent-native entry protocol & human summary (<= 1,500 tok)
├── .github/copilot-instructions.md     # Lean Copilot router (<= 600 tok, zero eager preloads)
├── Dockerfile.runner                   # Non-root Node 22 Zero-API-Key VPC Runner image
├── docs/                               # Deep human guide, CLI reference & architecture docs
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
    ├── lib/                            # cli-output, ontology/, learn-cli, domain-learning/, triage-cli, reuse-cli, dark-factory/, ci-summary, autonomous-mode, audit-solid-rules, overrides
    ├── self-test.mjs                   # Core deterministic engine test harness
    └── tests/*.test.mjs                # Focused regression & feature test suites
```

---

## Enterprise Scale & Optional Cortex Cloud

The MIT core runs **100% locally with zero LLM API keys and zero telemetry by default**. Teams scaling across multiple repositories or regulated VPC environments can optionally connect to **Cortex Cloud**:

- **Opt-In Governance Telemetry (`cortex report`):** Emits a sanitized JSON rollup (Stage 0–4 maturity, SOLID audit status, shard/tape counts, `tokenFootprint`) for cross-repo dashboards and automated GitHub/Azure DevOps PR comments. Automatically disabled whenever `CORTEX_OFFLINE=1`.
  ```bash
  npx cortex report --dry-run   # Inspect exact sanitized JSON payload before sending
  # Upload in CI when CORTEX_CLOUD_URL & CORTEX_CLOUD_TOKEN are set:
  npx cortex report
  ```
- **Zero-API-Key VPC Runner Daemon (`cortex runner` + [`Dockerfile.runner`](../Dockerfile.runner)):** Outbound pull-only worker (zero bundled LLM SDKs, zero static LLM API keys) that runs inside your VPC, executes deterministic or enterprise agent-seat work orders, and parks cleanly on human approval gates (`--resume-gate`).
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

## Related Docs

- [`README.md`](../README.md) — Agent-native execution protocol & human/agent boundary
- [`docs/GUIDE.md`](GUIDE.md) — Human overview, proof, workflow, examples & adoption tracks
- [`docs/CLI-REFERENCE.md`](CLI-REFERENCE.md) — Full `cortex` CLI & progressive-disclosure skills reference
