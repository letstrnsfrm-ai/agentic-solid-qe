import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCloudClient, executeWorkOrder } from '../runner-daemon.mjs';

test('Live Dark Factory Runner Drill: runner-daemon executes goal_execution work order against live HTTP app and posts Verdict + Event', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-live-runner-'));
  const events = [];
  const gates = [];
  const verdicts = [];

  // 1. Live Deployed Target App (staging simulation)
  const targetApp = http.createServer((req, res) => {
    if (req.url === '/checkout') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><h1>Checkout</h1><span data-testid="total">$32.39</span></body></html>');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html><body><h1>Home</h1></body></html>');
  });

  // 2. Mock Cortex Cloud Control Plane
  const cloudApi = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};

    if (req.method === 'POST' && /\/api\/v1\/work-orders\/[^/]+\/events$/.test(req.url || '')) {
      events.push({ url: req.url, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'POST' && /\/api\/v1\/work-orders\/[^/]+\/gates$/.test(req.url || '')) {
      gates.push({ url: req.url, body });
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'POST' && /\/api\/v1\/goal-runs\/[^/]+\/verdict$/.test(req.url || '')) {
      verdicts.push({ url: req.url, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await Promise.all([
    new Promise((resolve) => targetApp.listen(0, '127.0.0.1', resolve)),
    new Promise((resolve) => cloudApi.listen(0, '127.0.0.1', resolve)),
  ]);

  const targetUrl = `http://127.0.0.1:${targetApp.address().port}`;
  const cloudUrl = `http://127.0.0.1:${cloudApi.address().port}`;

  try {
    // Confirm live target app responds cleanly
    const liveProbe = await fetch(`${targetUrl}/checkout`);
    assert.equal(liveProbe.status, 200);
    assert.match(await liveProbe.text(), /\$32\.39/);

    const cloudClient = createCloudClient({ cloudUrl, token: 'cq_live_test_runner_token' });

    // A) Execute live goal_execution work order through runner-daemon.mjs
    const result = await executeWorkOrder({
      workOrder: {
        id: 'wo-live-1',
        type: 'goal_execution',
        squad: 'default',
        branchName: 'cortex/wo-live-1',
        payload: {
          goalId: 'goal-live-checkout',
          goalRunId: 'run-live-1',
          goalSlug: 'goal-live-checkout',
          deployedUrl: targetUrl,
          routes: ['/checkout'],
          oracles: [{ id: 'total-32-39', description: 'Checkout displays $32.39 total', type: 'ui' }],
        },
      },
      runnerId: 'runner-vpc-01',
      cwd: tmpDir,
      cloudClient,
      heartbeatIntervalMs: 0,
    });

    assert.equal(result.outcome, 'completed');
    assert.equal(verdicts.length, 1);
    assert.equal(verdicts[0].body.status, 'passed');
    assert.deepEqual(verdicts[0].body.oraclesVerified, ['total-32-39']);
    assert.ok(events.some((e) => e.body.status === 'running'));
    assert.ok(events.some((e) => e.body.status === 'completed'));

    // B) Verify auth-expired goal_execution parks cleanly via postGate
    const authRes = await executeWorkOrder({
      workOrder: {
        id: 'wo-live-auth',
        type: 'goal_execution',
        squad: 'default',
        payload: {
          goalId: 'goal-live-auth',
          goalRunId: 'run-live-auth',
          goalSlug: 'goal-live-auth',
          deployedUrl: targetUrl,
          routes: ['/checkout'],
          authExpired: true,
        },
      },
      runnerId: 'runner-vpc-01',
      cwd: tmpDir,
      cloudClient,
      heartbeatIntervalMs: 0,
    });

    assert.equal(authRes.outcome, 'waiting_gate');
    assert.equal(authRes.gateId, 'auth-expired');
    assert.equal(gates.length, 1);
    assert.equal(gates[0].body.gateId, 'auth-expired');
  } finally {
    targetApp.close();
    cloudApi.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
