import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildGoalVerdict,
  formatVerdictMarkdown,
  writeGoalVerdict,
} from '../lib/dark-factory/verdict.mjs';
import {
  promoteReadyShadowSpecs,
  promoteSpecTags,
  recordShadowRun,
  tagSpecAsShadow,
} from '../lib/dark-factory/shadow-promote.mjs';

test('Phase 3: Goal Run Verdict builds, writes safely, formats Markdown, and rejects embedded secrets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-verdict-'));
  try {
    const verdict = buildGoalVerdict({
      goalId: 'goal-order-confirmation',
      runId: 'run-001',
      status: 'passed',
      mode: 'dim',
      oraclesVerified: ['inv-order-confirmation-shown'],
      specsCreated: ['tests/e2e-checkout-negative.spec.ts'],
      soakResult: { ok: true, passedRuns: 3, requiredRuns: 3 },
      tokenUsed: 1840,
      autoMergeEligible: false,
      prUrl: 'https://github.com/acme/repo/pull/42',
    });
    const written = writeGoalVerdict(tmpDir, verdict);
    assert.ok(fs.existsSync(written.path));
    const md = formatVerdictMarkdown(verdict);
    assert.match(md, /PASSED/);
    assert.match(md, /goal-order-confirmation/);
    assert.match(md, /https:\/\/github\.com\/acme\/repo\/pull\/42/);

    // Secret guard must reject leaked tokens in verdict fields
    assert.throws(
      () =>
        buildGoalVerdict({
          goalId: 'goal-secret',
          summary: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123',
        }),
      /Security Error/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 3: Shadow suite tags new specs @shadow, promotes after 3 consecutive green runs, and quarantines on flake', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-shadow-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    const specRel = 'tests/checkout-boundary.spec.ts';
    const rawSpec = `import { test } from '@fixtures/app.fixture';\ntest.describe('Checkout Boundary [@p0]', () => {\n  test('rejects empty zip', async () => {});\n});\n`;

    // 1. Tag as @shadow
    const shadowed = tagSpecAsShadow(rawSpec);
    assert.match(shadowed, /\[@p0 @shadow\]/);
    fs.writeFileSync(path.join(tmpDir, specRel), shadowed, 'utf8');

    // 2. Simulate 2 passes -> still shadow
    let e = recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
    assert.equal(e.status, 'shadow');
    assert.equal(e.consecutivePasses, 1);

    e = recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
    assert.equal(e.status, 'shadow');
    assert.equal(e.consecutivePasses, 2);

    // 3. Simulate a flake on run 3 -> resets counter and quarantines
    e = recordShadowRun(tmpDir, { specPath: specRel, passed: false, requiredPasses: 3, riskTier: 'p0' });
    assert.equal(e.status, 'quarantined');
    assert.equal(e.consecutivePasses, 0);
    assert.equal(e.failures, 1);

    // 4. After fix, 3 consecutive clean passes -> ready_to_promote -> auto-promote strips @shadow & adds @smoke
    recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
    recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
    e = recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
    assert.equal(e.status, 'ready_to_promote');

    const res = promoteReadyShadowSpecs(tmpDir, { dryRun: false });
    assert.equal(res.promoted.length, 1);
    assert.equal(res.promoted[0].targetTag, '@smoke');

    const updated = fs.readFileSync(path.join(tmpDir, specRel), 'utf8');
    assert.ok(!updated.includes('@shadow'), 'Expected @shadow to be removed after promotion');
    assert.ok(updated.includes('@smoke'), 'Expected @smoke to be added for P0 goal');

    // Also verify P1 promotes to @regression (both describe and bare test)
    const p1Promoted = promoteSpecTags("test.describe('Profile [@p1 @shadow]', () => {});", { targetTag: '@regression' });
    assert.ok(!p1Promoted.includes('@shadow'));
    assert.ok(p1Promoted.includes('@regression'));

    const barePromoted = promoteSpecTags("test('bare spec @shadow', async () => {});", { targetTag: '@regression' });
    assert.ok(!barePromoted.includes('@shadow'));
    assert.ok(barePromoted.includes('@regression'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
