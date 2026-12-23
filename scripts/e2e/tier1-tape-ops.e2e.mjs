import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  REPO_ROOT,
  SCRIPTS_DIR,
  bootstrapWorkspace,
  makeCoverageState,
  makeMinimalTape,
  parseJsonOutput,
  runCli,
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';

test('Tier 1 — Feature #12: explore-session finish --help & all schema-valid assertions', async () => {
  const helpRes = runCli('explore-session.mjs', ['finish', '--help'], REPO_ROOT);
  assert.equal(helpRes.status, 0, `explore-session finish --help failed:\n${helpRes.combined}`);
  assert.doesNotMatch(
    helpRes.combined,
    /\be2e-migration\b/,
    'explore-session finish --help must not advertise invalid charter e2e-migration'
  );

  const mod = await import(pathToFileURL(path.join(SCRIPTS_DIR, 'explore-session.mjs')).href);
  assert.equal(typeof mod.appendRecordedAssertion, 'function');

  const unblockedAssertions = [
    'toHaveCount',
    'toHaveStatus',
    'toMatchObject',
    'toMatchAriaSnapshot',
    'toHaveScreenshot',
    'toPassAxeAudit',
    'toMeetPerformanceBudget',
    'toMeetSecurityHygiene',
  ];

  for (const assertionType of unblockedAssertions) {
    const draft = makeMinimalTape({ scenarioId: 'nfr-assert-check', expectedStates: [] });
    mod.appendRecordedAssertion(draft, {
      refOrSelector: 'Checkout heading',
      assertionType,
      expectedValue: 'NfrBudgetBuilder.wcagAA',
      refMap: new Map(),
      pageRoute: '/checkout',
      businessStep: 'Verify NFR assertion',
    });
    const recorded = draft.expectedStates.at(-1);
    assert.equal(
      recorded?.assertionType,
      assertionType,
      `Expected appendRecordedAssertion to preserve '${assertionType}', got '${recorded?.assertionType}'`
    );
  }
});

test('Tier 1 — Feature #13: compile-tape compiles networkContracts[].maxLatencyMs SLA check', async () => {
  await withTempWorkspace('t1-f13-latency', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const tape = makeMinimalTape({
      scenarioId: 'checkout-order-sla',
      networkContracts: [
        {
          urlPattern: '/api/orders',
          method: 'POST',
          expectedStatus: 201,
          maxLatencyMs: 350,
        },
      ],
    });
    writeFixtureFile(tmpDir, '.exploratory/tapes/checkout-order-sla.json', tape);

    const res = runCli(
      'compile-tape.mjs',
      ['checkout-order-sla', '--apply', '--skip-map'],
      tmpDir
    );
    assert.equal(res.status, 0, `compile-tape failed:\n${res.combined}`);

    const specPath = path.join(tmpDir, 'tests/checkout-order-sla.spec.ts');
    assert.equal(fs.existsSync(specPath), true, 'Expected compiled spec to exist');
    const spec = fs.readFileSync(specPath, 'utf8');
    assert.match(
      spec,
      /toBeLessThanOrEqual\s*\(\s*350\s*\)|toBeLessThan\s*\(\s*350\s*\)/,
      'Compiled spec must assert response timing SLA threshold <= 350ms'
    );
  });
});

test('Tier 1 — Feature #14: compile-tape compiles route resilience chaos (offline, abort, delayMs)', async () => {
  await withTempWorkspace('t1-f14-chaos', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const tape = makeMinimalTape({
      scenarioId: 'checkout-resilience-chaos',
      charter: 'chaos-network-500',
      semanticSteps: [
        {
          stepIndex: 1,
          intent: 'Apply fault profile A on orders API',
          businessStep: 'Apply fault profile A',
          pageRoute: '/checkout',
          action: 'route',
          componentCandidate: 'CheckoutFormComponent',
          locatorContract: {
            strategy: 'apiEndpoint',
            value: '/api/orders',
            hint: 'abort',
          },
        },
        {
          stepIndex: 2,
          intent: 'Apply fault profile B on pricing API',
          businessStep: 'Apply fault profile B',
          pageRoute: '/checkout',
          action: 'route',
          componentCandidate: 'CheckoutFormComponent',
          locatorContract: {
            strategy: 'apiEndpoint',
            value: '/api/pricing',
            hint: 'delayMs:1200',
          },
        },
        {
          stepIndex: 3,
          intent: 'Apply fault profile C on session API',
          businessStep: 'Apply fault profile C',
          pageRoute: '/checkout',
          action: 'route',
          componentCandidate: 'CheckoutFormComponent',
          locatorContract: {
            strategy: 'apiEndpoint',
            value: '/api/session',
            hint: 'offline',
          },
        },
      ],
    });
    writeFixtureFile(tmpDir, '.exploratory/tapes/checkout-resilience-chaos.json', tape);

    const res = runCli(
      'compile-tape.mjs',
      ['checkout-resilience-chaos', '--apply', '--skip-map'],
      tmpDir
    );
    assert.equal(res.status, 0, `compile-tape chaos failed:\n${res.combined}`);

    const spec = fs.readFileSync(
      path.join(tmpDir, 'tests/checkout-resilience-chaos.spec.ts'),
      'utf8'
    );
    assert.match(spec, /route\.abort\s*\(/, 'Expected route.abort() for abort chaos');
    assert.match(
      spec,
      /setTimeout\s*\([^)]*1200|waitForTimeout\s*\(\s*1200\s*\)/i,
      'Expected setTimeout(..., 1200) or waitForTimeout(1200) for delayMs chaos'
    );
    assert.match(spec, /setOffline\s*\(\s*true\s*\)/, 'Expected setOffline(true) for offline chaos');
  });
});

test('Tier 1 — Feature #15: validate-tapes validates symbolic Data Builder refs against src/data/', async () => {
  const validatorLib = path.join(SCRIPTS_DIR, 'lib', 'tape-ref-validator.mjs');
  assert.equal(
    fs.existsSync(validatorLib),
    true,
    'Expected scripts/lib/tape-ref-validator.mjs to exist (Feature #15)'
  );

  await withTempWorkspace('t1-f15-builder-refs', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const validTape = makeMinimalTape({
      scenarioId: 'valid-builder-ref',
      persona: { role: 'standard', dataBuilderRef: 'UserBuilder.standardUser' },
      expectedStates: [
        {
          description: 'Checkout passes WCAG AA',
          businessStep: 'Verify WCAG AA',
          assertionType: 'toPassAxeAudit',
          targetComponent: 'CheckoutFormComponent',
          targetProperty: 'root',
          expectedValueRef: 'NfrBudgetBuilder.wcagAA',
        },
      ],
    });
    writeFixtureFile(tmpDir, '.exploratory/tapes/valid-builder-ref.json', validTape);
    const okRes = runCli('validate-tapes.mjs', [], tmpDir);
    assert.equal(okRes.status, 0, `Valid builder ref must pass validate-tapes:\n${okRes.combined}`);
    assert.doesNotMatch(okRes.combined, /unresolved|missing builder|Unknown builder/i);

    const badTape = makeMinimalTape({
      scenarioId: 'unresolved-builder-ref',
      persona: { role: 'standard', dataBuilderRef: 'NonExistentGhostBuilder.missingMethod' },
    });
    writeFixtureFile(tmpDir, '.exploratory/tapes/unresolved-builder-ref.json', badTape);
    const res = runCli('validate-tapes.mjs', [], tmpDir);
    assert.match(
      res.combined,
      /NonExistentGhostBuilder/,
      `Expected validate-tapes.mjs to report unresolved builder ref NonExistentGhostBuilder:\n${res.combined}`
    );
  });
});

test('Tier 1 — Feature #16: accessibility charter recognized as NFR coverage in analyze-coverage', async () => {
  await withTempWorkspace('t1-f16-a11y-charter', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const tape = makeMinimalTape({
      scenarioId: 'checkout-a11y-audit',
      title: 'Checkout accessibility WCAG AA baseline',
      charter: 'accessibility',
      tags: ['@nfr', '@a11y'],
    });
    writeFixtureFile(tmpDir, '.exploratory/tapes/checkout-a11y-audit.json', tape);

    const res = runCli('analyze-coverage.mjs', ['--json'], tmpDir);
    assert.equal(res.status, 0, `analyze-coverage --json failed:\n${res.combined}`);
    const data = parseJsonOutput(res.stdout, 'analyze-coverage --json');

    assert.ok(
      Number(data.nfrCoverage?.nfrTapes || 0) >= 1,
      `Expected accessibility charter tape to be counted in nfrCoverage.nfrTapes:\n${JSON.stringify(data.nfrCoverage)}`
    );

    for (const scriptName of ['orchestrate.mjs', 'analyze-coverage.mjs']) {
      const src = fs.readFileSync(path.join(SCRIPTS_DIR, scriptName), 'utf8');
      assert.doesNotMatch(
        src,
        /['"`]accessibility-audit['"`]/,
        `${scriptName} must not reference invalid charter 'accessibility-audit' (use 'accessibility')`
      );
    }
  });
});

test('Tier 1 — Feature #17: nfrCoverage surfaced in compact output, healthSnapshot & Stage 2-4 GATE_OPTIONS', async () => {
  await withTempWorkspace('t1-f17-nfr-orch', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    for (const id of ['checkout-flow', 'catalog-search', 'profile-update']) {
      writeFixtureFile(
        tmpDir,
        `tests/${id}.spec.ts`,
        `import { test, expect } from '@fixtures/app.fixture';\ntest('${id} @smoke', async ({ page }) => {\n  await test.step('verify', async () => {\n    await expect(page).toHaveURL(/\\//);\n  });\n});\n`
      );
    }

    const covCompact = runCli('analyze-coverage.mjs', ['--compact'], tmpDir);
    assert.equal(covCompact.status, 0, `analyze-coverage --compact failed:\n${covCompact.combined}`);
    assert.match(
      covCompact.combined,
      /NFR|nfrCoverage|a11y|perf/i,
      `Expected analyze-coverage --compact to surface NFR coverage:\n${covCompact.combined}`
    );

    const orchRes = runCli('orchestrate.mjs', ['--json'], tmpDir);
    assert.equal(orchRes.status, 0, `orchestrate --json failed:\n${orchRes.combined}`);
    const orch = parseJsonOutput(orchRes.stdout, 'orchestrate --json');
    assert.ok(
      orch.healthSnapshot?.nfrCoverage !== undefined,
      `Expected orchestrate --json healthSnapshot.nfrCoverage:\n${JSON.stringify(orch.healthSnapshot)}`
    );

    const options = orch.gateOptions || orch.nextAction?.gatePayload?.options || [];
    const hasNfrGate = JSON.stringify(options).match(/nfr|a11y|accessibility|performance|security/i);
    assert.ok(
      hasNfrGate,
      `Expected Stage 2-4 workspace with 0 NFR specs to emit NFR expansion GATE_OPTIONS:\n${JSON.stringify(options)}`
    );
  });
});

test('Tier 1 — Feature #18: orchestrate --autonomous start --focus nfr persists nfr focus', async () => {
  await withTempWorkspace('t1-f18-auto-nfr', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const res = runCli(
      'orchestrate.mjs',
      ['--autonomous', 'start', '--focus', 'nfr', '--json'],
      tmpDir
    );
    assert.equal(
      res.status,
      0,
      `orchestrate --autonomous start --focus nfr --json failed:\n${res.combined}`
    );
    const out = parseJsonOutput(res.stdout, 'autonomous start --focus nfr');
    assert.equal(
      out.session?.objectives?.focus,
      'nfr',
      `Expected persisted focus 'nfr' at session.objectives.focus, got: ${JSON.stringify(out)}`
    );
  });
});

test('Tier 1 — Feature #19: analyze-coverage --json emits coverageMatrix & execution-verified ontology', async () => {
  await withTempWorkspace('t1-f19-matrix', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    writeFixtureFile(
      tmpDir,
      'tests/checkout-happy-path.spec.ts',
      `import { test, expect } from '@fixtures/app.fixture';\ntest('Standard user completes checkout flow @p0', async ({ page }) => {\n  await test.step('verify', async () => {\n    await expect(page).toHaveURL(/\\//);\n  });\n});\n`
    );
    writeFixtureFile(
      tmpDir,
      'reports/.coverage-state.json',
      makeCoverageState()
    );

    const res = runCli('analyze-coverage.mjs', ['--json'], tmpDir);
    assert.equal(res.status, 0, `analyze-coverage --json failed:\n${res.combined}`);
    const data = parseJsonOutput(res.stdout, 'analyze-coverage --json');

    assert.ok(data.coverageMatrix, 'Expected coverageMatrix in analyze-coverage --json');
    assert.ok(Array.isArray(data.coverageMatrix.dimensions), 'coverageMatrix.dimensions must be an Array');
    assert.ok(Array.isArray(data.coverageMatrix.rows), 'coverageMatrix.rows must be an Array');
    assert.equal(typeof data.coverageMatrix.summary, 'object');
    assert.equal(typeof data.coverageMatrix.summary.verifiedPassing, 'number');
    assert.equal(typeof data.coverageMatrix.summary.unverified, 'number');
  });
});

test('Tier 1 — Feature #20: SystemMapReporter persists runtimeAnomalies & nfrAnnotations + System Map panel', async () => {
  const { default: SystemMapReporter } = await import(
    pathToFileURL(path.join(SCRIPTS_DIR, 'system-map-reporter.mjs')).href
  );

  await withTempWorkspace('t1-f20-reporter-map', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const specAbs = writeFixtureFile(
      tmpDir,
      'tests/nfr-smoke.spec.ts',
      `import { test } from '@fixtures/app.fixture';\ntest('NFR check @nfr', async () => {});\n`
    );

    const reporter = new SystemMapReporter({ rootDir: tmpDir });
    reporter.onBegin({ rootDir: path.join(tmpDir, 'tests') });
    reporter.onTestEnd(
      {
        title: 'NFR check @nfr',
        location: { file: specAbs },
        outcome: () => 'expected',
        annotations: [{ type: 'nfr:perf', description: 'LCP=1200ms CLS=0.02' }],
      },
      {
        status: 'passed',
        duration: 420,
        steps: [{ category: 'test.step', title: 'Measure Web Vitals' }],
        attachments: [
          {
            name: 'runtime-anomalies.json',
            contentType: 'application/json',
            body: Buffer.from(
              JSON.stringify([{ kind: 'console-error', message: 'TypeError: undefined' }]),
              'utf8'
            ),
          },
        ],
      }
    );
    reporter.onEnd({ status: 'passed', duration: 500 });

    const statePath = path.join(tmpDir, 'reports/.coverage-state.json');
    assert.equal(fs.existsSync(statePath), true, 'Expected reports/.coverage-state.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.ok(
      Array.isArray(state.runtimeAnomalies) && state.runtimeAnomalies.length >= 1,
      `Expected runtimeAnomalies persisted in .coverage-state.json:\n${JSON.stringify(state)}`
    );
    assert.ok(
      Array.isArray(state.nfrAnnotations) && state.nfrAnnotations.length >= 1,
      `Expected nfrAnnotations persisted in .coverage-state.json:\n${JSON.stringify(state)}`
    );

    const mapHtml = fs.readFileSync(path.join(tmpDir, 'reports/system-map.html'), 'utf8');
    assert.match(
      mapHtml,
      /console-error/,
      'Expected system-map.html to render recorded runtime anomaly (console-error)'
    );
    assert.match(
      mapHtml,
      /LCP=1200ms|nfr:perf/i,
      'Expected system-map.html to render recorded NFR annotation'
    );
  });
});

test('Tier 1 — Feature #21: heal-drift classifies NFR regressions and shared data-drift', async () => {
  await withTempWorkspace('t1-f21-triage', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const cases = [
      {
        err: 'Accessibility audit failed: 2 critical axe violations (color-contrast, label)',
        expected: 'a11y-regression',
      },
      {
        err: 'Performance budget exceeded: LCP 4800ms > 2500ms, CLS 0.31 > 0.1',
        expected: 'perf-regression',
      },
      {
        err: 'Security hygiene violation: missing Content-Security-Policy header and leaked JWT in localStorage',
        expected: 'security-regression',
      },
      {
        err: 'Visual regression: toHaveScreenshot maxDiffPixelRatio exceeded (0.14 > 0.02)',
        expected: 'visual-regression',
      },
      {
        err: 'Order #ORD-9912 not found: record already deleted or duplicate key constraint in shared staging seed data',
        expected: 'data-drift',
      },
    ];

    for (const tc of cases) {
      const res = runCli('heal-drift.mjs', ['--error', tc.err, '--json'], tmpDir);
      assert.equal(res.status, 0, `heal-drift failed for ${tc.expected}:\n${res.combined}`);
      const out = parseJsonOutput(res.stdout, `heal-drift (${tc.expected})`);
      assert.equal(
        out.rootCause?.category,
        tc.expected,
        `Expected category '${tc.expected}', got '${out.rootCause?.category}'`
      );
    }
  });
});

test('Tier 1 — Feature #22: audit-solid enforces hard-fail Brittle Locator Ban on structural selectors', async () => {
  await withTempWorkspace('t1-f22-locator-advisory', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    writeFixtureFile(
      tmpDir,
      'src/components/brittle-card.component.ts',
      [
        "import type { Locator, Page } from '@playwright/test';",
        "import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';",
        'export class BrittleCardComponent implements IdentifiableComponent {',
        '  readonly root: Locator;',
        '  readonly submitBtn: Locator;',
        '  constructor(private readonly page: Page) {',
        "    this.root = this.page.getByRole('region', { name: 'Card' });",
        "    this.submitBtn = this.page.locator('.card-wrapper > div:nth-child(3) .btn-primary');",
        '  }',
        '}',
        '',
      ].join('\n')
    );

    const res = runCli('audit-solid.mjs', [], tmpDir);
    assert.notEqual(
      res.status,
      0,
      `Brittle structural selector must hard-fail audit:solid under v0.60.0:\n${res.combined}`
    );
    assert.match(
      res.combined,
      /Brittle Locator Ban/i,
      `Expected [Brittle Locator Ban] finding referencing brittle-card:\n${res.combined}`
    );
    assert.match(
      res.combined,
      /brittle-card\.component\.ts|nth-child/i,
      `Expected finding referencing brittle-card:\n${res.combined}`
    );
  });
});

test('Tier 1 — Feature #23: cortex ci-summary generates PR Markdown & CI workflow wires @nfr', async () => {
  const workflowSrc = fs.readFileSync(
    path.join(REPO_ROOT, '.github/workflows/playwright-ci.yml'),
    'utf8'
  );
  assert.match(
    workflowSrc,
    /@nfr|ci-summary/i,
    'playwright-ci.yml must wire @nfr or ci-summary support'
  );

  await withTempWorkspace('t1-f23-ci-summary', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    writeFixtureFile(tmpDir, 'reports/.coverage-state.json', makeCoverageState());

    const res = runCortex(['ci-summary'], tmpDir);
    assert.equal(res.status, 0, `cortex ci-summary failed:\n${res.combined}`);
    assert.match(res.stdout, /^#/m, 'ci-summary must output Markdown headings');
    assert.match(res.stdout, /NFR/i, 'ci-summary must include NFR coverage section');
    assert.match(res.stdout, /Coverage/i, 'ci-summary must include functional coverage section');
  });
});
