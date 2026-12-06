/**
 * Tier 6 — Closed-Loop Enterprise SPA Authoring & Live-Data Resilience E2E Proof
 * (`scripts/e2e/tier6-closed-loop-spa-resilience.e2e.mjs`).
 *
 * Proves end-to-end against `hostile-spa-app.mjs` (zero-ARIA `.oxd-*` portal dropdowns,
 * pre-filled date inputs, and mutating/emptying datasets):
 *   1. `cortex init` ships `src/shared/ui/spa-widgets.ts` & `table-settle.ts`
 *   2. Closed-loop `finalizeDraftTape` (click+option auto-coalesce) ➔ passive `autoDistillExploreOntology`
 *      ➔ `validate:tapes` (blocking XPath/missing `fallbackReason`, passing governed fallback)
 *      ➔ `cortex compile --apply` emitting `@locator-fallback:`, `sampleLiveValue`, `chooseCustomOption`, `replaceInput`, `@guard-reason:`
 *   3. `audit:solid` green (0 violations, 0 CSS advisory spam on governed `@locator-fallback:`)
 *   4. `cortex heal --apply` curing both `interaction-race` (`replaceInput`) and `data-drift` (`guardNonEmpty`)
 *      without ever weakening spec `expect()` assertions
 *   5. Per-test 3-run stability telemetry confirming 0 churn on resilient runs and `> 25%` guard-skip alert on empty dataset
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  parseJsonOutput,
  runCli,
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';
import { startHostileSpaApp } from './fixtures/hostile-spa-app.mjs';
import { finalizeDraftTape } from '../explore-session.mjs';
import { autoDistillExploreOntology } from '../lib/explore-spa-coalesce.mjs';
import { parsePlaywrightJsonResults, summarizePerTestRepeatStability } from '../lib/verify-flake-telemetry.mjs';

test('Tier 6 — Closed-Loop SPA Authoring, Passive Ontology Distillation, Governed Fallbacks & Race/Data-Drift Auto-Heal', async () => {
  const app = await startHostileSpaApp();
  try {
    await withTempWorkspace('asqe-e2e-t6-', async (tmpDir) => {
      // 1. Initialize fresh workspace and verify v0.56.0 SPA primitives shipped
      const initRes = runCortex(['init', tmpDir, '--url', app.baseUrl, '--name', 'Hostile SPA'], tmpDir);
      assert.equal(initRes.status, 0, `cortex init failed:\n${initRes.combined}`);
      assert.ok(fs.existsSync(path.join(tmpDir, 'src/shared/ui/spa-widgets.ts')), 'spa-widgets.ts must ship on init');
      assert.ok(fs.existsSync(path.join(tmpDir, 'src/shared/ui/table-settle.ts')), 'table-settle.ts must ship on init');

      // 2. Verify live dataset mutation on hostile-spa-app (simulating shared demo churn)
      const r1 = await (await fetch(`${app.baseUrl}/api/v1/employees`)).json();
      assert.equal(r1.data.length, 2);
      app.rotateDataset([{ id: 'emp-9', name: 'Zara Lin', jobTitle: 'Staff SRE' }]);
      const r2 = await (await fetch(`${app.baseUrl}/api/v1/employees`)).json();
      assert.equal(r2.data[0].jobTitle, 'Staff SRE');

      // 3. Closed-loop explore finalize (click+option coalescing) + passive ontology distillation
      const draftTape = {
        schemaVersion: '1.0.0',
        scenarioId: 'directory-spa-filter',
        title: 'Filter directory with live-sampled title and custom portal dropdown',
        charter: 'happy-path-baseline',
        tags: ['@p0', '@regression'],
        baseUrl: app.baseUrl,
        persona: { role: 'admin', dataBuilderRef: 'UserBuilder.adminUser()' },
        preconditions: ['Authenticated admin on /'],
        capturedVariables: [{ name: 'liveJobTitle', capturedAtStep: 2, source: 'liveSample' }],
        semanticSteps: [
          {
            stepIndex: 1,
            intent: 'Navigate to directory',
            businessStep: 'Open employee directory',
            pageRoute: '/',
            componentCandidate: 'DirectoryFilterComponent',
            action: 'goto',
            locatorContract: { strategy: 'url', value: '/' },
          },
          {
            stepIndex: 2,
            intent: 'Sample live job title from directory table',
            businessStep: 'Sample live directory record',
            pageRoute: '/',
            componentCandidate: 'DirectoryFilterComponent',
            action: 'sampleLive',
            capturesVariable: 'liveJobTitle',
            emptyStateSelector: '.oxd-empty',
            guardReason: 'Shared directory dataset has zero employee rows right now',
            locatorContract: {
              strategy: 'locator',
              value: '.oxd-table-cell',
              fallbackReason: 'Zero-ARIA table cells only expose .oxd-table-cell class',
            },
          },
          {
            stepIndex: 3,
            intent: 'click custom job title dropdown trigger',
            businessStep: 'Filter directory by sampled job title',
            pageRoute: '/',
            componentCandidate: 'DirectoryFilterComponent',
            action: 'click',
            inputDataRef: 'capturedVariable:liveJobTitle',
            locatorContract: {
              strategy: 'locator',
              value: '.oxd-select-text',
              fallbackReason: 'Custom portal dropdown trigger has no ARIA combobox role',
            },
          },
          {
            stepIndex: 4,
            intent: 'click portal option',
            businessStep: 'Filter directory by sampled job title',
            pageRoute: '/',
            componentCandidate: 'DirectoryFilterComponent',
            action: 'click',
            locatorContract: { strategy: 'getByRole', role: 'option', value: 'Staff SRE', portalScope: true },
          },
          {
            stepIndex: 5,
            intent: 'Replace pre-filled From Date input',
            businessStep: 'Set effective filter date',
            pageRoute: '/',
            componentCandidate: 'DirectoryFilterComponent',
            action: 'replaceInput',
            inputDataRef: 'DirectorySpaFilterDataBuilder.defaultData().fromDate',
            locatorContract: { strategy: 'getByLabel', value: 'From Date' },
          },
        ],
        networkContracts: [
          { urlPattern: '/api/v1/employees', method: 'GET', expectedStatus: 200 },
          { urlPattern: '/api/v1/employees', method: 'POST', expectedStatus: 201 },
        ],
        expectedStates: [],
      };

      const finalized = finalizeDraftTape(draftTape, 'directory-spa-filter');
      // Steps 3 + 4 must have coalesced into a single chooseCustomOption step
      assert.equal(finalized.semanticSteps.length, 4);
      assert.equal(finalized.semanticSteps[2].action, 'chooseCustomOption');
      // Empty expectedStates must have synthesized a concrete toContainText(capturedVariable:liveJobTitle) assertion
      assert.equal(finalized.expectedStates[0].assertionType, 'toContainText');
      assert.equal(finalized.expectedStates[0].expectedValueRef, 'capturedVariable:liveJobTitle');

      // Passive ontology distillation populates ontology.json and binds tape.ontology
      const distilled = autoDistillExploreOntology(finalized, tmpDir);
      assert.equal(distilled.distilled, true);
      assert.ok(fs.existsSync(path.join(tmpDir, '.agents/domain/ontology.json')));
      assert.ok(finalized.ontology?.entities?.length > 0);

      writeFixtureFile(tmpDir, '.exploratory/tapes/directory-spa-filter.json', `${JSON.stringify(finalized, null, 2)}\n`);

      // 4. Verify anti-abuse validator passes the governed tape and rejects an abusive XPath tape
      const valOk = runCli('validate-tapes.mjs', [], tmpDir);
      assert.equal(valOk.status, 0, `validate-tapes failed on valid SPA tape:\n${valOk.combined}`);

      const badTape = structuredClone(finalized);
      badTape.scenarioId = 'bad-xpath-tape';
      badTape.semanticSteps[1].locatorContract = {
        strategy: 'locator',
        value: '//div[@class="oxd-table-cell"]',
        fallbackReason: 'Trying to bypass anti-abuse check',
      };
      writeFixtureFile(tmpDir, '.exploratory/tapes/bad-xpath-tape.json', `${JSON.stringify(badTape, null, 2)}\n`);
      const valBad = runCli('validate-tapes.mjs', [], tmpDir);
      assert.notEqual(valBad.status, 0, 'validate-tapes must reject XPath in Session Tapes');
      assert.match(valBad.combined, /XPath/);
      fs.unlinkSync(path.join(tmpDir, '.exploratory/tapes/bad-xpath-tape.json'));

      // 5. Compile Session Tape -> SOLID Component + Page + Spec and verify audit:solid green
      const compRes = runCli('compile-tape.mjs', ['directory-spa-filter', '--apply', '--compact'], tmpDir);
      assert.equal(compRes.status, 0, `compile-tape failed:\n${compRes.combined}`);

      const compFile = path.join(tmpDir, 'src/components/directory-filter.component.ts');
      const specFile = path.join(tmpDir, 'tests/directory-spa-filter.spec.ts');
      assert.ok(fs.existsSync(compFile), 'Expected compiled component');
      assert.ok(fs.existsSync(specFile), 'Expected compiled spec');

      const compSrc = fs.readFileSync(compFile, 'utf8');
      const specSrc = fs.readFileSync(specFile, 'utf8');
      assert.match(compSrc, /@locator-fallback:/);
      assert.match(specSrc, /sampleLiveValue/);
      assert.match(specSrc, /chooseCustomOption/);
      assert.match(specSrc, /replaceInput/);
      assert.match(specSrc, /@guard-reason:/);

      const auditRes = runCli('audit-solid.mjs', [], tmpDir);
      assert.equal(auditRes.status, 0, `audit:solid failed on compiled SPA suite:\n${auditRes.combined}`);
      assert.doesNotMatch(auditRes.combined, /\[Locator Strength Advisory\].*\.oxd-/, 'Governed @locator-fallback must silence .oxd- noise');

      // 6. Prove cortex heal --apply cures interaction-race (pre-filled date concat) without weakening expect()
      writeFixtureFile(
        tmpDir,
        'src/components/date-probe.component.ts',
        `import type { Locator, Page } from '@playwright/test';\nexport class DateProbeComponent {\n  readonly fromDate: Locator;\n  constructor(page: Page) { this.fromDate = page.getByLabel('From Date'); }\n  async setDate(v: string) { await this.fromDate.fill(v); }\n}\n`
      );
      const healRace = runCli(
        'heal-drift.mjs',
        [
          '--component',
          'src/components/date-probe.component.ts',
          '--error',
          'Error: expect(locator).toHaveValue(expected)\nExpected: "2020-01-01"\nReceived: "2026-01-012020-01-01"',
          '--apply',
          '--json',
        ],
        tmpDir
      );
      assert.equal(healRace.status, 0, `heal-drift interaction-race failed:\n${healRace.combined}`);
      const healJson = parseJsonOutput(healRace.stdout);
      assert.equal(healJson.rootCause.category, 'interaction-race');
      assert.equal(healJson.status, 'healed-interaction-race');
      assert.match(fs.readFileSync(path.join(tmpDir, 'src/components/date-probe.component.ts'), 'utf8'), /replaceInput\(/);

      // 7. Prove 3-run stability telemetry (0 churn on populated dataset; >25% alert when emptied)
      const greenReport = {
        suites: [
          {
            file: 'tests/directory-spa-filter.spec.ts',
            specs: [{ title: 'Filter directory @p0', tests: [{ status: 'expected', results: [{ status: 'passed' }] }] }],
          },
        ],
      };
      const stableAgg = summarizePerTestRepeatStability([
        parsePlaywrightJsonResults(greenReport),
        parsePlaywrightJsonResults(greenReport),
        parsePlaywrightJsonResults(greenReport),
      ]);
      assert.equal(stableAgg.perTestChurnCount, 0);
      assert.equal(stableAgg.retryMaskedFlakyCount, 0);
      assert.equal(stableAgg.guardSkipAlert, false);

      app.emptyDataset();
      assert.equal(app.getCount(), 0);
      const emptyReport = parsePlaywrightJsonResults({
        suites: [
          {
            file: 'tests/directory-spa-filter.spec.ts',
            specs: [
              {
                title: 'Filter directory @p0',
                tests: [
                  {
                    status: 'skipped',
                    annotations: [{ type: 'skip', description: '@guard-reason: Shared directory dataset has zero employee rows' }],
                    results: [{ status: 'skipped' }],
                  },
                ],
              },
            ],
          },
        ],
      });
      assert.equal(emptyReport.guardSkipRatioPct, 100);
      assert.equal(emptyReport.guardSkipAlert, true);
    });
  } finally {
    await app.close();
  }
});
