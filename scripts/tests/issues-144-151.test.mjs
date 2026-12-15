import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {
  checkEnvPreflight,
  extractStaticStageOutput,
  formatFinalVerifyFailureCompact,
} from '../lib/verify-preflight.mjs';
import { parseVerifyArgs } from '../lib/verify-helpers.mjs';
import { formatCompactBlueprint } from '../orchestrate.mjs';
import SystemMapReporter from '../system-map-reporter.mjs';
import { auditSpecBusinessTitles, stripAllowedBusinessTerms } from '../lib/audit-duplicates-and-naming.mjs';
import { loadAuditConfig } from '../lib/audit-solid-suppressions.mjs';
import { analyzePlaywrightFile } from '../lib/audit-playwright-practices.mjs';
import { compileOntologyIndex } from '../lib/ontology/compile.mjs';
import { humanizeTemplateTitle, resolveParameterizedTitles } from '../lib/system-map-titles.mjs';
import { buildSystemMap } from '../build-system-map.mjs';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

// ---------------------------------------------------------------------------
// Issue #144: finalVerify root cause in --loop --compact & auditSolid output
// ---------------------------------------------------------------------------
test('#144: formatFinalVerifyFailureCompact & formatCompactBlueprint surface failing stage and avoid fails:0', () => {
  const failedVerify = {
    ok: false,
    failedStage: {
      stage: 'auditSolid',
      status: 1,
      output: [
        '❌ SOLID Audit Failed (2 violation(s)):',
        '  - [Business Language Rule] tests/a.spec.ts:5 uses UI jargon',
        '  - [Playwright Anti-Pattern] tests/b.spec.ts:9 passes { force: true }',
        '  - [DIP Rule] tests/c.spec.ts:12 magic string',
      ].join('\n'),
    },
  };

  const compactFail = formatFinalVerifyFailureCompact(failedVerify);
  assert.match(compactFail, /^VERIFY \| stage:auditSolid \| status:fail/m);
  assert.match(compactFail, /\[Business Language Rule\]/);
  assert.match(compactFail, /\[Playwright Anti-Pattern\]/);

  const bp = {
    targetApp: { appName: 'Demo', baseUrl: 'https://example.test' },
    maturityStage: 'Stage 2',
    healthSnapshot: {
      domainShards: 2,
      uncoveredShards: 0,
      staleShards: 0,
      recordedTapes: 2,
      uncompiledTapes: 0,
      automatedSpecs: 2,
      nfrSpecs: 0,
      failingTestArtifacts: 0,
      legacySkillsAndPrompts: 0,
      legacyCodeTestsPending: 0,
      ciConfigured: true,
    },
    nextAction: { skill: '01-cli-explorer', command: 'npx cortex orchestrate', autoRunnable: false, why: 'All covered', humanGate: 'Pick next' },
  };
  const out = formatCompactBlueprint(bp, { finalVerify: failedVerify });
  assert.ok(!out.includes('fails:0'), `Should not report fails:0 when finalVerify failed:\n${out}`);
  assert.match(out, /fails:verify-fail\(auditSolid\)/);

  // Full auditSolid output preserved in non-compact mode, and compact mode includes count + pointer
  const longAudit = ['❌ SOLID Audit Failed:', ...Array.from({ length: 40 }, (_, i) => `  - [Rule] violation #${i + 1}`)].join('\n');
  const fullOut = extractStaticStageOutput('auditSolid', longAudit, { compact: false });
  assert.ok(fullOut.includes('violation #40'), 'Non-compact auditSolid must not truncate long violation lists');
  const compactOut = extractStaticStageOutput('auditSolid', longAudit, { compact: true });
  assert.match(compactOut, /\+\d+ more line\(s\) omitted; run 'npm run audit:solid'/);
});

// ---------------------------------------------------------------------------
// Issue #145: Shadow DOM & allowedBusinessTerms + forced radio @force-reason
// ---------------------------------------------------------------------------
test('#145: Business Language Rule allows Shadow DOM and .audit-solid.json allowedBusinessTerms while flagging generic DOM', () => {
  const shadowSpec = `
    import { test } from '@playwright/test';
    test.describe('Shadow DOM widget encapsulation', () => {
      test('Shadow DOM checkout form preserves styling @p0', async () => {
        await test.step('Verify Shadow DOM slot content', async () => {});
      });
    });
  `;
  assert.deepEqual(auditSpecBusinessTitles('tests/shadow.spec.ts', shadowSpec), []);

  const genericDomSpec = `
    import { test } from '@playwright/test';
    test('Inspect DOM tree for product card', async () => {});
  `;
  const domViolations = auditSpecBusinessTitles('tests/dom.spec.ts', genericDomSpec);
  assert.equal(domViolations.length, 1);
  assert.match(domViolations[0], /\[Business Language Rule\]/);

  // Custom allowedBusinessTerms via .audit-solid.json
  const tmp = makeTmpDir('asqe-145-');
  try {
    writeFile(tmp, '.audit-solid.json', JSON.stringify({ allowedBusinessTerms: ['CSS Grid'] }));
    const cfg = loadAuditConfig(tmp);
    assert.deepEqual(cfg.allowedBusinessTerms, ['CSS Grid']);
    const gridSpec = `test('Dashboard CSS Grid layout adapts on tablet', async () => {});`;
    const suppressed = [];
    assert.deepEqual(
      auditSpecBusinessTitles('tests/grid.spec.ts', gridSpec, { allowedBusinessTerms: cfg.allowedBusinessTerms, suppressed }),
      []
    );
    assert.equal(suppressed.length, 1, 'Configured allowedBusinessTerms suppression must be recorded');
    assert.equal(suppressed[0].rule, 'Business Language Rule');
    assert.match(suppressed[0].reason, /CSS Grid/);
    assert.equal(stripAllowedBusinessTerms('Shadow DOM & CSS Grid', cfg.allowedBusinessTerms).trim(), '&');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Compiled forced radio click with specific @force-reason passes with 0 advisories
  const forcedRadioSpec = `
    await page.getByRole('radio', { name: 'Express' }).click({ force: true }); // @force-reason: custom-styled radio control overlaid by label
  `;
  const radioWarnings = [];
  assert.deepEqual(analyzePlaywrightFile('tests/radio.spec.ts', forcedRadioSpec, { warnings: radioWarnings }), []);
  assert.equal(radioWarnings.length, 0);

  // Generic compiled @force-reason fallback passes hard gate but surfaces an advisory warning
  const genericForcedSpec = `
    await page.getByRole('button', { name: 'Save' }).click({ force: true }); // @force-reason: compiled from session tape locatorContract.force
  `;
  const genericWarnings = [];
  assert.deepEqual(analyzePlaywrightFile('tests/generic.spec.ts', genericForcedSpec, { warnings: genericWarnings }), []);
  assert.equal(genericWarnings.length, 1);
  assert.match(genericWarnings[0], /\[Playwright Advisory\].*generic compiled/);
});

// ---------------------------------------------------------------------------
// Issue #146: Fast .env preflight check
// ---------------------------------------------------------------------------
test('#146: checkEnvPreflight fails fast when required .env.example keys are unset and passes when provided', () => {
  const tmp = makeTmpDir('asqe-146-');
  try {
    writeFile(tmp, '.env.example', 'BASE_URL=https://app.example.com\nTEST_PASSWORD=\nAPI_SECRET=<replace_me>\n');
    const t0 = performance.now();
    const failRes = checkEnvPreflight(tmp, { env: {} });
    const elapsed = performance.now() - t0;
    assert.equal(failRes.ok, false);
    assert.deepEqual(failRes.missingKeys, ['TEST_PASSWORD', 'API_SECRET']);
    assert.match(failRes.message, /cp \.env\.example \.env/);
    assert.ok(elapsed < 100, `Preflight should be <100ms, took ${elapsed}ms`);

    // Passing via process.env
    const envPass = checkEnvPreflight(tmp, { env: { TEST_PASSWORD: 'secret', API_SECRET: 'tok-123' } });
    assert.equal(envPass.ok, true);

    // Passing via .env file
    writeFile(tmp, '.env', 'TEST_PASSWORD=from-file\nAPI_SECRET=from-file-2\n');
    const filePass = checkEnvPreflight(tmp, { env: {} });
    assert.equal(filePass.ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Issue #147: --no-write-reports / --read-only mode
// ---------------------------------------------------------------------------
test('#147: parseVerifyArgs supports --no-write-reports/--read-only and SystemMapReporter honors CORTEX_NO_WRITE_REPORTS=1', () => {
  assert.equal(parseVerifyArgs(['--no-write-reports']).noWriteReports, true);
  assert.equal(parseVerifyArgs(['--read-only']).noWriteReports, true);
  assert.equal(parseVerifyArgs(['--fast']).noWriteReports, false);

  const tmp = makeTmpDir('asqe-147-');
  const prev = process.env.CORTEX_NO_WRITE_REPORTS;
  try {
    process.env.CORTEX_NO_WRITE_REPORTS = '1';
    const reporter = new SystemMapReporter({ rootDir: tmp });
    reporter.onTestEnd(
      { location: { file: path.join(tmp, 'tests/a.spec.ts') }, title: 'sample', outcome: () => 'expected', annotations: [] },
      { status: 'passed', duration: 10, steps: [], attachments: [] }
    );
    reporter.onEnd({ status: 'passed', duration: 10 });
    assert.equal(fs.existsSync(path.join(tmp, 'reports/.coverage-state.json')), false);
    assert.equal(fs.existsSync(path.join(tmp, 'reports/system-map.html')), false);
  } finally {
    if (prev === undefined) delete process.env.CORTEX_NO_WRITE_REPORTS;
    else process.env.CORTEX_NO_WRITE_REPORTS = prev;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Issue #148: Negative, boundary, and terminal-state depth gaps in ontology
// ---------------------------------------------------------------------------
test('#148: compileOntologyIndex flags happy-path-only entities with depth gaps and clears them when covered', () => {
  const tmp = makeTmpDir('asqe-148-');
  try {
    writeFile(
      tmp,
      '.agents/domain/ontology.json',
      JSON.stringify({
        schemaVersion: '1.0.0',
        domain: 'billing',
        entities: [
          {
            id: 'Subscription',
            name: 'Subscription',
            ownerSquad: 'billing',
            states: ['active', 'cancelled'],
            transitions: [{ from: 'active', to: 'cancelled', viaAction: 'cancelSubscription' }],
          },
        ],
        actions: [{ id: 'cancelSubscription', targetEntity: 'Subscription' }],
        invariants: [],
      })
    );
    writeFile(
      tmp,
      'tests/subscription.spec.ts',
      `// @entity:Subscription @action:cancelSubscription\ntest('User cancels active subscription', async () => {});\n`
    );

    const shallow = compileOntologyIndex(tmp);
    const depthGap = shallow.coverage.gaps.find((g) => g.kind === 'depth' && g.entity === 'Subscription');
    assert.ok(depthGap, 'Happy-path-only entity must surface a depth gap');
    assert.deepEqual(depthGap.missingDimensions, ['negative', 'boundary', 'terminal-state']);
    assert.equal(shallow.summary.depthGaps, 1);

    // Add negative + boundary + terminal-state coverage
    writeFile(
      tmp,
      'tests/subscription-negative.spec.ts',
      `// @entity:Subscription @negative @boundary @state-transition\ntest('Rejects duplicate quota overflow and mutation after cancelled state', async () => { expect(res.status()).toBe(409); });\n`
    );
    const deep = compileOntologyIndex(tmp);
    assert.equal(deep.summary.depthGaps, 0);
    assert.equal(deep.coverage.gaps.filter((g) => g.kind === 'depth').length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Issues #149, #150, #151: system-map.html redesign, zero NUL bytes, template titles
// ---------------------------------------------------------------------------
test('#149/#150/#151: system-map.html has 3-tab triage nav, zero raw NUL bytes, valid JS, and clean parameterized titles', () => {
  // #151 unit checks
  const loopSpec = `
    const targets = [
      { name: 'Checkout', route: '/checkout' },
      { name: 'Catalog', route: '/catalog' },
    ];
    for (const target of targets) {
      test(\`\${target.name} preserves layout integrity @p0\`, async ({ page }) => {
        await test.step(\`Inspect \${target.name} viewport\`, async () => {});
      });
    }
  `;
  const idx = loopSpec.indexOf('test(');
  const resolved = resolveParameterizedTitles('${target.name} preserves layout integrity @p0', loopSpec, idx);
  assert.deepEqual(resolved, [
    'Checkout preserves layout integrity @p0',
    'Catalog preserves layout integrity @p0',
  ]);
  assert.equal(humanizeTemplateTitle('${unknown.prop} handles edge case'), '[unknown prop] handles edge case');

  // End-to-end buildSystemMap check
  const tmp = makeTmpDir('asqe-149-');
  try {
    writeFile(tmp, 'tests/layout.spec.ts', loopSpec);
    writeFile(
      tmp,
      'tests/dynamic.spec.ts',
      `for (const row of externalRows) { test(\`\${row.planName} renders pricing @api-contract\`, async () => {}); }\n`
    );
    const outHtml = path.join(tmp, 'reports/system-map.html');
    const { model } = buildSystemMap({ rootDir: tmp, outPath: outHtml, quiet: true, persistWaveSnapshot: false });
    const html = fs.readFileSync(outHtml, 'utf8');

    // #150: Zero literal NUL bytes & inline <script> parses cleanly as valid JS
    assert.equal(html.includes('\0'), false, 'system-map.html must not contain literal NUL bytes');
    const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'Expected inline <script> tag');
    assert.doesNotThrow(() => new Function(scriptMatch[1]), 'Inline dashboard JS must parse without SyntaxError');

    // #149: 3-tab triage nav, verdict banner, 4 core KPIs, matrix, slide-over drawer
    assert.match(html, /data-top-tab="overview"/);
    assert.match(html, /data-top-tab="triage"/);
    assert.match(html, /data-top-tab="architecture"/);
    assert.match(html, /id="verdict-banner"/);
    assert.match(html, /id="overview-kpis"/);
    assert.match(html, /id="domain-matrix"/);
    assert.match(html, /id="domain-drawer"/);

    // #151: Resolved concrete titles + humanized dynamic title, zero raw ${...}
    const titles = model.scenarios.map((s) => s.title);
    assert.ok(titles.includes('Checkout preserves layout integrity'), `Expected resolved Checkout title in ${JSON.stringify(titles)}`);
    assert.ok(titles.includes('Catalog preserves layout integrity'), `Expected resolved Catalog title in ${JSON.stringify(titles)}`);
    assert.ok(titles.every((t) => !t.includes('${')), `No raw template syntax allowed in titles: ${JSON.stringify(titles)}`);

    // Nit 2: Execute inline dashboard JS in a lightweight DOM harness and verify live render output
    const makeEl = (id = '') => {
      const listeners = {};
      const classes = new Set();
      const attrs = {};
      return {
        id,
        dataset: {},
        style: {},
        textContent: '',
        innerHTML: '',
        className: '',
        classList: {
          add: (...c) => c.forEach((x) => classes.add(x)),
          remove: (...c) => c.forEach((x) => classes.delete(x)),
          toggle: (x, force) => (force === undefined ? (classes.has(x) ? classes.delete(x) : classes.add(x)) : force ? classes.add(x) : classes.delete(x)),
          contains: (x) => classes.has(x),
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k] ?? null,
        addEventListener: (ev, fn) => { (listeners[ev] ||= []).push(fn); },
        click: () => { for (const fn of listeners.click || []) fn({ target: {} }); },
        querySelectorAll: () => [],
      };
    };
    const elements = new Map();
    const getEl = (id) => {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    };
    const doc = {
      documentElement: makeEl('html'),
      getElementById: getEl,
      querySelectorAll: () => [],
      addEventListener: () => {},
    };
    const sandbox = {
      document: doc,
      window: { matchMedia: () => ({ matches: false }), print: () => {} },
      localStorage: { getItem: () => null, setItem: () => {} },
      Date,
      Math,
      Map,
      Set,
      Array,
      Object,
      String,
      Number,
      Boolean,
      RegExp,
      JSON,
      console,
    };
    assert.doesNotThrow(() => vm.runInNewContext(scriptMatch[1], sandbox), 'Inline dashboard JS must execute cleanly at runtime');
    assert.match(getEl('verdict-banner').innerHTML, /Release Ready|Needs Review|Blocked/);
    const kpiCount = (getEl('overview-kpis').innerHTML.match(/class="kpi /g) || []).length;
    assert.equal(kpiCount, 4, `Expected exactly 4 core KPIs in Overview, got ${kpiCount}`);
    assert.match(getEl('domain-matrix').innerHTML, /matrix-row/);
    assert.ok(!getEl('domain-matrix').innerHTML.includes('${'), 'Rendered domain matrix must not contain raw ${...}');

    // Invoke openDomainDrawer for first domain and verify layer-grouped drill-down
    const firstDomId = model.domains[0]?.id;
    assert.ok(firstDomId, 'Expected at least 1 domain in model');
    vm.runInNewContext(`openDomainDrawer(${JSON.stringify(firstDomId)});`, sandbox);
    assert.equal(getEl('domain-drawer').classList.contains('open'), true, 'Drawer must open on domain drill-down');
    assert.match(getEl('drawer-body').innerHTML, /UI Journeys|API &amp; Contracts/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
