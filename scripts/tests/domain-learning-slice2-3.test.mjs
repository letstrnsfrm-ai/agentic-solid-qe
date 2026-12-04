#!/usr/bin/env node
/**
 * Modular test suite for Domain-Learning Slices 2 & 3:
 *   1. Watch distillation, HAR parsing, live notes, v1 tape & mocked Playwright watch
 *   2. Gray-box OpenAPI (JSON + YAML) & Markdown/PRD ingestion + security gates
 *   3. Day-2 contradiction feedback loop (heal-drift, triage, runtime-anomalies)
 *   4. Full E2E Slices 1-3 lifecycle + audit:solid verification
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  distillWatchTrace,
  inferJsonShape,
  normalizeApiPathPattern,
  parseHarToWatchTrace,
} from '../lib/domain-learning/watch-distill.mjs';
import {
  ACTIVE_WATCH_STATE_REL,
  appendWatchNote,
  startWatchSession,
} from '../lib/domain-learning/watch-session.mjs';
import {
  extractDomainFromOpenApi,
  parseOpenApiDocument,
  parseSimpleYaml,
} from '../lib/domain-learning/openapi-parser.mjs';
import {
  extractDomainFromMarkdown,
  ingestDomainSources,
} from '../lib/domain-learning/graybox-ingest.mjs';
import {
  buildContradictionGateOptions,
  ingestRuntimeAnomalies,
} from '../lib/domain-learning/feedback-loop.mjs';
import { loadHypotheses, validateHypothesesDoc } from '../lib/domain-learning/hypotheses-store.mjs';
import { loadOntology, validateOntology } from '../lib/ontology.mjs';
import { validateTapeObject } from '../validate-tapes.mjs';
import { analyzeAndHealDrift, formatCompactHealResult } from '../heal-drift.mjs';
import { buildOrchestrationBlueprint } from '../orchestrate.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(__filename), '../..');
const SYNC_SCRIPT = path.join(REPO_ROOT, 'scripts/sync-skills.mjs');
const AUDIT_SCRIPT = path.join(REPO_ROOT, 'scripts/audit-solid.mjs');
const HEAL_SCRIPT = path.join(REPO_ROOT, 'scripts/heal-drift.mjs');

function runNode(scriptPath, args = [], cwd = REPO_ROOT) {
  return spawnSync(process.execPath, [scriptPath, ...args], { cwd, encoding: 'utf8' });
}
function makeTempDir(prefix = 'asqe-dl-s23-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}
function writeFile(rootDir, relPath, content) {
  const abs = path.join(rootDir, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

function sampleHarObject() {
  const jsonHdr = [{ name: 'content-type', value: 'application/json' }];
  const entry = (method, url, status, reqObj, resObj, t) => ({
    startedDateTime: `2026-12-03T10:00:0${t}Z`,
    _resourceType: 'fetch',
    request: {
      method,
      url,
      headers: jsonHdr,
      ...(reqObj ? { postData: { mimeType: 'application/json', text: JSON.stringify(reqObj) } } : {}),
    },
    response: {
      status,
      headers: jsonHdr,
      content: { mimeType: 'application/json', text: resObj ? JSON.stringify(resObj) : '' },
    },
  });
  return {
    log: {
      version: '1.2',
      entries: [
        entry('GET', 'https://app.test/api/orders', 200, null, [{ id: '1', status: 'draft', total: 25 }], 1),
        entry('POST', 'https://app.test/api/orders', 201, { title: 'qe-syn-o1', customerEmail: 'alice@example.com' }, { id: '2', status: 'draft' }, 2),
        entry('POST', 'https://app.test/api/orders/2/approve', 403, {}, { error: 'Supervisor role required' }, 3),
        entry('POST', 'https://app.test/api/orders/2/export', 500, {}, { error: 'Export service error' }, 4),
        entry('DELETE', 'https://app.test/api/orders/2', 204, null, null, 5),
      ],
    },
  };
}

const SAMPLE_OPENAPI_YAML = `
openapi: "3.0.3"
info:
  title: Invoices API
  version: "1.0.0"
servers:
  - url: https://staging.app.test/api
components:
  schemas:
    Invoice:
      type: object
      required:
        - id
        - status
      properties:
        id:
          type: string
        status:
          type: string
          enum:
            - draft
            - submitted
            - approved
        customerEmail:
          type: string
          format: email
paths:
  /invoices:
    get:
      summary: List invoices
      responses:
        "200":
          description: OK
    post:
      summary: Create invoice
      responses:
        "201":
          description: Created
  /invoices/{id}:
    get:
      summary: Get invoice
      responses:
        "200":
          description: OK
    delete:
      summary: Delete synthetic invoice
      responses:
        "204":
          description: Deleted
  /invoices/{id}/approve:
    post:
      summary: Approve invoice
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: "#/components/schemas/Invoice"
      responses:
        "200":
          description: Approved
        "403":
          description: Forbidden for non-approvers
        "409":
          description: Invalid state transition
`;

test('1. Watch distillation, HAR parsing, live notes, v1 tape & mocked Playwright watch', async () => {
  assert.equal(normalizeApiPathPattern('https://app.test/api/v1/orders/550e8400-e29b-41d4-a716-446655440000?tab=items'), '/api/v1/orders/{id}');
  assert.equal(normalizeApiPathPattern('https://app.test/api/users/507f1f77bcf86cd799439011/profile'), '/api/users/{id}/profile');
  assert.equal(normalizeApiPathPattern('/api/invoices/4299/approve'), '/api/invoices/{id}/approve');

  const shape = inferJsonShape({
    id: 'ord_1', status: 'pending', customerEmail: 'alice@example.com', ssnLast4: '1234',
    password: 'super-secret-password', apiKey: 'ak_live_987654', accessToken: 'tok_secret_value', total: 49.5,
  });
  assert.equal(shape.stateHint, 'pending');
  assert.equal(shape.properties.find((p) => p.name === 'customerEmail')?.pii, true);
  assert.equal(shape.properties.find((p) => p.name === 'ssnLast4')?.pii, true);
  const shapeStr = JSON.stringify(shape);
  for (const leak of ['alice@example.com', '1234', 'super-secret-password', 'ak_live_987654', 'tok_secret_value']) {
    assert.ok(!shapeStr.includes(leak), `Shape leaked sensitive literal: ${leak}`);
  }
  assert.ok(!shape.properties.some((p) => /password|apikey|accesstoken/i.test(p.name)), 'Secret keys should be stripped');

  const tmpDir = makeTempDir('asqe-dl-watch-');
  try {
    const parsedTrace = parseHarToWatchTrace(sampleHarObject());
    parsedTrace.routes = ['/orders'];
    parsedTrace.interactions = [
      { type: 'click', target: 'New Order', route: '/orders' },
      { type: 'fill', target: 'Order Title', value: 'qe-syn-o1', route: '/orders' },
    ];
    parsedTrace.notes = [{ kind: 'rule', text: '/protect seed-ord-001 from staging edits', entity: 'Order', route: '/orders' }];
    const distilled = distillWatchTrace(tmpDir, parsedTrace, { scenarioId: 'show-me', emitTape: true });
    assert.ok(distilled.ontologyPatch.entities.length >= 1, 'Expected distilled entity');
    assert.ok(distilled.ontologyPatch.actions.length >= 1, 'Expected distilled actions');
    assert.ok(distilled.seederRecipes.length >= 1, 'Expected POST+DELETE seeder recipe');
    assert.ok(distilled.hypotheses.some((h) => /403|forbidden/i.test(JSON.stringify(h))), 'Expected 403 hypothesis');
    assert.ok(distilled.hypotheses.some((h) => /500|server/i.test(JSON.stringify(h))), 'Expected 500 hypothesis');
    assert.ok(
      distilled.hypotheses.some((h) => h.proposedPatch?.target === 'ontology-env-contract') ||
        Boolean(distilled.ontologyPatch.environmentContract),
      'Expected /protect note to produce env-contract hypothesis or patch'
    );
    assert.ok(distilled.draftTape, 'Expected schema-valid draft v1 tape');
    const tapeErrors = validateTapeObject(distilled.draftTape, 'show-me.json', { ontology: distilled.ontologyPatch });
    assert.deepEqual(tapeErrors, [], `Draft tape validation failed: ${tapeErrors.join('; ')}`);

    const noteRes = appendWatchNote(tmpDir, { text: 'Never approve draft orders', kind: 'rule', entity: 'Order', route: '/orders' });
    assert.equal(noteRes.ok, true);
    assert.equal(noteRes.totalPendingNotes, 1);
    assert.ok(fs.existsSync(path.join(tmpDir, ACTIVE_WATCH_STATE_REL)));

    const routeEvents = [];
    let routeHandler = null;
    let watchBinding = null;
    const pageListeners = {};
    const context = {
      route: async (_pat, fn) => { routeHandler = fn; },
      exposeBinding: async (name, fn) => { if (name === '__cortexWatchEvent') watchBinding = fn; },
      addInitScript: async () => {},
      newPage: async () => ({
        on: (ev, cb) => { pageListeners[ev] = cb; },
        url: () => 'https://app.test/orders',
        close: async () => {},
        goto: async (url) => {
          pageListeners.framenavigated?.({ parentFrame: () => null, url: () => url });
          if (routeHandler) {
            const mk = (method, u) => ({
              request: () => ({ method: () => method, url: () => u }),
              abort: async () => { routeEvents.push(`abort:${method}`); },
              continue: async () => { routeEvents.push(`continue:${method}`); },
            });
            await routeHandler(mk('POST', 'https://app.test/api/orders'));
            await routeHandler(mk('GET', 'https://app.test/api/orders'));
          }
          if (watchBinding) {
            await watchBinding({ page: {} }, { type: 'click', target: 'Create Order', route: '/orders' });
          }
          await pageListeners.response?.({
            url: () => 'https://app.test/api/orders',
            status: () => 200,
            headers: () => ({ 'content-type': 'application/json' }),
            request: () => ({ method: () => 'GET', url: () => 'https://app.test/api/orders', resourceType: () => 'fetch', postData: () => null }),
            json: async () => [{ id: '101', status: 'draft' }],
          });
        },
      }),
      close: async () => {},
    };
    const watchRes = await startWatchSession(tmpDir, {
      url: 'https://app.test/orders', persona: 'analyst', safetyMode: 'observe-only', enforceSafety: true,
      scenarioId: 'live-watch', emitTape: true, applyOntology: true, applyHypotheses: true,
      playwrightLoader: async () => ({
        chromium: { launch: async () => ({ newContext: async () => context, on: () => {}, close: async () => {} }) },
      }),
    });
    assert.equal(watchRes.ok, true);
    assert.ok(routeHandler, 'Expected safety route handler attached to context');
    assert.deepEqual(routeEvents, ['abort:POST', 'continue:GET']);
    assert.ok(watchRes.trace.notes.some((n) => n.text.includes('Never approve draft orders')));
    assert.equal(fs.existsSync(path.join(tmpDir, ACTIVE_WATCH_STATE_REL)), false, 'Watch state should be cleaned up');
    assert.ok(loadOntology(tmpDir).exists);
    assert.ok(loadHypotheses(tmpDir).exists);
    assert.deepEqual(validateTapeObject(watchRes.draftTape, 'live-watch.json', { ontology: watchRes.ontologyPatch }), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. Gray-box OpenAPI (JSON + YAML), Markdown/PRD ingestion & symlink/secret rejection', () => {
  const parsedYaml = parseSimpleYaml(SAMPLE_OPENAPI_YAML);
  assert.equal(parsedYaml.openapi, '3.0.3');
  const yamlExtracted = extractDomainFromOpenApi(
    parseOpenApiDocument(SAMPLE_OPENAPI_YAML, 'docs/invoices.yaml'),
    { sourceFile: 'docs/invoices.yaml' }
  );
  const invEntity = yamlExtracted.ontologyPatch.entities.find((e) => e.id === 'Invoice');
  assert.ok(invEntity, 'Expected Invoice entity from OpenAPI YAML');
  assert.equal(invEntity.provenance?.confidence, 'observed');
  assert.deepEqual(invEntity.states, ['draft', 'submitted', 'approved']);
  assert.equal(invEntity.properties.find((p) => p.name === 'customerEmail')?.pii, true);
  assert.ok(yamlExtracted.ontologyPatch.entities.every((e) => e.provenance?.confidence !== 'confirmed'));
  const seeder = yamlExtracted.ontologyPatch.environmentContract?.seederRecipes?.find((r) => r.entity === 'Invoice');
  assert.equal(seeder?.createEndpoint?.method, 'POST');
  assert.equal(seeder?.teardownEndpoint?.method, 'DELETE');
  assert.ok(yamlExtracted.hypotheses.some((h) => h.kind === 'transition'));
  assert.ok(yamlExtracted.hypotheses.some((h) => /403|forbidden/i.test(JSON.stringify(h))));
  assert.ok(yamlExtracted.hypotheses.some((h) => /409|conflict/i.test(JSON.stringify(h))));

  const jsonExtracted = extractDomainFromOpenApi(
    parseOpenApiDocument(JSON.stringify(parsedYaml), 'docs/invoices.json'),
    { sourceFile: 'docs/invoices.json' }
  );
  assert.equal(jsonExtracted.ontologyPatch.entities[0]?.provenance?.confidence, 'observed');
  assert.deepEqual(jsonExtracted.ontologyPatch.entities[0]?.states, ['draft', 'submitted', 'approved']);

  const mdHyps = extractDomainFromMarkdown(`
# Invoice Lifecycle
Invoice transitions through \`draft -> submitted -> approved\`.
- Managers MUST approve invoices above 1000 before export.
- NEVER delete approved invoices in shared staging; seed records starting with \`seed-\` are protected.
  `, { sourceFile: 'docs/prd.md' });
  assert.ok(mdHyps.length >= 2, 'Expected hypotheses extracted from PRD markdown');

  const tmpDir = makeTempDir('asqe-dl-ingest-');
  try {
    writeFile(tmpDir, 'docs/invoices.yaml', SAMPLE_OPENAPI_YAML);
    writeFile(tmpDir, 'docs/prd.md', 'Invoice follows `draft -> submitted -> approved`.\nMUST require approval.\n');
    writeFile(tmpDir, 'docs/traffic.har', JSON.stringify(sampleHarObject()));

    const cliRes = runNode(SYNC_SCRIPT, [
      'learn', 'ingest', '--openapi', 'docs/invoices.yaml', '--docs', 'docs/prd.md', '--har', 'docs/traffic.har',
      '--apply-ontology', '--apply-hypotheses', '--json',
    ], tmpDir);
    assert.equal(cliRes.status, 0, cliRes.stderr);
    assert.equal(JSON.parse(cliRes.stdout).ok, true);
    const ont = loadOntology(tmpDir);
    assert.equal(ont.exists, true);
    assert.equal(validateOntology(ont.ontology, { rootDir: tmpDir, checkSrcSymbols: false }).valid, true);
    const hyps = loadHypotheses(tmpDir);
    assert.equal(hyps.exists, true);
    assert.equal(validateHypothesesDoc(hyps.doc).valid, true);

    fs.symlinkSync(path.join(tmpDir, 'docs/invoices.yaml'), path.join(tmpDir, 'docs/link.yaml'));
    assert.throws(() => ingestDomainSources(tmpDir, { openapiPaths: ['docs/link.yaml'] }), /symlink/i);
    assert.throws(
      () => parseOpenApiDocument('openapi: "3.0.0"\ninfo:\n  title: Bad\n  description: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.sig123456\npaths: {}\n'),
      /Security Error|secret/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('3. Day-2 contradiction feedback loop (heal-drift, triage & runtime anomalies)', () => {
  const repoHypPath = path.join(REPO_ROOT, '.agents/domain/hypotheses.json');
  const hadRepoHyp = fs.existsSync(repoHypPath);
  const repoHeal = analyzeAndHealDrift(REPO_ROOT, {
    spec: 'tests/e2e-checkout.spec.ts',
    error: 'AssertionError: expect(Confirmation).toBeVisible() failed: received HTTP 500 Internal Server Error',
    apply: false,
  });
  assert.equal(repoHeal.rootCause?.category, 'app-regression');
  assert.equal(repoHeal.ontologyContext?.contradiction?.persisted, false);
  assert.equal(fs.existsSync(repoHypPath), hadRepoHyp);

  const tmpDir = makeTempDir('asqe-dl-fb-');
  try {
    assert.equal(runNode(SYNC_SCRIPT, ['init', tmpDir, '--demo'], REPO_ROOT).status, 0);
    const ontPath = path.join(tmpDir, '.agents/domain/ontology.json');
    fs.copyFileSync(path.join(REPO_ROOT, '.agents/domain/ontology.json'), ontPath);
    const ontBefore = fs.readFileSync(ontPath, 'utf8');

    const healRes = analyzeAndHealDrift(tmpDir, {
      spec: 'tests/e2e-checkout.spec.ts',
      error: 'Error: expect(OrderConfirmation).toBeVisible() failed — received HTTP 500 Internal Server Error',
      apply: false,
      recordContradiction: true,
    });
    assert.equal(healRes.rootCause?.category, 'app-regression');
    assert.equal(healRes.ontologyContext?.contradiction?.persisted, true);
    assert.equal(healRes.ontologyContext?.contradiction?.entity, 'Order');
    assert.equal(fs.readFileSync(ontPath, 'utf8'), ontBefore, 'Ontology must stay untouched on contradiction');
    assert.match(formatCompactHealResult(healRes), /^DISPUT\s+\|/m);

    const hyps = loadHypotheses(tmpDir).doc?.hypotheses || [];
    assert.ok(hyps.find((h) => h.status === 'disputed' && JSON.stringify(h).includes('inv-order-confirmation-shown')));
    assert.equal(buildOrchestrationBlueprint(tmpDir).nextAction?.gatePayload?.options?.[0]?.id, 'domain-hypotheses-interview');

    const locHeal = analyzeAndHealDrift(tmpDir, {
      spec: 'tests/e2e-checkout.spec.ts',
      error: 'TimeoutError: locator(\'[data-test="finish"]\') waiting for element to be visible',
      apply: false,
      recordContradiction: true,
    });
    assert.equal(locHeal.rootCause?.category, 'locator-drift');
    assert.ok(!locHeal.ontologyContext?.contradiction?.triggered);

    const anomList = [
      { kind: 'http-5xx', message: 'POST /api/checkout -> 503', url: 'https://app.test/checkout-step-two.html' },
      { kind: 'pageerror', message: 'TypeError: Cannot read total of undefined', url: 'https://app.test/cart.html' },
    ];
    const directAnom = ingestRuntimeAnomalies(tmpDir, anomList, { record: false, dryRun: true });
    assert.equal(directAnom.ok, true);
    assert.equal(directAnom.count, 2);

    writeFile(tmpDir, 'reports/runtime-anomalies.json', JSON.stringify(anomList));
    const triageAnom = runNode(SYNC_SCRIPT, ['triage', '--from-anomalies', 'reports/runtime-anomalies.json', '--json'], tmpDir);
    assert.equal(triageAnom.status, 0, triageAnom.stderr);
    assert.ok(JSON.parse(triageAnom.stdout).recordedCount >= 1);

    assert.equal(
      runNode(SYNC_SCRIPT, ['triage', '--dispute', 'Checkout allows empty ZIP on digital orders', '--entity', 'Order', '--route', '/checkout-step-one.html', '--json'], tmpDir).status,
      0
    );
    const learnFb = runNode(SYNC_SCRIPT, ['learn', 'feedback', '--dispute', 'Discount stacking fails on tax-exempt cart', '--entity', 'Cart', '--json'], tmpDir);
    assert.equal(learnFb.status, 0, learnFb.stderr);
    const fbJson = JSON.parse(learnFb.stdout);
    assert.deepEqual(fbJson.resolutionOptions.map((o) => o.decision).sort(), ['confirm', 'defect', 'override']);
    assert.equal(buildContradictionGateOptions(fbJson.hypothesis.id, { entity: 'Cart', route: '/cart.html' }).length, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('4. Full E2E Slices 1-3 lifecycle + audit:solid zero violations', () => {
  const tmpDir = makeTempDir('asqe-dl-e2e-');
  try {
    assert.equal(runNode(SYNC_SCRIPT, ['init', tmpDir, '--demo'], REPO_ROOT).status, 0);
    assert.equal(runNode(SYNC_SCRIPT, ['learn', 'safety', 'init', '--mode', 'observe-only'], tmpDir).status, 0);

    writeFile(tmpDir, 'docs/invoices.yaml', SAMPLE_OPENAPI_YAML);
    writeFile(tmpDir, 'docs/prd.md', 'Invoice follows `draft -> submitted -> approved`.\nMUST require approval.\n');
    const ingestRes = runNode(SYNC_SCRIPT, [
      'learn', 'ingest', '--openapi', 'docs/invoices.yaml', '--docs', 'docs/prd.md',
      '--apply-ontology', '--apply-hypotheses', '--json',
    ], tmpDir);
    assert.equal(ingestRes.status, 0, ingestRes.stderr);

    const intRes = runNode(SYNC_SCRIPT, ['learn', 'hypotheses', 'interview', '--json'], tmpDir);
    assert.equal(intRes.status, 0, intRes.stderr);
    const intJson = JSON.parse(intRes.stdout);
    assert.ok(intJson.items.length >= 1, 'Expected open hypotheses for interview');

    const confRes = runNode(SYNC_SCRIPT, ['learn', 'hypotheses', 'resolve', intJson.items[0].id, '--decision', 'confirm', '--by', 'qa-lead', '--json'], tmpDir);
    assert.equal(confRes.status, 0, confRes.stderr);

    const healCli = runNode(HEAL_SCRIPT, [
      '--spec', 'tests/e2e-checkout.spec.ts',
      '--error', 'Error: expect(OrderConfirmation).toBeVisible() failed: HTTP 500 Internal Server Error',
      '--record-contradiction',
    ], tmpDir);
    assert.equal(healCli.status, 0, healCli.stderr);

    const listDisp = runNode(SYNC_SCRIPT, ['learn', 'hypotheses', 'list', '--status', 'disputed', '--json'], tmpDir);
    assert.equal(listDisp.status, 0, listDisp.stderr);
    const dispList = JSON.parse(listDisp.stdout);
    assert.ok(dispList.hypotheses.length >= 1, 'Expected disputed hypothesis from heal-drift CLI');
    const ovRes = runNode(SYNC_SCRIPT, [
      'learn', 'hypotheses', 'resolve', dispList.hypotheses[0].id,
      '--decision', 'override', '--note', 'Staging payment gateway returns 503 during nightly window', '--json',
    ], tmpDir);
    assert.equal(ovRes.status, 0, ovRes.stderr);

    const auditRes = runNode(AUDIT_SCRIPT, [], tmpDir);
    assert.equal(auditRes.status, 0, `audit:solid failed:\n${auditRes.stderr}\n${auditRes.stdout}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
