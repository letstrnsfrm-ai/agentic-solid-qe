import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  bootstrapWorkspace,
  makeCoverageState,
  makeMinimalTape,
  parseJsonOutput,
  runCli,
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';

test('Tier 4 — Scenario 1: Greenfield team onboarding with functional + NFR baseline & autonomous nfr focus', async () => {
  await withTempWorkspace('t4-s1-greenfield', (tmpDir) => {
    bootstrapWorkspace(tmpDir, {
      name: 'FinTech Portal',
      url: 'https://staging.fintech.example.test',
    });

    const tapes = [
      makeMinimalTape({
        scenarioId: 'transfer-happy-path',
        title: 'User submits domestic wire transfer',
        charter: 'happy-path-baseline',
        baseUrl: 'https://staging.fintech.example.test',
        tags: ['@p0', '@smoke'],
      }),
      makeMinimalTape({
        scenarioId: 'transfer-a11y-wcag',
        title: 'Wire transfer page meets WCAG AA standards',
        charter: 'accessibility',
        baseUrl: 'https://staging.fintech.example.test',
        tags: ['@nfr', '@a11y'],
      }),
      makeMinimalTape({
        scenarioId: 'transfer-perf-budget',
        title: 'Wire transfer meets Core Web Vitals budget',
        charter: 'performance-budget',
        baseUrl: 'https://staging.fintech.example.test',
        tags: ['@nfr', '@perf'],
        networkContracts: [
          {
            urlPattern: '/api/transfers',
            method: 'POST',
            expectedStatus: 201,
            maxLatencyMs: 500,
          },
        ],
      }),
      makeMinimalTape({
        scenarioId: 'transfer-security-hygiene',
        title: 'Wire transfer enforces CSP and cookie security hygiene',
        charter: 'security-hygiene',
        baseUrl: 'https://staging.fintech.example.test',
        tags: ['@nfr', '@security'],
      }),
    ];

    for (const tape of tapes) {
      writeFixtureFile(tmpDir, `.exploratory/tapes/${tape.scenarioId}.json`, tape);
    }

    const val = runCli('validate-tapes.mjs', [], tmpDir);
    assert.equal(val.status, 0, `validate-tapes failed:\n${val.combined}`);

    for (const tape of tapes) {
      const comp = runCli('compile-tape.mjs', [tape.scenarioId, '--apply', '--skip-map'], tmpDir);
      assert.equal(comp.status, 0, `compile-tape ${tape.scenarioId} failed:\n${comp.combined}`);
      assert.equal(
        fs.existsSync(path.join(tmpDir, `tests/${tape.scenarioId}.spec.ts`)),
        true
      );
    }

    const audit = runCli('audit-solid.mjs', [], tmpDir);
    assert.equal(audit.status, 0, `audit-solid failed:\n${audit.combined}`);

    const autoStart = runCli(
      'orchestrate.mjs',
      ['--autonomous', 'start', '--focus', 'nfr', '--json'],
      tmpDir
    );
    assert.equal(
      autoStart.status,
      0,
      `orchestrate --autonomous start --focus nfr failed:\n${autoStart.combined}`
    );
    const autoJson = parseJsonOutput(autoStart.stdout, 'Scenario 1 autonomous start');
    assert.equal(autoJson.session?.objectives?.focus, 'nfr');

    const cov = runCli('analyze-coverage.mjs', ['--json'], tmpDir);
    assert.equal(cov.status, 0, `analyze-coverage failed:\n${cov.combined}`);
    const covJson = parseJsonOutput(cov.stdout, 'Scenario 1 analyze-coverage');
    assert.ok(covJson.coverageMatrix, 'Expected coverageMatrix in Scenario 1');
    assert.ok(covJson.nfrCoverage, 'Expected nfrCoverage in Scenario 1');

    const orch = runCli('orchestrate.mjs', ['--json'], tmpDir);
    assert.equal(orch.status, 0, `orchestrate --json failed:\n${orch.combined}`);
    const orchJson = parseJsonOutput(orch.stdout, 'Scenario 1 orchestrate');
    assert.ok(orchJson.healthSnapshot?.nfrCoverage !== undefined);
  });
});

test('Tier 4 — Scenario 2: Shared-staging failure triage preserves neverWeakenAssertions & prevents unsafe mutations', async () => {
  await withTempWorkspace('t4-s2-staging-triage', (tmpDir) => {
    bootstrapWorkspace(tmpDir, { name: 'Shared Staging App' });

    const compRel = 'src/components/order-summary.component.ts';
    const compOriginal = [
      "import { Locator, Page } from '@playwright/test';",
      'export class OrderSummaryComponent {',
      '  readonly totalLabel: Locator;',
      '  constructor(private readonly page: Page) {',
      "    this.totalLabel = this.page.getByRole('heading', { name: 'Order Total' });",
      '  }',
      '}',
      '',
    ].join('\n');
    const compAbs = writeFixtureFile(tmpDir, compRel, compOriginal);

    const specRel = 'tests/order-summary.spec.ts';
    writeFixtureFile(
      tmpDir,
      specRel,
      [
        "import { test, expect } from '@fixtures/app.fixture';",
        "test('Order summary displays total @p0', async ({ page }) => {",
        "  await test.step('verify total', async () => {",
        '    await expect(page).toHaveURL(/orders/);',
        '  });',
        '});',
        '',
      ].join('\n')
    );

    const scenarios = [
      {
        error: 'Order #ORD-8821 not found: shared staging seed record already deleted by concurrent run',
        expected: 'data-drift',
      },
      {
        error: 'Error: expect(received).toHaveText(expected) — Expected string: "$49.00", Received string: "$0.00"',
        expected: 'app-regression',
      },
      {
        error: 'Accessibility audit failed: 3 serious axe violations (button-name, color-contrast)',
        expected: 'a11y-regression',
      },
      {
        error: 'Performance budget exceeded: LCP 5200ms > 2500ms and TBT 680ms > 300ms',
        expected: 'perf-regression',
      },
    ];

    for (const sc of scenarios) {
      const res = runCli(
        'heal-drift.mjs',
        ['--spec', specRel, '--error', sc.error, '--json'],
        tmpDir
      );
      assert.equal(res.status, 0, `heal-drift failed for ${sc.expected}:\n${res.combined}`);
      const out = parseJsonOutput(res.stdout, `Scenario 2 heal-drift (${sc.expected})`);
      assert.equal(
        out.rootCause?.category,
        sc.expected,
        `Expected '${sc.expected}', got '${out.rootCause?.category}'`
      );
      assert.equal(
        out.rootCause?.neverWeakenAssertions,
        true,
        `Expected neverWeakenAssertions === true for ${sc.expected}`
      );
    }

    assert.equal(
      fs.readFileSync(compAbs, 'utf8'),
      compOriginal,
      'Component file must remain untouched during read-only staging triage'
    );
  });
});

test('Tier 4 — Scenario 3: PR teammate ci-summary + Cloud telemetry governance without secret leaks', async () => {
  await withTempWorkspace('t4-s3-pr-governance', (tmpDir) => {
    bootstrapWorkspace(tmpDir, { name: 'Enterprise Billing' });

    writeFixtureFile(
      tmpDir,
      'tests/billing-baseline.spec.ts',
      [
        "import { test, expect } from '@fixtures/app.fixture';",
        "test('Billing checkout baseline @p0 @nfr @a11y', async ({ page }) => {",
        "  await test.step('Verify billing page', async () => {",
        '    await expect(page).toHaveURL(/billing/);',
        '  });',
        '});',
        '',
      ].join('\n')
    );

    writeFixtureFile(
      tmpDir,
      'reports/.coverage-state.json',
      makeCoverageState({
        lastRun: {
          completedAt: '2026-11-30T12:05:00.000Z',
          status: 'passed',
          durationMs: 980,
          passed: 1,
          failed: 0,
          skipped: 0,
          totalExecuted: 1,
        },
        tests: {
          'tests/billing-baseline.spec.ts::Billing checkout baseline @p0 @nfr @a11y': {
            status: 'passed',
            durationMs: 980,
            steps: ['Verify billing page'],
            ranAt: '2026-11-30T12:05:00.000Z',
          },
        },
        runtimeAnomalies: [
          {
            specFile: 'tests/billing-baseline.spec.ts',
            testTitle: 'Billing checkout baseline @p0 @nfr @a11y',
            kind: 'http-5xx',
            status: 502,
            message: 'GET /api/tax-rates returned 502',
          },
        ],
        nfrAnnotations: [
          {
            specFile: 'tests/billing-baseline.spec.ts',
            testTitle: 'Billing checkout baseline @p0 @nfr @a11y',
            type: 'nfr:a11y',
            description: 'WCAG AA passed',
          },
        ],
      })
    );

    writeFixtureFile(
      tmpDir,
      'defects/DEFECT-2026-01.md',
      '# DEFECT-2026-01: Tax Rate Service 502\n\n- Severity: High\n- Status: Open\n'
    );

    const summaryRes = runCortex(['ci-summary'], tmpDir);
    assert.equal(summaryRes.status, 0, `cortex ci-summary failed:\n${summaryRes.combined}`);
    assert.match(summaryRes.stdout, /^#/m, 'PR summary must contain Markdown headings');
    assert.match(summaryRes.stdout, /NFR/i, 'PR summary must include NFR section');
    assert.match(summaryRes.stdout, /Coverage/i, 'PR summary must include Coverage section');
    assert.match(
      summaryRes.stdout,
      /DEFECT-2026-01|defect/i,
      'PR summary must surface open defects'
    );
    assert.match(
      summaryRes.stdout,
      /anomal|502|runtime/i,
      'PR summary must surface runtime anomalies'
    );

    const secretToken = 'super-secret-cloud-token-do-not-leak-9999';
    const cloudRes = runCli('report-cloud.mjs', ['--dry-run'], tmpDir, {
      CORTEX_CLOUD_TOKEN: secretToken,
      CORTEX_CLOUD_URL: 'https://cloud.example.test/api/v1/reports',
    });
    assert.equal(cloudRes.status, 0, `report-cloud --dry-run failed:\n${cloudRes.combined}`);
    assert.equal(
      cloudRes.combined.includes(secretToken),
      false,
      'Cloud dry-run output must NEVER leak CORTEX_CLOUD_TOKEN'
    );

    const payload = parseJsonOutput(cloudRes.stdout, 'Scenario 3 report-cloud');
    assert.equal(payload.schemaVersion, '1.0.0');
    assert.equal(payload.solidPassed, true);
    assert.equal(payload.tokenFootprint?.budgetsPassed, true);
    assert.ok(Buffer.byteLength(JSON.stringify(payload), 'utf8') <= 64 * 1024);
  });
});
