import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import {
  analyzeTestDepth,
  appendTestDepthGateOptions,
  formatCompactTestDepthLine,
  renderTestDepthMarkdown,
} from '../lib/test-depth-planner.mjs';
import { buildCiSummary, renderCiSummaryMarkdown } from '../lib/ci-summary.mjs';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

test('analyzeTestDepth distinguishes shallow visibility-only suites from deep 4-dimension enterprise suites', () => {
  const shallowSuite = [
    {
      file: 'tests/myinfo/myinfo.spec.ts',
      content: `
        test('Contact tab loads @smoke', async ({ myInfoPage }) => {
          await myInfoPage.openTab('Contact');
          await expect(myInfoPage.heading).toBeVisible();
        });
        test('Dependents tab loads @smoke', async ({ myInfoPage }) => {
          await myInfoPage.openTab('Dependents');
          await expect(myInfoPage.heading).toBeVisible();
        });
        test('Job tab loads @smoke', async ({ myInfoPage }) => {
          await myInfoPage.openTab('Job');
          await expect(myInfoPage.heading).toBeVisible();
        });
      `,
    },
  ];
  const shallowRes = analyzeTestDepth(shallowSuite);
  assert.equal(shallowRes.totalTests, 3);
  assert.equal(shallowRes.shallowRatioPct, 100);
  assert.equal(shallowRes.depthScore, 0);
  assert.deepEqual(shallowRes.missingDimensions, ['crudWorkflow', 'negativeBoundary', 'rbacAuthz', 'nfr']);
  assert.equal(shallowRes.topRecommendations.length, 1);
  assert.match(shallowRes.topRecommendations[0].message, /Module 'myinfo'.*100% shallow/);

  const deepSuite = [
    {
      file: 'tests/records/records.spec.ts',
      content: `
        test('create record with API teardown @p0', async ({ stateSeeder, recordsPage }) => {
          await stateSeeder.seed({ endpoint: '/api/records', payload: { title: 'A' } });
          await recordsPage.createRecord('B');
          await expect(recordsPage.count).toHaveText('2');
        });
        test('empty submit shows Required validation error @regression', async ({ recordsPage }) => {
          await recordsPage.submitEmpty();
          await expect(recordsPage.validationMessages).toHaveText('Required');
        });
        test('standard persona gets 403 on admin route @regression', async ({ asPersona }) => {
          const ctx = await asPersona('standard');
          expect(status).toBe(403);
        });
        test('records page passes WCAG a11y baseline @nfr @a11y', async ({ a11yCollector, page }) => {
          const report = await a11yCollector.collect(page);
          expect(report.violations).toHaveLength(0);
        });
      `,
    },
  ];
  const deepRes = analyzeTestDepth(deepSuite);
  assert.equal(deepRes.totalTests, 4);
  assert.equal(deepRes.shallowRatioPct, 0);
  assert.equal(deepRes.depthScore, 100);
  assert.deepEqual(deepRes.missingDimensions, []);
  assert.deepEqual(deepRes.topRecommendations, []);

  const line = formatCompactTestDepthLine({ testDepth: deepRes });
  assert.equal(line, 'DEPTH  | score=100/100 | shallow=0% | crud=2 neg=1 rbac=1 nfr=1 | gaps=[none]');
});

test('appendTestDepthGateOptions injects prioritized depth-gap actions without duplicates', () => {
  const opts = [];
  const added = appendTestDepthGateOptions(opts, {
    testDepth: {
      topRecommendations: [
        { module: 'pim', primaryGap: 'rbacAuthz', shallowRatioPct: 55, depthScore: 25 },
        { module: 'leave', primaryGap: 'nfr', shallowRatioPct: 20, depthScore: 75 },
      ],
    },
  });
  assert.equal(added, true);
  assert.equal(opts.length, 2);
  assert.equal(opts[0].id, 'depth-gap-pim-rbacAuthz');
  assert.match(opts[0].command, /cortex reuse --route pim/);
  assert.equal(opts[1].id, 'depth-gap-leave-nfr');
  assert.match(opts[1].command, /--focus nfr/);
});

test('CLI integration: analyze-coverage, orchestrate, and ci-summary surface testDepth end-to-end', () => {
  const gapsJsonRes = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/analyze-coverage.mjs'), '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(gapsJsonRes.status, 0, gapsJsonRes.stderr);
  const gapsJson = JSON.parse(gapsJsonRes.stdout);
  assert.ok(gapsJson.testDepth && typeof gapsJson.testDepth.depthScore === 'number');
  assert.ok(gapsJson.testDepth.totalTests >= 1);

  const gapsCompactRes = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts/analyze-coverage.mjs'), '--compact'],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  assert.equal(gapsCompactRes.status, 0, gapsCompactRes.stderr);
  assert.match(gapsCompactRes.stdout, /^DEPTH\s+\|\s+score=\d+\/100/m);

  const orchRes = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/orchestrate.mjs'), '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(orchRes.status, 0, orchRes.stderr);
  const orchJson = JSON.parse(orchRes.stdout);
  assert.ok(orchJson.healthSnapshot?.testDepth && typeof orchJson.healthSnapshot.testDepth.depthScore === 'number');

  const summary = buildCiSummary(REPO_ROOT);
  assert.ok(summary.testDepth);
  const md = renderCiSummaryMarkdown(summary);
  assert.match(md, /### Enterprise Test-Depth Profile/);
  assert.match(md, /\*\*Depth Score:\*\*/);
  assert.ok(renderTestDepthMarkdown(summary.testDepth).length > 0);
});
