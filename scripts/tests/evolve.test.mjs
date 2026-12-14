import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clusterFrictionSignals,
  readFrictionSignals,
  recordFrictionSignal,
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

test('friction-ledger scrubs secrets/URLs and clusters deterministically', () => {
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
      summary: 'Modal overlay intercepted click on submit button',
      ruleHint: 'Dismiss promo modal via overlay-handler before clicking checkout submit.',
    });
    const s2 = recordFrictionSignal(root, {
      source: 'verify',
      kind: 'locator-drift',
      route: '/checkout',
      summary: 'Modal overlay intercepted click on submit button',
    });
    assert.ok(s1 && s2);
    assert.equal(s1.signature, s2.signature);

    const signals = readFrictionSignals(root);
    assert.equal(signals.length, 2);
    const clusters = clusterFrictionSignals(signals);
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].occurrences, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('distiller enforces recurrence >= 2, auto-applies Tier-1 override, and rolls back on regression', () => {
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
    const first = distillFrictionSignals(root);
    assert.equal(first.appliedRules.length, 0);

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
    assert.equal(rule.tier, 1);
    assert.equal(rule.status, 'applied');
    assert.ok(rule.targetPath.startsWith('.agents/overrides/'));
    const ovrAbs = path.join(root, rule.targetPath);
    assert.ok(fs.existsSync(ovrAbs));
    assert.ok(fs.readFileSync(ovrAbs, 'utf8').includes('Dismiss cookie banner'));

    // Simulate a subsequent verify regression -> automatic rollback
    const health = evaluatePostRunHealth(root, { source: 'verify', passed: false, failureCount: 1 });
    assert.equal(health.regressed, true);
    assert.deepEqual(health.rolledBackIds, [rule.id]);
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
    // Human correction bypasses recurrence=2 gate and targets a core skill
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
    assert.equal(prop.status, 'pending');
    assert.ok(prop.bundlePath.startsWith('.agents/improvements/'));

    // Core skill must NOT have been mutated in-place
    assert.equal(fs.existsSync(path.join(root, '.agents/skills/02-solid-architect/SKILL.md')), false);

    // Bundle must exist and scrub proprietary URLs
    const md = fs.readFileSync(path.join(root, prop.bundlePath), 'utf8');
    assert.ok(md.includes('Air-gapped local bundle'));
    assert.ok(!md.includes('internal.corp.local'));
    assert.ok(md.includes('https://<app-host>/orders/:id'));

    // Reconcile after cortex upgrade retires proposals for upgraded files
    const recon = reconcileAfterUpgrade(root, {
      newVersion: '0.60.0',
      upgradedFiles: ['.agents/skills/02-solid-architect/SKILL.md'],
    });
    assert.deepEqual(recon.retiredProposals, [prop.id]);
    const after = loadEvolveLedger(root).ledger;
    assert.equal(after.proposals[0].status, 'retired');
    assert.equal(after.proposals[0].retiredByVersion, '0.60.0');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('hit-counter protects active rules while TTL pruner removes stale zero-hit rules', () => {
  const root = makeTmpRepo();
  try {
    recordFrictionSignal(root, {
      source: 'human',
      kind: 'human-correction',
      route: '/billing',
      summary: 'Invoice table requires networkidle wait',
      ruleHint: 'Wait for invoice table settle before reading totals on /billing.',
    });
    const distilled = distillFrictionSignals(root);
    const rule = distilled.appliedRules[0];

    // Age the rule 45 days into the past
    const loaded = loadEvolveLedger(root);
    loaded.ledger.rules[0].appliedAt = '2026-01-01T00:00:00.000Z';
    loaded.ledger.rules[0].lastVerified = '2026-01-01';
    saveEvolveLedger(root, loaded.ledger);

    // Preview detects 1 stale zero-hit rule
    const preview = pruneStaleRules(root, { nowMs: Date.parse('2026-03-01T00:00:00.000Z'), apply: false });
    assert.equal(preview.staleCount, 1);

    // Recording a hit refreshes lastVerified & increments hitCount -> no longer stale
    const hit = recordRuleHit(root, { route: '/billing' });
    assert.equal(hit.updated, 1);
    const afterHit = pruneStaleRules(root, { nowMs: Date.parse('2026-03-01T00:00:00.000Z'), apply: false });
    assert.equal(afterHit.staleCount, 0);

    // Reset hitCount to 0 and prune with --apply
    const loaded2 = loadEvolveLedger(root);
    loaded2.ledger.rules[0].hitCount = 0;
    loaded2.ledger.rules[0].lastVerified = '2026-01-01';
    saveEvolveLedger(root, loaded2.ledger);

    const pruned = pruneStaleRules(root, { nowMs: Date.parse('2026-03-01T00:00:00.000Z'), apply: true });
    assert.deepEqual(pruned.prunedIds, [rule.id]);
    assert.equal(fs.existsSync(path.join(root, rule.targetPath)), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('runEvolveCli and runLoopEndEvolveHook work end-to-end', async () => {
  const root = makeTmpRepo();
  try {
    const hookRes = runLoopEndEvolveHook(root, {
      source: 'verify',
      passed: false,
      failureCount: 1,
      frictionSignals: [{ kind: 'audit-violation', summary: 'Missing test.step wrapper in checkout spec' }],
    });
    assert.equal(hookRes.recorded, 1);

    assert.equal(await runEvolveCli(['record', '--kind', 'human-correction', '--summary', 'Always use data-testid for pricing cards', '--route', '/pricing', '--json'], root), 0);
    assert.equal(await runEvolveCli(['reflect', '--json'], root), 0);
    assert.equal(await runEvolveCli(['status', '--json'], root), 0);
    assert.equal(await runEvolveCli(['proposals', '--status', 'all', '--json'], root), 0);

    const { ledger } = loadEvolveLedger(root);
    assert.equal(ledger.rules.length, 1);
    const rb = rollbackRuleById(root, ledger.rules[0].id, { reason: 'cli-test' });
    assert.equal(rb.ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('captureHealEvolveHook, captureOrchestrateEvolveHook, and evolve-ledger.schema.json are valid', () => {
  const schemaPath = path.resolve(process.cwd(), '.agents/domain/evolve-ledger.schema.json');
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  assert.equal(schema.properties.schemaVersion.const, '1.0.0');
  assert.ok(schema.required.includes('rules') && schema.required.includes('proposals'));

  const root = makeTmpRepo();
  try {
    const hRes = captureHealEvolveHook(root, {
      status: 'rolled-back-regression',
      classification: 'locator-drift',
      rootCause: { category: 'locator-drift', summary: 'Button role changed to link' },
    });
    assert.equal(hRes.recorded, 1);

    const bigCompact = 'word '.repeat(600);
    const oRes = captureOrchestrateEvolveHook(root, { rendered: bigCompact, useCompact: true });
    assert.equal(oRes.recorded, 1);

    const signals = readFrictionSignals(root);
    assert.equal(signals.length, 2);
    assert.equal(signals[0].kind, 'heal-retry');
    assert.equal(signals[1].kind, 'token-spike');
    assert.equal(signals[1].suggestedLayer, 'core-script');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
