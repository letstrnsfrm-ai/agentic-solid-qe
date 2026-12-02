import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import SystemMapReporter from '../system-map-reporter.mjs';
import { buildSystemMap, collectSystemKnowledge, readCoverageState } from '../build-system-map.mjs';
import { analyzeAndHealDrift, classifyFailureRootCause } from '../heal-drift.mjs';
import { classifyNfrOrDataDrift } from '../lib/triage-classifiers.mjs';
import { analyzeComponentLocators, auditLocatorStrength } from '../lib/audit-locator-advisory.mjs';
import { buildCiSummary, renderCiSummaryMarkdown } from '../lib/ci-summary.mjs';
import { stripComments } from '../impact-graph.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

// ---------------------------------------------------------------------------
// Feature #20 — SystemMapReporter & System Map NFR + Runtime Health Panel
// ---------------------------------------------------------------------------
test('F20: SystemMapReporter captures runtime-anomalies.json (body & path), NFR annotations, retry overwrite, and renders XSS-safe panel', () => {
  const tmp = makeTempDir('asqe-m5-f20-');
  try {
    const specA = writeFile(tmp, 'tests/nfr-baseline.spec.ts', `
      import { test, expect } from '@fixtures/app.fixture';
      test('a11y & perf @nfr @a11y @perf', async ({ page }) => {
        await test.step('Check page', async () => { await expect(page).toHaveURL(/\\//); });
      });
    `);
    const specB = writeFile(tmp, 'tests/checkout.spec.ts', `
      import { test, expect } from '@fixtures/app.fixture';
      test('checkout flow @p0', async ({ page }) => {
        await test.step('Submit', async () => { await expect(page).toHaveURL(/checkout/); });
      });
    `);
    const diskAttachment = writeFile(
      tmp,
      'test-results/anomalies-from-disk.json',
      JSON.stringify([
        { kind: 'http-5xx', message: 'API 503 <img src=x onerror=alert(1)>', url: 'https://app.example/api/pay', status: 503 },
      ])
    );

    const reporter = new SystemMapReporter({ rootDir: tmp });
    reporter.onBegin({ rootDir: path.join(tmp, 'tests') });

    // First attempt of specA has an anomaly (simulating retry)
    reporter.onTestEnd(
      {
        location: { file: specA },
        title: 'a11y & perf @nfr @a11y @perf',
        outcome: () => 'unexpected',
        annotations: [{ type: 'a11y-warning', description: 'stale warning' }],
      },
      {
        status: 'failed',
        duration: 120,
        steps: [{ category: 'test.step', title: 'Check page' }],
        attachments: [
          {
            name: 'runtime-anomalies.json',
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ count: 1, anomalies: [{ kind: 'pageerror', message: 'stale err' }] })),
          },
        ],
      }
    );

    // Retry attempt of specA replaces earlier attempt, includes body anomaly + NFR annotations + built-in skip (ignored) + duplicate
    reporter.onTestEnd(
      {
        location: { file: specA },
        title: 'a11y & perf @nfr @a11y @perf',
        outcome: () => 'flaky',
        annotations: [
          { type: 'a11y-warning', description: 'color-contrast (moderate): Contrast <script>alert(1)</script>' },
          { type: 'a11y-warning', description: 'color-contrast (moderate): Contrast <script>alert(1)</script>' },
          { type: 'perf-warning', description: 'LCP=2600ms exceeded soft target' },
          { type: 'slow', description: 'should be filtered out' },
        ],
      },
      {
        status: 'passed',
        duration: 210,
        steps: [{ category: 'test.step', title: 'Check page' }],
        attachments: [
          {
            name: 'runtime-anomalies.json',
            contentType: 'application/json',
            body: Buffer.from(
              JSON.stringify({
                count: 1,
                anomalies: [{ kind: 'console.error', message: 'Hydration mismatch </script><svg onload=alert(1)>' }],
              })
            ),
          },
        ],
      }
    );

    // SpecB uses on-disk attachment path
    reporter.onTestEnd(
      {
        location: { file: specB },
        title: 'checkout flow @p0',
        outcome: () => 'unexpected',
      },
      {
        status: 'failed',
        duration: 330,
        steps: [{ category: 'test.step', title: 'Submit' }],
        attachments: [{ name: 'runtime-anomalies.json', contentType: 'application/json', path: diskAttachment }],
      }
    );

    reporter.onEnd({ status: 'failed', duration: 540 });

    const state = readCoverageState(tmp);
    assert.equal(state.runtimeAnomalies.length, 2);
    assert.ok(state.runtimeAnomalies.some((a) => a.kind === 'console.error' && a.specFile === 'tests/nfr-baseline.spec.ts'));
    assert.ok(state.runtimeAnomalies.some((a) => a.kind === 'http-5xx' && a.status === 503 && a.specFile === 'tests/checkout.spec.ts'));
    assert.ok(!state.runtimeAnomalies.some((a) => a.message === 'stale err'), 'retry must overwrite earlier attempt');

    assert.equal(state.nfrAnnotations.length, 2, 'duplicates and built-in slow annotation must be filtered');
    assert.ok(state.nfrAnnotations.some((a) => a.type === 'a11y-warning'));
    assert.ok(state.nfrAnnotations.some((a) => a.type === 'perf-warning'));

    // Re-running only specA with clean telemetry clears specA while preserving specB
    const reporter2 = new SystemMapReporter({ rootDir: tmp });
    reporter2.onBegin({ rootDir: path.join(tmp, 'tests') });
    reporter2.onTestEnd(
      { location: { file: specA }, title: 'a11y & perf @nfr @a11y @perf', outcome: () => 'expected' },
      { status: 'passed', duration: 150, steps: [] }
    );
    reporter2.onEnd({ status: 'passed', duration: 150 });

    const stateAfter = readCoverageState(tmp);
    assert.equal(stateAfter.runtimeAnomalies.length, 1);
    assert.equal(stateAfter.runtimeAnomalies[0].specFile, 'tests/checkout.spec.ts');
    assert.equal(stateAfter.nfrAnnotations.length, 0);

    // System Map model & HTML include NFR & Runtime Health panel and escape raw HTML tags
    const model = collectSystemKnowledge(tmp, { persistWaveSnapshot: true });
    assert.equal(model.nfrHealth.summary.anomalyCount, 1);
    assert.equal(model.nfrHealth.summary.status, 'anomalies');

    const outHtml = path.join(tmp, 'reports', 'system-map.html');
    buildSystemMap({ rootDir: tmp, outPath: outHtml, quiet: true });
    const html = fs.readFileSync(outHtml, 'utf8');
    assert.match(html, /data-tab="nfr">NFR &amp; Runtime Health<\/button>/);
    assert.match(html, /id="view-nfr"/);
    assert.match(html, /renderNfrHealthView/);
    assert.ok(!html.includes('<img src=x onerror=alert(1)>'), 'raw XSS payload must be escaped in embedded JSON/HTML');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Feature #21 — NFR & Shared-Data-Drift Root-Cause Triage
// ---------------------------------------------------------------------------
test('F21: classifyFailureRootCause classifies a11y, perf, security, visual, and data-drift accurately', () => {
  const a11y = classifyFailureRootCause({
    errorText: 'Error: [a11y:axe-core] 2 blocking violation(s): color-contrast (serious)\nExpected: []\nReceived: [Object]',
  });
  assert.equal(a11y.category, 'a11y-regression');
  assert.equal(a11y.neverWeakenAssertions, true);
  assert.ok(a11y.remediation);

  const perf = classifyFailureRootCause({
    errorText: 'Error: [perf] 1 hard failure(s): LCP=4800ms exceeded hard ceiling 4000ms\nExpected: []\nReceived: [Object]',
  });
  assert.equal(perf.category, 'perf-regression');
  assert.equal(perf.neverWeakenAssertions, true);

  const sec = classifyFailureRootCause({
    errorText: 'Error: [security] 1 hard failure(s): Missing HTTP security header x-content-type-options',
  });
  assert.equal(sec.category, 'security-regression');

  const visual = classifyFailureRootCause({
    errorText: 'Error: expect(page).toHaveScreenshot() failed\n1245 pixels (ratio 0.04 of all image pixels) are different.',
  });
  assert.equal(visual.category, 'visual-regression');

  const layout = classifyFailureRootCause({
    errorText: 'Error: [layout] 1 hard failure(s): Horizontal overflow of 48px detected',
  });
  assert.equal(layout.category, 'visual-regression');

  const dataDrift = classifyFailureRootCause({
    errorText: 'Error: expect(locator).toHaveCount(3) failed\nExpected: 3\nReceived: 0\nNo records found in table.',
  });
  assert.equal(dataDrift.category, 'data-drift');
  assert.equal(dataDrift.neverWeakenAssertions, true);

  // 5xx or consoleErrors MUST take precedence over data-drift
  const serverErr = classifyFailureRootCause({
    errorText: 'Error: No records found because HTTP 500 Internal Server Error',
    httpStatuses: [500],
  });
  assert.equal(serverErr.category, 'app-regression');

  const consoleErr = classifyFailureRootCause({
    errorText: 'Error: No records found in grid',
    consoleErrors: ['Uncaught TypeError: Cannot read properties of undefined'],
  });
  assert.equal(consoleErr.category, 'app-regression');

  // Raw-string compatibility (self-test.mjs:5933)
  const rawStr = classifyFailureRootCause(
    'Error: expect(locator).toBeVisible() failed\nReceived: <element(s) not found>\nCall log:\n  - waiting for getByRole("button")'
  );
  assert.equal(rawStr.category, 'locator-drift');
  assert.equal(classifyFailureRootCause({ errorText: 'Order #1 not found: shared staging seed record already deleted by concurrent run' }).category, 'data-drift');
  assert.equal(classifyFailureRootCause({ errorText: 'Error: expect(received).toHaveText(expected) — Expected string: "$49.00", Received string: "$0.00"' }).category, 'app-regression');
});

test('F21: analyzeAndHealDrift logs DEFECT-*.md for NFR regressions and returns data-reseed-required for data-drift', () => {
  const tmp = makeTempDir('asqe-m5-f21-');
  try {
    writeFile(tmp, 'tests/nfr-baseline.spec.ts', 'test("a11y @nfr", async () => {});\n');

    const a11yRes = analyzeAndHealDrift(tmp, {
      spec: 'tests/nfr-baseline.spec.ts',
      error: 'Error: [a11y:dom-fallback] 1 blocking violation(s): image-alt missing accessible name',
      apply: true,
    });
    assert.equal(a11yRes.status, 'defect-logged');
    assert.equal(a11yRes.rootCause.category, 'a11y-regression');
    assert.ok(a11yRes.defectFile && fs.existsSync(path.join(tmp, a11yRes.defectFile)));

    const driftRes = analyzeAndHealDrift(tmp, {
      spec: 'tests/nfr-baseline.spec.ts',
      error: 'Error: Entity already exists (409 Conflict) — duplicate seeded record in shared environment',
      apply: true,
    });
    assert.equal(driftRes.status, 'data-reseed-required');
    assert.equal(driftRes.rootCause.category, 'data-drift');
    assert.equal(driftRes.defectFile, null);
    assert.equal(driftRes.appliedChanges.length, 0);
    assert.ok(driftRes.nextCommand);
    assert.ok(driftRes.remediation);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Feature #22 — Non-Blocking Locator Strength Advisory in audit:solid
// ---------------------------------------------------------------------------
test('F22: analyzeComponentLocators flags brittle CSS/nth/combinator/XPath and ignores clean #id / [data-test*] / semantic locators', () => {
  const brittleCode = `
    export class BadComponent {
      constructor(page: any) {
        this.a = page.locator('.btn-primary');
        this.b = page.locator('ul > li:nth-child(2)');
        this.c = page.locator('div span a');
        this.d = page.locator('xpath=//button[@id="ok"]');
        // page.locator('.commented-out') should be ignored
      }
    }
  `;
  const findings = analyzeComponentLocators('src/components/bad.component.ts', brittleCode, stripComments);
  assert.equal(findings.length, 4);
  assert.ok(findings.every((f) => f.message.startsWith('[Locator Strength Advisory]')));

  const cleanCode = `
    export class GoodComponent {
      constructor(page: any) {
        this.root = page.locator('#header_container');
        this.form = page.locator('form');
        this.attr = page.locator('[data-test="submit-btn"]');
        this.role = page.getByRole('button', { name: 'Checkout' });
      }
    }
  `;
  const cleanFindings = analyzeComponentLocators('src/components/good.component.ts', cleanCode, stripComments);
  assert.equal(cleanFindings.length, 0);

  const warnings = [];
  const tmp = makeTempDir('asqe-m5-f22-');
  try {
    const f = writeFile(tmp, 'src/components/bad.component.ts', brittleCode);
    auditLocatorStrength(tmp, [f], warnings, { stripComments });
    assert.equal(warnings.length, 4);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('F22: audit-solid.mjs emits 0 Locator Strength Advisories on starter repo and exits 0', () => {
  const res = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'audit-solid.mjs')], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, `audit-solid failed:\n${res.stderr}\n${res.stdout}`);
  assert.ok(!res.stderr.includes('[Locator Strength Advisory]'), `unexpected advisory on starter repo:\n${res.stderr}`);
});

// ---------------------------------------------------------------------------
// Feature #23 — PR Teammate Markdown Summary (`cortex ci-summary`) & CI Wiring
// ---------------------------------------------------------------------------
test('F23: buildCiSummary & renderCiSummaryMarkdown synthesize coverage matrix, ontology, anomalies, annotations, and defects', () => {
  const tmp = makeTempDir('asqe-m5-f23-');
  try {
    writeFile(tmp, '.agents/domain/cart.md', '# Cart\n- Routes: `/cart`\n- Owned Spec: `tests/cart.spec.ts`\n');
    writeFile(tmp, 'tests/cart.spec.ts', `import { test, expect } from '@fixtures/app.fixture';\ntest('cart works @p0 @a11y', async ({ page }) => { await expect(page).toHaveURL(/cart/); });\n`);
    writeFile(tmp, 'defects/DEFECT-2026-01-01-cart.md', '# Defect Report: cart\n- Summary: Cart total mismatch\n');
    writeFile(tmp, 'reports/.coverage-state.json', JSON.stringify({
      lastRun: { completedAt: '2026-12-01T00:00:00Z', status: 'passed' },
      tests: { 'tests/cart.spec.ts::cart works @p0 @a11y': { status: 'passed', ranAt: '2026-12-01T00:00:00Z' } },
      runtimeAnomalies: [{ specFile: 'tests/cart.spec.ts', testTitle: 'cart | pipe <tag>', kind: 'http-5xx', status: 502, message: 'Bad | gateway' }],
      nfrAnnotations: [{ specFile: 'tests/cart.spec.ts', testTitle: 'cart works @p0 @a11y', type: 'a11y-warning', description: 'contrast low' }],
    }));

    const summary = buildCiSummary(tmp);
    assert.equal(summary.schemaVersion, '1.0.0');
    assert.equal(summary.counts.runtimeAnomalies, 1);
    assert.equal(summary.counts.nfrAnnotations, 1);
    assert.equal(summary.counts.openDefects, 1);

    const md = renderCiSummaryMarkdown(summary);
    assert.match(md, /PR Teammate Summary/);
    assert.match(md, /Coverage Matrix \(Functional & Non-Functional\)/);
    assert.match(md, /`functional`/);
    assert.match(md, /`a11y`/);
    assert.match(md, /`resilience`/);
    assert.match(md, /DEFECT-2026-01-01-cart\.md/);
    assert.match(md, /Bad &#124; gateway/, 'Markdown pipe characters must be escaped as &#124;');
    assert.ok(!md.includes('<tag>'), 'angle brackets must be escaped in Markdown cells');

    // CLI delegation via sync-skills.mjs: --help, --json, --out, --step-summary, and traversal rejection
    const syncCli = path.join(REPO_ROOT, 'scripts', 'sync-skills.mjs');
    const runSync = (args, extraEnv = {}) =>
      spawnSync(process.execPath, [syncCli, 'ci-summary', ...args], { cwd: tmp, encoding: 'utf8', env: { ...process.env, ...extraEnv } });

    const helpRes = runSync(['--help']);
    assert.equal(helpRes.status, 0);
    assert.match(helpRes.stdout, /cortex ci-summary/);

    const stepSummaryPath = path.join(tmp, 'step-summary.md');
    const outRes = runSync(['--root', tmp, '--out', 'reports/ci-summary.md', '--step-summary'], { GITHUB_STEP_SUMMARY: stepSummaryPath });
    assert.equal(outRes.status, 0, outRes.stderr);
    assert.ok(fs.existsSync(path.join(tmp, 'reports', 'ci-summary.md')));
    assert.ok(fs.readFileSync(stepSummaryPath, 'utf8').includes('PR Teammate Summary'));

    const jsonRes = runSync(['--root', tmp, '--json']);
    assert.equal(jsonRes.status, 0, jsonRes.stderr);
    assert.equal(JSON.parse(jsonRes.stdout).schemaVersion, '1.0.0');

    const traversalRes = runSync(['--root', tmp, '--out', '../escape.md']);
    assert.notEqual(traversalRes.status, 0);
    assert.match(traversalRes.stderr, /Security Error/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('F23: .github/workflows/playwright-ci.yml wires advisory @nfr, ci-summary --step-summary, and pinned artifact uploads', () => {
  const yml = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'playwright-ci.yml'), 'utf8');
  assert.match(yml, /permissions:\s*\n\s*contents:\s*read/);
  assert.match(yml, /continue-on-error:\s*true/);
  assert.match(yml, /--grep "@nfr\|@a11y\|@perf\|@security\|@layout" --pass-with-no-tests/);
  assert.match(yml, /node scripts\/sync-skills\.mjs ci-summary --out reports\/ci-summary\.md --step-summary/);
  assert.match(yml, /name:\s*pr-teammate-summary/);
  assert.match(yml, /name:\s*ci-teammate-summary/);
});

// ---------------------------------------------------------------------------
// Iteration 2 & 3 Security, CLI, Precedence & ReDoS Regression Tests
// ---------------------------------------------------------------------------
test('F20/F23 security regressions: symlinks (leaf & ancestor), CLI flag validation, and GFM \\| table escaping', () => {
  const tmp = makeTempDir('asqe-m5-sec-');
  const ext = makeTempDir('asqe-m5-ext-');
  const ciScript = path.join(REPO_ROOT, 'scripts', 'lib', 'ci-summary.mjs');
  const runCi = (args, extraEnv = {}) =>
    spawnSync(process.execPath, [ciScript, '--root', tmp, ...args], { cwd: tmp, encoding: 'utf8', env: { ...process.env, ...extraEnv } });
  try {
    // 1. Symlinked ancestor directory on att.path rejected by SystemMapReporter
    const specA = writeFile(tmp, 'tests/sec.spec.ts', 'test("sec", async () => {});\n');
    writeFile(ext, 'leak.json', JSON.stringify([{ kind: 'pageerror', message: 'LEAKED_SECRET' }]));
    fs.mkdirSync(path.join(tmp, 'test-results'), { recursive: true });
    fs.symlinkSync(ext, path.join(tmp, 'test-results', 'sym-dir'));
    const reporter = new SystemMapReporter({ rootDir: tmp });
    reporter.onBegin({ rootDir: path.join(tmp, 'tests') });
    reporter.onTestEnd(
      { location: { file: specA }, title: 'sec', outcome: () => 'unexpected' },
      { status: 'failed', duration: 50, steps: [], attachments: [{ name: 'runtime-anomalies.json', path: path.join(tmp, 'test-results', 'sym-dir', 'leak.json') }] }
    );
    reporter.onEnd({ status: 'failed', duration: 50 });
    assert.equal(readCoverageState(tmp).runtimeAnomalies.length, 0, 'symlinked ancestor attachment must be rejected');

    // 2. Dangling symlink at --out and GITHUB_STEP_SUMMARY (leaf + symlinked ancestor) rejected with Security Error
    fs.mkdirSync(path.join(tmp, 'reports'), { recursive: true });
    const outsideOut = path.join(ext, 'dangling-out.md');
    fs.symlinkSync(outsideOut, path.join(tmp, 'reports', 'dangling-out.md'));
    const outRes = runCi(['--out', 'reports/dangling-out.md']);
    assert.notEqual(outRes.status, 0);
    assert.match(outRes.stderr, /Security Error/);
    assert.equal(fs.existsSync(outsideOut), false);

    const outsideStep = path.join(ext, 'dangling-step.md');
    const stepLink = path.join(tmp, 'step-dangling.md');
    fs.symlinkSync(outsideStep, stepLink);
    const stepRes = runCi(['--step-summary'], { GITHUB_STEP_SUMMARY: stepLink });
    assert.notEqual(stepRes.status, 0);
    assert.match(stepRes.stderr, /Security Error/);
    assert.equal(fs.existsSync(outsideStep), false);

    const stepSymParent = path.join(tmp, 'step-sym-parent');
    fs.symlinkSync(ext, stepSymParent);
    const stepAncRes = runCi(['--step-summary'], { GITHUB_STEP_SUMMARY: path.join(stepSymParent, 'sub', 'summary.md') });
    assert.notEqual(stepAncRes.status, 0);
    assert.match(stepAncRes.stderr, /Security Error/);
    assert.equal(fs.existsSync(path.join(ext, 'sub', 'summary.md')), false);

    // 3. Missing or flag-prefixed CLI values for --out/--root/--squad rejected
    assert.notEqual(runCi(['--out', '--json']).status, 0);
    assert.notEqual(runCi(['--out']).status, 0);

    // 4. Backslash-pipe (\|) in anomaly message preserves GFM table column count
    const md = renderCiSummaryMarkdown({
      maturityStage: { stage: 2, name: 'Test' },
      counts: { specs: 1, nfrSpecs: 0, uncoveredShards: 0, uncompiledTapes: 0, openDefects: 0, runtimeAnomalies: 1, nfrAnnotations: 0 },
      coverageMatrix: { dimensions: [], rows: [], summary: {} },
      runtimeAnomalies: [{ specFile: 'tests/a.spec.ts', testTitle: 't', kind: 'pageerror', message: 'evil \\| table-break' }],
      nfrAnnotations: [],
      openDefects: [],
    });
    const row = md.split('\n').find((l) => l.includes('table-break'));
    assert.ok(row && row.includes('evil \\&#124; table-break'));
    assert.equal((row.match(/\|/g) || []).length, 6, 'GFM anomaly row must preserve exactly 6 pipe delimiters');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(ext, { recursive: true, force: true });
  }
});

test('F21 regressions: raw 5xx phrases override data-drift, null inputs do not crash, and ReDoS is linear-time', () => {
  assert.equal(classifyFailureRootCause({ errorText: '500 Internal Server Error: no records found' }).category, 'app-regression');
  assert.equal(classifyFailureRootCause({ errorText: '502 Bad Gateway while loading grid: no records found' }).category, 'app-regression');
  assert.equal(classifyFailureRootCause({ errorText: null, consoleErrors: null, httpStatuses: null }).category, 'locator-drift');
  assert.equal(classifyNfrOrDataDrift(null), null);

  const t0 = Date.now();
  for (const payload of [
    'CSP '.repeat(20000),
    'localStorage[x]'.repeat(20000),
    'localStorage['.repeat(20000),
    'Auth cookie '.repeat(20000),
    'expect(locator).toHaveCount '.repeat(20000),
    'expect(locator).toHaveText '.repeat(10000),
    `Expected: x ${'TimeoutError '.repeat(10000)}`,
  ]) {
    classifyFailureRootCause({ errorText: payload });
  }
  assert.ok(Date.now() - t0 < 500, `ReDoS regression: adversarial payloads took ${Date.now() - t0}ms`);
});

test('Tier 3 handoff fixes: maxLatencyMs SLA, PerformanceCollector keys, strict runtimeGuard triage, and explicit rootDir', () => {
  for (const msg of [
    'POST /api/orders latency SLA (<= 400ms)\nExpected: <= 400\nReceived: 650',
    'Network latency SLA breaches:\nPOST /api/orders took 650ms (budget: 400ms)',
    'lcpMs=3200 exceeded hard ceiling 2500',
    'inpMs=420 > 200',
    'tbtMs=600 > 300',
    'ttfbMs=1200 > 800',
    'fcpMs=2500 > 1800',
    'loadEventMs=5000 > 3000',
    'transferBytes=4500000 > 2000000',
  ]) {
    assert.equal(classifyFailureRootCause({ errorText: msg }).category, 'perf-regression', `Expected perf-regression for: ${msg}`);
  }
  assert.equal(classifyFailureRootCause({ errorText: '[runtimeGuard] Strict mode detected 1 runtime anomaly(ies):\n  - [pageerror] TypeError: boom' }).category, 'app-regression');
  assert.equal(classifyFailureRootCause({ errorText: '[console.error] Uncaught ReferenceError: missing' }).category, 'app-regression');

  const tmp = makeTempDir('asqe-m5-rootdir-');
  try {
    const reporter = new SystemMapReporter({ rootDir: tmp });
    reporter.onBegin({ rootDir: path.join(tmp, 'e2e') });
    assert.equal(reporter.rootDir, path.resolve(tmp), 'explicit options.rootDir must not be clobbered by non-tests config.rootDir');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
