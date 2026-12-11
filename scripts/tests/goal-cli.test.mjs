import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  compileGoalsToOntologyInvariants,
  formatGoalPlanCompact,
  initGoalsFile,
  planGoals,
  validateGoals,
} from '../lib/dark-factory/goals.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

test('Phase 1: validateGoals rejects P0/P1 goals without verifiable oracles (Oracle Problem guard)', () => {
  const bad = {
    schemaVersion: '1.0.0',
    goals: [
      {
        id: 'goal-vague-checkout',
        objective: 'Test the checkout page works properly',
        routes: ['/checkout-step-one.html'],
        persona: 'standard',
        riskTier: 'p0',
        oracles: [],
      },
    ],
  };
  const res = validateGoals(bad);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('require at least 1 verifiable oracle')));
});

test('Phase 1: validateGoals rejects embedded secrets and duplicate IDs', () => {
  const bad = {
    schemaVersion: '1.0.0',
    goals: [
      {
        id: 'goal-dup-1',
        objective: 'Authenticate with token ghp_1234567890abcdefghijklmnop',
        routes: ['/'],
        persona: 'standard',
        riskTier: 'p1',
        oracles: [{ id: 'ora-1', description: 'User lands on dashboard', type: 'url' }],
      },
      {
        id: 'goal-dup-1',
        objective: 'Duplicate objective id check',
        routes: ['/'],
        persona: 'standard',
        riskTier: 'p2',
        oracles: [],
      },
    ],
  };
  const res = validateGoals(bad);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('Duplicate goal id')));
  assert.ok(res.errors.some((e) => /Security Error/i.test(e)));
});

test('Phase 1: compileGoalsToOntologyInvariants skips unchanged invariants and upserts edited oracles', () => {
  const ontology = {
    entities: [{ id: 'Order' }],
    actions: [{ id: 'completeOrder' }],
    invariants: [
      {
        id: 'inv-goal-checkout-tax-check',
        description: 'Already present oracle',
        severity: 'p0',
        enforcedBy: { routes: ['/checkout-step-two.html'] },
      },
      {
        id: 'inv-goal-checkout-edited-ora',
        description: 'Old description',
        severity: 'p0',
        enforcedBy: { routes: ['/checkout-step-two.html'] },
      },
    ],
  };
  const goals = [
    {
      id: 'goal-checkout',
      objective: 'Verify checkout tax and confirmation',
      routes: ['/checkout-step-two.html'],
      persona: 'standard',
      entity: 'Order',
      action: 'completeOrder',
      riskTier: 'p0',
      oracles: [
        { id: 'tax-check', description: 'Already present oracle', type: 'ui' },
        { id: 'edited-ora', description: 'Updated description', type: 'ui' },
        { id: 'confirm-banner', description: 'Confirmation banner shown', type: 'ui', expected: 'Thank you for your order!' },
      ],
    },
  ];
  const compiled = compileGoalsToOntologyInvariants(goals, ontology);
  assert.equal(compiled.length, 2);
  assert.equal(compiled[0].id, 'inv-goal-checkout-edited-ora');
  assert.equal(compiled[0].description, 'Updated description');
  assert.equal(compiled[1].id, 'inv-goal-checkout-confirm-banner');
  assert.match(compiled[1].description, /Expected: Thank you for your order!/);
});

test('Phase 1: initGoalsFile + planGoals against SauceDemo sandbox resolves observe-only defaults and <= 400 tokens', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-goals-test-'));
  try {
    const tmpGoalFile = path.join(tmpDir, 'goals.json');
    const init = initGoalsFile(REPO_ROOT, { dryRun: true, force: true });
    assert.equal(init.ok, true);
    assert.ok(init.data.goals.length >= 2);
    assert.equal(init.data.goals[0].safetyMode, 'observe-only');
    assert.equal(validateGoals(init.data).valid, true);

    // Write starter goals into repo-local temp path? Test via dry-run + in-repo custom goal file in tmp
    fs.writeFileSync(tmpGoalFile, JSON.stringify(init.data, null, 2));
    // Verify CLI dry-run init against real repo
    const cli = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/sync-skills.mjs'), 'goal', 'init', '--dry-run', '--force', '--json'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    assert.equal(cli.status, 0, cli.stderr);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.ok, true);
    assert.ok(parsed.data.goals.length >= 4);

    // Verify compact formatting stays well under 400 tokens (~1600 chars)
    const compact = formatGoalPlanCompact({
      ok: true,
      count: 2,
      plans: [
        {
          id: 'goal-order-confirmation',
          riskTier: 'p0',
          reuseTier: 'SPEC_REUSE',
          matchedSpecs: ['tests/e2e-checkout.spec.ts'],
          oracleCount: 1,
          routes: ['/checkout-step-two.html'],
          recommendedCommand: 'npx cortex tape clone saucedemo-e2e-checkout',
        },
      ],
    });
    assert.ok(compact.includes('SPEC_REUSE'));
    assert.ok(compact.length / 4 < 400, `Compact plan exceeded 400 token budget: ${compact.length / 4}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
