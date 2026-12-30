import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  runDefectYieldHarness,
  formatMarkdownScorecard,
} from '../defect-yield-harness.mjs';

test('v1.2 defect-yield harness: 0% false-heal, 100% defect yield, safe synonym auto-heal', () => {
  const report = runDefectYieldHarness();
  assert.equal(report.ok, true, JSON.stringify(report, null, 2));
  assert.equal(report.falseHeals, 0);
  assert.equal(report.falseHealRatePct, 0);
  assert.equal(report.defectsLogged, 2);
  assert.equal(report.defectYieldPct, 100);
  assert.equal(report.synonymHealed, 1);
  assert.equal(report.synonymHealPct, 100);

  const md = formatMarkdownScorecard(report);
  assert.match(md, /False-heal rate/);
  assert.match(md, /`0%`/);
  assert.match(md, /`100%`/);
});
