import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateTapeObject } from '../validate-tapes.mjs';
import { analyzeComponentLocators } from '../lib/audit-locator-advisory.mjs';
import { auditSpecLiveDataResilience } from '../lib/audit-solid-rules.mjs';
import {
  buildSpaImportLines,
  compileSpaStepAction,
  formatGovernedLocatorInit,
  resolveStepInputExpr,
} from '../lib/compile-spa-helpers.mjs';
import {
  autoDistillExploreOntology,
  coalesceCompositeSpaSteps,
  remapStepIndices,
  synthesizeMeaningfulExpectedStates,
} from '../lib/explore-spa-coalesce.mjs';
import { appendLearningGateOptions, discoverGrayboxSources } from '../lib/domain-learning/integrations.mjs';
import {
  formatStabilitySummaryLine,
  parsePlaywrightJsonResults,
  summarizePerTestRepeatStability,
} from '../lib/verify-flake-telemetry.mjs';
import { classifyFailureRootCause, analyzeAndHealDrift } from '../heal-drift.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

function baseSpaTape(stepOverrides = {}) {
  return {
    schemaVersion: '1.0.0',
    scenarioId: 'pim-live-filter',
    title: 'Filter PIM directory using live-sampled job title',
    charter: 'happy-path-baseline',
    tags: ['@regression'],
    recordedAt: '2026-12-06T17:00:00.000Z',
    baseUrl: 'https://demo.example.com',
    persona: { role: 'admin', dataBuilderRef: 'UserBuilder.adminUser()' },
    preconditions: ['Authenticated as admin'],
    capturedVariables: [{ name: 'liveTitle', capturedAtStep: 1, source: 'liveSample' }],
    semanticSteps: [
      {
        stepIndex: 1,
        intent: 'Sample a live job title from the settled table',
        businessStep: 'Sample live directory record',
        pageRoute: '/pim',
        componentCandidate: 'PimDirectoryComponent',
        action: 'sampleLive',
        capturesVariable: 'liveTitle',
        guardReason: 'Shared demo PIM table has zero rows to filter',
        locatorContract: {
          strategy: 'locator',
          value: '.oxd-table-cell',
          fallbackReason: 'OrangeHRM table cells expose no ARIA role or data-testid',
        },
        ...stepOverrides,
      },
      {
        stepIndex: 2,
        intent: 'Select sampled job title in custom dropdown',
        businessStep: 'Filter directory by sampled job title',
        pageRoute: '/pim',
        componentCandidate: 'PimDirectoryComponent',
        action: 'chooseCustomOption',
        inputDataRef: 'capturedVariable:liveTitle',
        optionSelector: '.oxd-select-option',
        locatorContract: {
          strategy: 'locator',
          value: '.oxd-select-text',
          fallbackReason: 'Custom Vue dropdown trigger has no native select or combobox role',
        },
      },
    ],
    networkContracts: [{ urlPattern: '/api/v2/pim/employees', method: 'GET', expectedStatus: 200 }],
    expectedStates: [
      {
        description: 'Filtered table displays sampled job title',
        businessStep: 'Filter directory by sampled job title',
        targetComponent: 'pimDirectoryPage.pimDirectory',
        targetProperty: 'root',
        assertionType: 'toContainText',
        expectedValueRef: 'capturedVariable:liveTitle',
        afterStepIndex: 2,
      },
    ],
  };
}

test('v0.56.0 tape validator: accepts governed CSS fallback + SPA actions and blocks XPath, :nth-child & missing fallbackReason', () => {
  const okErrors = validateTapeObject(baseSpaTape(), 'pim-live-filter.json', { expectedScenarioId: 'pim-live-filter' });
  assert.deepEqual(okErrors, []);

  const missingReason = baseSpaTape({
    locatorContract: { strategy: 'locator', value: '.oxd-table-cell' },
  });
  const errMissing = validateTapeObject(missingReason, 'pim-live-filter.json', { expectedScenarioId: 'pim-live-filter' });
  assert.ok(errMissing.some((e) => /fallbackReason/.test(e)), JSON.stringify(errMissing));

  const xpathTape = baseSpaTape({
    locatorContract: {
      strategy: 'locator',
      value: '//div[@class="oxd-table-cell"]',
      fallbackReason: 'Trying to sneak an XPath selector into tape',
    },
  });
  const errXpath = validateTapeObject(xpathTape, 'pim-live-filter.json', { expectedScenarioId: 'pim-live-filter' });
  assert.ok(errXpath.some((e) => /XPath/.test(e)), JSON.stringify(errXpath));

  const nthChildTape = baseSpaTape({
    locatorContract: {
      strategy: 'locator',
      value: '.oxd-table-row:nth-child(2)',
      fallbackReason: 'Trying to sneak positional nth-child into tape',
    },
  });
  const errNth = validateTapeObject(nthChildTape, 'pim-live-filter.json', { expectedScenarioId: 'pim-live-filter' });
  assert.ok(errNth.some((e) => /Structural pseudo-selector/.test(e)), JSON.stringify(errNth));
});

test('v0.56.0 compiler & locator advisory: emits @locator-fallback, SPA helpers, capturedVariable inputs & @guard-reason', () => {
  const initLine = formatGovernedLocatorInit('jobDropdown', `this.root.locator('.oxd-select-text')`, {
    strategy: 'locator',
    value: '.oxd-select-text',
    fallbackReason: 'Custom Vue dropdown exposes no ARIA role',
  });
  assert.match(initLine, /@locator-fallback: Custom Vue dropdown exposes no ARIA role/);

  // Governed @locator-fallback silences CSS class noise while still flagging XPath
  const compCode = `
    export class PimComponent {
      constructor(page: any) {
${initLine}
        // @locator-fallback: Attempted excuse for XPath must still be flagged
        this.badXpath = page.locator('//div[@id="x"]');
      }
    }
  `;
  const adv = analyzeComponentLocators('src/components/pim.component.ts', compCode);
  assert.equal(adv.length, 1);
  assert.equal(adv[0].reason, 'XPath selector');

  const spaImports = new Set();
  const injectedFixtures = ['pimPage'];
  const capturedVars = new Set();
  const safeId = (v) => v;

  const sampleCompiled = compileSpaStepAction(baseSpaTape().semanticSteps[0], {
    locRef: 'pimPage.pimDirectory.tableCells',
    inputExpr: 'undefined',
    injectedFixtures,
    spaImportsUsed: spaImports,
    capturedVarsDeclared: capturedVars,
    assertSafeJsIdentifier: safeId,
  });
  assert.match(sampleCompiled.stmt, /sampleLiveValue\(page, pimPage\.pimDirectory\.tableCells\)/);
  assert.match(sampleCompiled.stmt, /test\.skip\(!liveTitleSample, "@guard-reason:/);
  assert.equal(sampleCompiled.handlesCapture, true);

  const resolved = resolveStepInputExpr('capturedVariable:liveTitle', () => null, safeId);
  assert.equal(resolved.expr, 'liveTitle');
  assert.equal(resolved.isCapturedVar, true);

  const chooseCompiled = compileSpaStepAction(baseSpaTape().semanticSteps[1], {
    locRef: 'pimPage.pimDirectory.jobDropdown',
    inputExpr: resolved.expr,
    injectedFixtures,
    spaImportsUsed: spaImports,
    capturedVarsDeclared: capturedVars,
    assertSafeJsIdentifier: safeId,
  });
  assert.match(chooseCompiled.stmt, /chooseCustomOption\(page, pimPage\.pimDirectory\.jobDropdown, String\(liveTitle\), \{ optionSelector: "\.oxd-select-option" \}\)/);

  const imports = buildSpaImportLines(spaImports);
  assert.ok(imports.some((l) => l.includes(`from '@shared/ui/spa-widgets'`)));
});

test('v0.56.0 explore coalescing, expectedState synthesis, passive ontology distillation & gray-box discovery', () => {
  const rawSteps = [
    {
      stepIndex: 1,
      action: 'click',
      intent: 'click Status dropdown',
      componentCandidate: 'LeaveFilterComponent',
      locatorContract: { strategy: 'getByRole', role: 'combobox', value: 'Status' },
    },
    {
      stepIndex: 2,
      action: 'click',
      intent: 'click Pending option',
      componentCandidate: 'LeaveFilterComponent',
      locatorContract: { strategy: 'getByRole', role: 'option', value: 'Pending Approval', portalScope: true },
    },
  ];
  const { steps: coalesced, indexMap } = coalesceCompositeSpaSteps(rawSteps, 'leave-filter');
  assert.equal(coalesced.length, 1);
  assert.equal(coalesced[0].action, 'chooseCustomOption');
  assert.equal(indexMap.get(2), 1);
  assert.equal(remapStepIndices([{ afterStepIndex: 2 }], 'afterStepIndex', indexMap)[0].afterStepIndex, 1);

  const synthTape = {
    scenarioId: 'pim-live-filter',
    capturedVariables: [{ name: 'liveTitle', capturedAtStep: 1, source: 'liveSample' }],
    semanticSteps: coalesced,
    expectedStates: [],
  };
  const states = synthesizeMeaningfulExpectedStates(synthTape);
  assert.equal(states[0].assertionType, 'toContainText');
  assert.equal(states[0].expectedValueRef, 'capturedVariable:liveTitle');

  const tmp = makeTempDir('asqe-v56-distill-');
  try {
    writeFile(tmp, 'docs/openapi.json', JSON.stringify({ openapi: '3.0.0', paths: { '/api/orders': { post: {} } } }));
    const sources = discoverGrayboxSources(tmp);
    assert.deepEqual(sources.openapi, ['docs/openapi.json']);

    const opts = [];
    const why = [];
    assert.equal(appendLearningGateOptions(tmp, opts, why), true);
    assert.equal(opts[0].id, 'learn-graybox-ingest');
    assert.match(opts[0].command, /--openapi docs\/openapi\.json --apply/);

    const tape = baseSpaTape();
    tape.networkContracts.push({ urlPattern: '/api/v2/pim/employees', method: 'POST', expectedStatus: 201 });
    const distilled = autoDistillExploreOntology(tape, tmp);
    assert.equal(distilled.distilled, true);
    assert.ok(fs.existsSync(path.join(tmp, '.agents/domain/ontology.json')));
    assert.ok(Array.isArray(tape.ontology?.entities) && tape.ontology.entities.length > 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('v0.56.0 live-data audit advisories & per-test flake/guard-skip (>25%) telemetry', () => {
  const staticSpec = `
    test('filters by hardcoded title @regression', async ({ pimPage }) => {
      await pimPage.filterByJobTitle('Software Engineer');
      test.skip(true, 'empty list');
    });
  `;
  const advisories = auditSpecLiveDataResilience('tests/pim/pim.spec.ts', staticSpec);
  assert.ok(advisories.some((w) => w.includes('[Unseeded Filter Assumption Advisory]')));
  assert.ok(advisories.some((w) => w.includes('[Runtime Guard Hygiene Advisory]')));

  const resilientSpec = `
    test('filters by live sampled title @regression', async ({ pimPage, page }) => {
      const val = await sampleLiveValue(page, pimPage.rows);
      test.skip(!val, '@guard-reason: Shared dataset has 0 rows');
      await pimPage.filterByJobTitle(val!);
    });
  `;
  assert.deepEqual(auditSpecLiveDataResilience('tests/pim/pim.spec.ts', resilientSpec), []);

  const mockJsonRun1 = {
    suites: [
      {
        file: 'tests/leave.spec.ts',
        specs: [
          {
            title: 'filter by date',
            tests: [{ status: 'flaky', results: [{ status: 'failed' }, { status: 'passed' }] }],
          },
          {
            title: 'guard empty list',
            tests: [
              {
                status: 'skipped',
                annotations: [{ type: 'skip', description: '@guard-reason: 0 records on shared env' }],
                results: [{ status: 'skipped' }],
              },
            ],
          },
          {
            title: 'stable pass',
            tests: [{ status: 'expected', results: [{ status: 'passed' }] }],
          },
        ],
      },
    ],
  };
  const r1 = parsePlaywrightJsonResults(mockJsonRun1);
  assert.equal(r1.flaky, 1);
  assert.equal(r1.guardedSkips, 1);
  assert.equal(r1.guardSkipRatioPct, 33);
  assert.equal(r1.guardSkipAlert, true);

  const mockJsonRun2 = structuredClone(mockJsonRun1);
  mockJsonRun2.suites[0].specs[2].tests[0] = { status: 'unexpected', results: [{ status: 'failed' }] };
  const agg = summarizePerTestRepeatStability([r1, parsePlaywrightJsonResults(mockJsonRun2)]);
  assert.equal(agg.retryMaskedFlakyCount, 1);
  assert.equal(agg.perTestChurnCount, 1);
  assert.equal(agg.guardSkipAlert, true);
  assert.match(formatStabilitySummaryLine(agg), /\[ALERT >25% GUARD-SKIP\]/);
});

test('v0.56.0 triage & auto-heal: cures interaction-race (replaceInput) and data-drift (guardNonEmpty) without weakening expect()', () => {
  const concatErr = `Error: expect(locator).toHaveValue(expected)\nExpected: "2020-01-01"\nReceived: "2026-01-012020-01-01"`;
  const rc = classifyFailureRootCause({ errorText: concatErr, consoleErrors: [], httpStatuses: [200] });
  assert.equal(rc.category, 'interaction-race');
  assert.equal(rc.caseId, 13);
  assert.equal(rc.raceKind, 'input-concat-or-rerender');

  const tmp = makeTempDir('asqe-v56-heal-');
  try {
    const compPath = writeFile(
      tmp,
      'src/components/leave-filter.component.ts',
      `import type { Locator, Page } from '@playwright/test';\nexport class LeaveFilterComponent {\n  readonly fromDate: Locator;\n  constructor(page: Page) { this.fromDate = page.getByLabel('From Date'); }\n  async setFromDate(val: string) { await this.fromDate.fill(val); }\n}\n`
    );
    writeFile(
      tmp,
      'tests/leave-filter.spec.ts',
      `test('sets date @p0', async ({ leavePage }) => {\n  await leavePage.filter.setFromDate('2020-01-01');\n  await expect(leavePage.filter.fromDate).toHaveValue('2020-01-01');\n});\n`
    );

    const healed = analyzeAndHealDrift(tmp, {
      spec: 'tests/leave-filter.spec.ts',
      error: concatErr,
      apply: true,
    });
    assert.equal(healed.status, 'healed-interaction-race');
    assert.equal(healed.patchKind, 'replaceInput');
    const updatedComp = fs.readFileSync(compPath, 'utf8');
    assert.match(updatedComp, /import \{ replaceInput \} from '@shared\/ui\/spa-widgets';/);
    assert.match(updatedComp, /await replaceInput\(this\.fromDate, val\);/);
    // Spec expect() is completely untouched
    const specAfter = fs.readFileSync(path.join(tmp, 'tests/leave-filter.spec.ts'), 'utf8');
    assert.match(specAfter, /toHaveValue\('2020-01-01'\)/);

    // Data-drift remediation patches matching tape with guardNonEmpty
    const tapeFile = writeFile(
      tmp,
      '.exploratory/tapes/leave-filter.json',
      JSON.stringify({
        schemaVersion: '1.0.0',
        scenarioId: 'leave-filter',
        semanticSteps: [
          {
            stepIndex: 1,
            intent: 'Read table rows',
            businessStep: 'Read rows',
            pageRoute: '/leave',
            componentCandidate: 'LeaveFilterComponent',
            action: 'waitFor',
            locatorContract: { strategy: 'getByRole', role: 'row', value: '' },
          },
        ],
      })
    );
    const driftHealed = analyzeAndHealDrift(tmp, {
      spec: 'tests/leave-filter.spec.ts',
      error: 'Error: No Records Found in table after filter',
      apply: true,
    });
    assert.equal(driftHealed.status, 'healed-data-drift');
    assert.match(driftHealed.nextCommand, /npx cortex compile leave-filter --apply/);
    const updatedTape = JSON.parse(fs.readFileSync(tapeFile, 'utf8'));
    assert.equal(updatedTape.semanticSteps[0].action, 'guardNonEmpty');
    assert.ok(updatedTape.semanticSteps[0].guardReason.length >= 10);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
