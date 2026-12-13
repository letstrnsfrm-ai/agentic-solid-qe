import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  analyzePlaywrightFile,
  auditSpecObjectiveQuality,
} from '../lib/audit-playwright-practices.mjs';
import {
  auditDuplicatesAndSharedModules,
  auditFileNaming,
  auditSpecBusinessTitles,
} from '../lib/audit-duplicates-and-naming.mjs';
import { auditLocatorStrength } from '../lib/audit-locator-advisory.mjs';
import {
  filterFindingsByFiles,
  formatCompactGroupedFindings,
  parseAuditCliArgs,
  parseFindingRecord,
} from '../lib/audit-cli-format.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const AUDIT_SCRIPT = path.join(REPO_ROOT, 'scripts', 'audit-solid.mjs');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

test('analyzePlaywrightFile blocks waits, force:true, page.pause, legacy handles, and inflated timeouts in src/ and tests/', () => {
  const badPage = `
    export class CheckoutPage {
      async submit() {
        await this.page.waitForTimeout(2000);
        await this.page.waitForLoadState('networkidle');
        await new Promise((r) => setTimeout(r, 500));
        await this.page.pause();
        const el = await this.page.$('.submit');
        await this.btn.click({ force: true });
        await this.btn.click({ timeout: 30000 });
        await this.btn.click({ timeout: 10000 });
      }
    }
  `;
  const findings = analyzePlaywrightFile('src/pages/checkout.page.ts', badPage);
  assert.equal(findings.length, 7);
  assert.ok(findings.some((f) => f.includes('[Flaky Wait Ban]') && f.includes('waitForTimeout')));
  assert.ok(findings.some((f) => f.includes('[Flaky Wait Ban]') && f.includes('networkidle')));
  assert.ok(findings.some((f) => f.includes('[Flaky Wait Ban]') && f.includes('setTimeout')));
  assert.ok(findings.some((f) => f.includes('[Playwright Anti-Pattern]') && f.includes('page.pause')));
  assert.ok(findings.some((f) => f.includes('[Playwright Anti-Pattern]') && f.includes('.$()')));
  assert.ok(findings.some((f) => f.includes('[Playwright Anti-Pattern]') && f.includes('force: true')));
  assert.ok(findings.some((f) => f.includes('[Inflated Action Timeout]') && f.includes('30000')));
  assert.ok(findings.every((f) => f.includes('| Fix:')));

  // Explore handshake is exempt from page.pause()
  const handshakeFindings = analyzePlaywrightFile(
    'src/shared/ui/explore-handshake.ts',
    'export async function h(page: any) { await page.pause(); }'
  );
  assert.deepEqual(handshakeFindings, []);
});

test('auditSpecObjectiveQuality promotes tautologies, non-retrying snapshots, and shared mutable let to blocking violations', () => {
  const badSpec = `
    let sharedOrderId = '';
    test('Customer places an order @p0', async ({ orderPage }) => {
      sharedOrderId = 'ORD-1';
      expect(rows.length).toBeGreaterThanOrEqual(0);
      expect(true).toBe(true);
      await expect(orderPage.page).toHaveURL(/.*/);
      expect(await orderPage.banner.isVisible()).toBe(true);
    });
    test('Customer cancels an order @p0', async ({ orderPage }) => {
      sharedOrderId = 'ORD-2';
      await expect(orderPage.status).toHaveText('Cancelled');
    });
  `;
  const findings = auditSpecObjectiveQuality('tests/orders.spec.ts', badSpec);
  assert.equal(findings.length, 5);
  assert.ok(findings.some((f) => f.includes('[Tautological Assertion]') && f.includes('toBeGreaterThanOrEqual(0)')));
  assert.ok(findings.some((f) => f.includes('[Tautological Assertion]') && f.includes('identical literals')));
  assert.ok(findings.some((f) => f.includes('[Tautological Assertion]') && f.includes('wildcard regex')));
  assert.ok(findings.some((f) => f.includes('[Non-Retrying Assertion]') && f.includes('isVisible')));
  assert.ok(findings.some((f) => f.includes('[Shared Mutable Test State]') && f.includes('sharedOrderId')));
});

test('auditLocatorStrength hard-fails XPath, :nth-child, and ungoverned CSS/.nth(N) when violations array is provided', () => {
  const tmp = makeTmpDir('asqe-loc-gate-');
  try {
    const comp = writeFile(
      tmp,
      'src/components/order-card.component.ts',
      `
        export class OrderCardComponent {
          constructor(page: any) {
            this.a = page.locator('xpath=//div[@id="x"]');
            this.b = page.locator('ul > li:nth-child(2)');
            this.c = page.locator('.card-title');
            // @locator-fallback: third-party widget lacks accessible role
            this.d = page.locator('.third-party-chip');
            // @locator-fallback: stable 2-column summary layout
            this.e = page.getByRole('cell').nth(1);
            this.f = page.getByRole('row').nth(2);
          }
        }
      `
    );
    const violations = [];
    const warnings = [];
    auditLocatorStrength(tmp, [comp], warnings, { violations });
    assert.equal(warnings.length, 0);
    assert.equal(violations.length, 4);
    assert.ok(violations.some((v) => v.includes('[Brittle Locator Ban]') && v.includes('XPath')));
    assert.ok(violations.some((v) => v.includes('[Brittle Locator Ban]') && v.includes('structural pseudo-selector')));
    assert.ok(violations.some((v) => v.includes('[Locator Strength Gate]') && v.includes('.card-title')));
    assert.ok(violations.some((v) => v.includes('[Locator Strength Gate]') && v.includes('.nth(2)')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('auditFileNaming enforces kebab-case and role suffixes across src/ and tests/', () => {
  const tmp = makeTmpDir('asqe-naming-');
  try {
    const f1 = writeFile(tmp, 'src/pages/LoginPage.ts', 'export class LoginPage {}');
    const f2 = writeFile(tmp, 'src/components/header-nav.ts', 'export class HeaderNav {}');
    const f3 = writeFile(tmp, 'src/pages/login.page.ts', 'export class LoginPage {}');
    const f4 = writeFile(tmp, 'tests/checkoutFlow.spec.ts', '');
    const f5 = writeFile(tmp, 'tests/checkout-flow.spec.ts', '');
    const f6 = writeFile(tmp, 'tests/auth.setup.ts', '');

    const findings = auditFileNaming(tmp, [f1, f2, f3, f4, f5, f6]);
    assert.equal(findings.length, 3);
    assert.ok(findings.some((f) => f.includes('LoginPage.ts') && f.includes('kebab-case')));
    assert.ok(findings.some((f) => f.includes('header-nav.ts') && f.includes('*.component.ts')));
    assert.ok(findings.some((f) => f.includes('checkoutFlow.spec.ts') && f.includes('kebab-case')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('auditSpecBusinessTitles blocks UI jargon in test()/test.describe() and opaque ID-only titles', () => {
  const spec = `
    test.describe('Click login button flow @p0', () => {
      test('Fill input field and check checkbox @smoke', async () => {});
      test('TC-104 @p0', async () => {});
      test('test 1 @regression', async () => {});
      test('Standard customer completes checkout with valid payment @p0 @smoke', async () => {});
    });
  `;
  const findings = auditSpecBusinessTitles('tests/checkout.spec.ts', spec);
  assert.equal(findings.length, 4);
  assert.ok(findings.some((f) => f.includes('[Business Language Rule]') && f.includes('test.describe')));
  assert.ok(findings.some((f) => f.includes('[Business Language Rule]') && f.includes('Fill input field')));
  assert.ok(findings.some((f) => f.includes('[Test Title Readability]') && f.includes('TC-104')));
  assert.ok(findings.some((f) => f.includes('[Test Title Readability]') && f.includes('test 1')));
});

test('auditDuplicatesAndSharedModules catches duplicate symbols, filenames, test titles, and locator similarity ratchet', () => {
  const tmp = makeTmpDir('asqe-dups-');
  try {
    const c1 = writeFile(
      tmp,
      'src/components/login-form.component.ts',
      `
        export class LoginFormComponent {
          constructor(page: any) {
            this.u = page.getByLabel('Username');
            this.p = page.getByLabel('Password');
            this.s = page.getByRole('button', { name: 'Sign in' });
          }
        }
      `
    );
    const c2 = writeFile(
      tmp,
      'src/domains/auth/components/login-form.component.ts',
      `
        export class LoginFormComponent {
          constructor(page: any) {
            this.u = page.getByLabel('Username');
            this.p = page.getByLabel('Password');
            this.s = page.getByRole('button', { name: 'Sign in' });
          }
        }
      `
    );
    const s1 = writeFile(
      tmp,
      'tests/auth-a.spec.ts',
      `test('Customer signs in with valid credentials @p0', async () => {});`
    );
    const s2 = writeFile(
      tmp,
      'tests/auth-b.spec.ts',
      `test('Customer signs in with valid credentials @smoke', async () => {});`
    );

    const res = auditDuplicatesAndSharedModules(tmp, {
      srcFiles: [c1, c2],
      specFiles: [s1, s2],
      changedFilesSet: new Set(['src/domains/auth/components/login-form.component.ts']),
    });
    assert.ok(res.violations.some((v) => v.includes('[Duplicate Exported Symbol]') && v.includes('LoginFormComponent')));
    assert.ok(res.violations.some((v) => v.includes('[Duplicate Module Filename]') && v.includes('login-form.component.ts')));
    assert.ok(res.violations.some((v) => v.includes('[Duplicate Test Title]')));
    assert.ok(res.violations.some((v) => v.includes('[Duplicate Locator Similarity]') && v.includes('100%')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('audit-cli-format parses flags, structures findings, filters by files, and groups compact output by rule', () => {
  const opts = parseAuditCliArgs(['--json', '--compact', '--changed', '--files=src/a.ts,tests/b.spec.ts', '--squad=checkout']);
  assert.equal(opts.json, true);
  assert.equal(opts.compact, true);
  assert.equal(opts.changedOnly, true);
  assert.equal(opts.filterSquad, 'checkout');
  assert.deepEqual(opts.explicitFiles, ['src/a.ts', 'tests/b.spec.ts']);

  const f1 = '[Flaky Wait Ban] src/pages/a.page.ts:12 calls `waitForTimeout()`. | Fix: Use expect().';
  const f2 = '[Flaky Wait Ban] src/pages/b.page.ts:8 calls `waitForTimeout()`. | Fix: Use expect().';
  const f3 = '[Naming Convention Gate] src/pages/Bad.ts does not use kebab-case. | Fix: Rename.';

  const rec = parseFindingRecord(f1);
  assert.equal(rec.rule, 'Flaky Wait Ban');
  assert.equal(rec.file, 'src/pages/a.page.ts');
  assert.equal(rec.line, 12);
  assert.equal(rec.fix, 'Use expect().');

  const scoped = filterFindingsByFiles([f1, f2, f3], new Set(['src/pages/a.page.ts']));
  assert.deepEqual(scoped, [f1]);

  const grouped = formatCompactGroupedFindings([f1, f2, f3], { maxPerRule: 1 });
  assert.match(grouped, /\[Flaky Wait Ban\] \(2 findings\):/);
  assert.match(grouped, /\(\+1 more \[Flaky Wait Ban\] finding/);
  assert.match(grouped, /\[Naming Convention Gate\] \(1 finding\):/);
});

test('audit-solid.mjs CLI supports --json and --files end-to-end on a temp workspace', () => {
  const tmp = makeTmpDir('asqe-cli-e2e-');
  try {
    writeFile(
      tmp,
      'src/pages/bad.page.ts',
      `export class BadPage {\n  async go(page: any) { await page.waitForTimeout(500); }\n}\n`
    );
    writeFile(
      tmp,
      'src/pages/good.page.ts',
      `export class GoodPage {\n  async go(page: any) { await page.goto('/ok'); }\n}\n`
    );

    const failRes = spawnSync(process.execPath, [AUDIT_SCRIPT, '--json', '--files=src/pages/bad.page.ts'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    assert.equal(failRes.status, 1);
    const parsedFail = JSON.parse(failRes.stdout);
    assert.equal(parsedFail.ok, false);
    assert.equal(parsedFail.violations.length, 1);
    assert.equal(parsedFail.violations[0].rule, 'Flaky Wait Ban');
    assert.equal(parsedFail.violations[0].file, 'src/pages/bad.page.ts');
    assert.ok(parsedFail.violations[0].fix);

    const passRes = spawnSync(process.execPath, [AUDIT_SCRIPT, '--json', '--files=src/pages/good.page.ts'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    assert.equal(passRes.status, 0);
    const parsedPass = JSON.parse(passRes.stdout);
    assert.equal(parsedPass.ok, true);
    assert.equal(parsedPass.counts.violations, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('review nit 1: narrows setTimeout, non-Playwright { timeout } literals, describe-scoped duplicate titles, and comma-separated safe root tags', () => {
  // 1a. Non-Playwright config { timeout: 30000 }, @timer-reason, and src/shared/ are NOT falsely flagged
  const helperCode = `
    const retryPolicy = { timeout: 30000, retries: 2 };
    // @timer-reason: exponential backoff for webhook delivery polling
    const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
    export { retryPolicy, delay };
  `;
  assert.deepEqual(analyzePlaywrightFile('src/api/webhook.helper.ts', helperCode), []);
  assert.deepEqual(
    analyzePlaywrightFile('src/shared/api/backoff.helper.ts', 'export const wait = () => setTimeout(() => {}, 50);'),
    []
  );

  // 1b. Same test title under DIFFERENT test.describe() blocks is allowed; under SAME describe is blocked
  const tmp = makeTmpDir('asqe-nit1-');
  try {
    const adminSpec = writeFile(
      tmp,
      'tests/admin.spec.ts',
      `test.describe('Admin portal @p0', () => {\n  test('Views account summary dashboard @p0', async () => {});\n});\n`
    );
    const viewerSpec = writeFile(
      tmp,
      'tests/viewer.spec.ts',
      `test.describe('Viewer portal @p0', () => {\n  test('Views account summary dashboard @p0', async () => {});\n});\n`
    );
    const dupAdminSpec = writeFile(
      tmp,
      'tests/admin-extra.spec.ts',
      `test.describe('Admin portal @regression', () => {\n  test('Views account summary dashboard @regression', async () => {});\n});\n`
    );
    const okRes = auditDuplicatesAndSharedModules(tmp, { specFiles: [adminSpec, viewerSpec] });
    assert.equal(okRes.violations.filter((v) => v.includes('[Duplicate Test Title]')).length, 0);

    const dupRes = auditDuplicatesAndSharedModules(tmp, { specFiles: [adminSpec, dupAdminSpec] });
    assert.equal(dupRes.violations.filter((v) => v.includes('[Duplicate Test Title]')).length, 1);

    // 1c. Comma-separated safe root tags (e.g. 'header, nav', 'form, [role="dialog"], main') are safe
    const navComp = writeFile(
      tmp,
      'src/components/nav-bar.component.ts',
      `export class NavBarComponent { constructor(p: any) { this.a = p.locator('header, nav'); this.b = p.locator('form, [role="dialog"], main'); } }\n`
    );
    const locViolations = [];
    auditLocatorStrength(tmp, [navComp], [], { violations: locViolations });
    assert.deepEqual(locViolations, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('review nits 3 & 4: non-git / no-HEAD workspace degrades similarity ratchet to advisory and fresh init scaffold passes audit with 0 violations', () => {
  const tmp = makeTmpDir('asqe-nit34-');
  try {
    const syncScript = path.join(REPO_ROOT, 'scripts', 'sync-skills.mjs');
    const initRes = spawnSync(process.execPath, [syncScript, 'init', '--reset', '--url', 'https://example.test'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    assert.equal(initRes.status, 0, `init failed: ${initRes.stderr}`);

    // Day-one non-git audit must pass with 0 violations (naming gate & all scaffolded files clean)
    const auditRes = spawnSync(process.execPath, [path.join(tmp, 'scripts', 'audit-solid.mjs'), '--json'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    assert.equal(auditRes.status, 0, `scaffold audit failed: ${auditRes.stdout}\n${auditRes.stderr}`);
    const parsed = JSON.parse(auditRes.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.counts.violations, 0);

    // Adding two similar components in a non-git repo degrades similarity to advisory (warning, exit 0)
    const compBody = (cls) =>
      `import { Locator, Page } from '@playwright/test';\nimport { IdentifiableComponent } from '@contracts/identifiable-component.contract';\nexport class ${cls} implements IdentifiableComponent {\n  readonly root: Locator;\n  readonly a: Locator;\n  readonly b: Locator;\n  readonly c: Locator;\n  constructor(page: Page) {\n    this.root = page.locator('main');\n    this.a = page.getByLabel('Email');\n    this.b = page.getByLabel('Password');\n    this.c = page.getByRole('button', { name: 'Continue' });\n  }\n}\n`;
    writeFile(tmp, 'src/components/alpha-form.component.ts', compBody('AlphaFormComponent'));
    writeFile(tmp, 'src/components/beta-form.component.ts', compBody('BetaFormComponent'));

    const nonGitAudit = spawnSync(process.execPath, [path.join(tmp, 'scripts', 'audit-solid.mjs'), '--json'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    assert.equal(nonGitAudit.status, 0, `non-git similarity should be advisory: ${nonGitAudit.stdout}`);
    const parsedNonGit = JSON.parse(nonGitAudit.stdout);
    assert.equal(parsedNonGit.counts.violations, 0);
    assert.ok(parsedNonGit.warnings.some((w) => w.rule === 'Duplicate Locator Similarity'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
