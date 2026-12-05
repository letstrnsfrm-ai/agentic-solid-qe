#!/usr/bin/env node
/**
 * Modular test suite for Domain-Learning Slice 1:
 *   1. Epistemic Ontology provenance & Environment Contracts + applyOntologyPatch
 *   2. Hypotheses Ledger (add, interview queue, confirm/override/defect/dispute/reject, security)
 *   3. Tiered Exploration Safety Policy & Playwright route handler
 *   4. End-to-end CLI, Context Pack, Orchestrator GATE_OPTIONS, explore safety & audit:solid
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  applyOntologyPatch,
  loadOntology,
  summarizeOntologyEpistemics,
  validateOntology,
} from '../lib/ontology.mjs';
import {
  addHypothesis,
  buildInterviewQueue,
  loadHypotheses,
  resolveHypothesis,
  validateHypothesesDoc,
} from '../lib/domain-learning/hypotheses-store.mjs';
import { appendTeamOverride } from '../lib/domain-learning/override-writer.mjs';
import {
  buildPlaywrightSafetyRouteHandler,
  createDefaultSafetyPolicy,
  evaluateExploreActionSafety,
  evaluateNetworkRequestSafety,
  loadSafetyPolicy,
  saveSafetyPolicy,
  validateSafetyPolicy,
} from '../lib/domain-learning/safety-policy.mjs';
import { buildContextPack, formatContextPack } from '../context-pack.mjs';
import { estimateTokens } from '../lib/cli-output.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '../..');
const SYNC_SCRIPT = path.join(REPO_ROOT, 'scripts/sync-skills.mjs');
const AUDIT_SCRIPT = path.join(REPO_ROOT, 'scripts/audit-solid.mjs');
const ORCH_SCRIPT = path.join(REPO_ROOT, 'scripts/orchestrate.mjs');
const EXPLORE_SCRIPT = path.join(REPO_ROOT, 'scripts/explore-session.mjs');

function runNode(scriptPath, args = [], cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [scriptPath, ...args], { cwd, encoding: 'utf8' });
}

function makeTempDir(prefix = 'asqe-dl-s1-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('1. Epistemic Ontology provenance, Environment Contracts, and deterministic applyOntologyPatch', () => {
  // Reference ontology remains valid
  const refLoaded = loadOntology(REPO_ROOT);
  assert.equal(refLoaded.exists, true);
  assert.equal(validateOntology(refLoaded.ontology, { rootDir: REPO_ROOT, checkSrcSymbols: true }).valid, true);

  const tmpDir = makeTempDir();
  try {
    const patchRes = applyOntologyPatch(tmpDir, {
      domain: 'acme-orders',
      entities: [
        {
          id: 'Order',
          name: 'Customer Order',
          states: ['draft', 'submitted', 'approved'],
          routes: ['/orders'],
          provenance: { confidence: 'observed', source: 'show-me', evidence: 'Captured during engineer walkthrough' },
        },
      ],
      actions: [
        {
          id: 'submitOrder',
          name: 'Submit Order',
          targetEntity: 'Order',
          fromState: 'draft',
          toState: 'submitted',
          actorPersonas: ['analyst', 'supervisor'],
          provenance: { confidence: 'hypothesis', source: 'probe' },
        },
        {
          id: 'approveOrder',
          name: 'Approve Order',
          targetEntity: 'Order',
          fromState: 'submitted',
          toState: 'approved',
          actorPersonas: ['supervisor'],
          provenance: { confidence: 'confirmed', source: 'human', verifiedBy: 'eng-lead', verifiedAt: '2026-12-03' },
        },
      ],
      transitions: [
        { entity: 'Order', from: 'draft', to: 'submitted', viaAction: 'submitOrder', provenance: { confidence: 'observed', source: 'show-me' } },
      ],
      invariants: [
        {
          id: 'inv-order-10k-supervisor',
          description: 'Orders over 10k require supervisor approval.',
          severity: 'p0',
          entity: 'Order',
          action: 'approveOrder',
          provenance: { confidence: 'disputed', source: 'triage' },
        },
      ],
      environmentContract: {
        environmentType: 'shared-staging',
        syntheticData: { prefix: 'qe-syn-', emailDomain: 'qe.example.test', cleanupStrategy: 'api-teardown' },
        protectedRecords: [{ entity: 'Order', identifier: 'ORD-SEED-001', reason: 'Demo seed order' }],
        personaMatrix: [
          { persona: 'analyst', allowedActions: ['submitOrder'], deniedActions: ['approveOrder'], preconditions: ['Active org role'] },
        ],
        seederRecipes: [
          {
            entity: 'Order',
            createEndpoint: { method: 'POST', pathPattern: '/api/orders' },
            teardownEndpoint: { method: 'DELETE', pathPattern: '/api/orders/{id}' },
            seederClass: 'OrderSeeder',
          },
        ],
      },
    });
    assert.equal(patchRes.ok, true, `Patch failed: ${(patchRes.errors || []).join('; ')}`);
    assert.equal(patchRes.written, true);

    const epi = summarizeOntologyEpistemics(patchRes.ontology);
    assert.equal(epi.observed, 2);
    assert.equal(epi.hypothesis, 1);
    assert.equal(epi.confirmed, 1);
    assert.equal(epi.disputed, 1);
    assert.equal(epi.hasEnvironmentContract, true);
    assert.equal(epi.protectedRecordCount, 1);
    assert.equal(epi.personaRuleCount, 1);
    assert.equal(epi.seederRecipeCount, 1);

    // Reject overlapping allowed/denied actions and bad provenance
    const invalidOnt = structuredClone(patchRes.ontology);
    invalidOnt.environmentContract.personaMatrix[0].deniedActions.push('submitOrder');
    invalidOnt.entities[0].provenance.confidence = 'guessed';
    const invCheck = validateOntology(invalidOnt, { rootDir: tmpDir, checkSrcSymbols: false });
    assert.equal(invCheck.valid, false);
    assert.ok(invCheck.errors.some((e) => e.includes('both allowedActions and deniedActions')));
    assert.ok(invCheck.errors.some((e) => e.includes('.provenance.confidence')));

    // Uncompiled seederClass emits warning, not error (when src/ exists)
    fs.mkdirSync(path.join(tmpDir, 'src/pages'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'src/pages/dummy.page.ts'), 'export class DummyPage {}\n', 'utf8');
    const warnCheck = validateOntology(patchRes.ontology, { rootDir: tmpDir, checkSrcSymbols: true });
    assert.equal(warnCheck.valid, true);
    assert.ok(warnCheck.warnings.some((w) => w.includes('OrderSeeder')));

    // Reject prototype pollution and secret leakage
    const protoPayload = JSON.parse('{"entities":[{"id":"SecretEnt","name":"Bad","states":["open"],"__proto__":{"polluted":true}}]}');
    assert.equal(applyOntologyPatch(tmpDir, protoPayload).ok, false);
    const secretRes = applyOntologyPatch(tmpDir, { description: 'Bearer ghp_1234567890abcdef123456' });
    assert.equal(secretRes.ok, false);
    assert.match(secretRes.errors[0], /Security Error/i);

    // CLI apply --dry-run and real apply
    const cliRes = runNode(
      SYNC_SCRIPT,
      ['ontology', 'apply', '--entity', '{"id":"Invoice","name":"Invoice","states":["issued","paid"]}', '--json'],
      tmpDir
    );
    assert.equal(cliRes.status, 0, cliRes.stderr);
    const parsedCli = JSON.parse(cliRes.stdout);
    assert.equal(parsedCli.summary.entities, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. Hypotheses Ledger: add, contradiction escalation, interview queue, resolutions & security guards', () => {
  const tmpDir = makeTempDir();
  try {
    // Seed starter ontology with Order
    assert.equal(
      applyOntologyPatch(tmpDir, {
        domain: 'acme-orders',
        entities: [{ id: 'Order', name: 'Order', states: ['draft', 'submitted'], routes: ['/orders'] }],
      }).ok,
      true
    );

    // Add 3 hypotheses (auto ID + explicit ID)
    const h1 = addHypothesis(tmpDir, {
      id: 'hyp-order-approval-cap',
      kind: 'invariant',
      priority: 'p0',
      entity: 'Order',
      route: '/orders',
      source: 'probe',
      claim: 'Orders above $10,000 require supervisor approval before submit.',
      question: 'Confirm $10,000 approval threshold for Order submit?',
      evidence: ['Observed 403 warning banner on /orders at amount=10500'],
      proposedPatch: {
        target: 'ontology-invariant',
        payload: {
          id: 'inv-order-10k-approval',
          description: 'Orders above $10,000 require supervisor approval.',
          severity: 'p0',
          entity: 'Order',
        },
      },
    });
    assert.equal(h1.ok, true);

    const h2 = addHypothesis(tmpDir, {
      kind: 'env-contract',
      priority: 'p1',
      entity: 'Order',
      route: '/orders',
      source: 'show-me',
      claim: 'Staging shared order ORD-DEMO-99 must never be deleted.',
      question: 'Should ORD-DEMO-99 be treated as a protected record?',
    });
    assert.equal(h2.ok, true);
    assert.match(h2.hypothesis.id, /^hyp-/);

    const h3 = addHypothesis(tmpDir, {
      id: 'hyp-order-cancel-bug',
      kind: 'defect-or-feature',
      priority: 'p1',
      entity: 'Order',
      route: '/orders',
      source: 'triage',
      claim: 'Cancel button returns HTTP 500 for draft orders.',
      question: 'Is HTTP 500 on draft cancel an app bug or disabled feature?',
    });
    assert.equal(h3.ok, true);

    // Interview queue prioritizes p0 and stays <= 400 tokens
    const queue = buildInterviewQueue(tmpDir, { limit: 5 });
    assert.equal(queue.totalOpen, 3);
    assert.equal(queue.items[0].id, 'hyp-order-approval-cap');
    assert.ok(estimateTokens(queue.compactText) <= 410);

    // Confirm h1 -> promotes to ontology.json with confirmed provenance
    const r1 = resolveHypothesis(tmpDir, {
      id: 'hyp-order-approval-cap',
      decision: 'confirm',
      by: 'alice-qe',
      note: 'Confirmed by billing PM',
    });
    assert.equal(r1.ok, true, (r1.errors || []).join('; '));
    assert.equal(r1.appliedEffect.target, 'ontology-invariant');
    const ontAfter = loadOntology(tmpDir).ontology;
    const promoted = ontAfter.invariants.find((i) => i.id === 'inv-order-10k-approval');
    assert.ok(promoted);
    assert.equal(promoted.provenance.confidence, 'confirmed');
    assert.equal(promoted.provenance.verifiedBy, 'alice-qe');

    // Contradiction on confirmed hypothesis escalates back to disputed and jumps to top of queue
    const contra = addHypothesis(tmpDir, {
      id: 'hyp-order-approval-cap',
      status: 'disputed',
      kind: 'invariant',
      priority: 'p0',
      claim: 'Orders above $10,000 require supervisor approval before submit.',
      question: 'Threshold appeared to change to $25,000 in v2; confirm?',
      source: 'triage',
      evidence: ['Run #42 allowed $12,000 without supervisor approval'],
    });
    assert.equal(contra.ok, true);
    assert.equal(contra.hypothesis.status, 'disputed');
    assert.equal(buildInterviewQueue(tmpDir).items[0].id, 'hyp-order-approval-cap');

    // Override resolution writes scoped .agents/overrides/<topic>.md and enforces 800-tok split
    const r2 = resolveHypothesis(tmpDir, {
      id: h2.hypothesis.id,
      decision: 'override',
      topic: 'orders-env',
      scope: 'route:/orders',
      note: 'Never delete ORD-DEMO-99 on shared staging.',
    });
    assert.equal(r2.ok, true);
    assert.equal(fs.existsSync(path.join(tmpDir, '.agents/overrides/orders-env.md')), true);

    const bigRule = 'Rule '.repeat(850);
    const overBudget = appendTeamOverride(tmpDir, { topic: 'orders-env', scopes: ['route:/orders'], rule: bigRule });
    assert.equal(overBudget.ok, false);
    assert.equal(overBudget.budgetExceeded, true);
    assert.ok(overBudget.suggestedSplitTopic);

    // Defect resolution scaffolds defects/DEFECT-*.md
    const r3 = resolveHypothesis(tmpDir, { id: 'hyp-order-cancel-bug', decision: 'defect', by: 'bob-dev', note: 'Confirmed regression' });
    assert.equal(r3.ok, true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'defects/DEFECT-hyp-order-cancel-bug.md')), true);

    // Reject secrets and symlink escape
    assert.throws(() => addHypothesis(tmpDir, { kind: 'invariant', claim: 'Bearer secret_1234567890abcdef', question: 'Confirm secret?' }), /Security Error/i);
    const outsideDir = makeTempDir('asqe-outside-');
    try {
      fs.symlinkSync(outsideDir, path.join(tmpDir, '.agents/overrides/evil-link.md'));
      assert.throws(() => appendTeamOverride(tmpDir, { topic: 'evil-link', scopes: ['global'], rule: 'Should fail on symlink' }), /symlink/i);
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
    assert.equal(validateHypothesesDoc(loadHypotheses(tmpDir).doc).valid, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. Tiered Exploration Safety Policy, Ontology Contract merge & Playwright Route Guard', async () => {
  const tmpDir = makeTempDir();
  try {
    // Ontology protectedRecords merge into loadSafetyPolicy
    applyOntologyPatch(tmpDir, {
      domain: 'acme-orders',
      entities: [{ id: 'User', name: 'User', states: ['active'] }],
      environmentContract: {
        syntheticData: { prefix: 'qe-syn-' },
        protectedRecords: [{ entity: 'User', identifier: 'admin-root-01', reason: 'Primary admin' }],
      },
    });
    const policy = createDefaultSafetyPolicy({
      mode: 'observe-only',
      deniedRoutes: ['/admin/billing'],
      routeOverrides: [{ route: '/orders', mode: 'sandbox-mutate', reason: 'Safe sandbox orders' }],
    });
    assert.equal(saveSafetyPolicy(tmpDir, policy).ok, true);
    const loaded = loadSafetyPolicy(tmpDir);
    assert.equal(loaded.exists, true);
    assert.ok(loaded.policy.protectedRecords.includes('admin-root-01'));
    assert.equal(validateSafetyPolicy(loaded.policy).valid, true);

    // observe-only: allows auth, search, safe nav; blocks mutating fill/click & deniedRoutes
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'goto', target: '/admin/billing' }).allowed, false);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'fill', target: 'Username', value: 'alice', pageRoute: '/login' }).allowed, true);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'fill', target: 'Search orders', value: 'abc', pageRoute: '/dashboard' }).allowed, true);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'fill', target: 'Company Name', value: 'Acme', pageRoute: '/dashboard' }).allowed, false);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'click', target: 'Delete Account', pageRoute: '/dashboard' }).allowed, false);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'click', target: 'Delete Account', pageRoute: '/dashboard', allowDestructive: true }).allowed, true);

    // sandbox-mutate (via routeOverride on /orders): enforces syntheticDataPrefix, allows create, blocks destructive
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'fill', target: 'Order Title', value: 'My Order', pageRoute: '/orders' }).allowed, false);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'fill', target: 'Order Title', value: 'qe-syn-Order-1', pageRoute: '/orders' }).allowed, true);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'click', target: 'Save Order', pageRoute: '/orders' }).allowed, true);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'click', target: 'Delete Order', pageRoute: '/orders' }).allowed, false);

    // full-e2e via CLI override still protects ontology protectedRecords & deniedRoutes
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'click', target: 'Edit admin-root-01', pageRoute: '/users', cliMode: 'full-e2e' }).allowed, false);
    assert.equal(evaluateExploreActionSafety(loaded.policy, { action: 'click', target: 'Save User', pageRoute: '/users', cliMode: 'full-e2e' }).allowed, true);

    // Network safety + Playwright route handler
    assert.equal(evaluateNetworkRequestSafety(loaded.policy, { method: 'GET', url: 'https://app.test/api/orders', pageRoute: '/dashboard' }).allowed, true);
    assert.equal(evaluateNetworkRequestSafety(loaded.policy, { method: 'POST', url: 'https://app.test/api/orders', pageRoute: '/dashboard' }).allowed, false);
    assert.equal(evaluateNetworkRequestSafety(loaded.policy, { method: 'POST', url: 'https://app.test/api/orders', pageRoute: '/orders' }).allowed, true);
    assert.equal(evaluateNetworkRequestSafety(loaded.policy, { method: 'DELETE', url: 'https://app.test/api/orders/1', pageRoute: '/orders' }).allowed, false);

    const events = [];
    const handler = buildPlaywrightSafetyRouteHandler(loaded.policy, {
      getPageRoute: () => '/dashboard',
      onBlocked: (d) => events.push(`blocked:${d.rule}`),
    });
    const makeMockRoute = (method, url) => ({
      action: null,
      request: () => ({ method: () => method, url: () => url }),
      abort: async (reason) => { events.push(`abort:${reason}`); },
      continue: async () => { events.push(`continue:${method}`); },
    });
    await handler(makeMockRoute('POST', 'https://app.test/api/orders'));
    await handler(makeMockRoute('GET', 'https://app.test/api/orders'));
    assert.deepEqual(events, ['blocked:observe-only-network', 'abort:blockedbyclient', 'continue:GET']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. CLI integration: cortex learn, context-pack, orchestrate GATE_OPTIONS, explore safety & audit:solid', () => {
  const tmpDir = makeTempDir('asqe-dl-cli-');
  try {
    // Bootstrap full Stage 2+ demo repo via sync-skills init --demo
    const initRes = runNode(SYNC_SCRIPT, ['init', tmpDir, '--demo'], REPO_ROOT);
    assert.equal(initRes.status, 0, `init --demo failed: ${initRes.stderr}`);

    assert.equal(runNode(SYNC_SCRIPT, ['learn', 'safety', 'init', '--mode', 'observe-only', '--prefix', 'qe-syn-'], tmpDir).status, 0);
    assert.equal(runNode(SYNC_SCRIPT, ['learn', 'safety', 'set', '--deny-route', '/admin/danger'], tmpDir).status, 0);
    const routeEscRes = runNode(SYNC_SCRIPT, ['learn', 'safety', 'set', '--route', '/orders', '--mode', 'sandbox-mutate', '--json'], tmpDir);
    assert.equal(routeEscRes.status, 0, routeEscRes.stderr);
    const routeEscJson = JSON.parse(routeEscRes.stdout);
    assert.equal(routeEscJson.policy.mode, 'observe-only');
    assert.ok(routeEscJson.policy.routeOverrides.some((o) => o.route === '/orders' && o.mode === 'sandbox-mutate'));
    assert.equal(
      runNode(SYNC_SCRIPT, [
        'learn', 'hypotheses', 'add',
        '--id', 'hyp-checkout-zip',
        '--kind', 'invariant',
        '--priority', 'p0',
        '--entity', 'Order',
        '--route', '/checkout-step-one.html',
        '--claim', 'Postal code is required for all orders.',
        '--question', 'Confirm postal code is mandatory for digital items?',
      ], tmpDir).status,
      0
    );

    // Context pack stays <= 400 tok and surfaces SAFETY + HYPOTH
    const pack = buildContextPack(tmpDir, { route: '/checkout-step-one.html', entity: 'Order' });
    const packText = formatContextPack(pack, { maxTokens: 400 });
    assert.match(packText, /^SAFETY\s+\|\s+mode=observe-only/m);
    assert.match(packText, /^HYPOTH\s+\|\s+open=1 disputed=0 \| top=hyp-checkout-zip/m);
    assert.ok(estimateTokens(packText) <= 410, `Context pack overflow: ${estimateTokens(packText)} tok`);

    // orchestrate --json exposes domain-hypotheses-interview in GATE_OPTIONS
    const orchRes = runNode(ORCH_SCRIPT, ['--json'], tmpDir);
    assert.equal(orchRes.status, 0, orchRes.stderr);
    const bp = JSON.parse(orchRes.stdout.slice(orchRes.stdout.indexOf('{')));
    const opts = bp.nextAction?.gatePayload?.options || [];
    assert.equal(opts[0]?.id, 'domain-hypotheses-interview');
    assert.equal(opts[0]?.command, 'npx cortex learn hypotheses interview');

    // audit:solid passes cleanly with valid hypotheses + safety-policy
    const auditPass = runNode(AUDIT_SCRIPT, [], tmpDir);
    assert.equal(auditPass.status, 0, `audit:solid failed unexpectedly:\n${auditPass.stderr}\n${auditPass.stdout}`);
    assert.match(auditPass.stdout, /hypotheses: 1 open \(0 disputed\), safety: observe-only/);

    // explore-session refuses denied route & destructive observe-only action BEFORE invoking agent-browser
    const badStart = runNode(EXPLORE_SCRIPT, ['start', '--url', 'http://localhost:3000/admin/danger'], tmpDir);
    assert.notEqual(badStart.status, 0);
    assert.match(badStart.stderr, /Safety Policy Blocked \(observe-only\): Route '\/admin\/danger' matches deniedRoutes/);

    fs.mkdirSync(path.join(tmpDir, '.exploratory'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.exploratory/live-explore-state.json'), JSON.stringify({
      session: 'explore', activeSession: 'explore', scenarioId: 'test', actor: 'primary', url: 'http://localhost:3000/dashboard', variables: {}, lastSnapshot: '',
    }), 'utf8');
    fs.writeFileSync(path.join(tmpDir, '.exploratory/live-draft-tape.json'), JSON.stringify({
      schemaVersion: '1.0.0', scenarioId: 'test', title: 'Test', baseUrl: 'http://localhost:3000/dashboard', semanticSteps: [], expectedStates: [], networkContracts: [],
    }), 'utf8');
    const badAct = runNode(EXPLORE_SCRIPT, ['act', 'click', 'Delete User'], tmpDir);
    assert.notEqual(badAct.status, 0);
    assert.match(badAct.stderr, /Safety Policy Blocked \(observe-only\)/);

    // Resolve hypothesis + add override + check learn status
    const resCli = runNode(SYNC_SCRIPT, ['learn', 'hypotheses', 'resolve', 'hyp-checkout-zip', '--decision', 'override', '--topic', 'checkout-rules', '--scope', 'route:/checkout-step-one.html'], tmpDir);
    assert.equal(resCli.status, 0, resCli.stderr);
    const statusCli = runNode(SYNC_SCRIPT, ['learn', 'status', '--json'], tmpDir);
    assert.equal(statusCli.status, 0, statusCli.stderr);
    const st = JSON.parse(statusCli.stdout);
    assert.equal(st.hypotheses.open, 0);
    assert.equal(st.safety.mode, 'observe-only');

    // Invalid safety-policy causes audit:solid to fail
    fs.writeFileSync(path.join(tmpDir, '.agents/domain/safety-policy.json'), '{"schemaVersion":"1.0.0","mode":"bad-mode"}', 'utf8');
    const auditFail = runNode(AUDIT_SCRIPT, [], tmpDir);
    assert.notEqual(auditFail.status, 0);
    assert.match(auditFail.stderr, /Exploration Safety Gate/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
