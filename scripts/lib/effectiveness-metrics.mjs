/**
 * Effectiveness metrics: defect yield, false-green rate and pass rate.
 *
 * Pass rate alone is vanity: a suite can be 100% green and find nothing.
 * These pure functions compute, from recorded run/study data, the numbers
 * that show whether a suite is actually effective:
 *
 *   - defect yield per run and per 100 executed tests
 *   - false-green rate (green results later shown to be wrong)
 *   - pass rate (passed / (passed + failed); skips excluded, reported apart)
 *
 * Honesty rules: missing data stays missing. A metric that cannot be
 * computed from the input is `null` and named in `warnings`; nothing is
 * defaulted to zero or invented.
 */

const COUNT_FIELDS = ['tests', 'passed', 'failed', 'skipped', 'defectsFound', 'falseGreens'];

function readCount(run, field, warnings, index) {
  const value = run?.[field];
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || value < 0) {
    warnings.push(`run ${index}: ${field} must be a non-negative integer, got ${JSON.stringify(value)}`);
    return null;
  }
  return value;
}

function ratio(numerator, denominator) {
  if (numerator === null || denominator === null || denominator === 0) return null;
  return numerator / denominator;
}

function sumOrNull(values) {
  return values.some((v) => v === null) ? null : values.reduce((a, b) => a + b, 0);
}

/**
 * @param {{runs?: Array<object>}} input recorded runs; each run may carry
 *   tests/passed/failed/skipped/defectsFound/falseGreens counts.
 * @returns metrics object; uncomputable metrics are null with a warning.
 */
export function computeEffectiveness(input = {}) {
  const warnings = [];
  const runs = Array.isArray(input.runs) ? input.runs : [];
  if (runs.length === 0) warnings.push('no runs supplied; all metrics are null');

  const parsed = runs.map((run, index) => {
    const counts = {};
    for (const field of COUNT_FIELDS) counts[field] = readCount(run, field, warnings, index);
    // Consistency checks: warn and still report the computed values (never
    // silently clamp), so bad input stays visible in the report.
    const { tests, passed, failed, skipped, falseGreens } = counts;
    if ([tests, passed, failed, skipped].every((v) => v !== null) && passed + failed + skipped > tests) {
      warnings.push(
        `run ${index}: passed + failed + skipped (${passed + failed + skipped}) exceeds tests (${tests}); counts are inconsistent`,
      );
    }
    if (falseGreens !== null && passed !== null && falseGreens > passed) {
      warnings.push(
        `run ${index}: falseGreens (${falseGreens}) exceeds passed (${passed}); false-green rate exceeds 100%`,
      );
    }
    const executed =
      counts.passed === null || counts.failed === null ? null : counts.passed + counts.failed;
    return { ...counts, executed, passRate: ratio(counts.passed, executed) };
  });

  const totals = {};
  for (const field of [...COUNT_FIELDS, 'executed']) {
    totals[field] = sumOrNull(parsed.map((r) => r[field]));
  }

  const passRates = parsed.map((r) => r.passRate).filter((v) => v !== null);
  const metrics = {
    runCount: runs.length,
    totals,
    passRate: ratio(totals.passed, totals.executed),
    meanRunPassRate:
      passRates.length === 0 ? null : passRates.reduce((a, b) => a + b, 0) / passRates.length,
    defectYieldPerRun: ratio(totals.defectsFound, runs.length === 0 ? null : runs.length),
    defectYieldPer100Tests:
      totals.defectsFound === null || !totals.executed
        ? null
        : (totals.defectsFound / totals.executed) * 100,
    falseGreenRate: ratio(totals.falseGreens, totals.passed),
    perRun: parsed,
    warnings,
  };

  if (metrics.defectYieldPerRun === null && runs.length > 0) {
    warnings.push('defect yield unavailable: defectsFound missing from at least one run');
  }
  if (metrics.falseGreenRate === null && runs.length > 0) {
    warnings.push('false-green rate unavailable: falseGreens or passed missing');
  }
  return metrics;
}

function pct(value) {
  return value === null ? 'n/a (no data)' : `${(value * 100).toFixed(1)}%`;
}

function num(value, digits = 2) {
  return value === null ? 'n/a (no data)' : value.toFixed(digits);
}

/** Render metrics as a short Markdown report. Nulls stay visible as n/a. */
export function formatEffectivenessReport(metrics, title = 'Effectiveness report') {
  const t = metrics.totals;
  const lines = [
    `# ${title}`,
    '',
    `- Runs recorded: ${metrics.runCount}`,
    `- Tests executed (passed + failed): ${t.executed ?? 'n/a (no data)'}` +
      ` (passed ${t.passed ?? 'n/a'}, failed ${t.failed ?? 'n/a'}, skipped ${t.skipped ?? 'n/a'})`,
    `- Pass rate: ${pct(metrics.passRate)} (mean per-run ${pct(metrics.meanRunPassRate)})`,
    `- Defects found: ${t.defectsFound ?? 'n/a (no data)'}`,
    `- Defect yield: ${num(metrics.defectYieldPerRun)} per run,` +
      ` ${num(metrics.defectYieldPer100Tests)} per 100 executed tests`,
    `- False greens: ${t.falseGreens ?? 'n/a (no data)'}` +
      ` (false-green rate ${pct(metrics.falseGreenRate)} of passed)`,
  ];
  if (metrics.warnings.length > 0) {
    lines.push('', '## Data gaps', ...metrics.warnings.map((w) => `- ${w}`));
  }
  return lines.join('\n') + '\n';
}

/**
 * Summarise time-to-first-green marker events.
 * @param {Record<string, number>} events epoch-ms timestamps keyed by
 *   initStart / initDone / firstTestStart / firstGreen (any may be absent).
 */
export function summarizeTimeToFirstGreen(events = {}) {
  const warnings = [];
  const at = (key) => (Number.isFinite(events[key]) ? events[key] : null);
  const span = (from, to, label) => {
    const a = at(from);
    const b = at(to);
    if (a === null || b === null) {
      warnings.push(`${label} unavailable: ${a === null ? from : to} not recorded`);
      return null;
    }
    if (b < a) {
      warnings.push(`${label} invalid: ${to} is before ${from}`);
      return null;
    }
    return b - a;
  };
  return {
    initMs: span('initStart', 'initDone', 'init duration'),
    firstTestMs: span('firstTestStart', 'firstGreen', 'first test duration'),
    totalMs: span('initStart', 'firstGreen', 'time to first green'),
    warnings,
  };
}
