/**
 * Regression test suite for Core fixes surfaced during the Vikunja v2.8.0 field proof
 * (`scripts/tests/v56-vikunja-field-hardening.test.mjs`).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAuthSetupTemplate } from '../lib/init-scaffolds.mjs';
import { formatCompactGateOptions, resolveDeterministicGateScript } from '../lib/gate-options-compact.mjs';
import {
  compileUrlAssertion,
  normalizeExpectedRoute,
  renderOracleBuilderMethod,
  resolveGotoOpenArg,
  resolvePageDefaultRoute,
  wrapStepWithMutationReceipt,
} from '../lib/compile-oracle-helpers.mjs';
import { synthesizeTriLayerExpectedStates } from '../lib/oracle-synthesizer.mjs';
import { applySemanticInvariantClone } from '../lib/tape-semantic-clone.mjs';
import { parseVerifyArgs } from '../lib/verify-helpers.mjs';
import { auditPitOfSuccess } from '../lib/audit-solid-rules.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

test('F1/F12: buildAuthSetupTemplate waits for SPA hydration, post-login transition, and caches fresh auth state', () => {
  const tpl = buildAuthSetupTemplate();
  assert.ok(tpl.includes("waitFor({ state: 'visible'"), 'must wait for SPA login input to render');
  assert.ok(tpl.includes("passInput.waitFor({ state: 'hidden'"), 'must wait for login form transition');
  assert.ok(tpl.includes('hasFreshAuthState(authFile)'), 'must skip redundant re-login when fresh storageState exists');
});

test('F2: resolveDeterministicGateScript allows safe orchestrate flags and blocks interactive/recursive flags', () => {
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--bootstrap', '--discover-shards']), 'orchestrate.mjs');
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--ci-init']), 'orchestrate.mjs');
  assert.equal(resolveDeterministicGateScript('context', ['--route', '/projects']), 'context-pack.mjs');
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--explore', 'start']), null);
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--pick', '1']), null);

  const line = formatCompactGateOptions([
    { label: 'Auto-discover top-level routes from http://localhost:3456 and scaffold feature shards automatically', command: 'npx cortex orchestrate --bootstrap' },
  ]);
  assert.ok(line.includes('...'), 'long labels should truncate cleanly with ellipsis');
  assert.ok(!line.includes('feature sha |'), 'must not chop mid-word without ellipsis');
});

test('F3-F6: compile-oracle-helpers normalizes dynamic routes, wraps MutationReceipt, and emits clean expect(page).toHaveURL', () => {
  assert.equal(normalizeExpectedRoute('/projects/3/17'), '/projects');
  assert.equal(normalizeExpectedRoute('/orders/550e8400-e29b-41d4-a716-446655440000'), '/orders');

  const tape = {
    scenarioId: 'vikunja-project-create',
    baseUrl: 'http://localhost:3456/',
    semanticSteps: [
      { stepIndex: 1, action: 'goto', pageRoute: '/', locatorContract: { strategy: 'url', value: 'http://localhost:3456/projects' } },
      { stepIndex: 2, action: 'click', pageRoute: '/projects/new', waitForUrl: '/projects/4/21', componentCandidate: 'NewSectionComponent', locatorContract: { strategy: 'getByRole', role: 'button', value: 'CREATE' } },
    ],
    networkContracts: [{ method: 'POST', urlPattern: '/api/v2/projects', expectedStatus: 201 }],
    expectedStates: [
      { assertionType: 'toHaveStatus', targetProperty: 'mutationReceipt', expectedValueRef: 'VikunjaProjectCreateDataBuilder.expectedStatus201()', afterStepIndex: 2 },
      { assertionType: 'toHaveURL', targetComponent: 'page', targetProperty: 'url', expectedValueRef: 'VikunjaProjectCreateDataBuilder.expectedRoute()', afterStepIndex: 2 },
    ],
  };

  assert.equal(resolvePageDefaultRoute(tape, null), '/projects');
  assert.equal(resolveGotoOpenArg('http://localhost:3456/projects', 'http://localhost:3456/', '/projects'), '');
  assert.ok(renderOracleBuilderMethod('expectedRoute', tape).includes('return "/projects";'));

  const injectedFixtures = [];
  const extraImports = [];
  const wrapped = wrapStepWithMutationReceipt('await page.click("button");', tape, 2, { injectedFixtures, extraImports });
  assert.equal(wrapped.receiptVarName, 'mutationReceiptStep2');
  assert.ok(wrapped.stmt.includes('captureMutationReceipt('));
  assert.ok(injectedFixtures.includes('page'));
  assert.ok(extraImports.some((i) => i.includes('mutation-receipt.helper')));

  const urlStmt = compileUrlAssertion(tape.expectedStates[1], {
    targetExpr: 'page.url',
    valExpr: 'VikunjaProjectCreateDataBuilder.expectedRoute()',
    injectedFixtures,
  });
  assert.ok(urlStmt.startsWith('await expect(page).toHaveURL('));
  assert.ok(!urlStmt.includes('page.url.page()'));
});

test('F3-F7: compileSessionTape produces tsc-clean Builder & Spec with zero duplicate expectedRoute or page.url.page()', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-vikunja-f3-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.exploratory/tapes'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/fixtures'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src/fixtures/app.fixture.ts'),
      `import { test as base, expect } from '@playwright/test';\nexport interface AppFixtures {}\nexport const test = base.extend<AppFixtures>({});\nexport { expect };\n`
    );
    const tape = {
      schemaVersion: '1.0.0',
      scenarioId: 'project-create-live',
      title: 'Create project',
      charter: 'happy-path-baseline',
      recordedAt: new Date().toISOString(),
      tags: ['@p0', '@smoke'],
      baseUrl: 'http://localhost:3456/',
      persona: { role: 'standard', dataBuilderRef: 'ProjectCreateLiveDataBuilder.standard()' },
      preconditions: ['Authenticated'],
      semanticSteps: [
        { stepIndex: 1, intent: 'open projects', businessStep: 'Open projects', pageRoute: '/', componentCandidate: 'MainSectionComponent', action: 'goto', locatorContract: { strategy: 'url', value: 'http://localhost:3456/projects' } },
        { stepIndex: 2, intent: 'fill title', businessStep: 'Create project', pageRoute: '/projects/new', componentCandidate: 'NewSectionComponent', action: 'fill', inputDataRef: 'ProjectCreateLiveDataBuilder.standard().title', locatorContract: { strategy: 'getByRole', role: 'textbox', value: 'Title' } },
        { stepIndex: 3, intent: 'click CREATE', businessStep: 'Create project', pageRoute: '/projects/new', waitForUrl: '/projects/4/21', componentCandidate: 'NewSectionComponent', action: 'click', locatorContract: { strategy: 'getByRole', role: 'button', value: 'CREATE' } },
      ],
      networkContracts: [{ method: 'POST', urlPattern: '/api/v2/projects', expectedStatus: 201 }],
      expectedStates: [],
    };
    tape.expectedStates = synthesizeTriLayerExpectedStates(tape);
    assert.ok(!tape.expectedStates.some((s) => s.assertionType === 'toMatchAriaSnapshot'), 'should skip stale pre-click ARIA snapshot after route navigation');

    const tapePath = path.join(tmpDir, '.exploratory/tapes/project-create-live.json');
    fs.writeFileSync(tapePath, JSON.stringify(tape, null, 2));
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/compile-tape.mjs'), 'project-create-live', '--apply', '--compact'], {
      cwd: tmpDir,
      encoding: 'utf8',
    });
    const builderCode = fs.readFileSync(path.join(tmpDir, 'src/data/project-create-live-data.builder.ts'), 'utf8');
    const specCode = fs.readFileSync(path.join(tmpDir, 'tests/project-create-live.spec.ts'), 'utf8');
    const routeMatches = (builderCode.match(/static expectedRoute\(/g) || []).length;
    assert.equal(routeMatches, 1, 'expectedRoute must be emitted exactly once');
    assert.ok(specCode.includes('captureMutationReceipt('), 'must wrap submit with captureMutationReceipt');
    assert.ok(specCode.includes('expect(mutationReceiptStep3.status).toBe(201)'), 'must assert correlated receipt status');
    assert.ok(specCode.includes('await expect(page).toHaveURL('), 'must assert expect(page).toHaveURL');
    assert.ok(!specCode.includes('page.url.page()'));
    assert.ok(!specCode.includes('apiClient.executeRequest("/api/v1/resource")'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('F9: applySemanticInvariantClone strips inherited happy-path waitForUrl from cloned negative step', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-clone-f9-'));
  try {
    const tape = {
      scenarioId: 'proj-empty',
      charter: 'boundary-analysis',
      semanticSteps: [
        { stepIndex: 1, action: 'fill', pageRoute: '/projects/new', componentCandidate: 'FormComp', inputDataRef: 'ProjBuilder.standard().title', locatorContract: { strategy: 'getByRole', role: 'textbox', value: 'Title' } },
        { stepIndex: 2, action: 'click', pageRoute: '/projects/new', waitForUrl: '/projects/4/21', componentCandidate: 'FormComp', intent: 'click CREATE', locatorContract: { strategy: 'getByRole', role: 'button', value: 'CREATE' } },
      ],
      expectedStates: [],
    };
    applySemanticInvariantClone(tmpDir, tape, { forInvariant: 'inv-project-requires-title' });
    assert.equal(tape.semanticSteps[1].waitForUrl, undefined, 'waitForUrl must be stripped on negative clone');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('F10/F11/F13: interpolated synthetic passwords pass Secret Hygiene, positional spec args parse, and *Api fixtures satisfy API/Seeder advisory', () => {
  const parsed = parseVerifyArgs(['tests/auth/auth.spec.ts', '--compact']);
  assert.deepEqual(parsed.specs, ['tests/auth/auth.spec.ts']);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-f10-f13-'));
  const secDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-f10-sec-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    const specPaths = [];
    for (let i = 1; i <= 4; i++) {
      const sp = path.join(tmpDir, 'tests', `mod${i}.spec.ts`);
      fs.writeFileSync(sp, `test('case ${i}', async ({ vikunjaApi }) => { await vikunjaApi.createProject('x'); expect(1).toBe(1); });\n`);
      specPaths.push(sp);
    }
    const warnings = [];
    auditPitOfSuccess({
      root: tmpDir,
      fs,
      path,
      stripComments: (s) => s,
      specFiles: specPaths,
      apiFilesCount: 1,
      seederFilesCount: 0,
      totalShards: 1,
      violations: [],
      warnings,
    });
    assert.equal(warnings.some((w) => w.includes('[API/Seeder Advisory]')), false);

    fs.mkdirSync(path.join(secDir, 'src/data'), { recursive: true });
    fs.writeFileSync(
      path.join(secDir, 'src/data/user.builder.ts'),
      "export class UserBuilder {\n  static invalid() {\n    const suffix = Date.now();\n    return { password: `WrongPass!${suffix}` };\n  }\n}\n"
    );
    const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/audit-solid.mjs')], {
      cwd: secDir,
      encoding: 'utf8',
    });
    assert.ok(!out.includes('[Secret Hygiene Gate]'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(secDir, { recursive: true, force: true });
  }
});
