import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  REPO_ROOT,
  SCRIPTS_DIR,
  bootstrapWorkspace,
  parseJsonOutput,
  runCli,
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';

test('Tier 1 — Feature #1: cli-guardrails exports & destructive flag filtering', async () => {
  const guardrailsPath = path.join(SCRIPTS_DIR, 'lib', 'cli-guardrails.mjs');
  assert.equal(
    fs.existsSync(guardrailsPath),
    true,
    'Expected scripts/lib/cli-guardrails.mjs to exist (Feature #1)'
  );

  const mod = await import(pathToFileURL(guardrailsPath).href);
  assert.ok(
    mod.DESTRUCTIVE_FLAGS instanceof Set || Array.isArray(mod.DESTRUCTIVE_FLAGS),
    'DESTRUCTIVE_FLAGS must be a Set or Array'
  );
  assert.ok(
    mod.DESTRUCTIVE_FLAG_ALLOWLIST &&
      (mod.DESTRUCTIVE_FLAG_ALLOWLIST instanceof Map ||
        typeof mod.DESTRUCTIVE_FLAG_ALLOWLIST === 'object'),
    'DESTRUCTIVE_FLAG_ALLOWLIST must be a Map or Object'
  );
  assert.equal(
    typeof mod.filterDelegatedArgs,
    'function',
    'filterDelegatedArgs must be an exported function'
  );

  const strippedGaps = mod.filterDelegatedArgs('gaps', ['--json', '--wipe', '--delete']);
  assert.deepEqual(strippedGaps, ['--json']);

  const keptCompile = mod.filterDelegatedArgs('compile', ['--apply', '--wipe']);
  assert.equal(keptCompile.includes('--apply'), true);
  assert.equal(keptCompile.includes('--wipe'), false);

  await withTempWorkspace('t1-f1-guardrails', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const res = runCortex(['gaps', '--json', '--wipe'], tmpDir);
    assert.equal(res.status, 0, `cortex gaps --json --wipe failed:\n${res.combined}`);
    assert.match(res.combined, /Stripped '--wipe'/i);
    const data = parseJsonOutput(res.stdout, 'cortex gaps --json --wipe');
    assert.equal(typeof data, 'object');
  });
});

test('Tier 1 — Feature #2: verify-fast --with-engine discovers modular scripts/tests/*.test.mjs', async () => {
  await withTempWorkspace('t1-f2-engine', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    fs.rmSync(path.join(tmpDir, 'tsconfig.json'), { force: true });

    writeFixtureFile(
      tmpDir,
      'scripts/self-test.mjs',
      [
        "import assert from 'node:assert/strict';",
        "import test from 'node:test';",
        "test('self-test baseline', () => {",
        '  assert.equal(1 + 1, 2);',
        '});',
        '',
      ].join('\n')
    );
    writeFixtureFile(
      tmpDir,
      'scripts/tests/sample-modular.test.mjs',
      [
        "import assert from 'node:assert/strict';",
        "import test from 'node:test';",
        "test('modular sample discovery', () => {",
        '  assert.equal(2 * 2, 4);',
        '});',
        '',
      ].join('\n')
    );

    const res = runCli(
      'verify-fast.mjs',
      ['--with-engine', '--skip-tests', '--skip-map', '--json'],
      tmpDir
    );
    assert.equal(res.status, 0, `verify-fast --with-engine failed:\n${res.combined}`);
    const payload = parseJsonOutput(res.stdout, 'verify-fast --with-engine --json');
    assert.equal(payload.ok, true, 'verify-fast --with-engine must report ok: true');

    const files = payload.stages?.selfTest?.files || payload.stages?.engineTests?.files || [];
    assert.equal(Array.isArray(files), true, 'Expected engine test file list in stages');
    assert.equal(
      files.includes('scripts/self-test.mjs'),
      true,
      `Expected scripts/self-test.mjs in discovered files: ${JSON.stringify(files)}`
    );
    assert.equal(
      files.includes('scripts/tests/sample-modular.test.mjs'),
      true,
      `Expected scripts/tests/sample-modular.test.mjs in discovered files: ${JSON.stringify(files)}`
    );
    assert.equal(
      files.some((f) => f.startsWith('scripts/tests/') && f.endsWith('.test.mjs')),
      true,
      `Expected at least one scripts/tests/*.test.mjs entry: ${JSON.stringify(files)}`
    );
  });
});

test('Tier 1 — Feature #3: verify-fast --help & execution contract for --repeat and --with-nfr', async () => {
  const helpRes = runCli('verify-fast.mjs', ['--help'], REPO_ROOT);
  assert.equal(helpRes.status, 0, `verify-fast --help failed:\n${helpRes.combined}`);
  assert.match(helpRes.combined, /--repeat\b/, 'verify-fast --help must document --repeat');
  assert.match(helpRes.combined, /--with-nfr\b/, 'verify-fast --help must document --with-nfr');

  await withTempWorkspace('t1-f3-repeat-nfr', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    fs.rmSync(path.join(tmpDir, 'tsconfig.json'), { force: true });
    writeFixtureFile(tmpDir, '.env', 'BASE_URL=http://localhost:3000\nTEST_PASSWORD=ci-dummy-pw\n');

    const pwShimPath = writeFixtureFile(
      tmpDir,
      'node_modules/.bin/playwright',
      '#!/bin/sh\necho "SHIM_PW: $*"\nexit 0\n'
    );
    fs.chmodSync(pwShimPath, 0o755);

    const res = runCli(
      'verify-fast.mjs',
      ['--repeat', '2', '--with-nfr', '--skip-map', '--json'],
      tmpDir
    );
    assert.equal(
      res.status,
      0,
      `verify-fast --repeat 2 --with-nfr --skip-map --json failed:\n${res.combined}`
    );
    const data = parseJsonOutput(res.stdout, 'verify-fast --repeat 2 --with-nfr');
    assert.equal(data.ok, true, 'verify-fast --repeat 2 --with-nfr must report ok: true');
    assert.equal(
      data.repeatSummary?.repeat,
      2,
      `Expected repeatSummary.repeat === 2:\n${JSON.stringify(data.repeatSummary)}`
    );
    assert.equal(
      data.repeatSummary?.completedRuns,
      2,
      `Expected repeatSummary.completedRuns === 2:\n${JSON.stringify(data.repeatSummary)}`
    );
    assert.equal(
      data.repeatSummary?.passedRuns,
      2,
      `Expected repeatSummary.passedRuns === 2:\n${JSON.stringify(data.repeatSummary)}`
    );
    assert.equal(
      data.stages?.nfrTests?.status,
      0,
      `Expected stages.nfrTests.status === 0:\n${JSON.stringify(data.stages)}`
    );
    assert.equal(
      data.stages?.nfrTests?.grep,
      '@a11y|@perf|@security|@nfr',
      `Expected exact NFR grep pattern:\n${JSON.stringify(data.stages?.nfrTests)}`
    );
  });
});

test('Tier 1 — Feature #4: orchestrate --loop --skip-tests --json emits tokenUsed & preserves contract', async () => {
  await withTempWorkspace('t1-f4-token-used', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const res = runCli(
      'orchestrate.mjs',
      ['--loop', '--skip-tests', '--json'],
      tmpDir
    );
    assert.equal(
      res.status,
      0,
      `orchestrate --loop --skip-tests --json failed:\n${res.combined}`
    );
    const out = parseJsonOutput(res.stdout, 'orchestrate --loop --json');
    assert.equal(
      Number.isInteger(out.tokenUsed) && out.tokenUsed >= 0,
      true,
      `Expected non-negative integer tokenUsed, got: ${JSON.stringify(out.tokenUsed)}`
    );
    assert.ok(
      Object.hasOwn(out, 'finalBlueprint'),
      'Expected finalBlueprint key in orchestrate --loop --json'
    );
    assert.ok(
      Boolean(out.nextAction || out.finalBlueprint?.nextAction),
      'Expected nextAction (top-level or finalBlueprint.nextAction) in orchestrate --loop --json'
    );
    assert.ok(
      Object.hasOwn(out, 'stoppedReason'),
      'Expected stoppedReason key in orchestrate --loop --json'
    );
  });
});

test('Tier 1 — Feature #5: orchestrate --help documents --reuse and core flags', () => {
  const res = runCli('orchestrate.mjs', ['--help'], REPO_ROOT);
  assert.equal(res.status, 0, `orchestrate --help failed:\n${res.combined}`);
  assert.match(res.combined, /--reuse\b/, 'orchestrate --help must document --reuse');
  assert.match(res.combined, /--loop\b/, 'orchestrate --help must document --loop');
  assert.match(res.combined, /--autonomous\b/, 'orchestrate --help must document --autonomous');
  assert.match(res.combined, /--verify\b/, 'orchestrate --help must document --verify');
});

test('Tier 1 — Feature #6: PerformanceCollector CLS PerformanceObserver & INP/TBT/resource budgets', () => {
  const perfPath = path.join(REPO_ROOT, 'src/shared/nfr/performance.collector.ts');
  const budgetPath = path.join(REPO_ROOT, 'src/data/nfr-budget.builder.ts');
  const perfSrc = fs.readFileSync(perfPath, 'utf8');
  const budgetSrc = fs.readFileSync(budgetPath, 'utf8');

  assert.match(
    perfSrc,
    /PerformanceObserver/,
    'performance.collector.ts must use PerformanceObserver'
  );
  assert.match(
    perfSrc,
    /layout-shift/,
    'performance.collector.ts must observe layout-shift entries'
  );
  assert.match(
    perfSrc,
    /buffered\s*:\s*true/,
    'performance.collector.ts must pass buffered: true to PerformanceObserver'
  );
  assert.match(
    perfSrc,
    /\b(inp|INP|maxInpMs)\b/,
    'performance.collector.ts must support INP budget'
  );
  assert.match(
    perfSrc,
    /\b(tbt|TBT|longtask|maxTbtMs)\b/,
    'performance.collector.ts must support TBT/longtask budget'
  );
  assert.match(
    perfSrc,
    /\b(transferSize|maxTransferBytes|requestCount|maxRequests)\b/,
    'performance.collector.ts must support resource transfer/request budgets'
  );

  for (const field of ['maxInpMs', 'maxTbtMs', 'maxTransferBytes', 'maxRequests']) {
    assert.match(
      budgetSrc,
      new RegExp(`\\b${field}\\b`),
      `nfr-budget.builder.ts must expose ${field}`
    );
  }
});

test('Tier 1 — Feature #7: AccessibilityCollector expanded DOM fallback & axe-core preservation', () => {
  const a11yPath = path.join(REPO_ROOT, 'src/shared/nfr/accessibility.collector.ts');
  const fallbackPath = path.join(REPO_ROOT, 'src/shared/nfr/accessibility.fallback.ts');
  const collectorSrc = fs.readFileSync(a11yPath, 'utf8');
  const combinedSrc =
    collectorSrc + (fs.existsSync(fallbackPath) ? `\n${fs.readFileSync(fallbackPath, 'utf8')}` : '');

  assert.match(
    collectorSrc,
    /@axe-core\/playwright/,
    'accessibility.collector.ts must preserve @axe-core/playwright support'
  );
  assert.match(
    combinedSrc,
    /label|aria-label|aria-labelledby/i,
    'DOM fallback must check form labels / accessible names'
  );
  assert.match(
    combinedSrc,
    /landmark|role=["'](main|navigation|banner|contentinfo)|<main|<nav/i,
    'DOM fallback must check ARIA landmarks'
  );
  assert.match(
    combinedSrc,
    /h1|h2|heading/i,
    'DOM fallback must check heading hierarchy'
  );
});

test('Tier 1 — Feature #8: SecurityHygieneCollector storage secret & CSP weakness checks', () => {
  const secPath = path.join(REPO_ROOT, 'src/shared/nfr/security.collector.ts');
  const helpersPath = path.join(REPO_ROOT, 'src/shared/nfr/security.helpers.ts');
  const budgetPath = path.join(REPO_ROOT, 'src/data/nfr-budget.builder.ts');
  const secSrc =
    fs.readFileSync(secPath, 'utf8') +
    (fs.existsSync(helpersPath) ? `\n${fs.readFileSync(helpersPath, 'utf8')}` : '');
  const budgetSrc = fs.readFileSync(budgetPath, 'utf8');

  assert.match(
    secSrc,
    /localStorage|sessionStorage/,
    'security collector must inspect localStorage/sessionStorage for secrets'
  );
  assert.match(
    secSrc,
    /unsafe-inline|unsafe-eval/,
    'security collector must detect CSP weaknesses (unsafe-inline / unsafe-eval)'
  );
  assert.match(
    budgetSrc,
    /\bcheckStorageSecrets\b/,
    'nfr-budget.builder.ts must expose checkStorageSecrets'
  );
  assert.match(
    budgetSrc,
    /\bcheckCspStrength\b/,
    'nfr-budget.builder.ts must expose checkCspStrength'
  );
});

test('Tier 1 — Feature #9: LayoutCollector exported, wired in app.fixture & NfrBudgetBuilder.layout()', () => {
  const layoutPath = path.join(REPO_ROOT, 'src/shared/nfr/layout.collector.ts');
  assert.equal(
    fs.existsSync(layoutPath),
    true,
    'Expected src/shared/nfr/layout.collector.ts to exist (Feature #9)'
  );
  const layoutSrc = fs.readFileSync(layoutPath, 'utf8');
  assert.match(layoutSrc, /export\s+class\s+LayoutCollector\b/);
  assert.match(layoutSrc, /naturalWidth/, 'LayoutCollector must detect broken images');
  assert.match(
    layoutSrc,
    /scrollWidth|overflow/i,
    'LayoutCollector must detect horizontal overflow'
  );

  const indexSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/shared/nfr/index.ts'),
    'utf8'
  );
  assert.match(
    indexSrc,
    /LayoutCollector/,
    'src/shared/nfr/index.ts must re-export LayoutCollector'
  );

  const fixtureSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/fixtures/app.fixture.ts'),
    'utf8'
  );
  assert.match(
    fixtureSrc,
    /layoutCollector/,
    'src/fixtures/app.fixture.ts must wire layoutCollector fixture'
  );

  const budgetSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/data/nfr-budget.builder.ts'),
    'utf8'
  );
  assert.match(
    budgetSrc,
    /\blayout\s*\(/,
    'NfrBudgetBuilder must expose layout() method'
  );
});

test('Tier 1 — Feature #10: runtime-guard supports ASQE_STRICT_RUNTIME_GUARD & failOnRuntimeAnomalies', () => {
  const guardPath = path.join(REPO_ROOT, 'src/shared/nfr/runtime-guard.ts');
  const src = fs.readFileSync(guardPath, 'utf8');
  assert.match(
    src,
    /ASQE_STRICT_RUNTIME_GUARD/,
    'runtime-guard.ts must support ASQE_STRICT_RUNTIME_GUARD env flag'
  );
  assert.match(
    src,
    /failOnRuntimeAnomalies/,
    'runtime-guard.ts must support failOnRuntimeAnomalies option'
  );
});

test('Tier 1 — Feature #11: tests/nfr-baseline.spec.ts exists with @nfr tags & passes audit-solid', () => {
  const specPath = path.join(REPO_ROOT, 'tests/nfr-baseline.spec.ts');
  assert.equal(
    fs.existsSync(specPath),
    true,
    'Expected tests/nfr-baseline.spec.ts to exist (Feature #11)'
  );
  const specSrc = fs.readFileSync(specPath, 'utf8');
  assert.match(specSrc, /@nfr\b/, 'nfr-baseline.spec.ts must include @nfr tag');
  assert.match(
    specSrc,
    /@fixtures\/app\.fixture/,
    'nfr-baseline.spec.ts must import from @fixtures/app.fixture'
  );
  assert.match(
    specSrc,
    /NfrBudgetBuilder/,
    'nfr-baseline.spec.ts must use NfrBudgetBuilder'
  );
  assert.match(
    specSrc,
    /test\.step\(/,
    'nfr-baseline.spec.ts must group assertions with test.step()'
  );

  const auditRes = runCli('audit-solid.mjs', [], REPO_ROOT);
  assert.equal(auditRes.status, 0, `audit-solid.mjs failed:\n${auditRes.combined}`);
});

test('Tier 1 — Cloud Telemetry Contract: report-cloud --dry-run schemaVersion 1.0.0 & <= 64 KB', async () => {
  await withTempWorkspace('t1-cloud-contract', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const res = runCli('report-cloud.mjs', ['--dry-run'], tmpDir);
    assert.equal(res.status, 0, `report-cloud --dry-run failed:\n${res.combined}`);

    const payload = parseJsonOutput(res.stdout, 'report-cloud --dry-run');
    assert.equal(payload.schemaVersion, '1.0.0');
    assert.equal(typeof payload.cliVersion, 'string');
    assert.ok(payload.cliVersion.length > 0);
    assert.equal(typeof payload.repositoryName, 'string');
    assert.equal(
      Number.isInteger(payload.maturityStage) &&
        payload.maturityStage >= 0 &&
        payload.maturityStage <= 4,
      true,
      `maturityStage must be 0..4, got ${payload.maturityStage}`
    );
    assert.equal(typeof payload.maturityStageName, 'string');
    assert.equal(typeof payload.solidPassed, 'boolean');
    assert.ok(
      ['local', 'github-actions', 'azure-devops', 'gitlab-ci'].includes(
        payload.ciProvider
      ),
      `Unexpected ciProvider: ${payload.ciProvider}`
    );
    assert.equal(typeof payload.nfrCoverage, 'object');
    assert.ok(payload.nfrCoverage !== null);

    const byteSize = Buffer.byteLength(JSON.stringify(payload), 'utf8');
    assert.ok(
      byteSize <= 64 * 1024,
      `Cloud telemetry payload exceeds 64 KB (${byteSize} bytes)`
    );
  });
});
