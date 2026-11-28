import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  auditPitOfSuccess,
  auditSkipTraceability,
  auditSpecFixtureDI,
  extractSpecMagicStringLiterals,
} from '../lib/audit-solid-rules.mjs';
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
      const testsBlock = Array.from({ length: 6 }, (_, j) => `test('case ${j}', async ({ appPage }) => {});`).join('\n');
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
