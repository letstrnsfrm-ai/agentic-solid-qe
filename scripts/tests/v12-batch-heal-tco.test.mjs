import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clusterFailureRecords,
  formatCompactBatchHealResult,
} from '../lib/heal-batch-cluster.mjs';

test('v1.2 batch-heal TCO: deduplicates identical failure signatures before analyzeRecord', () => {
  const records = [];
  for (let i = 0; i < 23; i++) {
    records.push({
      specPath: 'tests/recipes.spec.ts',
      testTitle: `Recipe drift test ${i}`,
      errorText: "TimeoutError: waiting for getByRole('button', { name: 'Save' })",
      httpStatuses: [200],
      consoleErrors: [],
    });
  }
  for (let i = 0; i < 32; i++) {
    records.push({
      specPath: 'tests/delete.spec.ts',
      testTitle: `Delete HTTP 500 test ${i}`,
      errorText: 'Error: expect(received).toBe(200) Received: 500',
      httpStatuses: [500],
      consoleErrors: ['500 Internal Server Error'],
    });
  }

  let calls = 0;
  const { clusters, authShortCircuit } = clusterFailureRecords('/tmp/mock', records, {
    analyzeRecord: (rec) => {
      calls += 1;
      if (rec.httpStatuses.includes(500)) {
        return {
          rootCause: { category: 'app-regression', summary: 'HTTP 500 regression' },
          specPath: rec.specPath,
          autoHealReady: false,
          candidates: [],
        };
      }
      return {
        rootCause: { category: 'locator-drift', summary: 'Button renamed' },
        specPath: rec.specPath,
        componentMatch: { file: 'src/pages/recipe-detail.page.ts', property: 'saveButton' },
        failingLocator: "getByRole('button', { name: 'Save' })",
        autoHealReady: false,
        candidates: [{ name: 'Store Changes', confidence: 0.59 }],
      };
    },
  });

  assert.equal(authShortCircuit, false);
  assert.equal(calls, 2, `Expected 2 unique analyzeRecord calls for 55 failures, got ${calls}`);
  assert.equal(clusters.length, 2);

  // Cluster counts preserved even though analysis was deduplicated
  const locCluster = clusters.find((c) => c.category === 'locator-drift');
  const bugCluster = clusters.find((c) => c.category === 'app-regression');
  assert.equal(locCluster.failureCount, 23);
  assert.equal(bugCluster.failureCount, 32);

  // Compact affectedTests cap prevents mass-drift JSON payload bloat
  assert.equal(locCluster.affectedTests.length, 3);
  assert.equal(locCluster.affectedTestsTruncated, 20);
  assert.equal(bugCluster.affectedTests.length, 3);
  assert.equal(bugCluster.affectedTestsTruncated, 29);

  // Compact formatter includes inline hints for review & HTTP 500 clusters
  const compact = formatCompactBatchHealResult({
    mode: 'batch-dry-run',
    status: 'diagnosed',
    totalFailures: records.length,
    totalClusters: clusters.length,
    clusters,
    pendingGates: [],
  });
  assert.match(compact, /\[top=Store Changes@0\.59\]/);
  assert.match(compact, /\[http=500\]/);
  assert.ok(compact.length < 600, `Compact output too verbose: ${compact.length} chars`);
});

test('v1.2 batch-heal TCO: verbose=true preserves full affectedTests list', () => {
  const records = Array.from({ length: 6 }, (_, i) => ({
    specPath: 'tests/a.spec.ts',
    testTitle: `Test ${i}`,
    errorText: 'Error: boom',
    httpStatuses: [500],
    consoleErrors: [],
  }));

  const { clusters } = clusterFailureRecords('/tmp/mock', records, {
    verbose: true,
    analyzeRecord: (rec) => ({
      rootCause: { category: 'app-regression', summary: 'boom' },
      specPath: rec.specPath,
      autoHealReady: false,
      candidates: [],
    }),
  });

  assert.equal(clusters[0].affectedTests.length, 6);
  assert.equal(clusters[0].affectedTestsTruncated, undefined);
});

test('v1.2 batch-heal TCO: SHA-256 pre-analysis key prevents snapshot/console collisions and isolates cached diag', () => {
  const prefix = '- main:\n  - heading "Settings"\n  - paragraph "Manage account"\n  - ';
  const snapA = `${prefix}button "Alpha Action"`;
  const snapB = `${prefix}button "Omega Action"`;
  assert.equal(snapA.length, snapB.length);
  assert.equal(snapA.slice(0, 64), snapB.slice(0, 64));

  const records = [
    {
      specPath: 'tests/settings.spec.ts',
      testTitle: 'A',
      errorText: "TimeoutError: waiting for getByRole('button', { name: 'Save' })",
      snapshotText: snapA,
      httpStatuses: [200],
      consoleErrors: ['err-alpha'],
    },
    {
      specPath: 'tests/settings.spec.ts',
      testTitle: 'B',
      errorText: "TimeoutError: waiting for getByRole('button', { name: 'Save' })",
      snapshotText: snapB,
      httpStatuses: [200],
      consoleErrors: ['err-omega'],
    },
  ];

  let calls = 0;
  const { clusters } = clusterFailureRecords('/tmp/mock', records, {
    analyzeRecord: (rec) => {
      calls += 1;
      const isAlpha = rec.snapshotText.includes('Alpha Action');
      return {
        rootCause: { category: 'locator-drift', summary: isAlpha ? 'Alpha' : 'Omega' },
        specPath: rec.specPath,
        componentMatch: {
          file: isAlpha ? 'src/alpha.component.ts' : 'src/omega.component.ts',
          property: 'saveButton',
        },
        autoHealReady: false,
        candidates: [{ name: isAlpha ? 'Alpha Action' : 'Omega Action', confidence: 0.5 }],
      };
    },
  });

  assert.equal(calls, 2, 'Same-length/prefix snapshots differing after char 64 must not collide');
  assert.equal(clusters.length, 2);
});

test('v1.2 batch-heal TCO: aggregates httpStatuses across all records in a cluster', () => {
  const records = [
    {
      specPath: 'tests/a.spec.ts',
      testTitle: 't1',
      errorText: 'Error: expected 200',
      httpStatuses: [500],
      consoleErrors: [],
    },
    {
      specPath: 'tests/b.spec.ts',
      testTitle: 't2',
      errorText: 'Error: expected 200',
      httpStatuses: [502],
      consoleErrors: [],
    },
  ];

  const { clusters } = clusterFailureRecords('/tmp/mock', records, {
    analyzeRecord: (rec) => ({
      rootCause: { category: 'app-regression', summary: 'API failure' },
      specPath: rec.specPath,
      autoHealReady: false,
      candidates: [],
    }),
  });

  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].httpStatuses, [500, 502]);
});
