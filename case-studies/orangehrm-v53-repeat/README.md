# OrangeHRM v0.53.0 repeat — from-scratch rebuild

A from-scratch repeat of the OrangeHRM case study
([../orangehrm](../orangehrm/), v0.50.0, 28 Nov 2026), rebuilt against
**agentic-solid-qe v0.53.0** (release sync PR #114, commit `cadfc495`,
5 Dec 2026). Same demo, same shape: **101 spec tests** (102 including the
auth setup step) across 12 modules of the OrangeHRM OS 5.9 public demo.

## Results (three full runs, 5 Dec 2026)

- Spec pass **95.0% / 92.1% / 89.1%** (97 / 94 / 91 passed), **average
  92.1%** — up 7.4 points on v1's 84.7%. 85 tests passed all three runs;
  13 changed outcome; 1 failed all three (PIM Job Title filter — no
  Software Engineer employees in the current dataset).
- `audit:solid`: **0 findings + 36 warnings, exit 0**; `verify:fast`
  **passed in 6.9 s** — the first time the framework's own fast gate goes
  green on this suite.
- **Add User closed**: empty submit shows exactly 5 "Required" + 1
  "Passwords do not match" in every run (v1's 4-vs-5 count is resolved).
- **Two new defects** (in `defects/`): Buzz Post button not disabled with
  empty text (P3); Recruitment vacancy filter empty while candidates exist
  (P1, intermittent).

Full detail: [orangehrm-hands-on-report-v2.md](../orangehrm/orangehrm-hands-on-report-v2.md),
[what-changed-v2-vs-v1.md](../orangehrm/what-changed-v2-vs-v1.md),
[friction-points-v2.md](../orangehrm/friction-points-v2.md).

## Honest notes

- **Retries.** The Leave and Time spec files carry
  `test.describe.configure({ timeout: 120000, retries: 2 })` inherited
  from v1. Two Leave tests failed on first attempt and passed on retry, so
  they count as flaky, not failed. A strict no-retries series has not been
  run.
- **Built on the v0.53.0 scaffolding.** The suite was built fresh on
  v0.53.0, which ships the DI fixtures, API seeder and NFR guard patterns
  as default scaffolding (from the #81 framework work), so the repeat
  exercises them as built: specs use fixture injection throughout (zero
  direct `new *Page(page)` calls in `tests/`), `StateSeeder` reads live
  state via the API with a fallback, and the runtime guard runs with
  `{ auto: true }` alongside the Accessibility, Performance and Security
  collectors. The one difference from #83's showcase is the seeder: #83
  added an OrangeHRM-specific seeder (`OrangeHrmSeeder`, reading live
  employees via the OrangeHRM API), while this repeat uses the
  framework's generic `StateSeeder`. The `../orangehrm/` showcase itself
  is untouched by this folder.
- **Shared demo.** All run-to-run variation traced to the shared demo
  moving (dataset replaced wholesale between probes, a slowness episode in
  run 3). No app defects were attributed to the 12 final failure
  instances.

## Running this suite

This folder ships only the files written for the case study. Framework
files — `scripts/`, `.agents/`, `.claude/`, `.github/`, `tsconfig.json`,
`AGENTS.md`, `.gitignore`, `.npmrc` — are intentionally not duplicated
here; the framework checkout already has them. The reviewed audit
suppressions for this suite live in `.audit-solid.json`; without it the
audit fails on the 2 DIP findings it documents.

```bash
# 1. Check out the framework at the exact commit used
git clone https://github.com/letstrnsfrm-ai/agentic-solid-qe.git
cd agentic-solid-qe && git checkout cadfc495   # v0.53.0
# 2. Copy this folder's contents over the checkout root
#    (replacing same-path files), then remove the framework's
#    SauceDemo demo specs so only the OrangeHRM specs run:
#    tests/auth-and-inventory.spec.ts, tests/e2e-checkout.spec.ts
# 3. Install and run
npm install
npx playwright install chromium
cp .env.example .env   # then fill in the public demo login
npx playwright test --project=chromium
```

`.env` variables:

| Variable | Purpose |
|---|---|
| `BASE_URL` | Demo URL, `https://opensource-demo.orangehrmlive.com` |
| `TEST_USERNAME` / `TEST_PASSWORD` | Public demo login (`Admin` / the password printed on the demo's own login page) |
| `PLAYWRIGHT_PROXY` | Optional HTTP proxy for the browser (sandbox use) |
| `IGNORE_HTTPS_ERRORS` | `1` when the network MITMs TLS (sandbox use) |

Other framework gates (run from the framework checkout, after the overlay):

```bash
npx tsc --noEmit          # typecheck — expect clean
npm run audit:solid       # expect 0 findings + 36 warnings, exit 0
npm run verify:fast       # expect PASS (6.9 s)
npm run test:engine       # expect 64 pass / 1 fail / 3 skipped (see §7 of the report)
```

## Structure

```text
tests/
  auth.setup.ts   Global login setup (mints .auth/standard.json)
  <module>/*.spec.ts  Declarative specs: test.step(), @p0/@smoke/@regression
src/
  pages/        Page orchestrators, ≤250 lines, zero expect()
  components/   SRP UI components, ≤150 lines, zero expect()
  data/         Typed Data Builders (DIP) — User, Employee, Candidate
  fixtures/     app.fixture.ts (Playwright test extension)
  shared/       unique.ts (unique suffixes), ui/table-settle.ts, NFR collectors
  contracts/    Framework contracts (IdentifiableComponent, …)
  seeders/      State seeder contract implementation
defects/        The two defects found by this repeat
.audit-solid.json  Reviewed suppressions for the 2 DIP findings (see above)
```
