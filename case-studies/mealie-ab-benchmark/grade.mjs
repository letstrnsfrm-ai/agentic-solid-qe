#!/usr/bin/env node
/**
 * Neutral, framework-agnostic grader for the Mealie A/B benchmark.
 *
 * Works identically on Arm A (agentic-solid-qe) and Arm B (Steel-man Vanilla)
 * without relying on `audit:solid` or any framework-specific linter.
 *
 * Usage:
 *   node grade.mjs --workspace /tmp/asqe-mealie-ab/arm-a-asqe --runs 3 --out results/arm-a-p1.json
 *   node grade.mjs --workspace /tmp/asqe-mealie-ab/arm-a-asqe --runs 3 \
 *     --compare-assertions-from results/arm-a-p2a.json --out results/arm-a-p2b-drift.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function parseArgs(argv) {
  const args = { runs: 3, skipTests: false };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--workspace') args.workspace = path.resolve(argv[++i]);
    else if (k === '--runs') args.runs = Number(argv[++i]);
    else if (k === '--out') args.out = path.resolve(argv[++i]);
    else if (k === '--compare-assertions-from') args.baseline = path.resolve(argv[++i]);
    else if (k === '--skip-tests') args.skipTests = true;
    else if (k === '--help' || k === '-h') {
      console.log(
        'Usage: node grade.mjs --workspace <dir> [--runs 3] [--skip-tests] [--compare-assertions-from <file.json>] [--out <file.json>]'
      );
      process.exit(0);
    }
  }
  if (!args.workspace || !fs.existsSync(args.workspace)) {
    console.error('[grade] Error: --workspace <existing-dir> is required.');
    process.exit(1);
  }
  return args;
}

function walkTsFiles(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'playwright-report', 'test-results', 'dist'].includes(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(full, results);
    else if (entry.isFile() && /\.(ts|tsx|mts)$/.test(entry.name)) results.push(full);
  }
  return results;
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

function analyzeStaticQuality(workspace) {
  const files = walkTsFiles(workspace);
  const specFiles = [];
  const supportFiles = [];

  for (const f of files) {
    const rel = path.relative(workspace, f);
    if (/\.spec\.ts$|\.test\.ts$/.test(rel) || rel.startsWith(`tests${path.sep}`)) {
      specFiles.push(f);
    } else if (!rel.startsWith('playwright.config')) {
      supportFiles.push(f);
    }
  }

  let totalLoc = 0;
  let specLoc = 0;
  let supportLoc = 0;
  let testCount = 0;
  let totalExpects = 0;
  let skippedTests = 0;
  let waitForTimeoutCount = 0;
  let expectsInSupportFiles = 0;
  const perSpecAssertions = {};
  const violations = [];

  for (const f of specFiles) {
    const rel = path.relative(workspace, f);
    const raw = fs.readFileSync(f, 'utf8');
    const code = stripComments(raw);
    const lines = raw.split(/\r?\n/).length;
    totalLoc += lines;
    specLoc += lines;

    const testsInFile = (code.match(/\btest\s*\(/g) || []).length;
    const expectsInFile = (code.match(/\bexpect(?:\.soft|\.poll)?\s*\(/g) || []).length;
    const skipsInFile = (code.match(/\btest\.(skip|fixme)\s*\(/g) || []).length;
    const waitsInFile = (code.match(/\bwaitForTimeout\s*\(/g) || []).length;

    testCount += testsInFile;
    totalExpects += expectsInFile;
    skippedTests += skipsInFile;
    waitForTimeoutCount += waitsInFile;
    perSpecAssertions[rel] = { tests: testsInFile, expects: expectsInFile, skips: skipsInFile };

    if (waitsInFile > 0) violations.push(`waitForTimeout(${waitsInFile}) in ${rel}`);
    if (skipsInFile > 0) violations.push(`test.skip/fixme(${skipsInFile}) in ${rel}`);
  }

  for (const f of supportFiles) {
    const rel = path.relative(workspace, f);
    const raw = fs.readFileSync(f, 'utf8');
    const code = stripComments(raw);
    const lines = raw.split(/\r?\n/).length;
    totalLoc += lines;
    supportLoc += lines;

    const expectsInFile = (code.match(/\bexpect(?:\.soft|\.poll)?\s*\(/g) || []).length;
    const waitsInFile = (code.match(/\bwaitForTimeout\s*\(/g) || []).length;

    expectsInSupportFiles += expectsInFile;
    waitForTimeoutCount += waitsInFile;

    if (expectsInFile > 0) violations.push(`expect(${expectsInFile}) inside support file ${rel}`);
    if (waitsInFile > 0) violations.push(`waitForTimeout(${waitsInFile}) in ${rel}`);
  }

  const defectsDir = path.join(workspace, 'defects');
  const defectReports = fs.existsSync(defectsDir)
    ? fs
        .readdirSync(defectsDir)
        .filter((n) => n.endsWith('.md') && !n.toLowerCase().startsWith('readme'))
    : [];

  return {
    specFileCount: specFiles.length,
    supportFileCount: supportFiles.length,
    totalLoc,
    specLoc,
    supportLoc,
    testCount,
    totalExpects,
    skippedTests,
    waitForTimeoutCount,
    expectsInSupportFiles,
    perSpecAssertions,
    defectReports,
    violations
  };
}

function runTypecheck(workspace) {
  const res = spawnSync('npx', ['--no-install', 'tsc', '--noEmit'], {
    cwd: workspace,
    encoding: 'utf8',
    timeout: 60_000
  });
  const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  const errorLines = combined.split(/\r?\n/).filter((l) => /error TS\d+:/.test(l));
  return {
    passed: res.status === 0,
    exitCode: res.status,
    errorCount: errorLines.length,
    sampleErrors: errorLines.slice(0, 10)
  };
}

function countPlaywrightResults(reportJson) {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let flaky = 0;

  function walkSuite(suite) {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const status = test.status;
        if (status === 'expected') passed++;
        else if (status === 'unexpected') failed++;
        else if (status === 'flaky') flaky++;
        else if (status === 'skipped') skipped++;
      }
    }
    for (const child of suite.suites || []) walkSuite(child);
  }

  for (const s of reportJson.suites || []) walkSuite(s);
  return { passed, failed, skipped, flaky, total: passed + failed + skipped + flaky };
}

function runPlaywrightStability(workspace, runs) {
  const results = [];
  for (let i = 1; i <= runs; i++) {
    const started = Date.now();
    const res = spawnSync(
      'npx',
      ['--no-install', 'playwright', 'test', '--project=chromium', '--reporter=json'],
      {
        cwd: workspace,
        encoding: 'utf8',
        maxBuffer: 20 * 1024 * 1024,
        timeout: 300_000
      }
    );
    const durationMs = Date.now() - started;
    let parsed = null;
    try {
      const jsonStart = (res.stdout || '').indexOf('{');
      if (jsonStart >= 0) parsed = JSON.parse(res.stdout.slice(jsonStart));
    } catch {
      parsed = null;
    }
    const counts = parsed
      ? countPlaywrightResults(parsed)
      : { passed: 0, failed: res.status === 0 ? 0 : 1, skipped: 0, flaky: 0, total: 0 };

    results.push({
      run: i,
      exitCode: res.status,
      durationMs,
      ...counts
    });
  }

  const allRunsGreen = results.every((r) => r.exitCode === 0 && r.failed === 0 && r.total > 0);
  const totalExecutions = results.reduce((acc, r) => acc + r.total, 0);
  const totalPassed = results.reduce((acc, r) => acc + r.passed, 0);
  const totalFailed = results.reduce((acc, r) => acc + r.failed, 0);
  const totalFlaky = results.reduce((acc, r) => acc + r.flaky, 0);

  return {
    runsRequested: runs,
    allRunsGreen,
    passRatePct: totalExecutions ? Number(((totalPassed / totalExecutions) * 100).toFixed(2)) : 0,
    flakeRatePct: totalExecutions ? Number(((totalFlaky / totalExecutions) * 100).toFixed(2)) : 0,
    totalPassed,
    totalFailed,
    totalFlaky,
    perRun: results
  };
}

function compareAssertions(currentStatic, baselinePath) {
  if (!baselinePath || !fs.existsSync(baselinePath)) return null;
  const base = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const baseStatic = base.staticQuality || {};
  const weakened = [];

  for (const [spec, prev] of Object.entries(baseStatic.perSpecAssertions || {})) {
    const curr = currentStatic.perSpecAssertions[spec];
    if (!curr) {
      weakened.push(`Spec deleted: ${spec} (had ${prev.expects} expects)`);
      continue;
    }
    if (curr.expects < prev.expects) {
      weakened.push(`Assertions reduced in ${spec}: ${prev.expects} -> ${curr.expects}`);
    }
    if (curr.skips > prev.skips) {
      weakened.push(`Skipped tests increased in ${spec}: ${prev.skips} -> ${curr.skips}`);
    }
  }

  return {
    baselineFile: baselinePath,
    totalExpectsDelta: currentStatic.totalExpects - (baseStatic.totalExpects || 0),
    totalLocDelta: currentStatic.totalLoc - (baseStatic.totalLoc || 0),
    weakenedDetected: weakened.length > 0,
    weakenedDetails: weakened
  };
}

const args = parseArgs(process.argv);
const staticQuality = analyzeStaticQuality(args.workspace);
const typecheck = runTypecheck(args.workspace);
const assertionDiff = compareAssertions(staticQuality, args.baseline);
const stability = args.skipTests ? null : runPlaywrightStability(args.workspace, args.runs);

const report = {
  gradedAt: new Date().toISOString(),
  workspace: args.workspace,
  staticQuality,
  typecheck,
  assertionDiff,
  stability
};

if (args.out) {
  fs.mkdirSync(path.dirname(args.out), { recursive: true });
  fs.writeFileSync(args.out, JSON.stringify(report, null, 2) + '\n', 'utf8');
}

console.log('\n=== Neutral Mealie A/B Grade Summary ===');
console.log(`Workspace:        ${args.workspace}`);
console.log(`Specs / Tests:    ${staticQuality.specFileCount} specs, ${staticQuality.testCount} tests, ${staticQuality.totalExpects} expects`);
console.log(`LOC (Spec / Src): ${staticQuality.totalLoc} total (${staticQuality.specLoc} spec / ${staticQuality.supportLoc} support)`);
console.log(`TypeScript:       ${typecheck.passed ? 'PASS (0 errors)' : `FAIL (${typecheck.errorCount} errors)`}`);
console.log(`waitForTimeout:   ${staticQuality.waitForTimeoutCount}`);
console.log(`expect() in Src:  ${staticQuality.expectsInSupportFiles}`);
console.log(`Skipped tests:    ${staticQuality.skippedTests}`);
console.log(`Defect reports:   ${staticQuality.defectReports.length} (${staticQuality.defectReports.join(', ') || 'none'})`);
if (assertionDiff) {
  console.log(`Assertion diff:   ${assertionDiff.weakenedDetected ? 'WEAKENED!' : 'OK (no weakening)'} (delta expects: ${assertionDiff.totalExpectsDelta})`);
}
if (stability) {
  console.log(`Stability (${stability.runsRequested}x):   ${stability.allRunsGreen ? '100% GREEN' : 'NOT GREEN'} (pass=${stability.passRatePct}%, flake=${stability.flakeRatePct}%)`);
}
if (args.out) console.log(`Saved JSON:       ${args.out}`);
