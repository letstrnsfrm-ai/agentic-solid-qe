import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  auditPitOfSuccess,
  auditSkipTraceability,
  auditSpecAssertionQuality,
  auditSpecCiPolicyHygiene,
  auditSpecDeterminism,
  auditSpecFixtureDI,
  auditSpecLocatorEncapsulation,
  extractSpecMagicStringLiterals,
} from '../lib/audit-solid-rules.mjs';
import { analyzeComponentLocators, auditLocatorStrength } from '../lib/audit-locator-advisory.mjs';
import { applySuppressions } from '../lib/audit-solid-suppressions.mjs';
import { scaffoldStarterTemplates } from '../lib/init-scaffolds.mjs';

test('extractSpecMagicStringLiterals strips short enum toBe/toEqual/toStrictEqual assertions', () => {
  const specBody = `
    test('filter by User Role Admin', async ({ adminPage }) => {
      await adminPage.systemUsers.filterByRole('Admin');
      for (const role of roles) expect(role).toBe('Admin');
      expect(status).toEqual('Enabled');
      expect(code).toStrictEqual('ACTIVE');
    });
  `;
  const literals = extractSpecMagicStringLiterals(specBody);
  assert.equal(literals.has('Admin'), false, 'short toBe/filterByRole literal should be stripped');
  assert.equal(literals.has('Enabled'), false, 'short toEqual literal should be stripped');
  assert.equal(literals.has('ACTIVE'), false, 'short toStrictEqual literal should be stripped');
});

test('extractSpecMagicStringLiterals still catches multi-word validation messages in toBe', () => {
  const specBody = `
    test('invalid login', async ({ loginPage }) => {
      expect(errText).toBe('Epic sadface: Username and password do not match');
    });
  `;
  const literals = extractSpecMagicStringLiterals(specBody);
  assert.equal(literals.has('Epic sadface: Username and password do not match'), true);
});

test('auditSkipTraceability flags bare test.skip and test.fixme without defect/reason link', () => {
  const bareSkip = `
    test.skip('filter by Vacancy narrows the list @regression', async () => {
      // UI offers only No Records Found
    });
    test.fixme('Add User validation count @regression', async () => {});
  `;
  const findings = auditSkipTraceability('tests/recruitment/recruitment.spec.ts', bareSkip);
  assert.equal(findings.length, 2);
  assert.match(findings[0], /\[Defect Traceability\]/);
  assert.match(findings[1], /\[Defect Traceability\]/);
});

test('auditSkipTraceability allows linked defects, @skip-reason, issue IDs, and runtime skip guards', () => {
  const traceable = `
    // See defects/DEFECT-20261128-vacancy-filter.md
    test.skip('filter by Vacancy narrows the list @regression', async () => {});

    // @skip-reason: Admin persona has zero leave entitlements on demo
    test.skip('Apply Leave form opens @regression', async () => {});

    test('filter by Hiring Manager @regression', async ({ recruitmentPage }) => {
      const manager = await recruitmentPage.firstManager();
      test.skip(!manager, 'No hiring managers exist on the shared demo right now');
      test.skip(
        !manager,
        'multi-line conditional guard reason'
      );
      test.skip(!manager, 'flaky');
    });

    /*
      Historical note: previously used test.skip('old broken test', async () => {})
      and test.fixme('another commented test', async () => {}) inside a block comment.
    */
  `;
  const findings = auditSkipTraceability('tests/recruitment/recruitment.spec.ts', traceable);
  assert.deepEqual(findings, []);
});

test('auditSpecFixtureDI flags direct new *Page() and new *Component() in specs', () => {
  const specCode = `
    test('Directory loads', async ({ page }) => {
      const dashboard = new DashboardPage(page);
      const nav = new SideNavComponent(page);
      await dashboard.open();
      await nav.goTo('Directory');
    });
  `;
  const findings = auditSpecFixtureDI('tests/directory/directory.spec.ts', specCode);
  assert.equal(findings.length, 1);
  assert.match(findings[0], /\[OCP\/ISP Fixture DI\]/);
  assert.match(findings[0], /DashboardPage, SideNavComponent/);

  // Setup files and DI fixture specs are clean
  assert.deepEqual(auditSpecFixtureDI('tests/auth.setup.ts', specCode), []);
  assert.deepEqual(
    auditSpecFixtureDI(
      'tests/directory/directory.spec.ts',
      `test('Directory loads', async ({ dashboardPage, directoryPage }) => { await dashboardPage.open(); });`
    ),
    []
  );
});

test('auditPitOfSuccess emits API/Seeder and Workflow Adherence advisories at scale', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-scale-'));
  try {
    const specs = [];
    for (let i = 0; i < 4; i += 1) {
      const specPath = path.join(tmpDir, `mod-${i}.spec.ts`);
      const testsBlock = Array.from(
        { length: 6 },
        (_, j) => `test('case ${j}', async ({ appPage }) => { await expect(appPage.heading).toHaveText('ok'); });`
      ).join('\n');
      fs.writeFileSync(specPath, testsBlock, 'utf8');
      specs.push(specPath);
    }

    const violations = [];
    const warnings = [];
    auditPitOfSuccess({
      root: tmpDir,
      fs,
      path,
      stripComments: (s) => s,
      specFiles: specs,
      apiFilesCount: 0,
      seederFilesCount: 0,
      totalShards: 0,
      violations,
      warnings,
    });

    assert.deepEqual(violations, []);
    assert.equal(warnings.some((w) => w.includes('[API/Seeder Advisory]')), true);
    assert.equal(warnings.some((w) => w.includes('[Workflow Adherence Advisory]')), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('scaffoldStarterTemplates wires NFR collectors, runtimeGuard, API client, and StateSeeder', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-scaffold-'));
  try {
    const writeFileSafe = (filePath, content) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content, 'utf8');
    };

    scaffoldStarterTemplates({
      targetRoot: tmpDir,
      resolvedUrl: 'https://demo.example.com',
      overwrite: true,
      writeFileSafe,
    });

    const fixture = fs.readFileSync(path.join(tmpDir, 'src/fixtures/app.fixture.ts'), 'utf8');
    const seeder = fs.readFileSync(path.join(tmpDir, 'src/seeders/state.seeder.ts'), 'utf8');
    const envExample = fs.readFileSync(path.join(tmpDir, '.env.example'), 'utf8');

    assert.match(fixture, /NfrBudgetBuilder\.runtimeGuard\(\)/);
    assert.match(fixture, /attachRuntimeGuard/);
    assert.match(fixture, /a11yCollector:\s*AccessibilityCollector/);
    assert.match(fixture, /perfCollector:\s*PerformanceCollector/);
    assert.match(fixture, /securityCollector:\s*SecurityHygieneCollector/);
    assert.match(fixture, /from '@shared\/api\/app-api\.client'/);
    assert.match(fixture, /apiClient:\s*AppApiClient/);
    assert.match(fixture, /stateSeeder:\s*StateSeeder/);
    assert.match(fixture, /registerOverlayHandlers\(page\)/);
    assert.match(seeder, /implements StateSeederContract/);
    assert.match(envExample, /PLAYWRIGHT_PROXY/);
    assert.match(envExample, /IGNORE_HTTPS_ERRORS/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('auditSpecLocatorEncapsulation flags raw page.locator/getBy* in specs, skips setup/comments, and supports suppressions', () => {
  const leakySpec = `
    test('login page branding @smoke', async ({ page, loginPage }) => {
      // page.locator('.commented-out') should be ignored
      await loginPage.open();
      await expect(page.locator('.orangehrm-login-branding')).toBeVisible();
      await page.getByText('Forgot your password?').click();
      await expect(page.getByRole('heading', { name: 'Reset Password' })).toBeVisible();
      await expect(page.frameLocator('iframe').getByTestId('ok')).toBeVisible();
    });
  `;
  const findings = auditSpecLocatorEncapsulation('tests/auth/login.spec.ts', leakySpec);
  assert.equal(findings.length, 4);
  assert.ok(findings.every((f) => f.startsWith('[SRP Locator Encapsulation] tests/auth/login.spec.ts:')));
  assert.match(findings[0], /`page\.locator\(\.\.\.\)`/);
  assert.match(findings[1], /`page\.getByText\(\.\.\.\)`/);
  assert.match(findings[2], /`page\.getByRole\(\.\.\.\)`/);
  assert.match(findings[3], /`page\.frameLocator\(\.\.\.\)`/);

  // Setup files and encapsulated specs are clean
  assert.deepEqual(auditSpecLocatorEncapsulation('tests/auth.setup.ts', leakySpec), []);
  assert.deepEqual(
    auditSpecLocatorEncapsulation(
      'tests/auth/login.spec.ts',
      `test('login @p0', async ({ page, loginPage }) => { await loginPage.open(); await expect(page).toHaveURL(/dashboard/); });`
    ),
    []
  );

  // Reviewed file-level suppression silences findings cleanly
  const { remaining, suppressed } = applySuppressions(findings, [
    {
      rule: 'srp locator encapsulation',
      file: 'tests/auth/login.spec.ts',
      reason: 'Legacy spec pending POM migration',
      source: '.audit-solid.json',
    },
  ]);
  assert.deepEqual(remaining, []);
  assert.equal(suppressed.length, 4);
});

test('analyzeComponentLocators flags positional .nth(N) and audits src/pages/ files alongside components', () => {
  const pageCode = `
    export class PimPage {
      constructor(page: any) {
        this.heading = page.locator('h6.oxd-text--h6');
        this.secondRow = page.getByRole('row').nth(1);
        this.dynamicRow = (i: number) => page.getByRole('row').nth(i);
      }
    }
  `;
  const findings = analyzeComponentLocators('src/pages/pim.page.ts', pageCode);
  assert.equal(findings.length, 2);
  assert.match(findings[0].message, /\[Locator Strength Advisory\] src\/pages\/pim\.page\.ts:\d+ uses brittle CSS class selector/);
  assert.match(findings[1].message, /\[Locator Strength Advisory\] src\/pages\/pim\.page\.ts:\d+ uses positional \.nth\(1\)/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-page-loc-'));
  try {
    const pageFile = path.join(tmpDir, 'src/pages/pim.page.ts');
    fs.mkdirSync(path.dirname(pageFile), { recursive: true });
    fs.writeFileSync(pageFile, pageCode, 'utf8');
    const warnings = [];
    auditLocatorStrength(tmpDir, [pageFile], warnings);
    assert.equal(warnings.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('auditSpecCiPolicyHygiene flags local retries and inflated timeouts (> 60s), skips setup/comments, and supports suppressions', () => {
  const badSpec = `
    // test.describe.configure({ retries: 2, timeout: 180000 });
    test.describe('Leave @smoke', () => {
      test.describe.configure({ timeout: 120000, retries: 2 });
      test('slow flow @regression', async ({ leavePage }) => {
        test.setTimeout(90_000);
        await leavePage.open();
      });
    });
  `;
  const findings = auditSpecCiPolicyHygiene('tests/leave/leave.spec.ts', badSpec);
  assert.equal(findings.length, 3);
  assert.ok(findings.every((f) => f.startsWith('[CI Policy Hygiene] tests/leave/leave.spec.ts:')));
  assert.match(findings[0], /overrides `retries`/);
  assert.match(findings[1], /120000ms > 60000ms/);
  assert.match(findings[2], /90000ms > 60000ms/);

  // Setup files and reasonable configs (<= 60s, retries: 0) are clean
  assert.deepEqual(auditSpecCiPolicyHygiene('tests/auth.setup.ts', badSpec), []);
  assert.deepEqual(
    auditSpecCiPolicyHygiene(
      'tests/leave/leave.spec.ts',
      `test.describe.configure({ timeout: 60000, retries: 0 }); test.setTimeout(45000);`
    ),
    []
  );

  const { remaining, suppressed } = applySuppressions(findings, [
    {
      rule: 'ci policy hygiene',
      file: 'tests/leave/leave.spec.ts',
      reason: 'Shared demo latency exception tracked in #200',
      source: '.audit-solid.json',
    },
  ]);
  assert.deepEqual(remaining, []);
  assert.equal(suppressed.length, 3);
});

test('auditSpecDeterminism warns on excessive runtime skips or conditional branches in specs', () => {
  const branchySpec = `
    test('drifting demo @regression', async ({ dirPage }) => {
      test.skip(!a, 'missing a');
      test.skip(!b, 'missing b');
      test.skip(!c, 'missing c');
      if (count === 0) {
        await dirPage.checkEmpty();
      }
      if (hasFilter) {
        await dirPage.filter();
      }
      if (hasCard) {
        await dirPage.openCard();
      }
    });
  `;
  const advisories = auditSpecDeterminism('tests/directory/directory.spec.ts', branchySpec);
  assert.equal(advisories.length, 2);
  assert.match(advisories[0], /\[Determinism Advisory\].*3 runtime/);
  assert.match(advisories[1], /\[Determinism Advisory\].*3 conditional/);
  assert.deepEqual(
    auditSpecDeterminism('tests/auth/login.spec.ts', `test('login @p0', async ({ loginPage }) => { await loginPage.open(); });`),
    []
  );
});

test('auditPitOfSuccess flags unused seeders and missing NFR activation at scale, and clears when used', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-nfr-seeder-'));
  try {
    const specs = [];
    for (let i = 0; i < 4; i += 1) {
      const specPath = path.join(tmpDir, `mod-${i}.spec.ts`);
      fs.writeFileSync(specPath, `test('case ${i}', async ({ appPage }) => { await appPage.open(); });\n`, 'utf8');
      specs.push(specPath);
    }

    const warnings = [];
    auditPitOfSuccess({
      root: tmpDir,
      fs,
      path,
      stripComments: (s) => s,
      specFiles: specs,
      apiFilesCount: 1,
      seederFilesCount: 1,
      totalShards: 1,
      violations: [],
      warnings,
    });
    assert.equal(warnings.some((w) => w.includes('[API/Seeder Advisory]') && w.includes('0 specs or fixtures invoke')), true);
    assert.equal(warnings.some((w) => w.includes('[NFR Activation Advisory]')), true);

    // Crediting auto-wired NFR and auto-seeding fixtures clears both advisories
    const fxDir = path.join(tmpDir, 'src', 'fixtures');
    fs.mkdirSync(fxDir, { recursive: true });
    fs.writeFileSync(
      path.join(fxDir, 'app.fixture.ts'),
      `runtimeGuard: [async ({ page }, use) => { attachRuntimeGuard(page); await use(); }, { auto: true }],\nseeded: async ({ seeder }, use) => { await use(await seeder.seed()); }\n`,
      'utf8'
    );
    const autoFxWarnings = [];
    auditPitOfSuccess({
      root: tmpDir,
      fs,
      path,
      stripComments: (s) => s,
      specFiles: specs,
      apiFilesCount: 1,
      seederFilesCount: 1,
      totalShards: 1,
      violations: [],
      warnings: autoFxWarnings,
    });
    assert.equal(autoFxWarnings.some((w) => w.includes('[API/Seeder Advisory]')), false);
    assert.equal(autoFxWarnings.some((w) => w.includes('[NFR Activation Advisory]')), false);
    fs.rmSync(fxDir, { recursive: true, force: true });

    // Once specs actually use stateSeeder and a11yCollector, both advisories clear
    fs.writeFileSync(
      specs[0],
      `test('seeded a11y @nfr', async ({ stateSeeder, a11yCollector }) => { await stateSeeder.seed(); await a11yCollector.collect(); });\n`,
      'utf8'
    );
    const cleanWarnings = [];
    auditPitOfSuccess({
      root: tmpDir,
      fs,
      path,
      stripComments: (s) => s,
      specFiles: specs,
      apiFilesCount: 1,
      seederFilesCount: 1,
      totalShards: 1,
      violations: [],
      warnings: cleanWarnings,
    });
    assert.equal(cleanWarnings.some((w) => w.includes('[API/Seeder Advisory]')), false);
    assert.equal(cleanWarnings.some((w) => w.includes('[NFR Activation Advisory]')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('scaffoldStarterTemplates wires teardownAll, strict runtimeGuard.assertClean(), LayoutCollector, and cross-browser storageState in config', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-scaffold-v2-'));
  try {
    const writeFileSafe = (filePath, content) => {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content, 'utf8');
    };
    scaffoldStarterTemplates({
      targetRoot: tmpDir,
      resolvedUrl: 'https://demo.example.com',
      overwrite: true,
      writeFileSafe,
    });

    const fixture = fs.readFileSync(path.join(tmpDir, 'src/fixtures/app.fixture.ts'), 'utf8');
    const seeder = fs.readFileSync(path.join(tmpDir, 'src/seeders/state.seeder.ts'), 'utf8');
    const envExample = fs.readFileSync(path.join(tmpDir, '.env.example'), 'utf8');
    const pwConfig = fs.readFileSync(path.resolve('playwright.config.ts'), 'utf8');

    assert.match(seeder, /async teardown\(handle: SeededStateHandle\)/);
    assert.match(seeder, /async teardownAll\(\)/);
    assert.match(seeder, /deleteJson/);
    assert.match(fixture, /await seeder\.teardownAll\(\)/);
    assert.match(fixture, /asPersona:/);
    assert.match(fixture, /Missing storageState/);
    assert.match(fixture, /await ctx\.close\(\)/);
    assert.match(fixture, /layoutCollector:\s*LayoutCollector/);
    assert.match(fixture, /if \(!testError\) guard\.assertClean\(\)/);
    assert.match(envExample, /ADMIN_USERNAME=/);
    assert.match(envExample, /ASQE_STRICT_RUNTIME_GUARD=1/);
    assert.equal((pwConfig.match(/\.\.\.authStorageState/g) || []).length, 3, 'chromium, firefox, and webkit should share authStorageState');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('auditSpecAssertionQuality warns on tautological bounds, permissive empty-state OR-regexes, and visibility-only specs', () => {
  const weakSpec = `
    test('weak filter @regression', async ({ leavePage }) => {
      expect(rows.length).toBeGreaterThanOrEqual(0);
      await expect(leavePage.recordCount).toHaveText(/\\(\\d+\\) Records? Found|No Records Found/);
    });
  `;
  const weakFindings = auditSpecAssertionQuality('tests/leave/leave.spec.ts', weakSpec);
  assert.equal(weakFindings.length, 2);
  assert.match(weakFindings[0], /\[Assertion Quality Advisory\].*toBeGreaterThanOrEqual\(0\)/);
  assert.match(weakFindings[1], /\[Assertion Quality Advisory\].*permissive OR-regex/);

  const visOnlySpec = `
    test('tabs load @smoke', async ({ myInfoPage }) => {
      await expect(myInfoPage.heading).toBeVisible();
      await expect(myInfoPage.tabA).toBeVisible();
      await expect(myInfoPage.tabB).toBeVisible();
      await expect(myInfoPage.tabC).toBeVisible();
    });
  `;
  const visFindings = auditSpecAssertionQuality('tests/myinfo/myinfo.spec.ts', visOnlySpec);
  assert.equal(visFindings.length, 1);
  assert.match(visFindings[0], /only check visibility/);

  const strongSpec = `
    test('create employee @p0', async ({ pimPage }) => {
      await expect(pimPage.heading).toBeVisible();
      await expect(pimPage.recordCount).toHaveText('(1) Record Found');
      expect(rows.length).toBeGreaterThan(0);
    });
  `;
  assert.deepEqual(auditSpecAssertionQuality('tests/pim/pim.spec.ts', strongSpec), []);
});
