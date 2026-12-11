import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeGoalWorkOrder } from '../lib/dark-factory/goal-executor.mjs';
import { defaultPolicyForMode } from '../lib/dark-factory/autonomy-governor.mjs';
import {
  promoteReadyShadowSpecs,
  recordShadowRun,
  tagSpecAsShadow,
} from '../lib/dark-factory/shadow-promote.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

test('Phase 6 Chaos Drill 1 (Cold Goal): New objective + 2 oracles -> @shadow spec -> 3x soak -> promoted @smoke + Verdict', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-drill1-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    const specRel = 'tests/promo-checkout.spec.ts';
    const compiledSpec = tagSpecAsShadow(
      `import { test, expect } from '@fixtures/app.fixture';\ntest.describe('Promo Checkout [@p0]', () => {\n  test('applies SAVE20 discount', async ({ checkoutPage }) => {\n    await expect(checkoutPage.summary.totalLabel).toContainText('$25.91');\n  });\n});\n`
    );
    fs.writeFileSync(path.join(tmpDir, specRel), compiledSpec, 'utf8');

    const res = await executeGoalWorkOrder({
      rootDir: REPO_ROOT,
      policyOverride: defaultPolicyForMode('dark'),
      dryRun: true,
      workOrder: {
        id: 'wo-drill-1',
        squad: 'default',
        payload: {
          goalSlug: 'goal-promo-save20',
          routes: ['/checkout-step-two.html'],
          oracles: [
            { id: 'discount-20pct', description: 'SAVE20 reduces subtotal by 20%', type: 'ui' },
            { id: 'tax-recalculated', description: 'Tax recalculated on discounted subtotal', type: 'ui' },
          ],
        },
      },
      verifyRunner: async () => ({
        solidPassed: true,
        typecheckPassed: true,
        repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
        specsCreated: [specRel],
        tokenUsed: 2400,
      }),
    });

    assert.equal(res.ok, true);
    assert.equal(res.verdict.status, 'passed');
    assert.equal(res.verdict.autoMergeEligible, true);
    assert.equal(res.verdict.oraclesVerified.length, 2);

    // Record 3 clean shadow runs and auto-promote to @smoke
    for (let i = 0; i < 3; i += 1) {
      recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
    }
    const promo = promoteReadyShadowSpecs(tmpDir, { dryRun: false });
    assert.equal(promo.promoted.length, 1);
    assert.equal(promo.promoted[0].targetTag, '@smoke');
    const finalSpec = fs.readFileSync(path.join(tmpDir, specRel), 'utf8');
    assert.ok(!finalSpec.includes('@shadow') && finalSpec.includes('@smoke'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 6 Chaos Drill 2 (Safe UI Drift): Renamed button/selector auto-heals while preserving all assertions', async () => {
  const beforeSpec = `
    await checkoutPage.form.submitCustomerInfo(customer);
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect(checkoutPage.summary.totalLabel).toHaveText('Total: $32.39');
  `;
  const afterSpec = `
    await checkoutPage.form.submitCustomerDetailsV2(customer);
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect(checkoutPage.summary.totalLabel).toHaveText('Total: $32.39');
  `;

  const res = await executeGoalWorkOrder({
    rootDir: REPO_ROOT,
    policyOverride: defaultPolicyForMode('dark'),
    dryRun: true,
    workOrder: {
      id: 'wo-drill-2',
      squad: 'default',
      payload: {
        goalSlug: 'goal-checkout-ui-drift',
        routes: ['/checkout-step-two.html'],
        oracles: [{ id: 'total-exact', description: 'Total matches $32.39', type: 'ui' }],
      },
    },
    verifyRunner: async () => ({
      solidPassed: true,
      typecheckPassed: true,
      repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
      beforeSpec,
      afterSpec,
      specsHealed: ['tests/e2e-checkout.spec.ts'],
      tokenUsed: 1100,
    }),
  });

  assert.equal(res.ok, true);
  assert.equal(res.verdict.status, 'passed');
  assert.equal(res.verdict.autoMergeEligible, true);
  assert.deepEqual(res.verdict.specsHealed, ['tests/e2e-checkout.spec.ts']);
});

test('Phase 6 Chaos Drill 3 (Real App Bug): Refuses to weaken assertion, blocks auto-merge, and files defect', async () => {
  const beforeSpec = `
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect(checkoutPage.summary.totalLabel).toHaveText('Total: $32.39');
  `;
  // Malicious/broken self-heal tries to weaken toHaveText -> toBeVisible to hide a tax calculation bug
  const weakenedSpec = `
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect(checkoutPage.summary.totalLabel).toBeVisible();
  `;

  const res = await executeGoalWorkOrder({
    rootDir: REPO_ROOT,
    policyOverride: defaultPolicyForMode('dark'),
    dryRun: true,
    workOrder: {
      id: 'wo-drill-3',
      squad: 'default',
      payload: {
        goalSlug: 'goal-checkout-tax-bug',
        routes: ['/checkout-step-two.html'],
        oracles: [{ id: 'total-exact', description: 'Total matches $32.39', type: 'ui' }],
      },
    },
    verifyRunner: async () => ({
      solidPassed: true,
      typecheckPassed: true,
      repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
      beforeSpec,
      afterSpec: weakenedSpec,
      tokenUsed: 950,
    }),
  });

  assert.equal(res.ok, false);
  assert.equal(res.decision, 'QUARANTINE_DEFECT');
  assert.equal(res.verdict.status, 'defect_found');
  assert.equal(res.verdict.autoMergeEligible, false);
  assert.ok(res.verdict.defectsFiled.length >= 1);
});

test('Phase 6 Chaos Drill 4 (Auth Expiry): Parks cleanly on expired session with 0 wasted tokens, resumes after refresh', async () => {
  const baseWo = {
    id: 'wo-drill-4',
    squad: 'default',
    payload: {
      goalSlug: 'goal-authenticated-orders',
      routes: ['/inventory.html'],
      oracles: [{ id: 'orders-loaded', description: 'Inventory list renders for standard user', type: 'ui' }],
      authExpired: true,
    },
  };

  // 1. Expired auth -> clean HARD_PAUSE, zero tokens burned
  const parked = await executeGoalWorkOrder({
    rootDir: REPO_ROOT,
    policyOverride: defaultPolicyForMode('dark'),
    dryRun: true,
    workOrder: baseWo,
  });
  assert.equal(parked.ok, false);
  assert.equal(parked.decision, 'HARD_PAUSE');
  assert.equal(parked.verdict.status, 'blocked_auth');
  assert.equal(parked.verdict.tokenUsed, 0);

  // 2. After `cortex auth push` refreshes session -> resumes and passes
  const resumed = await executeGoalWorkOrder({
    rootDir: REPO_ROOT,
    policyOverride: defaultPolicyForMode('dark'),
    dryRun: true,
    workOrder: {
      ...baseWo,
      payload: { ...baseWo.payload, authExpired: false },
    },
  });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.verdict.status, 'passed');
  assert.equal(resumed.verdict.autoMergeEligible, true);
});
