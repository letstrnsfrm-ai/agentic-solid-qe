/**
 * Unit tests for v1.0.0-rc.1 root-cause fixes in heal-drift, closed-loop, and evolve.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeAndHealDrift,
  healDriftWithGuardrail,
  parseErrorContextArtifacts,
  scoreSnapshotCandidates,
} from '../heal-drift.mjs';
import { createDefaultGoalHealRunner } from '../lib/dark-factory/closed-loop.mjs';
import { extractErrorContextSpecPath, selectBestSnapshotText } from '../lib/heal-locator-match.mjs';
import { runEvolveCli } from '../lib/evolve-cli.mjs';
import { loadEvolveLedger, rollbackRuleById, saveEvolveLedger } from '../lib/evolve/evolve-store.mjs';
import { captureHealEvolveHook } from '../lib/evolve/hooks.mjs';
import { readFrictionSignals } from '../lib/evolve/friction-ledger.mjs';

function makeTmpDir(prefix = 'asqe-rc1-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(path.join(dir, '.agents', 'domain'), { recursive: true });
  return dir;
}

test('extractErrorContextSpecPath supports Playwright 1.64 Location headers', () => {
  const content = [
    '# Test info',
    '- Name: creates a recipe',
    '- Location: tests/recipes/create.spec.ts:42:7',
    '',
    '# Page snapshot',
    '```yaml',
    '- button "Store Changes" [ref=e4]',
    '```',
  ].join('\n');
  assert.equal(extractErrorContextSpecPath(content), 'tests/recipes/create.spec.ts');
});

test('selectBestSnapshotText prefers error-context.md YAML over stale snapshot dir files', () => {
  const picked = selectBestSnapshotText({
    artifactErrorText: '# Page snapshot\n```yaml\n- button "Store Changes" [ref=e1]\n```',
    latestDirSnapshotText: '- button "Completely Stale Nav" [ref=e99]\n',
  });
  assert.equal(picked.source, 'error-context');
  assert.match(picked.snapshotText, /Store Changes/);
});

test('scoreSnapshotCandidates repairs unambiguous action synonyms but stays fail-closed when ambiguous', () => {
  const clearNodes = [
    { role: 'button', name: 'Store Changes', ref: 'e1', testId: null },
    { role: 'link', name: 'Dashboard', ref: 'e2', testId: null },
  ];
  const clear = scoreSnapshotCandidates("getByRole('button', { name: 'Save' })", 'saveButton', clearNodes);
  assert.equal(clear[0].node.name, 'Store Changes');
  assert.ok(clear[0].confidence >= 0.65, `expected >= 0.65, got ${clear[0].confidence}`);
  assert.equal(clear[0].synonymMatched, true);

  const ambiguousNodes = [
    { role: 'button', name: 'Store Changes', ref: 'e1', testId: null },
    { role: 'button', name: 'Apply Changes', ref: 'e2', testId: null },
  ];
  const ambig = scoreSnapshotCandidates("getByRole('button', { name: 'Save' })", 'saveButton', ambiguousNodes);
  const gap = ambig[0].confidence - ambig[1].confidence;
  assert.ok(gap < 0.1, `expected ambiguous gap < 0.1, got ${gap}`);
});

test('analyzeAndHealDrift matches getter/method returns, preserves .first(), and uses fresh error-context snapshot', () => {
  const root = makeTmpDir('asqe-rc1-heal-');
  try {
    fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(root, '.agent-browser'), { recursive: true });
    fs.mkdirSync(path.join(root, 'test-results', 'settings-save'), { recursive: true });

    fs.writeFileSync(
      path.join(root, 'src', 'components', 'settings.component.ts'),
      `import type { Locator, Page } from '@playwright/test';
export class SettingsComponent {
  constructor(private readonly page: Page) {}
  get saveButton(): Locator {
    return this.page.getByRole('button', { name: /^save$/i }).first();
  }
}
`,
      'utf8'
    );
    // Stale unrelated snapshot in .agent-browser/ must NOT override error-context.md
    fs.writeFileSync(
      path.join(root, '.agent-browser', 'stale.yml'),
      '- button "Log Out" [ref=e9]\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(root, 'test-results', 'settings-save', 'error-context.md'),
      `# Test info
- Location: tests/settings/save.spec.ts:14:5

# Error details
TimeoutError: locator.click: Timeout 10000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: /^save$/i }).first()

# Page snapshot
\`\`\`yaml
- button "Store Changes" [ref=e3]
\`\`\`
`,
      'utf8'
    );

    const artifacts = parseErrorContextArtifacts(root);
    assert.equal(artifacts[0].specPath, 'tests/settings/save.spec.ts');

    const res = analyzeAndHealDrift(root, { apply: true });
    assert.equal(res.status, 'healed');
    assert.equal(res.snapshotUsed, 'test-results/settings-save/error-context.md');
    const updated = fs.readFileSync(path.join(root, 'src', 'components', 'settings.component.ts'), 'utf8');
    assert.match(updated, /return this\.page\.getByRole\('button', \{ name: 'Store Changes', exact: true \}\)\.first\(\);/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('createDefaultGoalHealRunner forwards deployedUrl as BASE_URL extraEnv and records unresolved heal friction', async () => {
  const root = makeTmpDir('asqe-rc1-runner-');
  try {
    let seenOpts = null;
    const runner = createDefaultGoalHealRunner({
      healImpl: async (_dir, opts) => {
        seenOpts = opts;
        return {
          status: 'needs-human-review',
          rootCause: { category: 'locator-drift', summary: 'No clear rename candidate found' },
          appliedChanges: [],
        };
      },
    });
    const out = await runner({
      rootDir: root,
      workOrder: { payload: { deployedUrl: 'http://127.0.0.1:4456' } },
      matchedSpecs: ['tests/projects/p1.spec.ts'],
      verifyResult: { summary: 'Timeout waiting for button' },
    });
    assert.equal(out.healed, false);
    assert.deepEqual(seenOpts.extraEnv, { BASE_URL: 'http://127.0.0.1:4456' });
    const signals = readFrictionSignals(root);
    assert.equal(signals.length, 1);
    assert.equal(signals[0].kind, 'locator-drift');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('healDriftWithGuardrail passes extraEnv into verifyFn-less path without crashing when dry-run is non-healable', async () => {
  const root = makeTmpDir('asqe-rc1-guard-');
  try {
    const res = await healDriftWithGuardrail(root, {
      error: 'Error: HTTP 500 Internal Server Error on GET /api/tasks',
      httpStatuses: [500],
      apply: true,
      verifyAffected: true,
      extraEnv: { BASE_URL: 'http://127.0.0.1:4456' },
    });
    assert.equal(res.status, 'defect-logged');
    assert.ok(res.defectFile && fs.existsSync(path.join(root, res.defectFile)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('evolve apply (--no-auto -> apply -> rollback) captures rollbackSnapshot and leaves zero orphan override file', async () => {
  const root = makeTmpDir('asqe-rc1-evolve-');
  try {
    await runEvolveCli([
      'record', '--source', 'heal', '--kind', 'locator-drift', '--route', '/recipes',
      '--summary', 'Mealie modal overlaps Create button',
      '--rule', 'Wait for modal backdrop to detach before clicking Add Dish.',
    ], root);
    await runEvolveCli([
      'record', '--source', 'verify', '--kind', 'locator-drift', '--route', '/recipes',
      '--summary', 'Mealie modal overlaps Create button',
      '--rule', 'Wait for modal backdrop to detach before clicking Add Dish.',
    ], root);
    await runEvolveCli(['reflect', '--no-auto'], root);
    const pendingRule = loadEvolveLedger(root).ledger.rules[0];
    assert.equal(pendingRule.status, 'pending');

    const applyCode = await runEvolveCli(['apply', pendingRule.id], root);
    assert.equal(applyCode, 0);
    const appliedLedger = loadEvolveLedger(root).ledger;
    assert.equal(appliedLedger.rules[0].status, 'applied');
    assert.deepEqual(appliedLedger.rules[0].rollbackSnapshot, { existed: false, previousContent: null });
    assert.ok(fs.existsSync(path.join(root, pendingRule.targetPath)));

    const rbCode = await runEvolveCli(['rollback', pendingRule.id, '--reason', 'rc1-proof'], root);
    assert.equal(rbCode, 0);
    assert.equal(fs.existsSync(path.join(root, pendingRule.targetPath)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rollbackRuleById deletes empty orphan override file when rollbackSnapshot is absent', () => {
  const root = makeTmpDir('asqe-rc1-orphan-');
  try {
    const ovrRel = '.agents/overrides/evolved-test.md';
    fs.mkdirSync(path.join(root, '.agents', 'overrides'), { recursive: true });
    fs.writeFileSync(
      path.join(root, ovrRel),
      '# Evolved Test\n\n**Scope:** global\n\n- Single temporary rule.\n',
      'utf8'
    );
    saveEvolveLedger(root, {
      schemaVersion: '1.0.0',
      updatedAt: new Date().toISOString(),
      lastHealth: null,
      rules: [{
        id: 'rule-orphan',
        tier: 1,
        status: 'applied',
        signature: 'locator-drift-orphan',
        targetPath: ovrRel,
        ruleText: 'Single temporary rule.',
      }],
      proposals: [],
    });
    const rb = rollbackRuleById(root, 'rule-orphan', { reason: 'cleanup' });
    assert.equal(rb.ok, true);
    assert.equal(rb.fileAction, 'delete-file');
    assert.equal(fs.existsSync(path.join(root, ovrRel)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('captureHealEvolveHook records needs-human-review outcomes', () => {
  const root = makeTmpDir('asqe-rc1-hook-');
  try {
    captureHealEvolveHook(root, {
      status: 'needs-human-review',
      rootCause: { category: 'locator-drift', summary: 'Ambiguous rename candidates' },
    });
    const signals = readFrictionSignals(root);
    assert.equal(signals.length, 1);
    assert.match(signals[0].summary, /Ambiguous rename candidates/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rollbackRuleById preserves hand-authored Owner override files when stripping the last bullet', () => {
  const root = makeTmpDir('asqe-rc1-owner-');
  try {
    const ovrRel = '.agents/overrides/team-rules.md';
    fs.mkdirSync(path.join(root, '.agents', 'overrides'), { recursive: true });
    fs.writeFileSync(
      path.join(root, ovrRel),
      '# Team Rules\n\n**Scope:** global\n**Owner:** platform-team\n\n- Temporary rule.\n',
      'utf8'
    );
    saveEvolveLedger(root, {
      schemaVersion: '1.0.0',
      updatedAt: new Date().toISOString(),
      lastHealth: null,
      rules: [{
        id: 'rule-owned',
        tier: 1,
        status: 'applied',
        signature: 'locator-drift-owned',
        targetPath: ovrRel,
        ruleText: 'Temporary rule.',
      }],
      proposals: [],
    });
    const rb = rollbackRuleById(root, 'rule-owned', { reason: 'cleanup' });
    assert.equal(rb.ok, true);
    assert.equal(rb.fileAction, 'strip-bullet');
    assert.equal(fs.existsSync(path.join(root, ovrRel)), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('generate-release-notes skips pre-release package.json cleanly with --require-manifest-sync', async () => {
  const { spawnSync } = await import('node:child_process');
  const srcScriptPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'generate-release-notes.mjs');
  const tmpRepo = makeTmpDir('asqe-rc1-rel-');
  const scriptPath = path.join(tmpRepo, 'scripts', 'generate-release-notes.mjs');
  const metaPath = 'release-meta.json';
  try {
    fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
    fs.copyFileSync(srcScriptPath, scriptPath);
    fs.writeFileSync(path.join(tmpRepo, 'package.json'), JSON.stringify({ name: 'tmp', version: '1.0.0-rc.1' }), 'utf8');
    spawnSync('git', ['init', '-b', 'main'], { cwd: tmpRepo, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo, encoding: 'utf8' });
    spawnSync('git', ['config', 'user.name', 'Test'], { cwd: tmpRepo, encoding: 'utf8' });
    spawnSync('git', ['add', '.'], { cwd: tmpRepo, encoding: 'utf8' });
    spawnSync('git', ['commit', '-m', 'chore: init rc'], { cwd: tmpRepo, encoding: 'utf8' });
    const res = spawnSync(
      process.execPath,
      [scriptPath, '--require-manifest-sync', '--json-meta', metaPath],
      { cwd: tmpRepo, encoding: 'utf8', timeout: 15000 }
    );
    assert.equal(res.status, 0, `Expected exit 0 for prerelease skip, got ${res.status}:\n${res.stderr}\n${res.stdout}`);
    const meta = JSON.parse(fs.readFileSync(path.join(tmpRepo, metaPath), 'utf8'));
    assert.equal(meta.shouldRelease, false);
    assert.match(meta.reason, /pre-release/i);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('scoreSnapshotCandidates does not inflate unrelated same-role nodes via property nouns or single-word overlap', () => {
  // Vikunja 2.9.1 organic break #1: deleteTaskButton (/^delete$/i) must NOT score >= 0.65 against "Task list"
  const deleteNodes = [
    { role: 'button', name: 'Task list', ref: 'e269', testId: null },
    { role: 'button', name: 'More actions', ref: 'e394', testId: null },
  ];
  const delScored = scoreSnapshotCandidates("getByRole('button', { name: /^delete$/i })", 'deleteTaskButton', deleteNodes);
  assert.ok(delScored[0].confidence < 0.65, `expected < 0.65 for unrelated Task list, got ${delScored[0].confidence}`);

  // Vikunja 2.9.1 organic break #2: queryInput (/filter query/i) must NOT score >= 0.65 against description textbox
  const filterNodes = [
    { role: 'textbox', name: "Add a description for this filter here, hit '/' for more options…", ref: 'e266', testId: null },
  ];
  const fltScored = scoreSnapshotCandidates("getByRole('textbox', { name: /filter query/i })", 'queryInput', filterNodes);
  assert.ok(fltScored[0].confidence < 0.65, `expected < 0.65 for single-word filter overlap, got ${fltScored[0].confidence}`);
});

test('applySemanticInvariantClone avoids leading space when source title is empty', async () => {
  const { applySemanticInvariantClone } = await import('../lib/tape-semantic-clone.mjs');
  const root = makeTmpDir('asqe-rc1-clone-');
  try {
    const cloned = { title: '', scenarioId: 'checkout-neg', semanticSteps: [{ stepIndex: 1, action: 'click', pageRoute: '/checkout' }], expectedStates: [] };
    applySemanticInvariantClone(root, cloned, { forInvariant: 'inv-requires-email', charter: 'boundary-analysis' });
    assert.equal(cloned.title, 'requires email');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

