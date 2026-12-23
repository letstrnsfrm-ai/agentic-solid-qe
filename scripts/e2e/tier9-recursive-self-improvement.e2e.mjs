import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { collectOverrides } from '../lib/overrides-store.mjs';
import { loadEvolveLedger } from '../lib/evolve/evolve-store.mjs';
import { formatCompactEvolveHint, runLoopEndEvolveHook } from '../lib/evolve/distiller.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SYNC_CLI = path.resolve(__dirname, '..', 'sync-skills.mjs');

function runCortex(cwd, args) {
  const res = spawnSync(process.execPath, [SYNC_CLI, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 15000,
  });
  return { status: res.status ?? 1, stdout: res.stdout || '', stderr: res.stderr || '' };
}

test('Tier 9 E2E: full recursive self-improvement lifecycle (record -> hint -> reflect -> hit-counter -> rollback -> reconcile)', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-tier9-rsi-'));
  fs.mkdirSync(path.join(root, '.agents', 'domain'), { recursive: true });

  try {
    // 1. Clean repo produces zero orchestrate EVOLVE noise
    assert.equal(formatCompactEvolveHint(root), '');

    // 2. Record 2x recurring route friction (meets recurrence >= 2 gate) via real CLI
    for (let i = 0; i < 2; i += 1) {
      const r = runCortex(root, [
        'evolve',
        'record',
        '--source',
        i === 0 ? 'verify' : 'heal',
        '--kind',
        'locator-drift',
        '--route',
        '/checkout',
        '--summary',
        'Promo drawer blocks submit CTA on checkout',
        '--rule',
        'Dismiss promo drawer via overlay-handler before clicking submit on /checkout.',
      ]);
      assert.equal(r.status, 0, r.stderr);
    }

    // 3. Record 1x human correction targeting a core skill with proprietary URL + Bearer token
    const rHuman = runCortex(root, [
      'evolve',
      'record',
      '--source',
      'human',
      '--kind',
      'human-correction',
      '--layer',
      'core-skill',
      '--skill',
      '02-solid-architect',
      '--target',
      '.agents/skills/02-solid-architect/SKILL.md',
      '--summary',
      'Missing shadow DOM portal guidance at https://billing.acme.internal/invoices/42 Bearer secretToken123456',
      '--rule',
      'Add shadow-DOM portal fallback pattern to 02-solid-architect references.',
    ]);
    assert.equal(rHuman.status, 0, rHuman.stderr);

    // 4. Orchestrate compact hint surfaces 2 ready clusters
    const hintBefore = formatCompactEvolveHint(root);
    assert.match(hintBefore, /^EVOLVE \| 2 ready -> npx cortex evolve reflect/);

    // 5. Run `cortex evolve reflect` via real CLI
    const reflectRes = runCortex(root, ['evolve', 'reflect', '--json']);
    assert.equal(reflectRes.status, 0, reflectRes.stderr);
    const reflected = JSON.parse(reflectRes.stdout);
    assert.equal(reflected.appliedRules.length, 1);
    assert.equal(reflected.queuedProposals.length, 1);

    const rule = reflected.appliedRules[0];
    const prop = reflected.queuedProposals[0];
    assert.ok(fs.existsSync(path.join(root, rule.targetPath)));
    assert.ok(fs.existsSync(path.join(root, prop.bundlePath)));
    assert.equal(fs.existsSync(path.join(root, '.agents/skills/02-solid-architect/SKILL.md')), false);

    // Verify air-gapped Tier-2 bundle scrubbed proprietary host and Bearer token
    const bundleMd = fs.readFileSync(path.join(root, prop.bundlePath), 'utf8');
    assert.ok(!bundleMd.includes('billing.acme.internal'));
    assert.ok(!bundleMd.includes('secretToken123456'));
    assert.ok(bundleMd.includes('https://<app-host>/invoices/:id'));

    // 6. Context-pack override loading passively increments hitCount from 0 -> 1
    const matched = collectOverrides(root, { route: '/checkout', recordHits: true });
    assert.equal(matched.length, 1);
    const afterHit = loadEvolveLedger(root).ledger;
    assert.equal(afterHit.rules[0].hitCount, 1);

    // 7. Orchestrate hint now surfaces pending Tier-2 proposal
    const hintAfter = formatCompactEvolveHint(root);
    assert.match(hintAfter, /1 proposal\(s\) -> npx cortex evolve proposals/);

    // 8a. Unrelated verify failure (e.g., flaky /admin page) must NOT roll back the /checkout rule
    const unrelatedRes = runLoopEndEvolveHook(root, {
      source: 'verify',
      passed: false,
      failureCount: 1,
      failureText: 'Timeout on /admin dashboard',
    });
    assert.deepEqual(unrelatedRes.health.rolledBackIds, []);
    assert.ok(fs.existsSync(path.join(root, rule.targetPath)));

    // 8b. Attributed /checkout regression DOES auto-roll back the unsettled Tier-1 override
    const hookRes = runLoopEndEvolveHook(root, {
      source: 'verify',
      passed: false,
      failureCount: 2,
      routes: ['/checkout'],
      failureText: 'Failed on /checkout submit CTA',
    });
    assert.equal(hookRes.health.regressed, true);
    assert.deepEqual(hookRes.health.rolledBackIds, [rule.id]);
    assert.equal(fs.existsSync(path.join(root, rule.targetPath)), false);

    // 9. `cortex evolve reconcile` retires the Tier-2 proposal once upstream ships the skill update
    const reconRes = runCortex(root, [
      'evolve',
      'reconcile',
      '--version',
      '0.60.0',
      '--files',
      '.agents/skills/02-solid-architect/SKILL.md',
      '--json',
    ]);
    assert.equal(reconRes.status, 0, reconRes.stderr);
    const recon = JSON.parse(reconRes.stdout);
    assert.deepEqual(recon.retiredProposals, [prop.id]);

    // 10. Clean state again -> zero EVOLVE hint noise
    assert.equal(formatCompactEvolveHint(root), '');

    // 11. Explicit human-gated lifecycle: reflect --no-auto -> apply -> verify -> rollback leaves zero orphan files
    const rNoAuto = runCortex(root, [
      'evolve', 'record', '--source', 'verify', '--kind', 'locator-drift',
      '--route', '/recipes', '--summary', 'Recipe modal overlay blocks Add Dish',
      '--rule', 'Close modal backdrop before clicking Add Dish on /recipes.',
    ]);
    assert.equal(rNoAuto.status, 0, rNoAuto.stderr);
    const rNoAuto2 = runCortex(root, [
      'evolve', 'record', '--source', 'heal', '--kind', 'locator-drift',
      '--route', '/recipes', '--summary', 'Recipe modal overlay blocks Add Dish',
      '--rule', 'Close modal backdrop before clicking Add Dish on /recipes.',
    ]);
    assert.equal(rNoAuto2.status, 0, rNoAuto2.stderr);
    const refPending = runCortex(root, ['evolve', 'reflect', '--no-auto', '--json']);
    assert.equal(refPending.status, 0, refPending.stderr);
    const pendingRule = JSON.parse(refPending.stdout).appliedRules[0];
    assert.equal(pendingRule.status, 'pending');
    assert.equal(fs.existsSync(path.join(root, pendingRule.targetPath)), false);

    const applyRes = runCortex(root, ['evolve', 'apply', pendingRule.id, '--json']);
    assert.equal(applyRes.status, 0, applyRes.stderr);
    assert.ok(fs.existsSync(path.join(root, pendingRule.targetPath)));
    assert.equal(collectOverrides(root, { route: '/recipes', recordHits: true }).length, 1);

    const rbRes = runCortex(root, ['evolve', 'rollback', pendingRule.id, '--reason', 'tier9-clean-revert', '--json']);
    assert.equal(rbRes.status, 0, rbRes.stderr);
    assert.equal(fs.existsSync(path.join(root, pendingRule.targetPath)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
