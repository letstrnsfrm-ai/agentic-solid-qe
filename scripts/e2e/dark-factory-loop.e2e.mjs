import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { executeGoalWorkOrder } from '../lib/dark-factory/goal-executor.mjs';
import { defaultPolicyForMode } from '../lib/dark-factory/autonomy-governor.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

test('Phase 4 E2E: HTTP Goal submission -> Runner claim -> Headless Goal Executor -> Verdict posted back to Cloud', async () => {
  const workQueue = [];
  const recordedVerdicts = [];

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};

    if (req.method === 'POST' && req.url === '/api/v1/goals') {
      const wo = {
        id: 'wo-goal-001',
        type: 'goal_execution',
        squad: 'default',
        payload: {
          goalId: 'goal-uuid-1',
          goalRunId: 'run-uuid-1',
          goalSlug: body.slug,
          deployedUrl: body.targetUrl,
          routes: body.routes,
          oracles: body.oracles,
        },
      };
      workQueue.push(wo);
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ workOrder: wo }));
      return;
    }

    if (req.method === 'POST' && req.url === '/api/v1/runners/claim') {
      const next = workQueue.shift() || null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ workOrder: next }));
      return;
    }

    if (req.method === 'POST' && req.url?.startsWith('/api/v1/goal-runs/') && req.url.endsWith('/verdict')) {
      recordedVerdicts.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. User submits Goal via HTTP
    const createRes = await fetch(`${baseUrl}/api/v1/goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'goal-checkout-tax-integrity',
        targetUrl: 'https://www.saucedemo.com',
        routes: ['/checkout-step-two.html'],
        oracles: [{ id: 'tax-total-exact', description: 'Total includes 8% tax', type: 'ui' }],
      }),
    });
    assert.equal(createRes.status, 201);

    // 2. VPC Runner claims work order
    const claimRes = await fetch(`${baseUrl}/api/v1/runners/claim`, { method: 'POST' });
    const { workOrder } = await claimRes.json();
    assert.equal(workOrder.id, 'wo-goal-001');

    // 3. Headless Goal Executor runs under Dark policy & posts Verdict back to Cloud
    const result = await executeGoalWorkOrder({
      rootDir: REPO_ROOT,
      workOrder,
      policyOverride: defaultPolicyForMode('dark'),
      dryRun: true,
      cloudClient: {
        postVerdict: async (runId, payload) => {
          const r = await fetch(`${baseUrl}/api/v1/goal-runs/${runId}/verdict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          assert.equal(r.status, 200);
        },
      },
    });

    assert.equal(result.ok, true);
    assert.equal(result.decision, 'AUTO_APPROVE');
    assert.ok(['SPEC_REUSE', 'RESUME_EXPLORE'].includes(result.reuseTier), `Unexpected reuseTier: ${result.reuseTier}`);
    assert.equal(result.verdict.autoMergeEligible, true);
    assert.equal(recordedVerdicts.length, 1);
    assert.equal(recordedVerdicts[0].status, 'passed');
    assert.deepEqual(recordedVerdicts[0].oraclesVerified, ['tax-total-exact']);
  } finally {
    server.close();
  }
});
