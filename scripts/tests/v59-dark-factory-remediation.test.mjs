import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { healDriftWithGuardrail } from '../heal-drift.mjs';
import {
  createDefaultGoalHealRunner,
  guardTreeChanges,
  restoreTree,
  runClosedLoopRecovery,
  snapshotTree,
} from '../lib/dark-factory/closed-loop.mjs';
import { evaluateSoakResult, defaultPolicyForMode } from '../lib/dark-factory/autonomy-governor.mjs';
import { executeGoalWorkOrder } from '../lib/dark-factory/goal-executor.mjs';
import { publishGoalPr, isSafeDarkFactoryPath } from '../lib/dark-factory/pr-publisher.mjs';
import { buildGoalVerdict, formatVerdictMarkdown } from '../lib/dark-factory/verdict.mjs';
import { recordShadowRun, loadSoakLedger } from '../lib/dark-factory/shadow-promote.mjs';
import { runLocalGoals, resolveEffectivePolicy, readDotEnvValue } from '../lib/dark-factory/goal-cli.mjs';
import { auditSpecDeterminism } from '../lib/audit-solid-rules.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `asqe-v59-${p}-`));
const write = (root, rel, body) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};

test('v59 real heal: drifted locator + error-context heals through unstubbed healDriftWithGuardrail (no [object Object])', async () => {
  const root = tmp('heal');
  try {
    write(
      root,
      'src/pages/crm.page.ts',
      [
        "import { Locator, Page } from '@playwright/test';",
        'export class CrmPage {',
        '  readonly wonButton: Locator;',
        '  constructor(private readonly page: Page) {',
        "    this.wonButton = page.getByRole('button', { name: 'Postt', exact: true });",
        '  }',
        '}',
        '',
      ].join('\n')
    );
    write(root, 'tests/crm.spec.ts', "import { CrmPage } from '../src/pages/crm.page';\nvoid CrmPage;\n");
    write(
      root,
      'test-results/crm-fail/error-context.md',
      [
        '# Test info',
        '- Name: crm.spec.ts >> Post',
        '# Error details',
        'TimeoutError: locator.waitFor: Timeout 10000ms exceeded.',
        "  - waiting for getByRole('button', { name: 'Postt', exact: true }) to be visible",
        '# Page snapshot',
        '```yaml',
        '- main:',
        '  - button "Post"',
        '  - button "Cancel"',
        '```',
      ].join('\n')
    );
    const runner = createDefaultGoalHealRunner({
      healImpl: (r, o) => healDriftWithGuardrail(r, { ...o, verifyFn: async () => ({ ok: true }) }),
    });
    const res = await runner({ rootDir: root, matchedSpecs: ['tests/crm.spec.ts'], verifyResult: { summary: 'generic failure' } });
    assert.equal(res.healed, true, JSON.stringify(res));
    assert.deepEqual(res.healedSpecs, ['tests/crm.spec.ts']);
    assert.doesNotMatch(JSON.stringify(res), /\[object Object\]/);
    assert.match(fs.readFileSync(path.join(root, 'src/pages/crm.page.ts'), 'utf8'), /name: 'Post'/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v59 heal runner: app-regression files a defect that reaches the verdict (defect_found); locator drift never files one', async () => {
  const root = tmp('defect');
  try {
    write(root, 'tests/a.spec.ts', "test('a', async () => { await expect(1).toBe(1); });\n");
    const seen = [];
    const healImpl = async (_r, opts) => {
      seen.push(opts);
      return {
        status: 'defect-logged',
        rootCause: { category: 'app-regression', summary: 'API returned 500' },
        defectFile: 'defects/DEFECT-a.md',
        appliedChanges: [],
      };
    };
    const runner = createDefaultGoalHealRunner({ healImpl });
    const res = await runner({ rootDir: root, matchedSpecs: ['tests/a.spec.ts'], verifyResult: { summary: 's' } });
    assert.equal(res.classification, 'APP_BUG');
    assert.deepEqual(res.defectsFiled, ['defects/DEFECT-a.md']);
    assert.equal(seen[0].logDefect, false);
    assert.equal(seen[0].verifyAffected, true);
    assert.equal(seen[0].fallbackError, 's');

    const unhealed = await createDefaultGoalHealRunner({
      healImpl: async () => ({ status: 'needs-human-review', rootCause: { category: 'locator-drift', summary: 'no clear winner' }, appliedChanges: [] }),
    })({ rootDir: root, matchedSpecs: ['tests/a.spec.ts'], verifyResult: {} });
    assert.equal(unhealed.defectsFiled.length, 0);
    assert.equal(unhealed.healed, false);
    assert.equal(unhealed.summary, 'no clear winner');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v59 tree guard drills: hollowed page object, frozen data edit, rogue spec => violation, byte-identical revert, unlink', async () => {
  const root = tmp('guard');
  try {
    const page = "export class P { async total() { return await this.page.locator('#t').textContent(); } }\n";
    const builder = 'export const user = { name: "a" };\n';
    write(root, 'src/pages/p.page.ts', page);
    write(root, 'src/data/user.builder.ts', builder);
    write(root, 'tests/p.spec.ts', "test('p', async () => { await expect(1).toBe(1); });\n");
    const verifyResult = { needsCoverage: false, typecheckPassed: true, solidPassed: true, matchedSpecs: ['tests/p.spec.ts'], repeatSummary: { totalRuns: 3, passedRuns: 1, failedRuns: 2, flakyCount: 0 }, summary: 'x' };
    const rec = await runClosedLoopRecovery({
      rootDir: root,
      workOrder: { payload: { goalId: 'g' } },
      reuse: {},
      primaryRoute: '/',
      policy: defaultPolicyForMode('dim'),
      verifyRunner: async () => verifyResult,
      verifyResult,
      healRunner: null,
      agentSeatRunner: async () => {
        write(root, 'src/pages/p.page.ts', 'export class P { async total() { return "32.39"; } }\n');
        write(root, 'src/data/user.builder.ts', 'export const user = { name: "b" };\n');
        write(root, 'tests/rogue.spec.ts', "test('r', async () => {});\n");
        return { ok: true };
      },
      runReuseAdvisorImpl: () => ({}),
      evaluateSoakImpl: evaluateSoakResult,
    });
    assert.ok(rec.guardViolations.length >= 3, rec.guardViolations.join('|'));
    assert.equal(fs.readFileSync(path.join(root, 'src/pages/p.page.ts'), 'utf8'), page);
    assert.equal(fs.readFileSync(path.join(root, 'src/data/user.builder.ts'), 'utf8'), builder);
    assert.equal(fs.existsSync(path.join(root, 'tests/rogue.spec.ts')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v59 tree guard: snapshot/restore is byte-exact, catch-fallback and audit-solid-ignore are blocked, legit locator fix passes', () => {
  const root = tmp('guard2');
  try {
    write(root, 'src/pages/p.page.ts', "export class P { async v() { return await this.l.inputValue(); } }\n");
    write(root, 'tests/p.spec.ts', "test('p', async () => { await expect(page).toHaveURL('/a'); });\n");
    const snap = snapshotTree(root);
    write(root, 'src/pages/p.page.ts', "export class P { async v() { try { return await this.l.inputValue(); } catch { return ''; } } }\n");
    write(root, 'tests/p.spec.ts', "// audit-solid-ignore [Assertion Weakening Guard]: x\ntest('p', async () => { await expect(page).toHaveURL('/a'); });\n");
    const bad = guardTreeChanges(root, snap, { phase: 'heal' });
    assert.equal(bad.ok, false);
    assert.ok(bad.violations.some((v) => /catch-fallback/.test(v)));
    assert.ok(bad.violations.some((v) => /audit-solid-ignore/.test(v)));
    restoreTree(root, snap);
    assert.equal(guardTreeChanges(root, snap).changedFiles.length, 0);

    write(root, 'src/pages/p.page.ts', "export class P { async v() { return await this.l2.inputValue(); } }\n");
    assert.equal(guardTreeChanges(root, snap, { phase: 'heal' }).ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v59 soak: per-repeat ticks satisfy soakRuns in one run; a flake resets only that spec; minDistinctRuns gates readiness', () => {
  const root = tmp('soak');
  try {
    const a = recordShadowRun(root, { specPath: 'tests/a.spec.ts', ticks: [true, true, true], requiredPasses: 3 });
    const b = recordShadowRun(root, { specPath: 'tests/b.spec.ts', ticks: [true, false, true], requiredPasses: 3 });
    assert.equal(a.status, 'ready_to_promote');
    assert.equal(b.status, 'quarantined');
    assert.equal(loadSoakLedger(root).specs['tests/a.spec.ts'].consecutivePasses, 3);
    const c = recordShadowRun(root, { specPath: 'tests/c.spec.ts', ticks: [true, true, true], requiredPasses: 3, minDistinctRuns: 2 });
    assert.equal(c.status, 'shadow');
    const c2 = recordShadowRun(root, { specPath: 'tests/c.spec.ts', ticks: [true, true, true], requiredPasses: 3, minDistinctRuns: 2 });
    assert.equal(c2.status, 'ready_to_promote');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v59 executor: declared oracle not verified => not passed; verdict JSON is written before publish and re-written with prUrl; only touched files published', async () => {
  const root = tmp('exec');
  try {
    write(root, 'tests/x.spec.ts', "test('x @oracle:o1', async () => {});\n");
    const wo = { id: 'wo', payload: { goalId: 'g1', goalRunId: 'r1', routes: ['/'], oracles: [{ id: 'o1' }, { id: 'o2' }] } };
    const good = {
      solidPassed: true,
      typecheckPassed: true,
      matchedSpecs: ['tests/x.spec.ts'],
      needsCoverage: false,
      repeatSummary: { totalRuns: 3, passedRuns: 3, failedRuns: 0, flakyCount: 0 },
    };
    const policy = { ...defaultPolicyForMode('dim'), mergePolicy: 'pr_review' };
    const partial = await executeGoalWorkOrder({ rootDir: root, workOrder: wo, policyOverride: policy, verifyRunner: async () => ({ ...good, oraclesVerified: ['o1'] }) });
    assert.notEqual(partial.verdict.status, 'passed');
    assert.match(partial.verdict.summary, /o2/);

    let verdictOnDiskAtPublish = false;
    let seenTouched = [];
    const full = await executeGoalWorkOrder({
      rootDir: root,
      workOrder: wo,
      policyOverride: policy,
      publishPr: true,
      verifyRunner: async () => ({ ...good, oraclesVerified: ['o1', 'o2'] }),
      prPublisher: async ({ verdict, touchedFiles }) => {
        seenTouched = touchedFiles;
        verdictOnDiskAtPublish = touchedFiles.some((f) => /^\.agents\/domain\/verdicts\/g1-r1\.json$/.test(f) && fs.existsSync(path.join(root, f)));
        return { ok: true, branchName: 'df/g1-r1', prUrl: 'https://github.com/a/b/pull/1' };
      },
    });
    assert.equal(full.verdict.status, 'passed');
    assert.equal(verdictOnDiskAtPublish, true);
    assert.ok(seenTouched.includes('.agents/domain/soak-ledger.json'));
    const onDisk = JSON.parse(fs.readFileSync(path.join(root, '.agents/domain/verdicts/g1-r1.json'), 'utf8'));
    assert.equal(onDisk.prUrl, 'https://github.com/a/b/pull/1');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v59 publisher against a real git repo + bare origin commits only run-touched files and the verdict JSON', async () => {
  const root = tmp('git');
  const origin = tmp('origin');
  const git = (args, cwd = root) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  try {
    git(['init', '--bare', '-b', 'main'], origin);
    git(['init', '-b', 'main']);
    git(['config', 'user.email', 't@t.t']);
    git(['config', 'user.name', 't']);
    git(['remote', 'add', 'origin', origin]);
    write(root, 'README.md', 'x\n');
    git(['add', '.']);
    git(['commit', '-m', 'init']);
    write(root, 'tests/new.spec.ts', "test('n', async () => {});\n");
    write(root, 'tests/unrelated-notes.md', 'notes\n');
    write(root, '.agents/domain/verdicts/g-r.json', '{}\n');
    const verdict = buildGoalVerdict({ goalId: 'g', runId: 'r', status: 'passed' });
    const calls = [];
    const res = await publishGoalPr({
      rootDir: root,
      verdict,
      policy: {},
      touchedFiles: ['tests/new.spec.ts', '.agents/domain/verdicts/g-r.json'],
      execImpl: (cmd, args, o) => {
        if (cmd === 'gh') {
          calls.push(args.join(' '));
          return { status: 0, stdout: 'https://github.com/a/b/pull/9\n', stderr: '' };
        }
        const r = spawnSync(cmd, args, { cwd: o.cwd, encoding: 'utf8' });
        return { status: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
      },
    });
    assert.equal(res.ok, true, JSON.stringify(res));
    const files = git(['show', '--name-only', '--format=', 'HEAD']).stdout.trim().split('\n').sort();
    assert.deepEqual(files, ['.agents/domain/verdicts/g-r.json', 'tests/new.spec.ts']);
    assert.equal(isSafeDarkFactoryPath('.agents/domain/verdicts/g-r.json'), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(origin, { recursive: true, force: true });
  }
});

function goalsFile(root, ids) {
  write(
    root,
    '.agents/domain/goals.json',
    JSON.stringify({
      schemaVersion: '1.0.0',
      goals: ids.map((id) => ({
        id,
        objective: `Objective ${id}`,
        persona: 'standard',
        routes: ['/'],
        riskTier: 'p2',
        cadence: 'on-demand',
        safetyMode: 'observe-only',
        oracles: [],
      })),
    })
  );
}

test('v59 CLI: --id/--all required for >1 goals, guided default, --mode beats stale policy, .env BASE_URL, Markdown gate options', async () => {
  const root = tmp('cli');
  const prev = process.env.BASE_URL;
  delete process.env.BASE_URL;
  try {
    goalsFile(root, ['goal-a', 'goal-b']);
    const multi = await runLocalGoals(root, {});
    assert.equal(multi.ok, false);
    assert.match(multi.errors[0], /--id <goalId> or --all.*goal-a, goal-b/);

    assert.equal(resolveEffectivePolicy(root, '').mode, 'guided');
    write(root, '.agents/domain/autonomy-policy.json', JSON.stringify({ schemaVersion: '1.0.0', mode: 'guided', soakRuns: 1, budgetCaps: { maxTokensPerGoal: 9000 } }));
    const dim = resolveEffectivePolicy(root, 'dim');
    assert.equal(dim.mode, 'dim');
    assert.equal(dim.soakRuns, 3);
    assert.equal(dim.budgetCaps.maxTokensPerGoal, 9000);

    write(root, '.env', 'BASE_URL=http://127.0.0.1:4000\n');
    assert.equal(readDotEnvValue(root, 'BASE_URL'), 'http://127.0.0.1:4000');
    const run = await runLocalGoals(root, { goalId: 'goal-a', dryRun: true, verifyRunner: async () => ({}) });
    assert.equal(run.effective.targetUrl, 'http://127.0.0.1:4000');
    assert.equal(run.effective.mode, 'guided');
    const verdict = run.results[0].verdict;
    assert.equal(verdict.soakResult.requiredRuns, run.effective.soakRuns);
    const md = formatVerdictMarkdown(verdict);
    assert.match(md, /Summary:/);
    assert.match(md, /GATE_OPTIONS:/);
  } finally {
    if (prev !== undefined) process.env.BASE_URL = prev;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('v59 advisories: reasoned test.skip guards are exempt from the determinism advisory', () => {
  const reasoned = [1, 2, 3].map((i) => `test.skip(!seed${i}, 'seed ${i} missing in shared env');`).join('\n');
  assert.equal(auditSpecDeterminism('tests/a.spec.ts', reasoned).length, 0);
  const bare = [1, 2, 3].map((i) => `test.skip(!seed${i});`).join('\n');
  assert.equal(auditSpecDeterminism('tests/a.spec.ts', bare).length, 1);
});

test('v59 audit-solid accepts a spec tagged only @shadow @oracle:x (CI Tagging Rule)', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'scripts', 'audit-solid.mjs'), 'utf8');
  const m = src.match(/\/@\(\?:p0\|[^/]+\)\\b\/i/);
  assert.ok(m, 'CI tagging regex present');
  const re = new RegExp(m[0].slice(1, m[0].lastIndexOf('/')), 'i');
  assert.ok(re.test("test.describe('x [@shadow @oracle:x]', () => {})"));
});
