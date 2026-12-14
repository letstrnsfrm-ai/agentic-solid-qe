# Cortex CLI & Progressive-Disclosure Skills Reference

> **Default entry point for AI agents:** Start with `AGENTS.md` and `npx cortex orchestrate --loop --compact`. Use this reference only when looking up a specific `cortex` subcommand or skill ID.

---

## `cortex` CLI Subcommands (`npx cortex <cmd>` / `npx asqe <cmd>`)

| Command | Purpose |
| :--- | :--- |
| `npx cortex init <dir> [--url <url> --name <name> --demo]` | Non-destructive install/scaffold into any repo (or SauceDemo `--demo` sandbox). |
| `npx cortex sync [--squad <sq>] [--org-brain <dir>]` | Syncs framework skills/scripts or scaffolds isolated multi-squad domain hubs & folders. |
| `npx cortex orchestrate [--loop --compact]` / `status` | Unified single entry point, Smart Auto-Drain loop, `GATE_OPTIONS`, and `--resume-gate`. |
| `npx cortex orchestrate --autonomous <start\|loop\|step\|resume\|status\|stop\|quarantine>` | Goal-locked autonomous QE mode (`--goal`, `--focus`, `--routes`, `--interval 30m\|1h\|2h`) with live `AUTO-DECISION` logs, defect quarantine, and check-in digests. |
| `npx cortex reuse [--route\|--shard\|--entity\|--action\|--squad\|--scenario]` | Spec-First Reuse Advisor returning a deterministic 3-tier plan (`SPEC_REUSE` ➔ `RESUME_EXPLORE` ➔ `FRESH_EXPLORE`) before browser recon. |
| `npx cortex context [--route\|--squad\|--tape\|--spec\|--file\|--entity\|--action]` | Single-call `≤ 400`-tok scoped Context Pack (shards, `src/` signatures, tape DSL, ontology, and blast-radius `IMPACT`). |
| `npx cortex impact [--file <path>\|--base <ref>\|--specs-only]` | Fixture-aware blast-radius & affected-spec analyzer distinguishing shared components/builders from isolated pages. |
| `npx cortex ontology [--gaps\|--validate\|--seed\|--apply]` | Operational QE Ontology CLI: infers, validates, patches (with epistemic provenance & `environmentContract`), and reports semantic gaps. |
| `npx cortex learn safety\|watch\|note\|ingest\|hypotheses\|feedback\|status` | Human-in-the-loop domain learning: tiered safety policies, Playwright watch/HAR distillation, OpenAPI/PRD ingest, hypotheses interview & Day-2 contradiction capture. |
| `npx cortex goal init\|validate\|list\|plan\|sync-ontology` | Declarative goal spec manager & planner for autonomous dark-factory QE execution. |
| `npx cortex promote [--dry-run\|--apply] [--record <spec> --pass\|--fail]` | Shadow suite (`@shadow`) soak-ledger tracker and promotion gate into the blocking suite. |
| `npx cortex tape list\|show\|clone\|patch\|dataset [list\|add\|remove]` | Inspects, clones, patches, ontology-binds, and manages data-driven `datasets` matrices (`--set`, `--tags`, `--from-csv`/`--from-json`) on v1 Session Tapes without reading raw JSON. |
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
| `npx cortex ci-summary` | Emits a concise GFM PR teammate coverage, NFR, anomaly, and token-telemetry summary for `$GITHUB_STEP_SUMMARY`. |
| `npx cortex audit [--squad <sq>]` | Runs SOLID, Pit-of-Success DI/Defect, Ontology, Federated Brain, Token Budget, Script Ratchet, Release Sync, and Security gates. |
| `npx cortex upgrade [--check\|--diff\|--apply-patches\|--to <tag>]` | Manifest-tracked non-destructive upgrader with stale-file pruning and `.agents/upgrade-patches/`. |
| `npx cortex runner start --cloud-url <url>` | Zero-LLM-API-Key outbound pull-only VPC Runner Daemon for Cortex Cloud work orders. |
| `npx cortex auth push\|pull\|status --persona <id>` | Zero-dependency AES-256-GCM encrypted VPC Auth Vault for `.auth/<persona>.json` with strict TTL enforcement. |
| `npx cortex report [--dry-run\|--out <file>]` | Opt-in sanitized governance & `tokenFootprint` telemetry emitter for Cortex Cloud (`CORTEX_OFFLINE=1` disables automatically). |

---

## The 8 Progressive-Disclosure Skills (`.agents/skills/`)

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

---

## Related Docs

- [`README.md`](../README.md) — Agent-native execution protocol & human/agent boundary
- [`docs/GUIDE.md`](GUIDE.md) — Human overview, proof, workflow, examples & adoption tracks
- [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) — Enforced SOLID/token/security guardrails, repo layout & Cortex Cloud
