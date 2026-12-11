import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultPolicyForMode,
  evaluateAssertionPreservation,
  evaluateAutoMergeEligibility,
  evaluateGatePolicy,
  evaluateSoakResult,
  validateAutonomyPolicy,
} from '../lib/dark-factory/autonomy-governor.mjs';
import { parseVerifyArgs } from '../lib/verify-helpers.mjs';

test('Phase 2: Assertion-Preservation Guard blocks assertion deletion, soft-downgrade, and weakening', () => {
  const before = `
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect(checkoutPage.summary.totalLabel).toHaveText('Total: $32.39');
  `;

  // 1. Deleted expect()
  const deleted = `
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
  `;
  const rDel = evaluateAssertionPreservation(before, deleted);
  assert.equal(rDel.ok, false);
  assert.equal(rDel.action, 'quarantine_defect');
  assert.ok(rDel.violations.some((v) => /Assertion deletion blocked/.test(v)));

  // 2. Weakened matcher (toHaveText -> toBeVisible)
  const weakened = `
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect(checkoutPage.summary.totalLabel).toBeVisible();
  `;
  const rWeak = evaluateAssertionPreservation(before, weakened);
  assert.equal(rWeak.ok, false);
  assert.ok(rWeak.violations.some((v) => /Assertion weakening blocked/.test(v)));

  // 3. Downgrade to expect.soft()
  const soft = `
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect.soft(checkoutPage.summary.totalLabel).toHaveText('Total: $32.39');
  `;
  const rSoft = evaluateAssertionPreservation(before, soft);
  assert.equal(rSoft.ok, false);
  assert.ok(rSoft.violations.some((v) => /Assertion downgrade blocked/.test(v)));

  // 4. Empty-string matcher weakening (toHaveText('$32.39') -> toHaveText(''))
  const emptyVal = `
    await expect(checkoutPage.summary.subtotalLabel).toContainText('$29.99');
    await expect(checkoutPage.summary.totalLabel).toHaveText('');
  `;
  const rEmpty = evaluateAssertionPreservation(before, emptyVal);
  assert.equal(rEmpty.ok, false);
  assert.ok(rEmpty.violations.some((v) => /empty-string expectation/.test(v)));

  // 5. Clean locator-only refactor preserving all assertions
  const safeRefactor = `
    await expect(checkoutPage.summary.subtotalValue).toContainText('$29.99');
    await expect(checkoutPage.summary.orderTotalValue).toHaveText('Total: $32.39');
  `;
  const rOk = evaluateAssertionPreservation(before, safeRefactor);
  assert.equal(rOk.ok, true);
  assert.equal(rOk.action, 'allow');
});

test('Phase 2: Gate Policy Engine auto-approves routine gates in dim/dark, hard-pauses on auth/budget, quarantines bugs', () => {
  const dim = defaultPolicyForMode('dim');
  const guided = defaultPolicyForMode('guided');
  assert.equal(validateAutonomyPolicy(dim).valid, true);

  // Routine gate auto-approved in dim, escalated in guided
  const routineGate = {
    gateId: 'scenario-approval',
    options: [
      { index: 1, label: 'Cover P0 checkout', recommended: true },
      { index: 2, label: 'Skip' },
    ],
  };
  assert.equal(evaluateGatePolicy(routineGate, dim).decision, 'AUTO_APPROVE');
  assert.equal(evaluateGatePolicy(routineGate, dim).selectedOptionIndex, 1);
  assert.equal(evaluateGatePolicy(routineGate, guided).decision, 'ESCALATE_HUMAN');

  // Auth expiry always HARD_PAUSE even in dark mode
  const dark = defaultPolicyForMode('dark');
  assert.equal(evaluateGatePolicy({ gateId: 'auth-expired' }, dark).decision, 'HARD_PAUSE');

  // Budget exceeded always HARD_PAUSE
  assert.equal(evaluateGatePolicy(routineGate, dark, { tokenUsed: 999999 }).decision, 'HARD_PAUSE');

  // Low-confidence heal or real bug -> QUARANTINE_DEFECT
  assert.equal(evaluateGatePolicy({ gateId: 'safe-locator-heal', confidence: 0.42 }, dark).decision, 'QUARANTINE_DEFECT');
  assert.equal(evaluateGatePolicy({ gateId: 'triage', category: 'real-bug' }, dark).decision, 'QUARANTINE_DEFECT');
});

test('Phase 2: Soak burn-in gate (--soak 3) parses cleanly and quarantines 1-in-3 flakes', () => {
  assert.equal(parseVerifyArgs(['--fast', '--soak']).repeat, 3);
  assert.equal(parseVerifyArgs(['--fast', '--soak', '5']).repeat, 5);
  assert.equal(parseVerifyArgs(['--fast', '--soak=4']).repeat, 4);

  const dim = defaultPolicyForMode('dim');
  assert.equal(evaluateSoakResult({ totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 }, dim).ok, true);
  const flaky = evaluateSoakResult({ totalRuns: 3, passedRuns: 2, failedRuns: 1, flakyCount: 1 }, dim);
  assert.equal(flaky.ok, false);
  assert.equal(flaky.action, 'quarantine_flake');
});

test('Phase 2: Auto-Merge Governor enforces all 5 hard invariants and requires explicit auto_merge opt-in', () => {
  const darkDefault = defaultPolicyForMode('dark');
  assert.equal(darkDefault.mergePolicy, 'shadow_promote');
  const darkAutoMerge = { ...darkDefault, mergePolicy: 'auto_merge' };
  const dim = defaultPolicyForMode('dim');
  const allGreen = {
    solidPassed: true,
    typecheckPassed: true,
    soakPassed: true,
    assertionGuardPassed: true,
    budgetExceeded: false,
  };
  assert.equal(evaluateAutoMergeEligibility(allGreen, darkDefault).eligible, false);
  assert.equal(evaluateAutoMergeEligibility(allGreen, darkAutoMerge).eligible, true);
  assert.equal(evaluateAutoMergeEligibility(allGreen, dim).eligible, false);
  assert.equal(evaluateAutoMergeEligibility({ ...allGreen, assertionGuardPassed: false }, darkAutoMerge).eligible, false);
  assert.equal(evaluateAutoMergeEligibility({ ...allGreen, soakPassed: false }, darkAutoMerge).eligible, false);
});
