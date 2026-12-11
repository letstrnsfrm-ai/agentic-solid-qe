import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

import {
  isReadOnlyRpcEndpoint,
  isMutatingNetworkContract,
  synthesizeTriLayerExpectedStates,
} from '../lib/oracle-synthesizer.mjs';
import {
  findCorrelatedMutationContract,
  resolvePageDefaultRoute,
  resolveGotoOpenArg,
} from '../lib/compile-oracle-helpers.mjs';
import { detectMutatingApiContracts } from '../explore-session.mjs';
import { buildAuthSetupTemplate } from '../lib/init-scaffolds.mjs';
import { discoverAndSeedLiveShards } from '../orchestrate.mjs';

test('Odoo P1: isReadOnlyRpcEndpoint & isMutatingNetworkContract separate JSON-RPC reads from writes', () => {
  assert.equal(isReadOnlyRpcEndpoint('/web/dataset/call_kw/crm.lead/web_read'), true);
  assert.equal(isReadOnlyRpcEndpoint('/web/dataset/call_kw/crm.lead/get_views'), true);
  assert.equal(isReadOnlyRpcEndpoint('/web/dataset/call_kw/crm.lead/web_read_group'), true);
  assert.equal(isReadOnlyRpcEndpoint('/web/action/load'), true);
  assert.equal(isReadOnlyRpcEndpoint('/mail/data'), true);

  assert.equal(isReadOnlyRpcEndpoint('/web/dataset/call_kw/crm.lead/web_save'), false);
  assert.equal(isReadOnlyRpcEndpoint('/web/dataset/call_kw/sale.order/action_confirm'), false);
  assert.equal(isReadOnlyRpcEndpoint('/api/v1/orders'), false);

  const contracts = [
    { method: 'POST', urlPattern: '/web/action/load', expectedStatus: 200 },
    { method: 'POST', urlPattern: '/web/dataset/call_kw/crm.lead/get_views', expectedStatus: 200 },
    { method: 'POST', urlPattern: '/web/dataset/call_kw/crm.lead/web_save', expectedStatus: 200 },
    { method: 'POST', urlPattern: '/web/dataset/call_kw/crm.lead/web_read', expectedStatus: 200 },
  ];

  assert.equal(isMutatingNetworkContract(contracts[0]), false);
  assert.equal(isMutatingNetworkContract(contracts[2]), true);
  assert.equal(isMutatingNetworkContract(contracts[3]), false);

  const mutating = detectMutatingApiContracts(contracts);
  assert.equal(mutating.length, 1);
  assert.equal(mutating[0].urlPattern, '/web/dataset/call_kw/crm.lead/web_save');

  const tape = {
    scenarioId: 'odoo-crm-create',
    semanticSteps: [
      { stepIndex: 1, action: 'goto', pageRoute: '/odoo/crm', componentCandidate: 'CrmSectionComponent', locatorContract: { strategy: 'url', value: '/odoo/crm' } },
      { stepIndex: 2, action: 'click', pageRoute: '/odoo/crm', componentCandidate: 'CrmSectionComponent', intent: 'click Add', locatorContract: { strategy: 'getByRole', role: 'button', value: 'Add' } },
    ],
    networkContracts: contracts,
    expectedStates: [],
  };
  const states = synthesizeTriLayerExpectedStates(tape);
  const receiptState = states.find((s) => s.targetProperty === 'mutationReceipt');
  assert.ok(receiptState, 'should synthesize correlated mutationReceipt state');
  assert.match(receiptState.description, /web_save/);

  const corr = findCorrelatedMutationContract({ ...tape, expectedStates: states }, 2);
  assert.ok(corr, 'should correlate step 2 to web_save');
  assert.equal(corr.contract.urlPattern, '/web/dataset/call_kw/crm.lead/web_save');
});

test('Odoo P2: resolvePageDefaultRoute and resolveGotoOpenArg prevent DIP Magic String Ban on relative routes', () => {
  const tape = {
    baseUrl: 'http://localhost:8069',
    semanticSteps: [
      { stepIndex: 1, action: 'goto', pageRoute: '/odoo/crm', locatorContract: { strategy: 'url', value: '/odoo/crm' } },
    ],
    expectedStates: [
      { assertionType: 'toHaveURL', expectedValueRef: 'CrmDataBuilder.expectedRoute()' },
    ],
  };
  const defaultRoute = resolvePageDefaultRoute(tape, { targetApp: { baseUrl: 'http://localhost:8069' } });
  assert.equal(defaultRoute, '/odoo/crm');
  assert.equal(resolveGotoOpenArg('/odoo/crm', 'http://localhost:8069', defaultRoute), '');
  assert.equal(resolveGotoOpenArg('/odoo/sales', 'http://localhost:8069', defaultRoute), '/odoo/sales');
  assert.equal(resolveGotoOpenArg('/auth/login', 'http://localhost:8069', '/'), '/auth/login');
});

test('Odoo P3: buildAuthSetupTemplate includes login/user input name fallbacks', () => {
  const tpl = buildAuthSetupTemplate();
  assert.match(tpl, /input\[name="login"\]/);
  assert.match(tpl, /input\[name="user"\]/);
  assert.match(tpl, /username\|email\|login/);
});

test('Odoo P4: discoverAndSeedLiveShards sends .auth cookies and skips auth/utility links', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-odoo-disc-'));
  let seenCookie = '';
  const server = http.createServer((req, res) => {
    seenCookie = String(req.headers.cookie || '');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`
      <html><body>
        <a href="/web/login">Sign In</a>
        <a href="/web/signup">Don't have an account?</a>
        <a href="/web/reset_password">Reset Password</a>
        <a href="/web/database/manager">Manage Databases</a>
        <a href="/odoo/crm">CRM Pipeline</a>
        <a href="/odoo/sales">Sales Orders</a>
      </body></html>
    `);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const origAllow = process.env.CORTEX_ALLOW_PRIVATE_NET;
  process.env.CORTEX_ALLOW_PRIVATE_NET = '1';

  try {
    fs.mkdirSync(path.join(tmpDir, '.auth'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.agents', 'domain', 'shards'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, '.auth', 'admin.json'),
      JSON.stringify({ cookies: [{ name: 'session_id', value: 'odoo_test_sid', domain: '127.0.0.1' }] })
    );
    fs.writeFileSync(
      path.join(tmpDir, '.agents', 'domain', 'domain-memory.md'),
      `# Domain Memory\n- **Base URL:** http://127.0.0.1:${port}\n`
    );

    const disc = await discoverAndSeedLiveShards(tmpDir, { baseUrl: `http://127.0.0.1:${port}` });
    assert.match(seenCookie, /session_id=odoo_test_sid/);
    const routes = disc.createdShards.map((s) => s.route);
    assert.ok(routes.includes('/odoo/crm'), 'should discover /odoo/crm');
    assert.ok(routes.includes('/odoo/sales'), 'should discover /odoo/sales');
    assert.ok(!routes.some((r) => /login|signup|reset_password|database/.test(r)), 'must skip auth/utility links');
  } finally {
    if (origAllow === undefined) delete process.env.CORTEX_ALLOW_PRIVATE_NET;
    else process.env.CORTEX_ALLOW_PRIVATE_NET = origAllow;
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Odoo P5: heal-drift resolves and heals broken locators inside src/pages/*.page.ts', async () => {
  const { analyzeAndHealDrift } = await import('../heal-drift.mjs');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-odoo-heal-page-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'test-results', 'crm-won-fail'), { recursive: true });

    const pageFile = path.join(tmpDir, 'src', 'pages', 'crm-pipeline.page.ts');
    fs.writeFileSync(
      pageFile,
      [
        "import { Locator, Page } from '@playwright/test';",
        'export class CrmPipelinePage {',
        '  readonly wonButton: Locator;',
        '  constructor(private readonly page: Page) {',
        "    this.wonButton = page.getByRole('button', { name: 'Won_DRIFTED', exact: true });",
        '  }',
        '}',
      ].join('\n')
    );
    fs.writeFileSync(
      path.join(tmpDir, 'tests', 'crm.spec.ts'),
      "import { CrmPipelinePage } from '../src/pages/crm-pipeline.page';\nvoid CrmPipelinePage;\n"
    );
    fs.writeFileSync(
      path.join(tmpDir, 'test-results', 'crm-won-fail', 'error-context.md'),
      [
        '# Test info',
        '- Name: crm.spec.ts >> Mark opportunity Won',
        '# Error details',
        "TimeoutError: locator.waitFor: Timeout 10000ms exceeded.",
        "  - waiting for getByRole('button', { name: 'Won_DRIFTED', exact: true }) to be visible",
        '# Page snapshot',
        '```yaml',
        '- main:',
        '  - button "Won"',
        '  - button "Lost"',
        '```',
      ].join('\n')
    );

    const res = analyzeAndHealDrift(tmpDir, { apply: true });
    assert.equal(res.status, 'healed');
    assert.equal(res.componentMatch?.file, 'src/pages/crm-pipeline.page.ts');
    assert.equal(res.componentMatch?.property, 'wonButton');
    const updated = fs.readFileSync(pageFile, 'utf8');
    assert.match(updated, /getByRole\('button', \{ name: 'Won', exact: true \}\)/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Odoo P6: sync-skills registers coverage alias for analyze-coverage.mjs and ontology/infer filters webclient noise', async () => {
  const syncSrc = fs.readFileSync(path.join(process.cwd(), 'scripts', 'sync-skills.mjs'), 'utf8');
  assert.match(syncSrc, /coverage:\s*'analyze-coverage\.mjs'/);

  const inferSrc = fs.readFileSync(path.join(process.cwd(), 'scripts', 'lib', 'ontology', 'infer.mjs'), 'utf8');
  assert.match(inferSrc, /webclient/);
  assert.match(inferSrc, /bus\\\/websocket/);
});

