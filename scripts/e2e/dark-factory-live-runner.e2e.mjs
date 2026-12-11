import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCloudClient, executeWorkOrder } from '../runner-daemon.mjs';
import { defaultPolicyForMode } from '../lib/dark-factory/autonomy-governor.mjs';

test('Live Dark Factory Runner Drill: verifies live HTTP oracle, fails on wrong total ($999.99), fails closed without verifier, and parks in guided mode', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-live-runner-'));
  const events = [];
  const gates = [];
  const verdicts = [];
  let renderedTotal = '$32.39';

  // 1. Live Deployed Target App (supports injecting a real calculation bug)
  const targetApp = http.createServer((req, res) => {
    if (req.url === '/checkout') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<html><body><h1>Checkout</h1><span data-testid="total">${renderedTotal}</span></body></html>`);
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

  // Real HTTP oracle verifier: fetches deployedUrl + route and asserts oracle.expected on every soak run
  const liveHttpVerifier = async ({ workOrder, policy }) => {
    const { deployedUrl, routes, oracles = [] } = workOrder.payload;
    let passedRuns = 0;
    const verified = new Set();
    const defects = [];
    for (let i = 0; i < policy.soakRuns; i += 1) {
      const resp = await fetch(`${deployedUrl}${routes[0]}`);
      const html = await resp.text();
      let runOk = resp.status === 200;
      for (const o of oracles) {
        if (o.expected && !html.includes(o.expected)) {
          runOk = false;
          if (!defects.includes(`defects/DEFECT-${o.id}.md`)) defects.push(`defects/DEFECT-${o.id}.md`);
        } else {
          verified.add(o.id);
        }
      }
      if (runOk) passedRuns += 1;
    }
    return {
      solidPassed: true,
      typecheckPassed: true,
      oraclesVerified: defects.length === 0 ? [...verified] : [],
      defectsFiled: defects,
      repeatSummary: {
        totalRuns: policy.soakRuns,
        passedRuns,
        failedRuns: policy.soakRuns - passedRuns,
        flakyCount: 0,
      },
      tokenUsed: 420,
    };
  };

  try {
    const cloudClient = createCloudClient({ cloudUrl, token: 'cq_live_test_runner_token' });
    const baseWorkOrder = {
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
        oracles: [{ id: 'total-32-39', description: 'Checkout displays $32.39 total', type: 'ui', expected: '$32.39' }],
      },
    };

    // A) Fail closed when no verifyGoalRunner is supplied
    const unverifiedRes = await executeWorkOrder({
      workOrder: baseWorkOrder,
      runnerId: 'runner-vpc-01',
      cwd: tmpDir,
      cloudClient,
      heartbeatIntervalMs: 0,
    });
    assert.equal(unverifiedRes.outcome, 'failed');
    assert.equal(verdicts.at(-1).body.status, 'quarantined');
    assert.deepEqual(verdicts.at(-1).body.oraclesVerified, []);

    // B) Live target app returns $32.39 -> real HTTP verifier passes 3/3 soak
    const passRes = await executeWorkOrder({
      workOrder: baseWorkOrder,
      runnerId: 'runner-vpc-01',
      cwd: tmpDir,
      cloudClient,
      heartbeatIntervalMs: 0,
      verifyGoalRunner: liveHttpVerifier,
    });
    assert.equal(passRes.outcome, 'completed');
    assert.equal(verdicts.at(-1).body.status, 'passed');
    assert.deepEqual(verdicts.at(-1).body.oraclesVerified, ['total-32-39']);

    // C) Negative test: inject bug ($999.99) -> MUST fail & file defect (never false green!)
    renderedTotal = '$999.99';
    const bugRes = await executeWorkOrder({
      workOrder: baseWorkOrder,
      runnerId: 'runner-vpc-01',
      cwd: tmpDir,
      cloudClient,
      heartbeatIntervalMs: 0,
      verifyGoalRunner: liveHttpVerifier,
    });
    assert.equal(bugRes.outcome, 'failed');
    assert.equal(verdicts.at(-1).body.status, 'defect_found');
    assert.deepEqual(verdicts.at(-1).body.oraclesVerified, []);
    assert.ok(verdicts.at(-1).body.defectsFiled.includes('defects/DEFECT-total-32-39.md'));

    // D) Guided mode parks cleanly as waiting_gate via postGate (never fails)
    const guidedRes = await executeWorkOrder({
      workOrder: { ...baseWorkOrder, id: 'wo-live-guided' },
      runnerId: 'runner-vpc-01',
      cwd: tmpDir,
      cloudClient,
      heartbeatIntervalMs: 0,
      policyOverride: defaultPolicyForMode('guided'),
      verifyGoalRunner: liveHttpVerifier,
    });
    assert.equal(guidedRes.outcome, 'waiting_gate');
    assert.ok(gates.some((g) => g.url.includes('wo-live-guided')));

    // E) Auth-expired parks cleanly as waiting_gate
    const authRes = await executeWorkOrder({
      workOrder: {
        ...baseWorkOrder,
        id: 'wo-live-auth',
        payload: { ...baseWorkOrder.payload, authExpired: true },
      },
      runnerId: 'runner-vpc-01',
      cwd: tmpDir,
      cloudClient,
      heartbeatIntervalMs: 0,
    });
    assert.equal(authRes.outcome, 'waiting_gate');
    assert.equal(authRes.gateId, 'auth-expired');
    assert.ok(events.some((e) => e.body.status === 'completed'));
  } finally {
    targetApp.close();
    cloudApi.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
