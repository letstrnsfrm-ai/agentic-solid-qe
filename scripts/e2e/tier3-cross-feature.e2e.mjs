import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  SCRIPTS_DIR,
  bootstrapWorkspace,
  makeMinimalTape,
  parseJsonOutput,
  runCli,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';

test('Tier 3 — Pipeline A: init -> functional+NFR tapes -> validate -> compile -> audit -> coverage -> orchestrate -> cloud report', async () => {
  await withTempWorkspace('t3-pipeline-a', (tmpDir) => {
    bootstrapWorkspace(tmpDir, { name: 'Storefront App' });
    const tscShimPath = writeFixtureFile(tmpDir, 'node_modules/.bin/tsc', '#!/bin/sh\nexit 0\n');
    fs.chmodSync(tscShimPath, 0o755);

    const functionalTape = makeMinimalTape({
      scenarioId: 'storefront-checkout',
      title: 'Customer completes storefront checkout',
      charter: 'happy-path-baseline',
      tags: ['@p0', '@smoke'],
      networkContracts: [
        {
          urlPattern: '/api/orders',
          method: 'POST',
          expectedStatus: 201,
          maxLatencyMs: 400,
        },
      ],
    });
    const a11yTape = makeMinimalTape({
      scenarioId: 'storefront-a11y-wcag',
      title: 'Storefront checkout meets WCAG AA accessibility',
      charter: 'accessibility',
      tags: ['@nfr', '@a11y'],
      expectedStates: [
        {
          description: 'Checkout page passes WCAG AA axe audit',
          businessStep: 'Run accessibility audit',
          assertionType: 'toPassAxeAudit',
          targetComponent: 'CheckoutFormComponent',
          targetProperty: 'root',
          expectedValueRef: 'NfrBudgetBuilder.wcagAA',
        },
      ],
    });

    writeFixtureFile(tmpDir, '.exploratory/tapes/storefront-checkout.json', functionalTape);
    writeFixtureFile(tmpDir, '.exploratory/tapes/storefront-a11y-wcag.json', a11yTape);

    const val = runCli('validate-tapes.mjs', [], tmpDir);
    assert.equal(val.status, 0, `validate-tapes failed:\n${val.combined}`);

    for (const id of ['storefront-checkout', 'storefront-a11y-wcag']) {
      const comp = runCli('compile-tape.mjs', [id, '--apply', '--skip-map'], tmpDir);
      assert.equal(comp.status, 0, `compile-tape ${id} failed:\n${comp.combined}`);
      assert.equal(
        fs.existsSync(path.join(tmpDir, `tests/${id}.spec.ts`)),
        true,
        `Expected tests/${id}.spec.ts`
      );
    }

    const audit = runCli('audit-solid.mjs', [], tmpDir);
    assert.equal(audit.status, 0, `audit-solid failed after compiling tapes:\n${audit.combined}`);

    const cov = runCli('analyze-coverage.mjs', ['--json'], tmpDir);
    assert.equal(cov.status, 0, `analyze-coverage failed:\n${cov.combined}`);
    const covJson = parseJsonOutput(cov.stdout, 'Pipeline A analyze-coverage');
    assert.ok(covJson.coverageMatrix, 'Expected coverageMatrix in analyze-coverage --json');
    assert.ok(covJson.nfrCoverage, 'Expected nfrCoverage in analyze-coverage --json');

    const orch = runCli('orchestrate.mjs', ['--loop', '--skip-tests', '--json'], tmpDir);
    assert.equal(orch.status, 0, `orchestrate --loop failed:\n${orch.combined}`);
    const orchJson = parseJsonOutput(orch.stdout, 'Pipeline A orchestrate --loop');
    assert.equal(
      Number.isInteger(orchJson.tokenUsed) && orchJson.tokenUsed >= 0,
      true,
      `Expected non-negative integer tokenUsed, got ${orchJson.tokenUsed}`
    );
    assert.ok(Object.hasOwn(orchJson, 'finalBlueprint'));

    const report = runCli('report-cloud.mjs', ['--dry-run'], tmpDir);
    assert.equal(report.status, 0, `report-cloud --dry-run failed:\n${report.combined}`);
    const cloudJson = parseJsonOutput(report.stdout, 'Pipeline A report-cloud');
    assert.equal(cloudJson.schemaVersion, '1.0.0');
    assert.equal(cloudJson.solidPassed, true);
    assert.ok(Buffer.byteLength(JSON.stringify(cloudJson), 'utf8') <= 64 * 1024);
  });
});

test('Tier 3 — Pipeline B: SystemMapReporter -> .coverage-state.json -> build-system-map -> analyze-coverage -> heal-drift', async () => {
  const { default: SystemMapReporter } = await import(
    pathToFileURL(path.join(SCRIPTS_DIR, 'system-map-reporter.mjs')).href
  );

  await withTempWorkspace('t3-pipeline-b', (tmpDir) => {
    bootstrapWorkspace(tmpDir, { name: 'Telemetry App' });
    const specAbs = writeFixtureFile(
      tmpDir,
      'tests/checkout-nfr.spec.ts',
      [
        "import { test, expect } from '@fixtures/app.fixture';",
        "test('Checkout NFR baseline @nfr @perf @a11y', async ({ page }) => {",
        "  await test.step('Verify checkout NFRs', async () => {",
        '    await expect(page).toHaveURL(/\\//);',
        '  });',
        '});',
        '',
      ].join('\n')
    );

    const reporter = new SystemMapReporter({ rootDir: tmpDir });
    reporter.onBegin({ rootDir: path.join(tmpDir, 'tests') });
    reporter.onTestEnd(
      {
        title: 'Checkout NFR baseline @nfr @perf @a11y',
        location: { file: specAbs },
        outcome: () => 'expected',
        annotations: [
          { type: 'nfr:a11y', description: '0 critical violations' },
          { type: 'nfr:perf', description: 'LCP=1400ms CLS=0.01' },
        ],
      },
      {
        status: 'passed',
        duration: 610,
        steps: [{ category: 'test.step', title: 'Verify checkout NFRs' }],
        attachments: [
          {
            name: 'runtime-anomalies.json',
            contentType: 'application/json',
            body: Buffer.from(
              JSON.stringify([{ kind: 'http-5xx', status: 503, message: 'POST /api/metrics 503' }]),
              'utf8'
            ),
          },
        ],
      }
    );
    reporter.onEnd({ status: 'passed', duration: 700 });

    const state = JSON.parse(
      fs.readFileSync(path.join(tmpDir, 'reports/.coverage-state.json'), 'utf8')
    );
    assert.ok(Array.isArray(state.runtimeAnomalies) && state.runtimeAnomalies.length >= 1);
    assert.ok(Array.isArray(state.nfrAnnotations) && state.nfrAnnotations.length >= 2);

    const mapRes = runCli('build-system-map.mjs', ['--json'], tmpDir);
    assert.equal(mapRes.status, 0, `build-system-map failed:\n${mapRes.combined}`);
    const mapJson = parseJsonOutput(mapRes.stdout, 'Pipeline B build-system-map');
    assert.equal(typeof mapJson, 'object');

    const covRes = runCli('analyze-coverage.mjs', ['--json'], tmpDir);
    assert.equal(covRes.status, 0, `analyze-coverage failed:\n${covRes.combined}`);
    const covJson = parseJsonOutput(covRes.stdout, 'Pipeline B analyze-coverage');
    assert.ok(
      covJson.coverageMatrix?.summary?.verifiedPassing >= 1,
      `Expected verifiedPassing >= 1 from .coverage-state.json:\n${JSON.stringify(covJson.coverageMatrix)}`
    );

    const healRes = runCli(
      'heal-drift.mjs',
      [
        '--spec',
        'tests/checkout-nfr.spec.ts',
        '--error',
        'Performance budget exceeded: LCP 4100ms > 2500ms',
        '--json',
      ],
      tmpDir
    );
    assert.equal(healRes.status, 0, `heal-drift failed:\n${healRes.combined}`);
    const healJson = parseJsonOutput(healRes.stdout, 'Pipeline B heal-drift');
    assert.equal(healJson.rootCause?.category, 'perf-regression');
  });
});

test('Tier 3 — Pipeline C: multi-squad federated flow (--squad checkout) across compile, audit, coverage', async () => {
  await withTempWorkspace('t3-pipeline-c', (tmpDir) => {
    bootstrapWorkspace(tmpDir, { name: 'Federated Commerce', squad: 'checkout' });

    const tape = makeMinimalTape({
      scenarioId: 'checkout-express-pay',
      title: 'Checkout squad express payment flow',
      tags: ['@p0', '@checkout'],
    });
    writeFixtureFile(tmpDir, '.exploratory/tapes/checkout-express-pay.json', tape);

    const comp = runCli(
      'compile-tape.mjs',
      ['checkout-express-pay', '--squad', 'checkout', '--apply', '--skip-map'],
      tmpDir
    );
    assert.equal(comp.status, 0, `compile-tape --squad checkout failed:\n${comp.combined}`);
    assert.equal(
      fs.existsSync(path.join(tmpDir, 'tests/checkout/checkout-express-pay.spec.ts')),
      true,
      'Expected compiled spec under tests/checkout/checkout-express-pay.spec.ts'
    );

    const audit = runCli('audit-solid.mjs', ['--squad', 'checkout'], tmpDir);
    assert.equal(audit.status, 0, `audit-solid --squad checkout failed:\n${audit.combined}`);

    const cov = runCli('analyze-coverage.mjs', ['--squad', 'checkout', '--json'], tmpDir);
    assert.equal(cov.status, 0, `analyze-coverage --squad checkout failed:\n${cov.combined}`);
    const covJson = parseJsonOutput(cov.stdout, 'Pipeline C analyze-coverage --squad checkout');
    assert.equal(typeof covJson, 'object');
    assert.ok(covJson !== null && Object.keys(covJson).length > 0, 'Expected non-empty covJson');
    assert.ok(
      covJson.squad === 'checkout' ||
        JSON.stringify(covJson).includes('checkout-express-pay'),
      `Expected covJson to reflect checkout squad workspace:\n${JSON.stringify(covJson).slice(0, 400)}`
    );
  });
});
