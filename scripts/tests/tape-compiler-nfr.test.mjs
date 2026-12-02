import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { appendRecordedAssertion, createDraftTape } from '../explore-session.mjs';
import { compileSessionTape } from '../compile-tape.mjs';
import {
  compileChaosRouteStep,
  compileNetworkLatencyChecks,
  normalizeRouteGlob,
  stripOriginFromPattern,
} from '../lib/compile-nfr-helpers.mjs';
import {
  collectTapeBuilderRefs,
  indexDataBuilders,
  validateTapeBuilderRefs,
} from '../lib/tape-ref-validator.mjs';
import { validateTapeObject } from '../validate-tapes.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

function makeBaseTape(overrides = {}) {
  return {
    schemaVersion: '1.0.0',
    scenarioId: 'nfr-compiler-demo',
    title: 'NFR compiler demo scenario',
    charter: 'happy-path-baseline',
    baseUrl: 'https://demo.example.com',
    recordedAt: '2026-12-01T00:00:00.000Z',
    preconditions: ['Application is reachable'],
    persona: { role: 'standard', dataBuilderRef: 'UserBuilder.standardUser' },
    tags: ['@p1', '@regression'],
    semanticSteps: [{
      stepIndex: 1,
      businessStep: 'Open dashboard',
      action: 'goto',
      intent: 'Navigate to dashboard',
      pageRoute: '/dashboard',
      componentCandidate: 'DashboardViewComponent',
      locatorContract: { strategy: 'url', value: '/dashboard' },
    }],
    networkContracts: [],
    expectedStates: [{
      description: 'Dashboard heading is visible',
      businessStep: 'Verify dashboard',
      assertionType: 'toBeVisible',
      targetComponent: 'dashboardPage.dashboardView',
      targetProperty: 'heading',
      expectedValueRef: 'true',
    }],
    ...overrides,
  };
}

function makeTempWorkspace() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asq-m3-'));
  fs.mkdirSync(path.join(tmpDir, '.exploratory/tapes'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'src/data'), { recursive: true });
  return tmpDir;
}

// Feature #12: Unblock Functional & NFR Assertion Recording
test('Feature #12: appendRecordedAssertion preserves all 17 schema-valid assertion types', () => {
  const all17 = [
    'toBeVisible', 'toBeHidden', 'toBeEnabled', 'toBeDisabled', 'toBeChecked',
    'toHaveText', 'toContainText', 'toHaveCount', 'toHaveURL', 'toHaveValue',
    'toHaveStatus', 'toMatchObject', 'toMatchAriaSnapshot', 'toHaveScreenshot',
    'toPassAxeAudit', 'toMeetPerformanceBudget', 'toMeetSecurityHygiene',
  ];

  const draft = createDraftTape({ scenarioId: 'assert-17-check', baseUrl: 'https://demo.example.com' });
  const refMap = new Map([['@e1', { strategy: 'getByRole', role: 'heading', name: 'Summary' }]]);

  for (const assertionType of all17) {
    const recorded = appendRecordedAssertion(draft, {
      refOrSelector: '@e1', assertionType, expectedValue: 'true', refMap,
      pageRoute: '/summary', businessStep: `Check ${assertionType}`,
    });
    assert.equal(recorded.assertionType, assertionType, `Expected ${assertionType} to be preserved`);
  }
  assert.equal(draft.expectedStates.length, 17);

  const fallback = appendRecordedAssertion(draft, {
    refOrSelector: '@e1', assertionType: 'toDoSomethingInvalid', expectedValue: 'true', refMap,
    pageRoute: '/summary', businessStep: 'Fallback check',
  });
  assert.equal(fallback.assertionType, 'toBeVisible');
});

test('Feature #12: explore-session.mjs finish --help omits invalid e2e-migration charter', () => {
  const res = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts/explore-session.mjs'), 'finish', '--help'],
    { encoding: 'utf8' }
  );
  assert.equal(res.status, 0);
  assert.doesNotMatch(res.stdout, /e2e-migration/);
  assert.match(res.stdout, /security-hygiene/);
});

// Feature #13: Network Latency SLA Compilation
test('Feature #13: compileNetworkLatencyChecks emits SLA listener, strips origins/queries, supports ** globs', () => {
  const noSla = compileNetworkLatencyChecks(makeBaseTape({
    networkContracts: [
      { urlPattern: '/api/items', method: 'GET', expectedStatus: 200 },
      { urlPattern: '/api/fail', method: 'POST', expectedStatus: 500, maxLatencyMs: 500, chaosFaultInjected: true },
    ],
  }));
  assert.equal(noSla.hasChecks, false);
  assert.deepEqual(noSla.preambleLines, []);
  assert.equal(noSla.stepBlock, null);

  const withSla = compileNetworkLatencyChecks(makeBaseTape({
    networkContracts: [
      { urlPattern: 'https://api.example.com/v1/orders/*', method: 'GET', expectedStatus: 200, maxLatencyMs: 650 },
      { urlPattern: '/api/**/orders', method: 'GET', expectedStatus: 200, maxLatencyMs: 500 },
      { urlPattern: '/api/v1/orders?limit=10#top', method: 'GET', expectedStatus: 200, maxLatencyMs: 400 },
      { urlPattern: '/api/chaos', method: 'POST', expectedStatus: 503, maxLatencyMs: 200, chaosFaultInjected: true },
    ],
  }));
  assert.equal(withSla.hasChecks, true);
  const preamble = withSla.preambleLines.join('\n');
  assert.match(preamble, /page\.on\('request'/);
  assert.match(preamble, /page\.on\('response'/);
  assert.match(preamble, /maxLatencyMs:\s*650/);
  assert.doesNotMatch(preamble, /https?:\/\//);
  assert.doesNotMatch(preamble, /\/api\/chaos/);
  assert.equal(withSla.stepBlock.title, 'Verify network latency SLA budgets');

  // Regression #1: ** multi-segment glob must compile to .* (not .[^/]*)
  const globMatch = preamble.match(/pattern:\s*"\/api\/\*\*\/orders",\s*regex:\s*new RegExp\(([^)]+)\)/);
  assert.ok(globMatch, 'Expected ** glob rule in preamble');
  const globRe = new RegExp(JSON.parse(globMatch[1]));
  assert.equal(globRe.test('/api/v1/tenants/42/orders'), true);
  assert.equal(globRe.test('/api/v1/tenants/42/invoices'), false);

  // Regression #2: relative query/hash stripped to match URL.pathname
  assert.equal(stripOriginFromPattern('/api/v1/orders?limit=10#top'), '/api/v1/orders');
  const queryMatch = preamble.match(/pattern:\s*"\/api\/v1\/orders",\s*regex:\s*new RegExp\(([^)]+)\)/);
  assert.ok(queryMatch, 'Expected query-stripped relative rule in preamble');
  assert.equal(new RegExp(JSON.parse(queryMatch[1])).test('/api/v1/orders'), true);

  // Regression #9: tracks per-rule slaObservedMax and emits per-rule toBeLessThanOrEqual assertions
  assert.match(preamble, /const slaObservedMax:\s*number\[\]\s*=\s*slaRules\.map\(\(\)\s*=>\s*0\);/);
  assert.match(preamble, /if \(elapsedMs > slaObservedMax\[i\]\) slaObservedMax\[i\] = elapsedMs;/);
  const stepStmts = withSla.stepBlock.statements.join('\n');
  assert.match(stepStmts, /expect\(slaObservedMax\[0\],.*650ms.*\)\.toBeLessThanOrEqual\(650\);/);
  assert.match(stepStmts, /expect\(slaObservedMax\[1\],.*500ms.*\)\.toBeLessThanOrEqual\(500\);/);
  assert.match(stepStmts, /expect\(slaObservedMax\[2\],.*400ms.*\)\.toBeLessThanOrEqual\(400\);/);
  assert.match(stepStmts, /expect\(slaBreaches,.*toEqual\(\[\]\);/);
});

test('Feature #13: compileSessionTape compiles maxLatencyMs into audit-clean spec and validator enforces positive int', () => {
  const tape = makeBaseTape({
    scenarioId: 'latency-sla-spec',
    networkContracts: [{ urlPattern: 'https://api.example.com/api/orders', method: 'GET', expectedStatus: 200, maxLatencyMs: 750 }],
  });
  assert.deepEqual(validateTapeObject(tape, 'latency-sla-spec.json'), []);

  const invalidZero = makeBaseTape({ networkContracts: [{ urlPattern: '/api/orders', method: 'GET', expectedStatus: 200, maxLatencyMs: 0 }] });
  const invalidFloat = makeBaseTape({ networkContracts: [{ urlPattern: '/api/orders', method: 'GET', expectedStatus: 200, maxLatencyMs: 12.5 }] });
  assert.ok(validateTapeObject(invalidZero, 'nfr-compiler-demo.json').some((e) => /maxLatencyMs/.test(e)));
  assert.ok(validateTapeObject(invalidFloat, 'nfr-compiler-demo.json').some((e) => /maxLatencyMs/.test(e)));

  const tmpDir = makeTempWorkspace();
  try {
    const tapePath = path.join(tmpDir, '.exploratory/tapes/latency-sla-spec.json');
    fs.writeFileSync(tapePath, JSON.stringify(tape, null, 2));
    const report = compileSessionTape({ tapeInput: tapePath, rootDir: tmpDir, apply: true });
    const specOp = report.operations.find((op) => op.layer === 'spec');
    assert.ok(specOp, 'Expected compiled spec operation');
    const specCode = fs.readFileSync(path.join(tmpDir, specOp.file), 'utf8');
    assert.match(specCode, /page\.on\('request'/);
    assert.match(specCode, /page\.on\('response'/);
    assert.match(specCode, /Verify network latency SLA budgets/);
    assert.match(specCode, /\bpage\b/);
    assert.doesNotMatch(specCode, /https?:\/\//);
    assert.doesNotMatch(specCode, /waitForTimeout/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Feature #14: Resilience Chaos Compilation (offline, abort, delayMs)
test('Feature #14: compileChaosRouteStep handles modes, hints, and step-over-contract precedence', () => {
  const offlineRes = compileChaosRouteStep(
    { action: 'route', chaosMode: 'offline', offline: true, locatorContract: { strategy: 'url', value: '/api/**' } },
    makeBaseTape()
  );
  assert.equal(offlineRes.stmt, 'await context.setOffline(true);');
  assert.deepEqual(offlineRes.requiredFixtures, ['context']);

  const onlineRes = compileChaosRouteStep(
    { action: 'route', offline: false, locatorContract: { strategy: 'url', value: '/api/**' } },
    makeBaseTape()
  );
  assert.equal(onlineRes.stmt, 'await context.setOffline(false);');

  const abortRes = compileChaosRouteStep(
    { action: 'route', chaosMode: 'abort', abortErrorCode: 'timedout', locatorContract: { strategy: 'url', value: 'https://api.example.com/v1/checkout' } },
    makeBaseTape()
  );
  assert.equal(abortRes.stmt, 'await page.route("**/v1/checkout", (route) => route.abort("timedout"));');
  assert.deepEqual(abortRes.requiredFixtures, ['page']);

  const delayContinueRes = compileChaosRouteStep(
    { action: 'route', delayMs: 1500, locatorContract: { strategy: 'url', value: '/api/items' } },
    makeBaseTape()
  );
  assert.match(delayContinueRes.stmt, /setTimeout\(resolve, 1500\)/);
  assert.match(delayContinueRes.stmt, /await route\.continue\(\)/);
  assert.doesNotMatch(delayContinueRes.stmt, /waitForTimeout/);

  const delayFaultRes = compileChaosRouteStep(
    { action: 'route', delayMs: 800, locatorContract: { strategy: 'url', value: '/api/pay' } },
    makeBaseTape({ networkContracts: [{ urlPattern: '/api/pay', method: 'POST', expectedStatus: 503, chaosFaultInjected: true }] })
  );
  assert.match(delayFaultRes.stmt, /setTimeout\(resolve, 800\)/);
  assert.match(delayFaultRes.stmt, /route\.fulfill\(\{ status: 503/);

  const default5xxRes = compileChaosRouteStep(
    { action: 'route', locatorContract: { strategy: 'url', value: '/api/orders' } },
    makeBaseTape({ networkContracts: [{ urlPattern: '/api/orders', method: 'GET', expectedStatus: 502, chaosFaultInjected: true }] })
  );
  assert.match(default5xxRes.stmt, /route\.fulfill\(\{ status: 502/);

  assert.equal(
    compileChaosRouteStep({ action: 'route', locatorContract: { strategy: 'url', value: '/api/**', hint: 'offline' } }, makeBaseTape()).stmt,
    'await context.setOffline(true);'
  );
  assert.match(
    compileChaosRouteStep({ action: 'route', locatorContract: { strategy: 'url', value: '/api/**', hint: 'abort:connectionreset' } }, makeBaseTape()).stmt,
    /route\.abort\("connectionreset"\)/
  );
  assert.match(
    compileChaosRouteStep({ action: 'route', locatorContract: { strategy: 'url', value: '/api/**', hint: 'delay:2000' } }, makeBaseTape()).stmt,
    /setTimeout\(resolve, 2000\)/
  );
  // Regression #10: delayMs:<n> and delay_ms:<n> hints compile to delayed route.continue()
  const delayMsHintRes = compileChaosRouteStep(
    { action: 'route', locatorContract: { strategy: 'url', value: '/api/pricing', hint: 'delayMs:1200' } },
    makeBaseTape()
  );
  assert.match(delayMsHintRes.stmt, /setTimeout\(resolve, 1200\)/);
  assert.match(delayMsHintRes.stmt, /await route\.continue\(\)/);
  const delayUnderscoreHintRes = compileChaosRouteStep(
    { action: 'route', locatorContract: { strategy: 'url', value: '/api/pricing', hint: 'delay_ms:900ms' } },
    makeBaseTape()
  );
  assert.match(delayUnderscoreHintRes.stmt, /setTimeout\(resolve, 900\)/);
  assert.match(delayUnderscoreHintRes.stmt, /await route\.continue\(\)/);

  // Regression #3: step-level overrides beat networkContracts[0].chaosMode
  const stepOverridesContract = compileChaosRouteStep(
    { action: 'route', offline: true, locatorContract: { strategy: 'url', value: '/api/**' } },
    makeBaseTape({ networkContracts: [{ urlPattern: '/api/**', method: 'GET', expectedStatus: 500, chaosFaultInjected: true, chaosMode: 'abort' }] })
  );
  assert.equal(stepOverridesContract.stmt, 'await context.setOffline(true);');
  assert.deepEqual(stepOverridesContract.requiredFixtures, ['context']);

  assert.equal(normalizeRouteGlob('https://shop.example.com/api/v2/cart'), '**/api/v2/cart');
});

test('Feature #14: compileSessionTape injects context fixture for offline chaos & validator validates chaos fields', () => {
  const chaosTape = makeBaseTape({
    scenarioId: 'chaos-offline-test', charter: 'chaos-network-500',
    semanticSteps: [
      { stepIndex: 1, businessStep: 'Simulate offline network', action: 'route', intent: 'Drop connectivity', pageRoute: '/dashboard', componentCandidate: 'DashboardViewComponent', chaosMode: 'offline', offline: true, locatorContract: { strategy: 'url', value: '/api/**' } },
      { stepIndex: 2, businessStep: 'Open dashboard', action: 'goto', intent: 'Navigate to dashboard', pageRoute: '/dashboard', componentCandidate: 'DashboardViewComponent', locatorContract: { strategy: 'url', value: '/dashboard' } },
    ],
  });
  assert.deepEqual(validateTapeObject(chaosTape, 'chaos-offline-test.json'), []);

  const badChaosTape = makeBaseTape({
    semanticSteps: [
      { stepIndex: 1, businessStep: 'Bad chaos', action: 'route', intent: 'Bad chaos params', pageRoute: '/dashboard', componentCandidate: 'DashboardViewComponent', chaosMode: 'explode', delayMs: 999999, abortErrorCode: 'not_a_real_code', locatorContract: { strategy: 'url', value: '/api/**' } },
    ],
  });
  const badErrors = validateTapeObject(badChaosTape, 'nfr-compiler-demo.json');
  assert.ok(badErrors.some((e) => /chaosMode/.test(e)));
  assert.ok(badErrors.some((e) => /delayMs/.test(e)));
  assert.ok(badErrors.some((e) => /abortErrorCode/.test(e)));

  const tmpDir = makeTempWorkspace();
  try {
    const tapePath = path.join(tmpDir, '.exploratory/tapes/chaos-offline-test.json');
    fs.writeFileSync(tapePath, JSON.stringify(chaosTape, null, 2));
    const report = compileSessionTape({ tapeInput: tapePath, rootDir: tmpDir, apply: true });
    const specOp = report.operations.find((op) => op.layer === 'spec');
    assert.ok(specOp);
    const specCode = fs.readFileSync(path.join(tmpDir, specOp.file), 'utf8');
    assert.match(specCode, /await context\.setOffline\(true\);/);
    assert.match(specCode, /async \(\{[^}]*\bcontext\b[^}]*\}\)/);
    assert.doesNotMatch(specCode, /waitForTimeout/);
    assert.doesNotMatch(specCode, /https?:\/\//);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Feature #15: Symbolic Data Builder Ref Validation (Conduit #16d)
test('Feature #15: indexDataBuilders & validateTapeBuilderRefs catch missing methods/props and respect strictRefs', () => {
  const repoIndex = indexDataBuilders(REPO_ROOT);
  for (const name of ['UserBuilder', 'ProductBuilder', 'CheckoutBuilder', 'NfrBudgetBuilder']) assert.ok(repoIndex.has(name));
  assert.ok(repoIndex.get('UserBuilder').methods.get('standardUser').properties.has('username'));

  const delegatedTape = makeBaseTape({
    persona: { role: 'standard', dataBuilderRef: 'UserBuilder.standardUser' },
    expectedStates: [
      { description: 'Delegated ref', businessStep: 'Check budget', assertionType: 'toMeetPerformanceBudget', targetComponent: 'dashboardPage.dashboardView', targetProperty: 'root', expectedValueRef: 'NfrBudgetBuilder.webVitals().lcpMaxMs' },
      { description: 'Non-builder refs skipped', businessStep: 'Check URL', assertionType: 'toHaveURL', targetComponent: 'dashboardPage.dashboardView', targetProperty: 'root', expectedValueRef: '/dashboard' },
      { description: 'Captured var skipped', businessStep: 'Check text', assertionType: 'toContainText', targetComponent: 'dashboardPage.dashboardView', targetProperty: 'root', expectedValueRef: 'capturedVariable:orderId' },
    ],
  });
  const delegatedCheck = validateTapeBuilderRefs(delegatedTape, 'delegated.json', { builderIndex: repoIndex, strictRefs: true });
  assert.deepEqual(delegatedCheck.errors, []);
  assert.deepEqual(delegatedCheck.warnings, []);
  const collected = collectTapeBuilderRefs(delegatedTape);
  assert.ok(!collected.some((c) => c.ref === '/dashboard' || c.ref.startsWith('capturedVariable:')));

  const badMethodTape = makeBaseTape({ persona: { role: 'standard', dataBuilderRef: 'UserBuilder.doesNotExist' } });
  const badMethodRes = validateTapeBuilderRefs(badMethodTape, 'bad-method.json', { builderIndex: repoIndex, strictRefs: false });
  assert.ok(badMethodRes.errors.some((e) => /missing static method 'UserBuilder\.doesNotExist\(\)'/.test(e)));

  const badPropTape = makeBaseTape({
    semanticSteps: [
      { stepIndex: 1, businessStep: 'Fill form', action: 'fill', intent: 'Enter non-existent field', pageRoute: '/login', componentCandidate: 'LoginFormComponent', inputDataRef: 'UserBuilder.standardUser().nonExistentField', locatorContract: { strategy: 'getByRole', role: 'textbox', value: 'Username' } },
    ],
  });
  const badPropRes = validateTapeBuilderRefs(badPropTape, 'bad-prop.json', { builderIndex: repoIndex, strictRefs: false });
  assert.ok(badPropRes.errors.some((e) => /missing property 'nonExistentField'/.test(e)));

  const missingClassTape = makeBaseTape({ persona: { role: 'standard', dataBuilderRef: 'GhostBuilder.phantomUser' } });
  const warnRes = validateTapeBuilderRefs(missingClassTape, 'missing-cls.json', { builderIndex: repoIndex, strictRefs: false });
  assert.deepEqual(warnRes.errors, []);
  assert.ok(warnRes.warnings.some((w) => /unknown Data Builder class 'GhostBuilder'/.test(w)));

  const strictRes = validateTapeBuilderRefs(missingClassTape, 'missing-cls.json', { builderIndex: repoIndex, strictRefs: true });
  assert.ok(strictRes.errors.some((e) => /unknown Data Builder class 'GhostBuilder'/.test(e)));
});

test('Feature #15: validate-tapes.mjs CLI passes repo tapes with --strict-refs and fails on missing class', () => {
  const passRes = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/validate-tapes.mjs'), '--strict-refs'], {
    cwd: REPO_ROOT, encoding: 'utf8',
  });
  assert.equal(passRes.status, 0, passRes.stderr || passRes.stdout);

  const tmpDir = makeTempWorkspace();
  try {
    const tape = makeBaseTape({ scenarioId: 'ghost-ref-check', persona: { role: 'standard', dataBuilderRef: 'GhostBuilder.phantomUser' } });
    fs.writeFileSync(path.join(tmpDir, '.exploratory/tapes/ghost-ref-check.json'), JSON.stringify(tape, null, 2));

    const defaultRun = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/validate-tapes.mjs')], { cwd: tmpDir, encoding: 'utf8' });
    assert.equal(defaultRun.status, 0, 'Default run should warn, not fail, on pre-compile missing class');
    assert.match(defaultRun.stderr, /GhostBuilder/);

    const strictRun = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/validate-tapes.mjs'), '--strict-refs'], { cwd: tmpDir, encoding: 'utf8' });
    assert.equal(strictRun.status, 1, '--strict-refs should fail on missing builder class');
    assert.match(strictRun.stderr, /GhostBuilder/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Regression #4–#8: Non-builder literal filtering & TS builder parser edge cases
test('Feature #15 regressions: non-builder literals ignored under strictRefs & TS parser handles complex builders', () => {
  const repoIndex = indexDataBuilders(REPO_ROOT);
  const literalValues = ['dashboard-hero.png', 'Dashboard.png', 'nav.yml', 'user@example.com', '$29.99', 'Thank you.', 'https://example.com/a.b'];
  const literalTape = makeBaseTape({
    expectedStates: literalValues.map((val, i) => ({
      description: `Literal ${i}`, businessStep: 'Check literal', assertionType: i < 2 ? 'toHaveScreenshot' : 'toContainText',
      targetComponent: 'dashboardPage.dashboardView', targetProperty: 'root', expectedValueRef: val,
    })),
  });
  const litRes = validateTapeBuilderRefs(literalTape, 'literals.json', { builderIndex: repoIndex, strictRefs: true });
  assert.deepEqual(litRes.errors, []);
  assert.deepEqual(litRes.warnings, []);

  const tmpDir = makeTempWorkspace();
  try {
    fs.writeFileSync(path.join(tmpDir, 'src/data/edge.builder.ts'), `
      export class EdgeBuilder {
        static readonly NOTE = "static fakeInString() { return { bogus: 1 }; }";
        static inlineType(): {
          alpha: string;
          beta: number;
        } {
          return { alpha: 'ok', beta: 2 };
        }
        static create<T extends Record<string, string>>(v: T): { val: T } {
          return { val: v };
        }
        static multiBranch(admin: boolean) {
          if (admin) return { id: 1, role: 'admin' };
          return { id: 2 };
        }
        static withNestedArrow(x: unknown) {
          const helper = () => { return { internalOnly: true }; };
          return x || helper();
        }
      }
    `);
    const idx = indexDataBuilders(tmpDir);
    const cls = idx.get('EdgeBuilder');
    assert.ok(cls, 'EdgeBuilder should be indexed');
    assert.equal(cls.methods.has('fakeInString'), false, 'String literal method must NOT be indexed');
    assert.equal(cls.methods.has('create'), true, 'Nested generic method must be indexed');
    assert.ok(cls.methods.get('inlineType').properties.has('alpha'));
    assert.ok(cls.methods.get('inlineType').properties.has('beta'));
    assert.ok(cls.methods.get('multiBranch').properties.has('role'));
    assert.equal(cls.methods.get('withNestedArrow').returnsObject, false);

    const badInline = validateTapeBuilderRefs(
      makeBaseTape({ persona: { role: 'std', dataBuilderRef: 'EdgeBuilder.inlineType().missingProp' } }),
      'edge.json', { builderIndex: idx, strictRefs: true }
    );
    assert.ok(badInline.errors.some((e) => /missing property 'missingProp'/.test(e)));

    const okRefs = validateTapeBuilderRefs(
      makeBaseTape({
        persona: { role: 'std', dataBuilderRef: 'EdgeBuilder.create().val' },
        expectedStates: [
          { description: 'm', businessStep: 's', assertionType: 'toHaveText', targetComponent: 'p.c', targetProperty: 'r', expectedValueRef: 'EdgeBuilder.multiBranch().role' },
          { description: 'a', businessStep: 's', assertionType: 'toHaveText', targetComponent: 'p.c', targetProperty: 'r', expectedValueRef: 'EdgeBuilder.withNestedArrow().anyDynamicProp' },
        ],
      }),
      'edge-ok.json', { builderIndex: idx, strictRefs: true }
    );
    assert.deepEqual(okRefs.errors, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
