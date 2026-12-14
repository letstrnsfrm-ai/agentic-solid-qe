import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  FRICTION_LEDGER_REL,
  clusterFrictionSignals,
  readFrictionSignals,
  recordFrictionSignal,
  rotateLedgerIfOversized,
  sanitizeFrictionText,
} from '../lib/evolve/friction-ledger.mjs';
import {
  loadEvolveLedger,
  pruneStaleRules,
  reconcileAfterUpgrade,
  recordRuleHit,
  rollbackRuleById,
  saveEvolveLedger,
} from '../lib/evolve/evolve-store.mjs';
import {
  captureHealEvolveHook,
  captureOrchestrateEvolveHook,
  captureVerifyEvolveHook,
  distillFrictionSignals,
  evaluatePostRunHealth,
  runLoopEndEvolveHook,
} from '../lib/evolve/distiller.mjs';
import { runEvolveCli } from '../lib/evolve-cli.mjs';

function makeTmpRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-evolve-'));
  fs.mkdirSync(path.join(dir, '.agents', 'domain'), { recursive: true });
  return dir;
}

test('friction-ledger scrubs secrets/URLs/meta, rotates oversized ledgers, and clusters deterministically', () => {
  const root = makeTmpRepo();
  try {
    const scrubbed = sanitizeFrictionText(
      'Failed at https://secret.corp.internal/orders/12345 with Bearer abcdef1234567890 for qa@acme.io',
      { redactUrls: true }
    );
    assert.ok(!scrubbed.includes('secret.corp.internal'));
    assert.ok(!scrubbed.includes('abcdef1234567890'));
    assert.ok(!scrubbed.includes('qa@acme.io'));
    assert.ok(scrubbed.includes('https://<app-host>/orders/:id'));

    const s1 = recordFrictionSignal(root, {
      source: 'heal',
      kind: 'locator-drift',
      route: '/checkout',
      summary: 'Modal overlay intercepted click on https://app.corp.internal/checkout/99',
      ruleHint: 'Dismiss promo modal via overlay-handler before clicking checkout submit.',
      meta: {
        token: 'Bearer superSecretToken999',
        url: 'https://secret.corp.internal/api/123',
        retries: 2,
        nested: { leak: 'dropped' },
      },
    });
    assert.ok(s1);
    assert.ok(!s1.summary.includes('app.corp.internal'));
    assert.ok(!JSON.stringify(s1.meta).includes('superSecretToken999'));
    assert.ok(!JSON.stringify(s1.meta).includes('secret.corp.internal'));
    assert.equal(s1.meta.retries, 2);
    assert.equal(s1.meta.nested, undefined);

    const s2 = recordFrictionSignal(root, {
      source: 'verify',
      kind: 'locator-drift',
      route: '/checkout',
      summary: 'Modal overlay intercepted click on https://app.corp.internal/checkout/99',
    });
    assert.equal(s1.signature, s2.signature);

    const signals = readFrictionSignals(root);
    assert.equal(signals.length, 2);
    const clusters = clusterFrictionSignals(signals);
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].occurrences, 2);

    // Oversized ledger tail-rotates instead of dying silently
    const ledgerAbs = path.join(root, FRICTION_LEDGER_REL);
    const rotated = rotateLedgerIfOversized(ledgerAbs, { maxBytes: 10, keepLines: 1 });
    assert.equal(rotated, true);
    assert.equal(readFrictionSignals(root).length, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('distiller enforces recurrence >= 2, attributed rollback, and 2-run settling after hit', () => {
  const root = makeTmpRepo();
  try {
    // 1 occurrence should NOT trigger distillation yet
    recordFrictionSignal(root, {
      source: 'verify',
      kind: 'locator-drift',
      route: '/cart',
      summary: 'Sticky cookie banner hides checkout CTA',
      ruleHint: 'Dismiss cookie banner before clicking checkout CTA on /cart.',
    });
    assert.equal(distillFrictionSignals(root).appliedRules.length, 0);

    // 2nd occurrence meets recurrence gate -> Tier-1 override auto-applied
    recordFrictionSignal(root, {
      source: 'heal',
      kind: 'locator-drift',
      route: '/cart',
      summary: 'Sticky cookie banner hides checkout CTA',
    });
    const second = distillFrictionSignals(root);
    assert.equal(second.appliedRules.length, 1);
    const rule = second.appliedRules[0];
    const ovrAbs = path.join(root, rule.targetPath);
    assert.ok(fs.existsSync(ovrAbs));

    // Unrelated regression must NOT roll back /cart rule
    const unrelated = evaluatePostRunHealth(root, {
      source: 'verify',
      passed: false,
      failureCount: 1,
      failureText: 'OrangeHRM demo /dashboard timeout',
    });
    assert.deepEqual(unrelated.rolledBackIds, []);
    assert.ok(fs.existsSync(ovrAbs));

    // Attributed /cart regression DOES roll back unsettled rule
    const attributed = evaluatePostRunHealth(root, {
      source: 'verify',
      passed: false,
      failureCount: 2,
      routes: ['/cart'],
      failureText: 'Failed on /cart checkout CTA',
    });
    assert.equal(attributed.regressed, true);
    assert.deepEqual(attributed.rolledBackIds, [rule.id]);
    assert.equal(fs.existsSync(ovrAbs), false);

    const { ledger } = loadEvolveLedger(root);
    assert.equal(ledger.rules[0].status, 'rolled-back');
    assert.match(ledger.rules[0].rollbackReason, /auto-rollback-regression/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('distiller routes core-skill and shared-helper gaps to air-gapped sanitized .agents/improvements/ bundles', () => {
  const root = makeTmpRepo();
  try {
    recordFrictionSignal(root, {
      source: 'human',
      kind: 'human-correction',
      suggestedLayer: 'core-skill',
      skill: '02-solid-architect',
      target: '.agents/skills/02-solid-architect/SKILL.md',
      summary: 'Skill missed SPA shadow-DOM portal handling at https://internal.corp.local/orders/9988',
      ruleHint: 'Document shadow-DOM portal locator fallback in 02-solid-architect references.',
    });

    const res = distillFrictionSignals(root);
    assert.equal(res.appliedRules.length, 0);
    assert.equal(res.queuedProposals.length, 1);
    const prop = res.queuedProposals[0];
    assert.equal(prop.tier, 2);
    assert.equal(fs.existsSync(path.join(root, '.agents/skills/02-solid-architect/SKILL.md')), false);

    const md = fs.readFileSync(path.join(root, prop.bundlePath), 'utf8');
    assert.ok(md.includes('Air-gapped local bundle'));
    assert.ok(!md.includes('internal.corp.local'));
    assert.ok(md.includes('https://<app-host>/orders/:id'));

    const recon = reconcileAfterUpgrade(root, {
      newVersion: '0.60.0',
      upgradedFiles: ['.agents/skills/02-solid-architect/SKILL.md'],
    });
    assert.deepEqual(recon.retiredProposals, [prop.id]);
    assert.equal(loadEvolveLedger(root).ledger.proposals[0].status, 'retired');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('hit-counter throttles same-day writes, settles after 2 healthy runs, and TTL prunes stale zero-hit rules', () => {
  const root = makeTmpRepo();
  try {
    recordFrictionSignal(root, {
      source: 'human',
      kind: 'human-correction',
      route: '/billing',
      summary: 'Invoice table requires networkidle wait',
      ruleHint: 'Wait for invoice table settle before reading totals on /billing.',
    });
    const rule = distillFrictionSignals(root).appliedRules[0];

    // Passing run before rule is ever hit does NOT settle it
    const passBeforeHit = evaluatePostRunHealth(root, { source: 'verify', passed: true });
    assert.deepEqual(passBeforeHit.settledIds, []);

    // First hit writes; second hit same day is throttled (no git churn)
    const hit1 = recordRuleHit(root, { route: '/billing' });
    assert.equal(hit1.updated, 1);
    assert.equal(hit1.written, true);
    const hit2 = recordRuleHit(root, { route: '/billing' });
    assert.equal(hit2.updated, 0);
    assert.equal(hit2.written, false);

    // 2 healthy runs after hit settle the rule
    assert.deepEqual(evaluatePostRunHealth(root, { source: 'verify', passed: true }).settledIds, []);
    assert.deepEqual(evaluatePostRunHealth(root, { source: 'verify', passed: true }).settledIds, [rule.id]);

    // Reset hitCount to 0 & age 45d -> TTL prune removes it
    const loaded = loadEvolveLedger(root);
    loaded.ledger.rules[0].hitCount = 0;
    loaded.ledger.rules[0].lastVerified = '2026-01-01';
    saveEvolveLedger(root, loaded.ledger);

    const pruned = pruneStaleRules(root, { nowMs: Date.parse('2026-03-01T00:00:00.000Z'), apply: true });
    assert.deepEqual(pruned.prunedIds, [rule.id]);
    assert.equal(fs.existsSync(path.join(root, rule.targetPath)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('hooks do not record healed runs as friction, extract multi-line verify errors, and check 400-tok spikes', async () => {
  const schemaPath = path.resolve(process.cwd(), '.agents/domain/evolve-ledger.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  assert.equal(schema.properties.schemaVersion.const, '1.0.0');

  const root = makeTmpRepo();
  try {
    // Successful heal must NOT record friction
    const healedRes = captureHealEvolveHook(root, { status: 'healed', rootCause: { summary: 'Healed cleanly' } });
    assert.equal(healedRes.recorded, 0);

    // Failed/rolled-back heal DOES record friction
    const failedHeal = captureHealEvolveHook(root, {
      status: 'rolled-back-regression',
      rootCause: { summary: 'Button role changed to link' },
    });
    assert.equal(failedHeal.recorded, 1);

    // Verify hook extracts multiple distinct failure lines
    const vRes = captureVerifyEvolveHook(root, {
      ok: false,
      failedStage: {
        name: 'audit',
        output: 'Header\n- [NFR Token Budget] SKILL.md exceeded\n- [SOLID] Component > 150 lines\n',
      },
    });
    assert.equal(vRes.recorded, 2);

    // Orchestrate hook flags compact output > 400 tokens
    const bigCompact = 'word '.repeat(350); // ~473 tokens (> 400)
    const oRes = captureOrchestrateEvolveHook(root, { rendered: bigCompact, useCompact: true });
    assert.equal(oRes.recorded, 1);

    assert.equal(await runEvolveCli(['status', '--json'], root), 0);
    assert.equal(readFrictionSignals(root).length, 4);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
