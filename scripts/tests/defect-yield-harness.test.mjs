import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  runDefectYieldHarness,
  formatMarkdownScorecard,
} from '../defect-yield-harness.mjs';

test('v1.2 defect-yield harness: 0/3 false-heal, 2/2 defect files verified on disk, 1/1 synonym applied with spec untouched', () => {
  const report = runDefectYieldHarness();
  assert.equal(report.ok, true, JSON.stringify(report, null, 2));
  assert.equal(report.mustNotHealTotal, 3, 'False-heal denominator must exclude synonym-save');
  assert.equal(report.falseHeals, 0);
  assert.equal(report.falseHealRatePct, 0);
  assert.equal(report.defectsLogged, 2);
  assert.equal(report.defectYieldPct, 100);
  assert.equal(report.synonymHealed, 1);
  assert.equal(report.synonymHealPct, 100);

  const syn = report.results.find((r) => r.id === 'synonym-save');
  assert.equal(syn.componentChanged, true);
  assert.equal(syn.specUnchanged, true);

  for (const bug of report.results.filter((r) => r.kind === 'app-regression')) {
    assert.equal(bug.defectVerifiedOnDisk, true);
    assert.equal(bug.componentChanged, false);
    assert.equal(bug.specUnchanged, true);
  }

  const md = formatMarkdownScorecard(report);
  assert.match(md, /Synthetic probe matrix \(n=4\)/);
  assert.match(md, /\(0\/3\)/);
  assert.match(md, /\(2\/2\)/);
});
