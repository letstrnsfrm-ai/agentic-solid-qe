import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DESTRUCTIVE_FLAGS,
  DESTRUCTIVE_FLAG_ALLOWLIST,
  filterDelegatedArgs,
} from '../lib/cli-guardrails.mjs';
import {
  NFR_GREP_PATTERN,
  discoverEngineTestFiles,
  formatRepeatSummaryLine,
  parseRepeatCount,
  parseVerifyArgs,
  summarizeRepeatRuns,
} from '../lib/verify-helpers.mjs';
import {
  resolveExplicitWorkers,
  runFastVerify,
  sanitizeSpecList,
} from '../verify-fast.mjs';
import { runOrchestratorLoop } from '../orchestrate.mjs';
import { executeWorkOrder } from '../runner-daemon.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

function writeFile(root, relPath, content, mode) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  if (mode !== undefined) fs.chmodSync(full, mode);
  return full;
}

function makeTempWorkspace(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function installStubBins(tmpDir, { playwrightScript } = {}) {
  const tscBody = '#!/bin/sh\nexit 0\n';
  writeFile(tmpDir, 'node_modules/.bin/tsc', tscBody, 0o755);
  writeFile(tmpDir, 'tsconfig.json', JSON.stringify({ compilerOptions: { noEmit: true } }));

  if (playwrightScript) {
    writeFile(tmpDir, 'node_modules/.bin/playwright', playwrightScript, 0o755);
  }
}

test('Feature #1: cli-guardrails enforces heal vs heal-action boundary and strips destructive flags', () => {
  assert.ok(DESTRUCTIVE_FLAGS.has('--apply'));
  assert.ok(DESTRUCTIVE_FLAGS.has('--force-shared'));
  assert.ok(DESTRUCTIVE_FLAG_ALLOWLIST.heal.has('--apply'));
  assert.ok(!DESTRUCTIVE_FLAG_ALLOWLIST['heal-action'].has('--apply'));
  assert.ok(DESTRUCTIVE_FLAG_ALLOWLIST['heal-action'].has('--force-shared'));

  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(String(msg));
  try {
    assert.deepEqual(
      filterDelegatedArgs('heal', ['--apply', '--force-shared', '--spec', 'tests/a.spec.ts']),
      ['--apply', '--force-shared', '--spec', 'tests/a.spec.ts']
    );
    assert.deepEqual(
      filterDelegatedArgs('heal-action', ['--apply', '--force-shared', '--spec', 'tests/a.spec.ts'], {
        boundaryLabel: 'heal',
      }),
      ['--force-shared', '--spec', 'tests/a.spec.ts']
    );
    assert.ok(warnings.some((w) => w.includes("'--apply'") && w.includes("'heal'")));

    assert.deepEqual(
      filterDelegatedArgs('orchestrate', ['--reset', '--force-shared', '--wipe']),
      ['--reset', '--force-shared']
    );
    assert.deepEqual(
      filterDelegatedArgs('verify', ['--fast', '--apply=true', '--with-nfr', '--repeat=3']),
      ['--fast', '--with-nfr', '--repeat=3']
    );
    assert.deepEqual(
      filterDelegatedArgs('explore', ['--force', '--shard', 's1']),
      ['--shard', 's1']
    );
    for (const protoKey of ['toString', 'constructor', '__proto__', 'valueOf']) {
      assert.deepEqual(
        filterDelegatedArgs(protoKey, ['--apply', '--force', '--safe']),
        ['--safe']
      );
    }
    assert.deepEqual(filterDelegatedArgs(Symbol('sym'), ['--apply', '--safe']), ['--safe']);
    assert.ok(warnings.some((w) => w.includes("'--apply'") && w.includes("'Symbol(sym)'")));
    const hostile = { toString() { throw new Error('boom'); }, valueOf() { throw new Error('boom'); } };
    assert.deepEqual(filterDelegatedArgs(Object.create(null), ['--apply', '--safe']), ['--safe']);
    assert.deepEqual(filterDelegatedArgs('verify', ['--apply', '--safe'], { boundaryLabel: Object.create(null) }), ['--safe']);
    assert.deepEqual(filterDelegatedArgs('verify', ['--apply', '--safe'], { boundaryLabel: hostile }), ['--safe']);
  } finally {
    console.warn = origWarn;
  }
});

test('Feature #2: discoverEngineTestFiles finds self-test + sorted modular tests and ignores symlinks', () => {
  const tmpDir = makeTempWorkspace('asqe-engine-disc-');
  const extDir = makeTempWorkspace('asqe-engine-ext-');
  const wsDir = makeTempWorkspace('asqe-engine-ws-');
  try {
    writeFile(tmpDir, 'scripts/self-test.mjs', 'import test from "node:test"; test("ok", () => {});\n');
    writeFile(tmpDir, 'scripts/tests/zeta.test.mjs', 'import test from "node:test"; test("z", () => {});\n');
    writeFile(tmpDir, 'scripts/tests/alpha.test.mjs', 'import test from "node:test"; test("a", () => {});\n');
    writeFile(tmpDir, 'scripts/tests/helper.mjs', 'export const x = 1;\n');
    const outside = writeFile(tmpDir, 'outside.test.mjs', 'export {};\n');
    fs.symlinkSync(outside, path.join(tmpDir, 'scripts/tests/linked.test.mjs'));

    const files = discoverEngineTestFiles(tmpDir);
    assert.deepEqual(files, [
      'scripts/self-test.mjs',
      'scripts/tests/alpha.test.mjs',
      'scripts/tests/zeta.test.mjs',
    ]);

    // Also works when self-test.mjs is absent and only scripts/tests/*.test.mjs exist
    fs.unlinkSync(path.join(tmpDir, 'scripts/self-test.mjs'));
    assert.deepEqual(discoverEngineTestFiles(tmpDir), [
      'scripts/tests/alpha.test.mjs',
      'scripts/tests/zeta.test.mjs',
    ]);

    // Symlinked scripts/ parent directory pointing outside workspace must return []
    writeFile(extDir, 'self-test.mjs', 'export {};\n');
    writeFile(extDir, 'tests/escaped.test.mjs', 'export {};\n');
    fs.symlinkSync(extDir, path.join(wsDir, 'scripts'));
    assert.deepEqual(discoverEngineTestFiles(wsDir), []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(extDir, { recursive: true, force: true });
    fs.rmSync(wsDir, { recursive: true, force: true });
  }
});

test('Feature #2: runFastVerify --with-engine executes modular tests and propagates failures', async () => {
  assert.equal(typeof sanitizeSpecList, 'function');
  assert.equal(typeof resolveExplicitWorkers, 'function');

  const tmpDir = makeTempWorkspace('asqe-verify-eng-');
  try {
    installStubBins(tmpDir);
    writeFile(tmpDir, 'scripts/self-test.mjs', 'import test from "node:test"; test("self pass", () => {});\n');
    writeFile(
      tmpDir,
      'scripts/tests/sample-mod.test.mjs',
      'import test from "node:test"; test("mod pass", () => {});\n'
    );

    const passRes = await runFastVerify({
      rootDir: tmpDir,
      fast: true,
      noAffected: true,
      skipTests: true,
      withEngine: true,
      quiet: true,
    });
    assert.equal(passRes.ok, true);
    assert.equal(passRes.stages.selfTest?.status, 0);
    assert.deepEqual(passRes.stages.selfTest?.files, [
      'scripts/self-test.mjs',
      'scripts/tests/sample-mod.test.mjs',
    ]);
    assert.equal(passRes.stages.engineTests, passRes.stages.selfTest);

    // Now fail the modular test while self-test.mjs still passes
    writeFile(
      tmpDir,
      'scripts/tests/sample-mod.test.mjs',
      'import test from "node:test"; import assert from "node:assert/strict"; test("mod fail", () => { assert.fail("boom"); });\n'
    );
    const failRes = await runFastVerify({
      rootDir: tmpDir,
      fast: true,
      noAffected: true,
      skipTests: true,
      withEngine: true,
      quiet: true,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.failedStage?.stage, 'selfTest');
    assert.notEqual(failRes.stages.selfTest?.status, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Feature #3: parseRepeatCount, parseVerifyArgs, and summarizeRepeatRuns handle valid and invalid inputs', () => {
  assert.equal(parseRepeatCount(undefined), 1);
  assert.equal(parseRepeatCount(1), 1);
  assert.equal(parseRepeatCount('3'), 3);
  const hostile = { toString() { throw new Error('boom'); }, valueOf() { throw new Error('boom'); } };
  for (const bad of [0, -1, 1.5, '0', '-2', '1.5', '3x', 'abc', NaN, Symbol('s'), Object.create(null), hostile]) {
    assert.throws(() => parseRepeatCount(bad), /Invalid --repeat value/);
  }

  const parsed1 = parseVerifyArgs(['--fast', '--repeat', '3', '--with-nfr', '--with-engine']);
  assert.equal(parsed1.fast, true);
  assert.equal(parsed1.repeat, 3);
  assert.equal(parsed1.withNfr, true);
  assert.equal(parsed1.withEngine, true);

  const parsed2 = parseVerifyArgs(['--repeat=5']);
  assert.equal(parsed2.repeat, 5);

  assert.throws(() => parseVerifyArgs(['--repeat']), /Invalid --repeat value/);
  assert.throws(() => parseVerifyArgs(['--repeat', null]), /Invalid --repeat value/);
  assert.throws(() => parseVerifyArgs(['--repeat', '']), /Invalid --repeat value/);
  assert.throws(() => parseVerifyArgs(['--repeat', '--fast']), /Invalid --repeat value/);
  assert.throws(() => parseVerifyArgs(['--repeat=']), /Invalid --repeat value/);

  const parsedNonStrings = parseVerifyArgs([null, 123, Symbol('x'), Object.create(null), '--specs', 123, '--fast']);
  assert.equal(parsedNonStrings.fast, true);
  assert.deepEqual(parsedNonStrings.specs, []);
  assert.equal(parseVerifyArgs(null).fast, false);

  const flakySum = summarizeRepeatRuns(
    [
      { run: 1, ok: true, durationMs: 10 },
      { run: 2, ok: false, durationMs: 12, failedStage: { stage: 'playwrightTests' } },
      { run: 3, ok: true, durationMs: 11 },
    ],
    3
  );
  assert.equal(flakySum.passedRuns, 2);
  assert.equal(flakySum.failedRuns, 1);
  assert.equal(flakySum.passRate, 66.7);
  assert.equal(flakySum.flaky, true);
  assert.equal(flakySum.churnCount, 2);
  assert.match(formatRepeatSummaryLine(flakySum), /2\/3 passed.*66\.7%.*churn=2.*FLAKY/);
});

test('Feature #3: runFastVerify --repeat tracks all-pass, flaky churn, and skipTests cleanly', async () => {
  const tmpDir = makeTempWorkspace('asqe-verify-repeat-');
  try {
    const countFile = path.join(tmpDir, 'pw-count.txt');
    const passPw = [
      '#!/bin/sh',
      `n=$(cat "${countFile}" 2>/dev/null || echo 0)`,
      'n=$((n + 1))',
      `echo "$n" > "${countFile}"`,
      'echo "1 passed (10ms)"',
      'exit 0',
      '',
    ].join('\n');
    installStubBins(tmpDir, { playwrightScript: passPw });

    const allPass = await runFastVerify({
      rootDir: tmpDir,
      fast: false,
      noAffected: true,
      repeat: 3,
      quiet: true,
    });
    assert.equal(allPass.ok, true);
    assert.equal(allPass.repeatSummary.repeat, 3);
    assert.equal(allPass.repeatSummary.passedRuns, 3);
    assert.equal(allPass.repeatSummary.failedRuns, 0);
    assert.equal(allPass.repeatSummary.passRate, 100);
    assert.equal(allPass.repeatSummary.flaky, false);
    assert.equal(allPass.repeatSummary.churnCount, 0);

    // Flaky stub: fails on call #2, passes on #1 and #3
    fs.rmSync(countFile, { force: true });
    const flakyPw = [
      '#!/bin/sh',
      `n=$(cat "${countFile}" 2>/dev/null || echo 0)`,
      'n=$((n + 1))',
      `echo "$n" > "${countFile}"`,
      'if [ "$n" -eq 2 ]; then echo "1 failed" >&2; exit 1; fi',
      'echo "1 passed (10ms)"',
      'exit 0',
      '',
    ].join('\n');
    installStubBins(tmpDir, { playwrightScript: flakyPw });

    const flakyRes = await runFastVerify({
      rootDir: tmpDir,
      fast: false,
      noAffected: true,
      repeat: 3,
      quiet: true,
    });
    assert.equal(flakyRes.ok, false);
    assert.equal(flakyRes.failedStage?.stage, 'playwrightTests');
    assert.equal(flakyRes.repeatSummary.completedRuns, 3);
    assert.equal(flakyRes.repeatSummary.passedRuns, 2);
    assert.equal(flakyRes.repeatSummary.failedRuns, 1);
    assert.equal(flakyRes.repeatSummary.passRate, 66.7);
    assert.equal(flakyRes.repeatSummary.flaky, true);
    assert.equal(flakyRes.repeatSummary.churnCount, 2);

    // --repeat with --skip-tests returns ok with 0 completedRuns and a warning
    const skippedRes = await runFastVerify({
      rootDir: tmpDir,
      fast: true,
      noAffected: true,
      skipTests: true,
      repeat: 3,
      quiet: true,
    });
    assert.equal(skippedRes.ok, true);
    assert.equal(skippedRes.repeatSummary.completedRuns, 0);
    assert.ok(skippedRes.warnings.some((w) => w.includes('--repeat 3')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Feature #3: runFastVerify --with-nfr passes NFR grep in full and --fast modes; CLI --help & invalid --repeat', async () => {
  const tmpDir = makeTempWorkspace('asqe-verify-nfr-');
  try {
    const argsLog = path.join(tmpDir, 'pw-args.log');
    const logPw = [
      '#!/bin/sh',
      `echo "$@" >> "${argsLog}"`,
      'echo "0 passed"',
      'exit 0',
      '',
    ].join('\n');
    installStubBins(tmpDir, { playwrightScript: logPw });

    const fullNfr = await runFastVerify({
      rootDir: tmpDir,
      fast: false,
      noAffected: true,
      withNfr: true,
      quiet: true,
    });
    assert.equal(fullNfr.ok, true);
    assert.equal(fullNfr.stages.playwrightTests?.status, 0);
    assert.equal(fullNfr.stages.nfrTests?.status, 0);
    assert.equal(fullNfr.stages.nfrTests?.grep, NFR_GREP_PATTERN);

    const loggedFull = fs.readFileSync(argsLog, 'utf8');
    assert.ok(loggedFull.includes(`--grep ${NFR_GREP_PATTERN}`));
    assert.ok(loggedFull.includes('--pass-with-no-tests'));

    // --fast --with-nfr runs NFR pass even when no explicit specs are provided
    fs.writeFileSync(argsLog, '', 'utf8');
    const fastNfr = await runFastVerify({
      rootDir: tmpDir,
      fast: true,
      noAffected: true,
      withNfr: true,
      quiet: true,
    });
    assert.equal(fastNfr.ok, true);
    assert.equal(fastNfr.stages.playwrightTests, undefined);
    assert.equal(fastNfr.stages.nfrTests?.status, 0);
    const loggedFast = fs.readFileSync(argsLog, 'utf8');
    assert.ok(loggedFast.includes(`--grep ${NFR_GREP_PATTERN}`));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const helpRes = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/verify-fast.mjs'), '--help'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(helpRes.status, 0);
  assert.ok(helpRes.stdout.includes('--repeat'));
  assert.ok(helpRes.stdout.includes('--with-nfr'));

  const badRepeatRes = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts/verify-fast.mjs'), '--repeat', '0'],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  assert.equal(badRepeatRes.status, 1);
  assert.match(badRepeatRes.stderr, /Invalid --repeat value/);

  const emptyRepeatRes = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts/verify-fast.mjs'), '--repeat', '', '--fast', '--skip-tests'],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  assert.equal(emptyRepeatRes.status, 1);
  assert.match(emptyRepeatRes.stderr, /Invalid --repeat value/);
});

test('Feature #4: orchestrate --loop --json and --resume-gate emit integer tokenUsed and enforce runner tokenBudget', async () => {
  const tmpDir = makeTempWorkspace('asqe-orch-tokens-');
  try {
    const loopRes = await runOrchestratorLoop(tmpDir, { maxSteps: 2, skipTests: true, quiet: true });
    assert.equal(Number.isInteger(loopRes.tokenUsed), true);
    assert.ok(loopRes.tokenUsed > 0 && loopRes.tokenUsed <= 50_000_000);
    assert.ok(loopRes.finalBlueprint && typeof loopRes.stoppedReason === 'string');
    assert.ok(Array.isArray(loopRes.stepsExecuted));

    const cliLoop = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts/orchestrate.mjs'), '--loop', '--json', '--skip-tests'],
      { cwd: tmpDir, encoding: 'utf8' }
    );
    assert.equal(cliLoop.status, 0);
    const parsedLoop = JSON.parse(cliLoop.stdout.slice(cliLoop.stdout.indexOf('{')));
    assert.equal(Number.isInteger(parsedLoop.tokenUsed), true);
    assert.ok(parsedLoop.tokenUsed > 0);
    assert.ok(parsedLoop.finalBlueprint);

    // --resume-gate invalid gate path also emits tokenUsed
    const cliBadGate = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, 'scripts/orchestrate.mjs'),
        '--loop',
        '--json',
        '--resume-gate',
        'nonexistent-gate',
        '--choice',
        '1',
      ],
      { cwd: tmpDir, encoding: 'utf8' }
    );
    assert.equal(cliBadGate.status, 1);
    const parsedBadGate = JSON.parse(cliBadGate.stdout.slice(cliBadGate.stdout.indexOf('{')));
    assert.equal(parsedBadGate.resumed, false);
    assert.equal(parsedBadGate.executed, false);
    assert.equal(Number.isInteger(parsedBadGate.tokenUsed), true);
    assert.ok(parsedBadGate.tokenUsed > 0);

    // End-to-end runner-daemon tokenBudget enforcement using real orchestrate --loop --json output
    const events = [];
    const daemonRes = await executeWorkOrder({
      runnerId: 'runner-1',
      workOrder: { id: 'wo-1', tokenBudget: 1 },
      cwd: tmpDir,
      heartbeatIntervalMs: 0,
      cloudClient: {
        postEvent: async (id, body) => {
          events.push({ id, body });
          return { ok: true };
        },
        postGate: async () => ({ ok: true }),
      },
      runOrchestrate: () => ({
        exitCode: 0,
        parsed: { ...parsedLoop, finalBlueprint: { ...parsedLoop.finalBlueprint, nextAction: {} } },
        stdout: cliLoop.stdout,
        stderr: '',
      }),
    });
    assert.equal(daemonRes.outcome, 'budget_exceeded');
    assert.equal(daemonRes.tokenUsed, parsedLoop.tokenUsed);
    assert.ok(daemonRes.tokenUsed > 1);
    assert.ok(events.some((e) => e.body?.tokenUsed === parsedLoop.tokenUsed));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Feature #5: orchestrate.mjs --help documents --reuse, --resume-gate, --repeat, and --with-nfr', () => {
  const res = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/orchestrate.mjs'), '--help'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(res.status, 0);
  for (const flag of ['--reuse', '--resume-gate', '--choice', '--with-engine', '--repeat', '--with-nfr', '--force-shared']) {
    assert.ok(res.stdout.includes(flag), `Expected orchestrate --help to document ${flag}`);
  }
});
