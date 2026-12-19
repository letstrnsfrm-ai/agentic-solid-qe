import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import test from 'node:test';
import {
  computeEffectiveness,
  formatEffectivenessReport,
  summarizeTimeToFirstGreen,
} from '../lib/effectiveness-metrics.mjs';

test('computes pass rate, defect yield and false-green rate across runs', () => {
  const m = computeEffectiveness({
    runs: [
      { tests: 101, passed: 86, failed: 13, skipped: 2, defectsFound: 1, falseGreens: 0 },
      { tests: 101, passed: 85, failed: 12, skipped: 4, defectsFound: 0, falseGreens: 1 },
    ],
  });
  assert.equal(m.runCount, 2);
  assert.equal(m.totals.executed, 196);
  assert.ok(Math.abs(m.passRate - 171 / 196) < 1e-9);
  assert.equal(m.defectYieldPerRun, 0.5);
  assert.ok(Math.abs(m.defectYieldPer100Tests - 100 / 196) < 1e-9);
  assert.ok(Math.abs(m.falseGreenRate - 1 / 171) < 1e-9);
  assert.deepEqual(m.warnings, []);
});

test('missing data stays null and is named, never defaulted to zero', () => {
  const m = computeEffectiveness({ runs: [{ passed: 10, failed: 0 }] });
  assert.equal(m.passRate, 1);
  assert.equal(m.defectYieldPerRun, null);
  assert.equal(m.falseGreenRate, null);
  assert.ok(m.warnings.some((w) => w.includes('defect yield unavailable')));
  assert.ok(m.warnings.some((w) => w.includes('false-green rate unavailable')));
  const report = formatEffectivenessReport(m);
  assert.match(report, /n\/a \(no data\)/);
  assert.match(report, /## Data gaps/);
});

test('empty input yields nulls, not zeros or NaN', () => {
  const m = computeEffectiveness({});
  assert.equal(m.runCount, 0);
  assert.equal(m.passRate, null);
  assert.equal(m.meanRunPassRate, null);
  assert.ok(m.warnings.length > 0);
});

test('invalid counts are rejected with a warning', () => {
  const m = computeEffectiveness({ runs: [{ passed: -1, failed: 2, defectsFound: 1.5 }] });
  assert.equal(m.passRate, null);
  assert.equal(m.defectYieldPerRun, null);
  assert.ok(m.warnings.some((w) => w.includes('passed must be a non-negative integer')));
});

test('skips are excluded from pass rate but reported in totals', () => {
  const m = computeEffectiveness({
    runs: [{ passed: 8, failed: 2, skipped: 90, defectsFound: 0, falseGreens: 0 }],
  });
  assert.equal(m.passRate, 0.8);
  assert.equal(m.totals.skipped, 90);
});

test('time-to-first-green summarises complete markers', () => {
  const s = summarizeTimeToFirstGreen({
    initStart: 1_000,
    initDone: 61_000,
    firstTestStart: 120_000,
    firstGreen: 180_000,
  });
  assert.equal(s.initMs, 60_000);
  assert.equal(s.firstTestMs, 60_000);
  assert.equal(s.totalMs, 179_000);
  assert.deepEqual(s.warnings, []);
});

test('time-to-first-green reports missing and out-of-order markers', () => {
  const s = summarizeTimeToFirstGreen({ initStart: 5_000, firstGreen: 1_000 });
  assert.equal(s.initMs, null);
  assert.equal(s.totalMs, null);
  assert.ok(s.warnings.some((w) => w.includes('initDone not recorded')));
  assert.ok(s.warnings.some((w) => w.includes('before initStart')));
});

test('inconsistent counts warn but computed values are still reported', () => {
  const m = computeEffectiveness({
    runs: [{ tests: 10, passed: 8, failed: 5, skipped: 1, defectsFound: 0, falseGreens: 9 }],
  });
  assert.ok(m.warnings.some((w) => w.includes('exceeds tests (10)')));
  assert.ok(m.warnings.some((w) => w.includes('false-green rate exceeds 100%')));
  assert.ok(m.falseGreenRate > 1); // reported as computed, not clamped
  assert.equal(m.passRate, 8 / 13);
});

const scriptsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const runCli = (script, argv) =>
  spawnSync(process.execPath, [path.join(scriptsDir, script), ...argv], { encoding: 'utf8' });

test('effectiveness-report parses --title before the file and rejects missing values', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-eff-'));
  try {
    const runsFile = path.join(dir, 'runs.json');
    fs.writeFileSync(runsFile, JSON.stringify({ runs: [{ tests: 2, passed: 2, failed: 0, skipped: 0, defectsFound: 0, falseGreens: 0 }] }));
    const ok = runCli('effectiveness-report.mjs', ['--title', 'My study', runsFile]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^# My study$/m);
    const missing = runCli('effectiveness-report.mjs', [runsFile, '--title']);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /--title requires a value/);
    assert.doesNotMatch(missing.stdout, /undefined/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('time-to-first-green rejects --file/--mark without values with usage, not a crash', () => {
  for (const argv of [['--file'], ['--mark'], ['--report', '--file'], ['--bogus']]) {
    const res = runCli('time-to-first-green.mjs', argv);
    assert.equal(res.status, 2, `${argv} -> ${res.stderr}`);
    assert.match(res.stderr, /Usage:/);
    assert.doesNotMatch(res.stderr, /TypeError|path\.dirname/);
  }
});
