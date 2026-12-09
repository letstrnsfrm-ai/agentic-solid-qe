import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import {
  writeFailureTelemetry,
  readFailureTelemetry,
  extractSignalsFromTraceZip,
  parsePlaywrightJsonReport,
  collectFailureRecords,
} from '../lib/heal-telemetry-ingest.mjs';
import {
  classifyOracleDrift,
  isOracleDriftCategory,
  buildOracleDriftGateOptions,
} from '../lib/heal-oracle-drift.mjs';
import {
  analyzeAndHealDrift,
  classifyFailureRootCause,
  healDriftWithGuardrail,
  runBatchHeal,
  formatCompactHealResult,
} from '../heal-drift.mjs';
import { validateExploreActionTuple } from '../explore-session.mjs';

function makeTempWorkspace(prefix = 'asqe-v57-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Build a minimal valid ZIP archive in memory (method 8 deflate) for testing trace.zip ingestion. */
function buildTestZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.from(content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(8, 8); // deflate
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('v0.57.0 telemetry ingest: writes/reads failure telemetry and extracts HTTP/console signals from trace.zip', () => {
  const dir = makeTempWorkspace();
  try {
    const tracePath = path.join(dir, 'test-results', 'run1', 'trace.zip');
    fs.mkdirSync(path.dirname(tracePath), { recursive: true });
    const zipBuf = buildTestZip([
      {
        name: '0-trace.network',
        content: [
          JSON.stringify({
            type: 'resource-snapshot',
            snapshot: {
              request: { method: 'POST', url: 'http://localhost:3456/api/v3/projects' },
              response: { status: 201 },
            },
          }),
          JSON.stringify({
            type: 'resource-snapshot',
            snapshot: {
              request: { method: 'GET', url: 'http://localhost:3456/api/v3/tasks' },
              response: { status: 500 },
            },
          }),
        ].join('\n'),
      },
      {
        name: '0-trace.trace',
        content: [
          JSON.stringify({ type: 'console', messageType: 'error', text: 'Uncaught TypeError: Cannot read properties of null' }),
          JSON.stringify({ type: 'frame-snapshot', snapshot: { frameUrl: 'http://localhost:3456/boards/42' } }),
        ].join('\n'),
      },
    ]);
    fs.writeFileSync(tracePath, zipBuf);

    const traceSignals = extractSignalsFromTraceZip(tracePath);
    assert.deepEqual(traceSignals.httpStatuses, [201, 500]);
    assert.equal(traceSignals.networkEvents.length, 2);
    assert.equal(traceSignals.consoleErrors.length, 1);
    assert.equal(traceSignals.snapshotUrl, 'http://localhost:3456/boards/42');

    writeFailureTelemetry(dir, {
      runStatus: 'failed',
      failures: [
        {
          specPath: 'tests/projects/projects.spec.ts',
          testTitle: 'creates project',
          errorText: 'Error: expect(page).toHaveURL failed',
          tracePath: 'test-results/run1/trace.zip',
        },
      ],
    });
    const stored = readFailureTelemetry(dir);
    assert.equal(stored.totalFailed, 1);

    const collected = collectFailureRecords(dir);
    assert.equal(collected.length, 1);
    assert.deepEqual(collected[0].httpStatuses, [201, 500]);
    assert.equal(collected[0].consoleErrors.length, 1);
    assert.equal(collected[0].snapshotUrl, 'http://localhost:3456/boards/42');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v0.57.0 telemetry ingest: parses Playwright JSON report fallback cleanly', () => {
  const dir = makeTempWorkspace();
  try {
    const reportPath = path.join(dir, 'test-results', 'results.json');
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(
      reportPath,
      JSON.stringify({
        suites: [
          {
            file: 'tests/tasks/tasks.spec.ts',
            specs: [
              {
                title: 'marks task done',
                tests: [
                  {
                    results: [
                      {
                        status: 'failed',
                        errors: [{ message: "TimeoutError: waiting for getByRole('button', { name: 'Complete' })" }],
                        attachments: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
      'utf8'
    );
    const parsed = parsePlaywrightJsonReport(dir, reportPath);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].specPath, 'tests/tasks/tasks.spec.ts');
    assert.match(parsed[0].errorText, /getByRole/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v0.57.0 Tri-Layer Oracle drift: classifies api/route/aria drift cleanly and blocks regressions/auth', () => {
  // 1. Clean route drift -> Case 10 (gateRequired)
  const routeRes = classifyFailureRootCause({
    errorText: 'Error: expect(page).toHaveURL(expected) failed\nExpected pattern: /\\/projects\\/\\d+/\nReceived string: "http://localhost:3456/boards/42"',
    httpStatuses: [200],
    consoleErrors: [],
    specPath: 'tests/projects/projects.spec.ts',
  });
  assert.equal(routeRes.category, 'route-drift');
  assert.equal(routeRes.gateRequired, true);
  assert.equal(routeRes.oracleDiff.normalizedRoute, '/boards/:id');

  // 2. Redirect to /login is auth-drift, NOT route-drift
  const loginRes = classifyFailureRootCause({
    errorText: 'Error: expect(page).toHaveURL(expected) failed\nReceived string: "http://localhost:3456/login"',
    snapshotUrl: 'http://localhost:3456/login',
    specPath: 'tests/projects/projects.spec.ts',
  });
  assert.equal(loginRes.category, 'auth-drift');

  // 3. Clean MutationReceipt endpoint rename (201 on /api/v3/projects) -> Case 9 api-contract-drift
  const apiRes = classifyFailureRootCause({
    errorText: 'TimeoutError: captureMutationReceipt timed out waiting for POST /api/v2/projects',
    httpStatuses: [201],
    networkEvents: [{ method: 'POST', url: 'http://localhost:3456/api/v3/projects', status: 201 }],
    consoleErrors: [],
    specPath: 'tests/projects/projects.spec.ts',
  });
  assert.equal(apiRes.category, 'api-contract-drift');
  assert.equal(apiRes.gateRequired, true);
  assert.equal(apiRes.oracleDiff.observed, '/api/v3/projects');

  // 4. MutationReceipt returning 500 -> app-regression, NEVER api-contract-drift!
  const api500 = classifyFailureRootCause({
    errorText: 'Error: expect(mutationReceiptStep1.status).toBe(201)\nExpected: 201\nReceived: 500',
    httpStatuses: [500],
    consoleErrors: [],
    specPath: 'tests/projects/projects.spec.ts',
  });
  assert.equal(api500.category, 'app-regression');

  // 5. Clean ARIA snapshot mismatch -> Case 11 aria-snapshot-drift
  const ariaRes = classifyOracleDrift({
    errorText: 'Error: expect(locator).toMatchAriaSnapshot(expected)\n- - heading "Projects" [level=1]\n+ - heading "Workspaces" [level=1]',
    httpStatuses: [200],
    consoleErrors: [],
    specPath: 'tests/projects/projects.spec.ts',
  });
  assert.equal(ariaRes.category, 'aria-snapshot-drift');
  assert.equal(isOracleDriftCategory(ariaRes.category), true);
  assert.equal(buildOracleDriftGateOptions({ rootCause: ariaRes, specPath: 'tests/projects/projects.spec.ts' }).length, 3);
});

test('v0.57.0 Tri-Layer Oracle safety gate: refuses --apply without --accept-contract-drift, patches only when accepted', () => {
  const dir = makeTempWorkspace();
  try {
    fs.mkdirSync(path.join(dir, 'src', 'data'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests', 'projects'), { recursive: true });
    const builderPath = path.join(dir, 'src', 'data', 'project.builder.ts');
    const specPath = path.join(dir, 'tests', 'projects', 'projects.spec.ts');
    fs.writeFileSync(
      builderPath,
      `export class ProjectBuilder {\n  static expectedRoute(): RegExp {\n    return /\\/projects\\/\\d+/;\n  }\n}\n`,
      'utf8'
    );
    fs.writeFileSync(
      specPath,
      `import { ProjectBuilder } from '../../src/data/project.builder';\n// expect(page).toHaveURL(ProjectBuilder.expectedRoute());\n`,
      'utf8'
    );

    const errText =
      'Error: expect(page).toHaveURL(expected) failed\nExpected pattern: /\\/projects\\/\\d+/\nReceived string: "http://localhost:3456/boards/42"';

    // Plain --apply MUST refuse to mutate!
    const blocked = analyzeAndHealDrift(dir, {
      spec: 'tests/projects/projects.spec.ts',
      error: errText,
      httpStatuses: [200],
      apply: true,
    });
    assert.equal(blocked.status, 'gate-required');
    assert.equal(blocked.appliedChanges.length, 0);
    assert.match(fs.readFileSync(builderPath, 'utf8'), /projects/);

    // Explicit --accept-contract-drift patches Builder cleanly!
    const accepted = analyzeAndHealDrift(dir, {
      spec: 'tests/projects/projects.spec.ts',
      error: errText,
      httpStatuses: [200],
      apply: true,
      acceptContractDrift: true,
    });
    assert.equal(accepted.status, 'healed-oracle-drift');
    assert.deepEqual(accepted.appliedChanges, ['src/data/project.builder.ts']);
    assert.match(fs.readFileSync(builderPath, 'utf8'), /boards/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v0.57.0 batch clustering: auth short-circuit, per-cluster transactional rollback, defect dedup, and gated oracle parking', async () => {
  const dir = makeTempWorkspace();
  try {
    fs.mkdirSync(path.join(dir, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests', 'projects'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'tests', 'tasks'), { recursive: true });
    const navComp = path.join(dir, 'src', 'components', 'Nav.component.ts');
    const taskComp = path.join(dir, 'src', 'components', 'Task.component.ts');
    const origNav = `export class NavComponent {\n  readonly createBtn;\n  constructor(page) {\n    this.createBtn = page.getByRole('button', { name: 'New Project' });\n  }\n}\n`;
    const origTask = `export class TaskComponent {\n  readonly saveBtn;\n  constructor(page) {\n    this.saveBtn = page.getByRole('button', { name: 'Save Task' });\n  }\n}\n`;
    fs.writeFileSync(navComp, origNav, 'utf8');
    fs.writeFileSync(taskComp, origTask, 'utf8');
    fs.writeFileSync(path.join(dir, 'tests', 'projects', 'p1.spec.ts'), `import { NavComponent } from '../../src/components/Nav.component';\n`, 'utf8');
    fs.writeFileSync(path.join(dir, 'tests', 'projects', 'p2.spec.ts'), `import { NavComponent } from '../../src/components/Nav.component';\n`, 'utf8');
    fs.writeFileSync(path.join(dir, 'tests', 'tasks', 't1.spec.ts'), `import { TaskComponent } from '../../src/components/Task.component';\n`, 'utf8');

    const navSnap = `- button "Create Project" [ref=e1]\n`;
    const taskSnap = `- button "Save Changes" [ref=e2]\n`;

    // 1. Auth short-circuit test
    const authBatch = await runBatchHeal(dir, {
      apply: true,
      records: [
        { specPath: 'tests/projects/p1.spec.ts', testTitle: 't1', errorText: 'HTTP 401 Unauthorized', httpStatuses: [401] },
        { specPath: 'tests/tasks/t1.spec.ts', testTitle: 't2', errorText: "TimeoutError: waiting for getByRole('button', { name: 'Save Task' })", snapshotText: taskSnap },
      ],
    });
    assert.equal(authBatch.status, 'auth-refresh-required');
    assert.equal(authBatch.authShortCircuit, true);
    assert.equal(fs.readFileSync(taskComp, 'utf8'), origTask);

    // 2. Multi-cluster batch: 5 failures -> 4 clusters (C1 shared Nav heals, C2 Task rolls back, C3 route-drift gates, C4 500 logs 1 defect)
    const records = [
      { specPath: 'tests/projects/p1.spec.ts', testTitle: 'nav1', errorText: "TimeoutError: waiting for getByRole('button', { name: 'New Project' })", snapshotText: navSnap },
      { specPath: 'tests/projects/p2.spec.ts', testTitle: 'nav2', errorText: "TimeoutError: waiting for getByRole('button', { name: 'New Project' })", snapshotText: navSnap },
      { specPath: 'tests/tasks/t1.spec.ts', testTitle: 'task1', errorText: "TimeoutError: waiting for getByRole('button', { name: 'Save Task' })", snapshotText: taskSnap },
      { specPath: 'tests/projects/p1.spec.ts', testTitle: 'route1', errorText: 'Error: expect(page).toHaveURL failed\nExpected pattern: /\\/projects\\/\\d+/\nReceived string: "http://localhost:3456/boards/42"', httpStatuses: [200] },
      { specPath: 'tests/tasks/t1.spec.ts', testTitle: 'bug1', errorText: 'HTTP 500 Internal Server Error on /api/v2/tasks', httpStatuses: [500] },
    ];

    const dry = await runBatchHeal(dir, { apply: false, records });
    assert.equal(dry.totalFailures, 5);
    assert.equal(dry.totalClusters, 4);
    assert.equal(dry.pendingGates.length, 1);
    const compactText = formatCompactHealResult(dry);
    assert.match(compactText, /failures=5 \| clusters=4/);
    assert.match(compactText, /GATE_OPTIONS/);

    const applied = await runBatchHeal(dir, {
      apply: true,
      verifyAffected: true,
      records,
      verifyFn: async ({ applied: res }) => {
        // Nav heals cleanly; Task fails verification and must roll back independently!
        const touched = (res.appliedChanges || []).join(',');
        return { ok: touched.includes('Nav.component.ts') };
      },
    });
    assert.equal(applied.healedClusters, 1);
    assert.equal(applied.rolledBackClusters, 1);
    assert.equal(applied.defectClusters, 1);
    assert.equal(applied.pendingGates.length, 1);
    assert.equal(applied.status, 'partial-waiting-gate');
    // Nav stayed healed, Task rolled back to exact original!
    assert.match(fs.readFileSync(navComp, 'utf8'), /Create Project/);
    assert.equal(fs.readFileSync(taskComp, 'utf8'), origTask);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v0.57.0 explore ergonomics: type action validates cleanly for debounced comboboxes', () => {
  const parsed = validateExploreActionTuple(['type', '@e7', 'qacolleague']);
  assert.equal(parsed.action, 'type');
  assert.equal(parsed.interpolatedTarget, '@e7');
  assert.equal(parsed.interpolatedVal, 'qacolleague');
});
