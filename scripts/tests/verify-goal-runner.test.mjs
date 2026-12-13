import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRealVerifyGoalRunner } from '../lib/dark-factory/verify-goal-runner.mjs';
import { loadSoakLedger, tagSpecAsShadow } from '../lib/dark-factory/shadow-promote.mjs';
import { defaultPolicyForMode } from '../lib/dark-factory/autonomy-governor.mjs';

test('Follow-up: createRealVerifyGoalRunner fails closed when 0 compiled specs match the goal', async () => {
  let called = false;
  const verifier = createRealVerifyGoalRunner({
    runVerifyImpl: async () => {
      called = true;
      return { ok: true };
    },
  });

  const res = await verifier({
    rootDir: process.cwd(),
    workOrder: { payload: { oracles: [{ id: 'ora-1' }] } },
    reuse: { matchedSpecs: [] },
    policy: defaultPolicyForMode('dim'),
  });

  assert.equal(called, false);
  assert.equal(res.solidPassed, false);
  assert.equal(res.typecheckPassed, false);
  assert.deepEqual(res.oraclesVerified, []);
  assert.equal(res.repeatSummary.totalRuns, 0);
  assert.match(res.summary, /No compiled Playwright specs matched/);
});

function reportsFor(file, fullTitle, outcomes) {
  return outcomes.map((outcome) => ({
    totalTests: 1,
    perTest: [{ key: `${file}::t`, file, title: 't', fullTitle, outcome, retries: 0 }],
  }));
}

test('Follow-up: createRealVerifyGoalRunner invokes runFastVerify with soakRuns, verifies oracles, and auto-records @shadow ledger', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-real-verifier-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    const specRel = 'tests/checkout-goal.spec.ts';
    fs.writeFileSync(
      path.join(tmpDir, specRel),
      tagSpecAsShadow("test.describe('Checkout [@p0 @oracle:tax-exact @oracle:order-confirmed]', () => { test('ok', async () => {}); });\n"),
      'utf8'
    );

    const capturedArgs = [];
    const verifier = createRealVerifyGoalRunner({
      runVerifyImpl: async (opts) => {
        capturedArgs.push(opts);
        return {
          ok: true,
          stages: {
            typecheck: { status: 0 },
            auditSolid: { status: 0 },
            playwrightTests: { status: 0 },
          },
          repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
          stability: { retryMaskedFlakyCount: 0 },
          perRunReports: reportsFor('checkout-goal.spec.ts', 'Checkout [@p0 @oracle:tax-exact @oracle:order-confirmed @shadow] ok', ['passed', 'passed', 'passed']),
        };
      },
    });

    const res = await verifier({
      rootDir: tmpDir,
      workOrder: {
        payload: {
          riskTier: 'p0',
          oracles: [{ id: 'tax-exact' }, { id: 'order-confirmed' }],
        },
      },
      reuse: { matchedSpecs: [specRel] },
      policy: defaultPolicyForMode('dim'),
    });

    assert.equal(capturedArgs.length, 1);
    assert.equal(capturedArgs[0].repeat, 3);
    assert.deepEqual(capturedArgs[0].specs, [specRel]);
    assert.equal(res.solidPassed, true);
    assert.equal(res.typecheckPassed, true);
    assert.deepEqual(res.oraclesVerified, ['tax-exact', 'order-confirmed']);

    // Verify @shadow spec soak run was automatically recorded in soak-ledger.json
    const ledger = loadSoakLedger(tmpDir);
    // Each internal repeat counts as one tick: a clean 3/3 goal run satisfies soakRuns=3.
    assert.equal(ledger.specs[specRel].consecutivePasses, 3);
    assert.equal(ledger.specs[specRel].status, 'ready_to_promote');
    assert.match(capturedArgs[0].grep, /^@oracle:\(tax-exact\|order-confirmed\)\|@shadow$/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Follow-up: createRealVerifyGoalRunner withholds oraclesVerified and quarantines @shadow spec on flake or tsc failure', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-real-verifier-fail-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    const specRel = 'tests/flaky-goal.spec.ts';
    fs.writeFileSync(
      path.join(tmpDir, specRel),
      tagSpecAsShadow("test.describe('Flaky [@p1 @oracle:ora-flaky]', () => { test('flaky', async () => {}); });\n"),
      'utf8'
    );

    const verifier = createRealVerifyGoalRunner({
      runVerifyImpl: async () => ({
        ok: false,
        stages: {
          typecheck: { status: 0 },
          auditSolid: { status: 0 },
          playwrightTests: { status: 1 },
        },
        repeatSummary: { totalRuns: 3, passedRuns: 2, failedRuns: 1, flakyCount: 1 },
        stability: { retryMaskedFlakyCount: 1 },
        perRunReports: reportsFor('flaky-goal.spec.ts', 'Flaky [@p1 @oracle:ora-flaky @shadow] flaky', ['passed', 'failed', 'passed']),
      }),
    });

    const res = await verifier({
      rootDir: tmpDir,
      workOrder: { payload: { riskTier: 'p1', oracles: [{ id: 'ora-flaky' }] } },
      reuse: { matchedSpecs: [specRel] },
      policy: defaultPolicyForMode('dim'),
    });

    assert.deepEqual(res.oraclesVerified, []);
    assert.equal(res.repeatSummary.failedRuns, 1);
    const ledger = loadSoakLedger(tmpDir);
    assert.equal(ledger.specs[specRel].status, 'quarantined');
    assert.equal(ledger.specs[specRel].failures, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Follow-up nits: rejects traversal spec paths, attributes @oracle:<id> tags selectively, and surfaces shadow ledger warnings', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-real-verifier-nits-'));
  try {
    // 1. Path traversal in payload.specs fails closed at boundary
    const traversalVerifier = createRealVerifyGoalRunner({
      runVerifyImpl: async () => {
        throw new Error('Should never invoke runVerifyImpl on unsafe spec path');
      },
    });
    const badRes = await traversalVerifier({
      rootDir: tmpDir,
      workOrder: { payload: { specs: ['../outside.spec.ts'] } },
      policy: defaultPolicyForMode('dim'),
    });
    assert.equal(badRes.solidPassed, false);
    assert.match(badRes.summary, /Rejected unsafe spec path/);

    // 2. @oracle:<id> annotation attributes only covered oracle (not all payload oracles) + surfaces ledger warning
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    const specRel = 'tests/annotated-goal.spec.ts';
    fs.writeFileSync(
      path.join(tmpDir, specRel),
      tagSpecAsShadow("test.describe('Annotated [@p0 @oracle:tax-exact]', () => { test('ok', async () => {}); });\n"),
      'utf8'
    );

    const okRes = {
      ok: true,
      stages: { typecheck: { status: 0 }, auditSolid: { status: 0 }, playwrightTests: { status: 0 } },
      repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
      perRunReports: reportsFor('annotated-goal.spec.ts', 'Annotated [@p0 @oracle:tax-exact @shadow] ok', ['passed', 'passed', 'passed']),
    };
    const selectiveVerifier = createRealVerifyGoalRunner({
      runVerifyImpl: async () => okRes,
      recordShadowImpl: () => {
        throw new Error('disk read-only');
      },
    });

    // Declared oracle without an @oracle test => needsCoverage (route-reuse specs are context only)
    const unclaimed = await selectiveVerifier({
      rootDir: tmpDir,
      workOrder: { payload: { oracles: [{ id: 'tax-exact' }, { id: 'uncovered-oracle' }] } },
      reuse: { matchedSpecs: [specRel] },
      policy: defaultPolicyForMode('dim'),
    });
    assert.equal(unclaimed.needsCoverage, true);
    assert.deepEqual(unclaimed.unclaimedOracles, ['uncovered-oracle']);
    assert.deepEqual(unclaimed.oraclesVerified, []);

    const selRes = await selectiveVerifier({
      rootDir: tmpDir,
      workOrder: { payload: { oracles: [{ id: 'tax-exact' }] } },
      reuse: { matchedSpecs: [specRel] },
      policy: defaultPolicyForMode('dim'),
    });

    assert.deepEqual(selRes.oraclesVerified, ['tax-exact']);
    assert.equal(selRes.shadowWarnings?.length, 1);
    assert.match(selRes.shadowWarnings[0], /disk read-only/);

    // Skipped oracle test is never credited and surfaces a quarantine summary
    const skipVerifier = createRealVerifyGoalRunner({
      runVerifyImpl: async () => ({
        ...okRes,
        perRunReports: reportsFor('annotated-goal.spec.ts', 'Annotated [@p0 @oracle:tax-exact @shadow] ok', ['skipped', 'skipped', 'skipped']),
      }),
      recordShadowImpl: () => ({}),
    });
    const skipRes = await skipVerifier({
      rootDir: tmpDir,
      workOrder: { payload: { oracles: [{ id: 'tax-exact' }] } },
      reuse: { matchedSpecs: [specRel] },
      policy: defaultPolicyForMode('dim'),
    });
    assert.deepEqual(skipRes.oraclesVerified, []);
    assert.match(skipRes.summary, /Oracle 'tax-exact' was skipped at runtime/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Live drill regression: unwraps { rel } reuse.matchedSpecs, discovers specs by @oracle:<id>, and forwards deployedUrl as BASE_URL', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-verify-goal-live-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    const specRel = 'tests/home-smoke.spec.ts';
    fs.writeFileSync(
      path.join(tmpDir, specRel),
      "test('home @p0 @oracle:home-rollup-visible', async () => {});\n",
      'utf8'
    );

    const calls = [];
    const verifier = createRealVerifyGoalRunner({
      runVerifyImpl: async (opts) => {
        calls.push(opts);
        return {
          ok: true,
          stages: { typecheck: { status: 0 }, auditSolid: { status: 0 }, playwrightTests: { status: 0 } },
          repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
          perRunReports: reportsFor('home-smoke.spec.ts', 'home @p0 @oracle:home-rollup-visible', ['passed', 'passed', 'passed']),
        };
      },
    });

    // 1. Discovers spec via @oracle:<id> even when reuse.matchedSpecs is empty (root route '/') and forwards BASE_URL
    const res1 = await verifier({
      rootDir: tmpDir,
      workOrder: {
        payload: {
          deployedUrl: 'http://127.0.0.1:3000',
          oracles: [{ id: 'home-rollup-visible' }],
        },
      },
      reuse: { matchedSpecs: [] },
      policy: defaultPolicyForMode('dark'),
    });
    assert.deepEqual(res1.oraclesVerified, ['home-rollup-visible']);
    assert.deepEqual(calls[0].specs, [specRel]);
    assert.deepEqual(calls[0].extraEnv, { BASE_URL: 'http://127.0.0.1:3000' });

    // 2. Unwraps object-shaped reuse.matchedSpecs ({ rel: 'tests/...' }) returned by real runReuseAdvisor
    const res2 = await verifier({
      rootDir: tmpDir,
      workOrder: { payload: { oracles: [] } },
      reuse: { matchedSpecs: [{ rel: specRel, testCount: 1 }] },
      policy: defaultPolicyForMode('dim'),
    });
    assert.equal(res2.solidPassed, true);
    assert.deepEqual(calls[1].specs, [specRel]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});


