# Vikunja Steel-Man Vanilla Playwright (`Arm B`)

Functionally equivalent **vanilla Playwright TypeScript** baseline for the `v1.1` paired A/B upgrade study (`2.8.0` → `2.9.1`).

- **No `agentic-solid-qe` framework code:** zero `cortex` CLI, zero Session Tapes, zero `audit:solid`, zero `heal-drift`, zero `@contracts`/`@data` aliases.
- **Steel-man standard practices:** clean `storageState` auth setup, typed API helper clients, semantic `getByRole` locators, reusable response capture helper, and explicit `finally` cleanup.
- **Exact parity with Arm A:** 8 modules (`auth`, `filters`, `labels`, `projects`, `settings`, `tasks`, `teams`, `views`), 51 specs + 2 auth setup tests = **53 tests**.

## Quick Start

```bash
cd case-studies/vikunja/vanilla-arm-b
cp .env.example .env   # fill in TEST_USERNAME / TEST_PASSWORD / ADMIN_USERNAME / ADMIN_PASSWORD
npm install
npx playwright install chromium
npm run typecheck
npm test               # --workers=1 --retries=0 (avoids Vikunja 2.8.0 SQLite lock contention)
```

For the full paired study protocol, see [`../UPGRADE-PROTOCOL.md`](../UPGRADE-PROTOCOL.md).
