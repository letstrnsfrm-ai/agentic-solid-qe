import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  NFR_CHARTERS, STAGE2_EXPANSION_CHARTERS, NFR_DIMENSION_DEFS, isNfrCharter, isStage2ExpansionCharter,
  computeNfrCoverage, buildNfrHealthSnapshot, formatCompactNfrLine, formatCompactNfrHealth,
  appendNfrGateOptions, scoreGateOptionForFocus, resolveNfrPivotTarget, evaluateNfrObjectiveComplete,
} from '../lib/nfr-orchestration.mjs';
import {
  COVERAGE_DIMENSIONS, NFR_DIMENSIONS, readRuntimeCoverageState,
  indexSpecExecutionStatus, classifyRecordExecution, buildCoverageMatrix,
} from '../lib/coverage-matrix.mjs';
import { compileOntologyIndex } from '../lib/ontology/compile.mjs';
import { analyzeCoverage, formatCompactCoverage } from '../analyze-coverage.mjs';
import { buildOrchestrationBlueprint, formatCompactBlueprint } from '../orchestrate.mjs';
import { VALID_FOCUS_MODES, rankAndSelectGateOption, isObjectiveComplete, isItemQuarantined } from '../lib/autonomous-mode.mjs';
import { estimateTokens } from '../lib/cli-output.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

function createTempWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-m4-'));
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function writeText(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text, 'utf8');
}

function seedBaselineWorkspace(root, { tapeCharter = 'happy-path-baseline', includeNfrSpec = false, includeApiClient = false } = {}) {
  writeText(
    path.join(root, '.agents/domain/domain-memory.md'),
    '# Domain Memory\n- **Application Name:** DemoApp\n- **Base URL:** `https://app.speedshop.internal`\n'
  );
  writeText(
    path.join(root, '.agents/domain/shards/checkout.md'),
    '# Checkout Shard\n- **Routes:** `/checkout`\n- **Owner Squad:** core\n- **Last Verified:** 2026-12-01\n'
  );
  writeText(path.join(root, '.github/workflows/playwright-ci.yml'), 'name: CI\non: [push]\n');
  writeJson(path.join(root, '.exploratory/tapes/checkout-flow.json'), {
    scenarioId: 'checkout-flow',
    title: 'Checkout Flow',
    charter: tapeCharter,
    persona: 'standard_user',
    steps: [{ stepNumber: 1, action: 'navigate', target: '/checkout' }],
  });
  writeText(
    path.join(root, 'tests/checkout-flow.spec.ts'),
    `import { test } from '@fixtures/app.fixture';\ntest('checkout-flow @p0 @smoke', async ({ page }) => { await page.goto('/checkout'); });\n`
  );
  if (includeNfrSpec) {
    writeText(
      path.join(root, 'tests/nfr-checkout.spec.ts'),
      `import { test } from '@fixtures/app.fixture';\ntest('checkout nfr @nfr @a11y @perf @security @visual @layout @resilience', async ({ page }) => { await page.goto('/checkout'); });\n`
    );
  }
  if (includeApiClient) {
    writeText(
      path.join(root, 'src/api/checkout.client.ts'),
      'export class CheckoutApiClient {}\n'
    );
  }
}

// ============================================================================
// Feature #16 — Charter Fix & NFR Maturity Progression
// ============================================================================
test('Feature #16: orchestrate.mjs and analyze-coverage.mjs contain zero invalid accessibility-audit references', () => {
  const orchSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts/orchestrate.mjs'), 'utf8');
  const covSrc = fs.readFileSync(path.join(REPO_ROOT, 'scripts/analyze-coverage.mjs'), 'utf8');
  assert.equal(orchSrc.includes('accessibility-audit'), false, 'orchestrate.mjs must not reference accessibility-audit');
  assert.equal(covSrc.includes('accessibility-audit'), false, 'analyze-coverage.mjs must not reference accessibility-audit');
});

test('Feature #16: all NFR charters and aliases are recognized in maturity progression', () => {
  for (const charter of [
    'accessibility',
    'performance-budget',
    'security-hygiene',
    'visual-regression',
    'chaos-network-500',
    'performance',
    'security',
    'visual',
    'layout',
    'resilience',
  ]) {
    assert.equal(isNfrCharter(charter), true, `Expected ${charter} to be an NFR charter`);
    assert.equal(isStage2ExpansionCharter(charter), true, `Expected ${charter} to be a Stage 2 expansion charter`);
  }
  assert.equal(isNfrCharter('happy-path-baseline'), false);
  assert.equal(isStage2ExpansionCharter('happy-path-baseline'), false);

  const tmp = createTempWorkspace();
  try {
    seedBaselineWorkspace(tmp, { tapeCharter: 'performance-budget' });
    const cov = analyzeCoverage(tmp, { writeGraph: false });
    assert.equal(cov.coverageMaturityStage.stage, 3, 'NFR charter tape should advance maturity past Stage 2');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================================
// Feature #17 — End-to-End NFR Orchestration & GATE_OPTIONS
// ============================================================================
test('Feature #17: analyze-coverage --compact surfaces NFR line within <= 220 token budget', () => {
  const cov = analyzeCoverage(REPO_ROOT, { writeGraph: false, summary: true });
  const compact = formatCompactCoverage(cov);
  assert.match(compact, /^NFR\s+\|\s+nfr=\d+/m, 'Compact coverage output must contain NFR summary line');
  assert.ok(estimateTokens(compact) <= 220, `Compact output exceeded 220 tokens: ${estimateTokens(compact)}`);

  const nfrLine = formatCompactNfrLine(cov);
  assert.match(nfrLine, /^NFR\s+\|/);
  assert.ok(Array.isArray(cov.nfrCoverage.missingDimensions));
});

test('Feature #17: orchestrate healthSnapshot, compact HEALTH, and Stage 2-4 GATE_OPTIONS emit schema-valid NFR options', () => {
  const schema = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, '.agents/domain/session-tape.schema.json'), 'utf8')
  );
  const validSchemaCharters = new Set(schema.properties.charter.enum);

  const bp = buildOrchestrationBlueprint(REPO_ROOT);
  assert.equal(typeof bp.healthSnapshot.nfrSpecs, 'number');
  assert.ok(bp.healthSnapshot.nfrCoverage && typeof bp.healthSnapshot.nfrCoverage === 'object');
  const compactBp = formatCompactBlueprint(bp);
  assert.match(compactBp, /^HEALTH\s+\|.*nfr:\d+/m);

  // Ontology option must remain ahead of NFR options
  const opts = bp.nextAction.gatePayload?.options || [];
  const ontIdx = opts.findIndex((o) => o.id === 'ontology-gap-reuse');
  const nfrIdx = opts.findIndex((o) => String(o.id || '').startsWith('nfr-expand-'));
  assert.ok(ontIdx !== -1, 'Expected ontology-gap-reuse option on REPO_ROOT');
  assert.ok(nfrIdx !== -1, 'Expected at least one NFR expansion option on REPO_ROOT');
  assert.ok(ontIdx < nfrIdx, 'Ontology options must precede NFR options');

  for (const o of opts.filter((x) => String(x.id || '').startsWith('nfr-expand-'))) {
    assert.ok(validSchemaCharters.has(o.charter), `NFR gate option charter '${o.charter}' must be schema-valid`);
    assert.ok(o.label.length <= 200);
    assert.ok(o.command.length <= 500);
  }
  assert.ok(opts.length <= 20);

  // Stage 4 workspace with missing NFR dimensions must still emit stage4-expansion-advisory with NFR options
  const tmp = createTempWorkspace();
  try {
    seedBaselineWorkspace(tmp, { tapeCharter: 'boundary-analysis', includeNfrSpec: false, includeApiClient: true });
    const stage4Bp = buildOrchestrationBlueprint(tmp);
    assert.equal(stage4Bp.nextAction.gatePayload?.gateId, 'stage4-expansion-advisory');
    const stage4NfrOpts = (stage4Bp.nextAction.gatePayload?.options || []).filter((o) =>
      String(o.id || '').startsWith('nfr-expand-')
    );
    assert.ok(stage4NfrOpts.length >= 1, 'Stage 4 with missing NFR dimensions must emit actionable NFR options');
    for (const o of stage4NfrOpts) {
      assert.ok(validSchemaCharters.has(o.charter), `Stage 4 NFR option charter '${o.charter}' must be schema-valid`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ============================================================================
// Feature #18 — Autonomous Mode 'nfr' Focus & NFR Goal Tracking
// ============================================================================
test('Feature #18: VALID_FOCUS_MODES includes nfr, CLI --help documents it, and quarantine matches NFR suffixes', () => {
  assert.ok(VALID_FOCUS_MODES.includes('nfr'));
  const helpOut = execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts/orchestrate.mjs'), '--help'], {
    encoding: 'utf8',
  });
  assert.match(helpOut, /--focus\s+[^\n]*\bnfr\b/);

  const session = { quarantined: [{ key: 'checkout' }] };
  for (const suffix of ['a11y', 'perf', 'security', 'visual', 'layout', 'resilience', 'nfr']) {
    assert.equal(isItemQuarantined(session, `checkout-${suffix}`), true, `Expected checkout-${suffix} to be quarantined`);
  }
});

test('Feature #18: rankAndSelectGateOption prioritizes NFR options in nfr mode, factors NFR gaps in full mode, and pivots Stage 1 to valid NFR charter', () => {
  const blueprint = {
    maturityStage: 'Stage 2',
    healthSnapshot: {
      nfrSpecs: 0,
      nfrCoverage: {
        a11ySpecs: 0,
        perfSpecs: 0,
        securitySpecs: 1,
        visualSpecs: 0,
        layoutSpecs: 0,
        resilienceSpecs: 0,
        totalNfrSpecs: 1,
        nfrTapes: 0,
        missingDimensions: ['a11y', 'perf', 'visual', 'layout', 'resilience'],
      },
    },
    nextAction: {
      priority: 7,
      gatePayload: {
        gateId: 'stage2-expansion-advisory',
        options: [
          { id: 'stage2-clone-negative', label: '(Recommended) Clone negative', charter: 'boundary-analysis', command: 'npx cortex orchestrate --tape clone flow flow-negative' },
          { id: 'nfr-expand-a11y', label: '@p2 Accessibility (accessibility)', charter: 'accessibility', nfrDimension: 'a11y', command: 'npx cortex orchestrate --tape clone flow flow-a11y --charter accessibility' },
          { id: 'verify-suite', label: 'Run full verification gate', command: 'npx cortex orchestrate --verify' },
        ],
      },
    },
  };

  const nfrSel = rankAndSelectGateOption(blueprint, { objectives: { focus: 'nfr', routes: [], goal: '' }, quarantined: [] });
  assert.equal(nfrSel.chosen?.id, 'nfr-expand-a11y');

  const fullScore = scoreGateOptionForFocus(blueprint.nextAction.gatePayload.options[1], 'full', blueprint);
  assert.ok(fullScore.delta > 20, 'full focus should grant bonus score for closing missing NFR gap');

  // Stage 1 shard pivot in nfr mode
  const stage1Bp = {
    ...blueprint,
    queuePreview: { uncoveredShards: ['checkout.md', 'billing.md'] },
    nextAction: {
      gatePayload: {
        gateId: 'stage1-scenario-selection',
        shard: 'checkout',
        options: [],
      },
    },
  };
  const pivot = rankAndSelectGateOption(stage1Bp, {
    objectives: { focus: 'nfr', routes: [], goal: '' },
    quarantined: [{ key: 'checkout' }],
  });
  assert.equal(pivot.chosen?.shard, 'billing');
  assert.equal(pivot.chosen?.charter, 'accessibility');
  assert.match(pivot.chosen?.command || '', /--charter accessibility/);

  const directPivot = resolveNfrPivotTarget('payments', {
    healthSnapshot: { nfrCoverage: { missingDimensions: ['perf', 'security'] } },
  });
  assert.equal(directPivot.charter, 'performance-budget');
});

test('Feature #18: isObjectiveComplete tracks NFR completion accurately without premature exit', () => {
  const session = { objectives: { focus: 'nfr', routes: [], goal: '' }, quarantined: [] };
  const incompleteBp = {
    healthSnapshot: {
      domainShards: 1,
      uncoveredShards: 0,
      uncompiledTapes: 0,
      failingTestArtifacts: 0,
      automatedSpecs: 2,
      ciConfigured: true,
      nfrSpecs: 1,
      nfrCoverage: { totalNfrSpecs: 1, missingDimensions: ['perf', 'visual'] },
    },
    queuePreview: { uncoveredShards: [] },
    nextAction: {
      priority: 7,
      gatePayload: {
        gateId: 'stage4-expansion-advisory',
        options: [
          { id: 'nfr-expand-perf', label: '@p2 Performance', charter: 'performance-budget', nfrDimension: 'perf', command: 'npx cortex orchestrate --tape clone a a-perf' },
          { id: 'verify-suite', label: 'Verify', command: 'npx cortex orchestrate --verify' },
        ],
      },
    },
  };
  assert.equal(isObjectiveComplete(incompleteBp, session).complete, false);

  const completeBp = {
    ...incompleteBp,
    healthSnapshot: {
      ...incompleteBp.healthSnapshot,
      nfrSpecs: 6,
      nfrCoverage: { totalNfrSpecs: 6, missingDimensions: [] },
    },
  };
  assert.equal(isObjectiveComplete(completeBp, session).complete, true);
});

// ============================================================================
// Feature #19 — Coverage Matrix & Execution-Verified Ontology Status
// ============================================================================
test('Feature #19: buildCoverageMatrix handles empty inputs, unmapped fallback, mixed runtime states, and M5 fields', () => {
  const empty = buildCoverageMatrix();
  assert.deepEqual(empty.dimensions, COVERAGE_DIMENSIONS);
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.summary.functionalCovered, 0);
  assert.equal(empty.summary.nfrCovered, 0);
  assert.equal(empty.summary.verifiedPassing, 0);
  assert.equal(empty.summary.unverified, 0);
  assert.equal(empty.summary.failing, 0);

  // Unmapped fallback when shards & ontology are empty
  const unmapped = buildCoverageMatrix({
    specs: [{ file: 'tests/solo.spec.ts', tags: ['@p0', '@a11y'], rawContent: 'toPassAxeAudit' }],
    runtimeState: {
      tests: { 'tests/solo.spec.ts::solo test': { status: 'passed', durationMs: 100 } },
      runtimeAnomalies: [{ specFile: 'tests/solo.spec.ts', testTitle: 'solo test', kind: 'console-error', message: 'boom' }],
      nfrAnnotations: [{ specFile: 'tests/solo.spec.ts', testTitle: 'solo test', type: 'security', description: 'csp ok' }],
    },
  });
  assert.equal(unmapped.rows.length, 1);
  assert.equal(unmapped.rows[0].kind, 'unmapped');
  assert.equal(unmapped.rows[0].cells.functional.status, 'verified-passing');
  assert.equal(unmapped.rows[0].cells.a11y.status, 'verified-passing');
  assert.equal(unmapped.rows[0].cells.security.status, 'verified-passing');
  assert.equal(unmapped.summary.runtimeAnomaliesCount, 1);

  // Mixed passed/failed/skipped/unverified with shards + tapes
  const mixed = buildCoverageMatrix({
    shards: [
      { id: 'checkout', title: 'Checkout', routes: ['/checkout'] },
      { id: 'catalog', title: 'Catalog', routes: ['/catalog'] },
    ],
    specs: [
      { file: 'tests/checkout.spec.ts', tags: ['@p0', '@a11y'], rawContent: '/checkout a11yCollector' },
      { file: 'tests/checkout-perf.spec.ts', tags: ['@perf'], rawContent: '/checkout perfCollector' },
      { file: 'tests/catalog.spec.ts', tags: ['@p0', '@layout'], rawContent: '/catalog layoutCollector' },
      { file: 'tests/catalog-resilience.spec.ts', tags: ['@resilience'], rawContent: '/catalog setOffline(true)' },
    ],
    tapes: [
      { scenarioId: 'checkout-visual', charter: 'visual-regression', title: 'Checkout visual' },
    ],
    runtimeState: {
      tests: {
        'tests/checkout.spec.ts::checkout happy path': { status: 'passed' },
        'tests/checkout-perf.spec.ts::checkout perf budget': { status: 'failed' },
        'tests/catalog.spec.ts::catalog layout': { status: 'skipped' },
      },
    },
  });
  const s = mixed.summary;
  assert.equal(s.functionalTotal, 2);
  assert.equal(s.functionalCovered, 2);
  assert.equal(s.nfrTotal, 2 * NFR_DIMENSIONS.length);
  assert.equal(s.verifiedPassing + s.unverified + s.failing, s.functionalCovered + s.nfrCovered);
  assert.equal(mixed.rows[0].cells.functional.status, 'verified-passing');
  assert.equal(mixed.rows[0].cells.perf.status, 'failing');
  assert.equal(mixed.rows[0].cells.visual.status, 'unverified');
  assert.equal(mixed.rows[1].cells.functional.status, 'skipped');
  assert.equal(mixed.rows[1].cells.resilience.status, 'unverified');
});

test('Feature #19: compileOntologyIndex exposes execution-verified vs unverified vs failing status and preserves legacy fields', () => {
  const withoutRuntime = compileOntologyIndex(REPO_ROOT, null, { runtimeState: null });
  assert.ok(withoutRuntime);
  assert.equal(withoutRuntime.summary.hasRuntimeState, false);
  assert.equal(withoutRuntime.summary.coveredEntities, 4);
  assert.equal(withoutRuntime.summary.verifiedEntities, 0);
  assert.equal(withoutRuntime.summary.unverifiedEntities, 4);

  const sampleSpecs = Object.values(withoutRuntime.semanticIndex.byEntity).flatMap((e) => e.specs);
  const firstSpec = sampleSpecs[0];
  assert.ok(firstSpec, 'Expected at least one spec mapped in reference ontology');

  const withRuntime = compileOntologyIndex(REPO_ROOT, null, {
    runtimeState: {
      tests: {
        [`${firstSpec}::passing case`]: { status: 'passed' },
      },
    },
  });
  assert.equal(withRuntime.summary.hasRuntimeState, true);
  assert.equal(withRuntime.summary.coveredEntities, withoutRuntime.summary.coveredEntities);
  assert.ok(withRuntime.summary.verifiedEntities >= 1);
  assert.equal(
    withRuntime.coverage.entities.verified + withRuntime.coverage.entities.unverified + withRuntime.coverage.entities.failing,
    withRuntime.coverage.entities.covered
  );

  const withFailure = compileOntologyIndex(REPO_ROOT, null, {
    runtimeState: {
      specs: { [firstSpec]: { status: 'failed', failed: 1 } },
    },
  });
  assert.ok(withFailure.summary.failingEntities >= 1);
});

test('Feature #19: analyzeCoverage --json exposes coverageMatrix alongside existing top-level keys', () => {
  const tmp = createTempWorkspace();
  try {
    seedBaselineWorkspace(tmp, { includeNfrSpec: true });
    writeJson(path.join(tmp, 'reports/.coverage-state.json'), {
      lastRun: { status: 'passed', passed: 2, failed: 0, skipped: 0, totalExecuted: 2 },
      tests: {
        'tests/checkout-flow.spec.ts::checkout-flow @p0 @smoke': { status: 'passed' },
        'tests/nfr-checkout.spec.ts::checkout nfr': { status: 'passed' },
      },
    });
    const state = readRuntimeCoverageState(tmp);
    assert.ok(state && state.tests);
    assert.equal(indexSpecExecutionStatus(state).get('tests/checkout-flow.spec.ts')?.status, 'passed');
    assert.equal(classifyRecordExecution({ specs: ['tests/checkout-flow.spec.ts'], tapes: [] }, indexSpecExecutionStatus(state)), 'verified-passing');

    const fullCov = analyzeCoverage(tmp, { writeGraph: false });
    assert.ok(fullCov.coverageMatrix);
    assert.deepEqual(fullCov.coverageMatrix.dimensions, COVERAGE_DIMENSIONS);
    assert.ok(fullCov.coverageMatrix.summary.verifiedPassing >= 1);
    assert.ok(fullCov.nfrCoverage);

    const summaryCov = analyzeCoverage(tmp, { writeGraph: false, summary: true });
    assert.ok(summaryCov.coverageMatrix);
    assert.equal(summaryCov.coverageMatrix.summary.functionalCovered, fullCov.coverageMatrix.summary.functionalCovered);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Regression #17/#18: Stage 1 --focus nfr picks *-a11y over *-negative and Stage 2-4 clamps labels/commands', () => {
  const tmp = createTempWorkspace();
  try {
    writeText(path.join(tmp, '.agents/domain/domain-memory.md'), '# Domain Memory\n- **Base URL:** `https://app.speedshop.internal`\n');
    writeText(path.join(tmp, '.agents/domain/shards/checkout.md'), '# Checkout\n- **Routes:** `/checkout`\n');
    const stage1Bp = buildOrchestrationBlueprint(tmp);
    const pick = rankAndSelectGateOption(stage1Bp, { objectives: { focus: 'nfr', goal: 'Cover NFRs' }, quarantine: [] });
    assert.equal(pick.chosen.id, 'checkout-a11y');
    assert.equal(pick.chosen.charter, 'accessibility');
    assert.equal(
      scoreGateOptionForFocus({ id: 'checkout-negative', label: '@p1 Validation Error Resilience', charter: 'boundary-analysis', command: 'npx cortex orchestrate --explore start' }, 'nfr', stage1Bp).delta,
      0
    );
    const longSlug = 's'.repeat(200);
    writeText(path.join(tmp, '.github/workflows/playwright-ci.yml'), 'name: CI\non: [push]\n');
    writeJson(path.join(tmp, `.exploratory/tapes/${longSlug}.json`), {
      scenarioId: longSlug, title: 'Long Flow', charter: 'happy-path-baseline', persona: 'user',
      steps: [{ stepNumber: 1, action: 'navigate', target: '/checkout' }],
    });
    writeText(path.join(tmp, `tests/${longSlug}.spec.ts`), `import { test } from '@fixtures/app.fixture';\ntest('long @p0', async ({ page }) => { await page.goto('/checkout'); });\n`);
    const opts = buildOrchestrationBlueprint(tmp).nextAction?.gatePayload?.options || [];
    assert.ok(opts.length > 0 && opts.length <= 20);
    for (const o of opts) {
      assert.ok(o.label.length <= 200 && o.command.length <= 500, `Option ${o.id} exceeded bounds`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Regression #19: coverage-matrix filters malformed byEntity specs/tapes, maps timedOut/interrupted, and hardens runtimeAnomaliesCount', () => {
  const m = buildCoverageMatrix({
    ontology: { semanticIndex: { byEntity: { Order: { id: 'Order', name: 'Order', routes: ['/orders'], specs: [null, '', '   ', undefined, 42], tapes: [null, '', '  ', 7] } } } },
    runtimeState: {
      specs: { 'tests/timeout.spec.ts': { status: 'timedOut' }, 'tests/interrupted.spec.ts': { status: 'interrupted' } },
      runtimeAnomalies: [{ specFile: 'tests/a.spec.ts', kind: 'console-error', message: 'err' }, null, undefined, 'bad', [], 123],
    },
  });
  assert.equal(m.rows[0].cells.functional.covered, false);
  assert.equal(m.rows[0].cells.functional.status, 'uncovered');
  assert.deepEqual(m.rows[0].specs, []);
  assert.deepEqual(m.rows[0].tapes, []);
  assert.equal(m.summary.functionalCovered, 0);
  assert.equal(m.summary.runtimeAnomaliesCount, 1);
  const statusMap = indexSpecExecutionStatus({ specs: { 'tests/timeout.spec.ts': { status: 'timedOut' }, 'tests/interrupted.spec.ts': { status: 'interrupted' } } });
  assert.equal(statusMap.get('tests/timeout.spec.ts')?.status, 'failed');
  assert.equal(statusMap.get('tests/interrupted.spec.ts')?.status, 'failed');
});

test('Regression #18: Stage 1 --focus nfr pivots to next unquarantined NFR dimension and handles full NFR quarantine', () => {
  const tmp = createTempWorkspace();
  try {
    writeText(path.join(tmp, '.agents/domain/domain-memory.md'), '# Domain Memory\n- **Base URL:** `https://app.acmecorp.test`\n');
    writeText(path.join(tmp, '.agents/domain/shards/checkout.md'), '# Checkout\n- **Routes:** `/checkout`\n');
    const bp = buildOrchestrationBlueprint(tmp);
    const nextPick = rankAndSelectGateOption(bp, { objectives: { focus: 'nfr', goal: 'Cover NFRs' }, quarantined: [{ key: 'checkout-a11y', reason: 'blocked' }] });
    assert.equal(nextPick.allQuarantined, false);
    assert.equal(nextPick.chosen.id, 'checkout-perf');
    assert.equal(nextPick.chosen.charter, 'performance-budget');
    const allSix = { objectives: { focus: 'nfr', goal: 'Cover NFRs' }, quarantined: NFR_DIMENSION_DEFS.map((d) => ({ key: `checkout-${d.slugSuffix}`, reason: 'blocked' })) };
    assert.equal(resolveNfrPivotTarget('checkout', bp, { session: allSix, isItemQuarantined }), null);
    const exhausted = rankAndSelectGateOption(bp, allSix);
    assert.equal(exhausted.chosen, null);
    assert.equal(exhausted.allQuarantined, true);
    writeText(path.join(tmp, '.agents/domain/shards/billing.md'), '# Billing\n- **Routes:** `/billing`\n');
    const multiPick = rankAndSelectGateOption(buildOrchestrationBlueprint(tmp), allSix);
    assert.equal(multiPick.allQuarantined, false);
    assert.equal(multiPick.chosen.id, 'billing-a11y');
    assert.equal(multiPick.chosen.charter, 'accessibility');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
