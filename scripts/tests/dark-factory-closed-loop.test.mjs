import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeGoalWorkOrder } from '../lib/dark-factory/goal-executor.mjs';
import { publishGoalPr, sanitizeBranchName } from '../lib/dark-factory/pr-publisher.mjs';
import { runLocalGoals } from '../lib/dark-factory/goal-cli.mjs';
import { summarizeDarkFactoryStatus } from '../lib/dark-factory/orchestrate-bridge.mjs';
import { recordShadowRun } from '../lib/dark-factory/shadow-promote.mjs';
import { buildGoalVerdict } from '../lib/dark-factory/verdict.mjs';
import { defaultPolicyForMode } from '../lib/dark-factory/autonomy-governor.mjs';

function makeTmpDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-closed-loop-'));
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.agents', 'domain'), { recursive: true });
  return dir;
}

const DIM_POLICY = defaultPolicyForMode('dim');

const BASE_WORK_ORDER = {
  id: 'wo-closed-1',
  type: 'goal_execution',
  squad: 'default',
  payload: {
    goalId: 'goal-checkout',
    goalSlug: 'goal-checkout',
    goalRunId: 'run-closed-1',
    objective: 'Verify checkout total is $32.39',
    routes: ['/checkout'],
    riskTier: 'p0',
    oracles: [{ id: 'total-32-39', type: 'ui', expect: '$32.39' }],
  },
};

test('Closed-loop: missing coverage delegates to agentSeatRunner -> re-verifies -> passes with specsCreated', async () => {
  const tmpDir = makeTmpDir();
  try {
    let verifyCalls = 0;
    let agentPhases = [];

    const verifyRunner = async () => {
      verifyCalls += 1;
      if (verifyCalls === 1) {
        return {
          solidPassed: false,
          typecheckPassed: false,
          matchedSpecs: [],
          needsCoverage: true,
          oraclesVerified: [],
          repeatSummary: { totalRuns: 0, passedRuns: 0, failedRuns: 0, flakyCount: 0 },
          summary: 'No compiled specs matched.',
        };
      }
      return {
        solidPassed: true,
        typecheckPassed: true,
        matchedSpecs: ['tests/checkout.spec.ts'],
        needsCoverage: false,
        oraclesVerified: ['total-32-39'],
        repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
        tokenUsed: 1200,
      };
    };

    const agentSeatRunner = async ({ phase, rootDir }) => {
      agentPhases.push(phase);
      fs.writeFileSync(
        path.join(rootDir, 'tests/checkout.spec.ts'),
        `test.describe('Checkout [@shadow @oracle:total-32-39]', () => { test('total', async () => { expect(32.39).toBe(32.39); }); });\n`
      );
      return { ok: true, tokenUsed: 800 };
    };

    const res = await executeGoalWorkOrder({
      rootDir: tmpDir,
      workOrder: BASE_WORK_ORDER,
      verifyRunner,
      agentSeatRunner,
      policyOverride: DIM_POLICY,
    });

    assert.equal(res.ok, true);
    assert.deepEqual(agentPhases, ['explore']);
    assert.equal(verifyCalls, 2);
    assert.deepEqual(res.verdict.specsCreated, ['tests/checkout.spec.ts']);
    assert.equal(res.verdict.tokenUsed, 2000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Closed-loop: deterministic heal-drift fixes locator drift, enforces assertion guard, and re-verifies soak', async () => {
  const tmpDir = makeTmpDir();
  const specRel = 'tests/checkout.spec.ts';
  const specAbs = path.join(tmpDir, specRel);
  fs.writeFileSync(
    specAbs,
    `test('checkout @oracle:total-32-39', async ({ page }) => {\n  await page.locator('#old-btn').click();\n  await expect(page.getByText('$32.39')).toBeVisible();\n});\n`
  );

  try {
    let verifyCalls = 0;
    let agentCalled = false;
    const verifyRunner = async () => {
      verifyCalls += 1;
      if (verifyCalls === 1) {
        return {
          solidPassed: true,
          typecheckPassed: true,
          matchedSpecs: [specRel],
          needsCoverage: false,
          oraclesVerified: [],
          repeatSummary: { totalRuns: 1, passedRuns: 0, failedRuns: 1, flakyCount: 0 },
          summary: 'Locator #old-btn not found',
        };
      }
      return {
        solidPassed: true,
        typecheckPassed: true,
        matchedSpecs: [specRel],
        needsCoverage: false,
        oraclesVerified: ['total-32-39'],
        repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
      };
    };

    const healRunner = async () => {
      fs.writeFileSync(
        specAbs,
        `test('checkout @oracle:total-32-39', async ({ page }) => {\n  await page.getByRole('button', { name: 'Checkout' }).click();\n  await expect(page.getByText('$32.39')).toBeVisible();\n});\n`
      );
      return { healed: true, healedSpecs: [specRel], classification: 'LOCATOR_DRIFT', defectsFiled: [] };
    };

    const res = await executeGoalWorkOrder({
      rootDir: tmpDir,
      workOrder: BASE_WORK_ORDER,
      verifyRunner,
      healRunner,
      agentSeatRunner: async () => {
        agentCalled = true;
        return { ok: true };
      },
      policyOverride: DIM_POLICY,
    });

    assert.equal(res.ok, true);
    assert.equal(agentCalled, false);
    assert.deepEqual(res.verdict.specsHealed, [specRel]);
    assert.equal(res.verdict.status, 'passed');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Closed-loop: APP_BUG skips agent-seat fallback; assertion weakening reverts spec and emits defect_found', async () => {
  const tmpDir = makeTmpDir();
  const specRel = 'tests/checkout.spec.ts';
  const specAbs = path.join(tmpDir, specRel);
  const originalContent = `test('checkout', async ({ page }) => {\n  await expect(page.getByText('$32.39')).toBeVisible();\n});\n`;
  fs.writeFileSync(specAbs, originalContent);

  try {
    const failingVerify = async () => ({
      solidPassed: true,
      typecheckPassed: true,
      matchedSpecs: [specRel],
      needsCoverage: false,
      oraclesVerified: [],
      repeatSummary: { totalRuns: 1, passedRuns: 0, failedRuns: 1, flakyCount: 0 },
      summary: 'Expected $32.39 but got $999.99',
    });

    // A) APP_BUG never invokes agentSeatRunner
    let agentInvoked = false;
    const bugRes = await executeGoalWorkOrder({
      rootDir: tmpDir,
      workOrder: BASE_WORK_ORDER,
      verifyRunner: failingVerify,
      healRunner: async () => ({
        healed: false,
        healedSpecs: [],
        classification: 'APP_BUG',
        defectsFiled: ['defects/DEFECT-price-mismatch.md'],
      }),
      agentSeatRunner: async () => {
        agentInvoked = true;
        return { ok: true };
      },
      policyOverride: DIM_POLICY,
    });
    assert.equal(bugRes.ok, false);
    assert.equal(agentInvoked, false);
    assert.equal(bugRes.verdict.status, 'defect_found');
    assert.ok(bugRes.verdict.defectsFiled.includes('defects/DEFECT-price-mismatch.md'));

    // B) Bounded agent-seat fallback that weakens assertions is REVERTED on disk and emits defect_found
    let agentHealCalls = 0;
    const weakenRes = await executeGoalWorkOrder({
      rootDir: tmpDir,
      workOrder: BASE_WORK_ORDER,
      verifyRunner: failingVerify,
      healRunner: async () => ({ healed: false, healedSpecs: [], classification: 'UNHEALED', defectsFiled: [] }),
      agentSeatRunner: async () => {
        agentHealCalls += 1;
        fs.writeFileSync(specAbs, `test('checkout', async () => {\n  // deleted assertion!\n});\n`);
        return { ok: true, tokenUsed: 500 };
      },
      policyOverride: DIM_POLICY,
    });

    assert.equal(weakenRes.ok, false);
    assert.equal(agentHealCalls, 1);
    assert.equal(weakenRes.decision, 'QUARANTINE_DEFECT');
    assert.equal(weakenRes.verdict.status, 'defect_found');
    assert.equal(fs.readFileSync(specAbs, 'utf8'), originalContent, 'Weakened spec must be reverted on disk');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Closed-loop: auto-promotes ready @shadow spec and invokes opt-in PR publisher only when publishPr=true', async () => {
  const tmpDir = makeTmpDir();
  const specRel = 'tests/checkout.spec.ts';
  const specAbs = path.join(tmpDir, specRel);
  fs.writeFileSync(
    specAbs,
    `test.describe('Checkout [@shadow @oracle:total-32-39]', () => {\n  test('total', async () => { expect(1).toBe(1); });\n});\n`
  );
  // Pre-seed 3 passing runs so status is ready_to_promote
  recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
  recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });
  recordShadowRun(tmpDir, { specPath: specRel, passed: true, requiredPasses: 3, riskTier: 'p0' });

  try {
    let prPublished = false;
    const res = await executeGoalWorkOrder({
      rootDir: tmpDir,
      workOrder: BASE_WORK_ORDER,
      verifyRunner: async () => ({
        solidPassed: true,
        typecheckPassed: true,
        matchedSpecs: [specRel],
        needsCoverage: false,
        oraclesVerified: ['total-32-39'],
        repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
      }),
      publishPr: true,
      prPublisher: async () => {
        prPublished = true;
        return { ok: true, skipped: false, branchName: 'df/goal-checkout-run-1', prUrl: 'https://github.com/acme/app/pull/99', autoMergeEnabled: false };
      },
      policyOverride: DIM_POLICY,
    });

    assert.equal(res.ok, true);
    assert.equal(prPublished, true);
    assert.deepEqual(res.verdict.specsPromoted, [specRel]);
    assert.equal(res.verdict.prUrl, 'https://github.com/acme/app/pull/99');
    const updatedSpec = fs.readFileSync(specAbs, 'utf8');
    assert.ok(!updatedSpec.includes('@shadow'));
    assert.ok(updatedSpec.includes('@smoke'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PR publisher: creates branch/PR and only enables auto-merge when eligible + mergePolicy === auto_merge', async () => {
  const verdict = buildGoalVerdict({
    goalId: 'goal-checkout',
    runId: 'run-42',
    status: 'passed',
    mode: 'dark',
    oraclesVerified: ['total-32-39'],
    autoMergeEligible: true,
  });

  const makeExec = (commands) => (cmd, args) => {
    commands.push([cmd, ...args].join(' '));
    if (cmd === 'git' && args[0] === 'rev-parse') return { status: 0, stdout: 'true\n', stderr: '' };
    if (cmd === 'git' && args[0] === 'status') return { status: 0, stdout: ' M tests/checkout.spec.ts\n', stderr: '' };
    if (cmd === 'git' && args[0] === 'remote') return { status: 0, stdout: 'https://github.com/acme/app.git\n', stderr: '' };
    if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'create') {
      return { status: 0, stdout: 'https://github.com/acme/app/pull/101\n', stderr: '' };
    }
    return { status: 0, stdout: '', stderr: '' };
  };

  // A) shadow_promote does NOT run gh pr merge --auto
  const cmdsShadow = [];
  const resShadow = await publishGoalPr({
    verdict,
    policy: { mergePolicy: 'shadow_promote' },
    autoMergeEligible: true,
    touchedFiles: ['tests/checkout.spec.ts'],
    execImpl: makeExec(cmdsShadow),
  });
  assert.equal(resShadow.ok, true);
  assert.equal(resShadow.prUrl, 'https://github.com/acme/app/pull/101');
  assert.equal(resShadow.autoMergeEnabled, false);
  assert.ok(!cmdsShadow.some((c) => c.startsWith('gh pr merge')));

  // B) auto_merge + autoMergeEligible runs gh pr merge --auto --squash
  const cmdsAuto = [];
  const resAuto = await publishGoalPr({
    verdict,
    policy: { mergePolicy: 'auto_merge' },
    autoMergeEligible: true,
    touchedFiles: ['tests/checkout.spec.ts'],
    execImpl: makeExec(cmdsAuto),
  });
  assert.equal(resAuto.ok, true);
  assert.equal(resAuto.autoMergeEnabled, true);
  assert.ok(cmdsAuto.some((c) => c.includes('gh pr merge --auto --squash https://github.com/acme/app/pull/101')));
  assert.equal(sanitizeBranchName('df/bad..branch name!'), 'df/bad-branch-name');
});

test('Local CLI runLocalGoals & orchestrate-bridge summarizeDarkFactoryStatus work end-to-end', async () => {
  const tmpDir = makeTmpDir();
  fs.writeFileSync(
    path.join(tmpDir, '.agents/domain/goals.json'),
    JSON.stringify({
      schemaVersion: '1.0.0',
      goals: [
        {
          id: 'goal-smoke-home',
          objective: 'Verify home page renders hero banner',
          persona: 'standard',
          routes: ['/'],
          riskTier: 'p0',
          cadence: 'on-deploy',
          safetyMode: 'observe-only',
          oracles: [{ id: 'hero-visible', description: 'Home page displays hero banner', type: 'ui', expected: 'Hero banner visible' }],
        },
      ],
    })
  );
  recordShadowRun(tmpDir, { specPath: 'tests/home.spec.ts', passed: true, requiredPasses: 1, riskTier: 'p0' });

  try {
    const status = summarizeDarkFactoryStatus(tmpDir);
    assert.equal(status.active, true);
    assert.equal(status.goalCount, 1);
    assert.equal(status.readyShadowCount, 1);
    assert.ok(status.hint.includes('npx cortex promote --apply'));

    const runRes = await runLocalGoals(tmpDir, {
      all: true,
      mode: 'dim',
      dryRun: true,
      verifyRunner: async () => ({
        solidPassed: true,
        typecheckPassed: true,
        matchedSpecs: ['tests/home.spec.ts'],
        needsCoverage: false,
        oraclesVerified: ['hero-visible'],
        repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
      }),
    });
    assert.equal(runRes.ok, true);
    assert.equal(runRes.results.length, 1);
    assert.equal(runRes.results[0].verdict.status, 'passed');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PR #136 review fixes: pr-publisher refuses .env/.auth/unrelated files and full guard reverts cross-spec/src tampering + writes defect file', async () => {
  const verdict = buildGoalVerdict({
    goalId: 'goal-checkout',
    runId: 'run-55',
    status: 'passed',
    mode: 'dark',
    oraclesVerified: ['total-32-39'],
    autoMergeEligible: true,
  });

  // A) Only .env / .auth / unrelated files dirty -> skipped safely
  const skippedCmds = [];
  const skippedRes = await publishGoalPr({
    verdict,
    policy: { mergePolicy: 'pr_review' },
    touchedFiles: ['.env', '.auth/admin.json', 'notes.txt'],
    execImpl: (cmd, args) => {
      skippedCmds.push([cmd, ...args].join(' '));
      if (cmd === 'git' && args[0] === 'rev-parse') return { status: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'status') return { status: 0, stdout: '?? .env\n M .auth/admin.json\n M notes.txt\n', stderr: '' };
      return { status: 0, stdout: '', stderr: '' };
    },
  });
  assert.equal(skippedRes.skipped, true);
  assert.ok(!skippedCmds.some((c) => c.startsWith('git add')));

  // B) Mixed dirty tree -> stages ONLY safe Dark Factory paths (never .env)
  const mixedCmds = [];
  const mixedRes = await publishGoalPr({
    verdict,
    policy: { mergePolicy: 'pr_review' },
    touchedFiles: ['.env', 'tests/checkout.spec.ts', '.agents/domain/soak-ledger.json'],
    execImpl: (cmd, args) => {
      mixedCmds.push([cmd, ...args].join(' '));
      if (cmd === 'git' && args[0] === 'rev-parse') return { status: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'status') return { status: 0, stdout: '?? .env\n M tests/checkout.spec.ts\n M .agents/domain/soak-ledger.json\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'remote') return { status: 0, stdout: 'https://github.com/acme/app.git\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'diff') return { status: 0, stdout: 'tests/checkout.spec.ts\n', stderr: '' };
      if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'create') return { status: 0, stdout: 'https://github.com/acme/app/pull/102\n', stderr: '' };
      return { status: 0, stdout: '', stderr: '' };
    },
  });
  assert.equal(mixedRes.ok, true);
  const addCmd = mixedCmds.find((c) => c.startsWith('git add'));
  assert.ok(addCmd && addCmd.includes('tests/checkout.spec.ts') && !addCmd.includes('.env'));

  // C) Agent weakens an UNMATCHED spec AND injects expect() into src/ -> BOTH reverted & defect file written on disk
  const tmpDir = makeTmpDir();
  fs.mkdirSync(path.join(tmpDir, 'src/pages'), { recursive: true });
  const matchedSpec = 'tests/checkout.spec.ts';
  const otherSpec = 'tests/other.spec.ts';
  const pageObj = 'src/pages/checkout.page.ts';
  const origOther = `test('other', async () => { await expect(1).toBe(1); });\n`;
  const origPage = `export class CheckoutPage { async submit() {} }\n`;
  fs.writeFileSync(path.join(tmpDir, matchedSpec), `test('checkout', async () => { await expect(1).toBe(1); });\n`);
  fs.writeFileSync(path.join(tmpDir, otherSpec), origOther);
  fs.writeFileSync(path.join(tmpDir, pageObj), origPage);

  try {
    const res = await executeGoalWorkOrder({
      rootDir: tmpDir,
      workOrder: BASE_WORK_ORDER,
      verifyRunner: async () => ({
        solidPassed: true,
        typecheckPassed: true,
        matchedSpecs: [matchedSpec],
        needsCoverage: false,
        oraclesVerified: [],
        repeatSummary: { totalRuns: 1, passedRuns: 0, failedRuns: 1, flakyCount: 0 },
        summary: 'Locator failed',
      }),
      agentSeatRunner: async () => {
        fs.writeFileSync(path.join(tmpDir, otherSpec), `test('other', async () => {});\n`);
        fs.writeFileSync(path.join(tmpDir, pageObj), `export class CheckoutPage { async submit() { expect(true).toBe(true); } }\n`);
        return { ok: true };
      },
      policyOverride: DIM_POLICY,
    });
    assert.equal(res.ok, false);
    assert.equal(res.verdict.status, 'defect_found');
    assert.equal(fs.readFileSync(path.join(tmpDir, otherSpec), 'utf8'), origOther);
    assert.equal(fs.readFileSync(path.join(tmpDir, pageObj), 'utf8'), origPage);
    assert.equal(fs.existsSync(path.join(tmpDir, 'defects/DEFECT-goal-checkout-assertion-guard.md')), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
