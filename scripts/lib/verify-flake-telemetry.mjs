/**
 * Per-Test Flake, Retry-Masked Stability & Guard-Skip Ratio Telemetry
 * (`scripts/lib/verify-flake-telemetry.mjs`).
 *
 * Parses Playwright JSON test reports (`playwright-report/results.json`) to surface:
 *   - Retry-masked `flaky` tests (failed attempt 1, passed on retry)
 *   - Per-test outcome churn across `--repeat N` runs
 *   - Runtime `@guard-reason:` skip counts & `> 25%` alert threshold
 * Pure Node.js ESM, zero runtime dependencies.
 */
import fs from 'node:fs';

export const GUARD_SKIP_ALERT_THRESHOLD_PCT = 25;
const GUARD_REASON_RE = /@guard-reason\s*:\s*([^\r\n]+)/i;

function extractGuardReason(testEntry) {
  const annotations = Array.isArray(testEntry?.annotations) ? testEntry.annotations : [];
  for (const ann of annotations) {
    const text = `${ann?.type || ''}: ${ann?.description || ''}`;
    const m = text.match(GUARD_REASON_RE);
    if (m) return m[1].trim();
  }
  const results = Array.isArray(testEntry?.results) ? testEntry.results : [];
  for (const r of results) {
    const anns = Array.isArray(r?.annotations) ? r.annotations : [];
    for (const ann of anns) {
      const m = `${ann?.description || ''}`.match(GUARD_REASON_RE);
      if (m) return m[1].trim();
    }
    const errMsg = String(r?.error?.message || '');
    const em = errMsg.match(GUARD_REASON_RE);
    if (em) return em[1].trim();
  }
  return null;
}

function collectSpecsFromSuites(suites = [], parentFile = '', out = [], titlePath = []) {
  for (const suite of suites) {
    if (!suite || typeof suite !== 'object') continue;
    const file = suite.file || parentFile || '';
    const nextPath = suite.title && suite.title !== file ? [...titlePath, suite.title] : titlePath;
    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        const title = spec.title || 'unnamed';
        const tags = Array.isArray(spec.tags) ? spec.tags.map((t) => `@${String(t).replace(/^@/, '')}`) : [];
        out.push({
          file: spec.file || file,
          title,
          fullTitle: [...nextPath, title, ...tags].join(' '),
          tests: spec.tests || [],
        });
      }
    }
    if (Array.isArray(suite.suites)) {
      collectSpecsFromSuites(suite.suites, file, out, nextPath);
    }
  }
  return out;
}

/**
 * Parses a Playwright JSON report (file path or parsed object) into per-test stability telemetry.
 */
export function parsePlaywrightJsonResults(source) {
  let doc = source;
  if (typeof source === 'string') {
    if (!fs.existsSync(source)) return null;
    try {
      doc = JSON.parse(fs.readFileSync(source, 'utf8'));
    } catch {
      return null;
    }
  }
  if (!doc || typeof doc !== 'object') return null;

  const specs = collectSpecsFromSuites(doc.suites || []);
  const perTest = [];
  let passed = 0;
  let failed = 0;
  let flaky = 0;
  let skipped = 0;
  let guardedSkips = 0;

  for (const sp of specs) {
    for (const t of sp.tests) {
      const results = Array.isArray(t?.results) ? t.results : [];
      const retries = Math.max(0, results.length - 1);
      const status = String(t?.status || '');
      const lastStatus = String(results[results.length - 1]?.status || '');
      const hasEarlierFailure = results.slice(0, -1).some((r) => r?.status === 'failed' || r?.status === 'timedOut');
      const isFlaky = status === 'flaky' || (retries > 0 && hasEarlierFailure && lastStatus === 'passed');
      const isSkipped = status === 'skipped' || (results.length > 0 && lastStatus === 'skipped');
      const isPassed = !isFlaky && !isSkipped && (status === 'expected' || lastStatus === 'passed');
      const guardReason = isSkipped ? extractGuardReason(t) : null;

      let outcome = 'failed';
      if (isFlaky) {
        outcome = 'flaky';
        flaky += 1;
      } else if (isSkipped) {
        outcome = 'skipped';
        skipped += 1;
        if (guardReason) guardedSkips += 1;
      } else if (isPassed) {
        outcome = 'passed';
        passed += 1;
      } else {
        failed += 1;
      }

      const key = `${sp.file || 'spec'}::${sp.title}`;
      perTest.push({
        key,
        file: sp.file || '',
        title: sp.title,
        fullTitle: sp.fullTitle,
        outcome,
        retries,
        ...(guardReason ? { guardReason } : {}),
      });
    }
  }

  const totalTests = perTest.length;
  const guardSkipRatioPct = totalTests > 0 ? Math.round((guardedSkips / totalTests) * 100) : 0;
  const guardSkipAlert = totalTests > 0 && guardSkipRatioPct > GUARD_SKIP_ALERT_THRESHOLD_PCT;

  return {
    totalTests,
    passed,
    failed,
    flaky,
    skipped,
    guardedSkips,
    guardSkipRatioPct,
    guardSkipAlert,
    flakyTests: perTest.filter((t) => t.outcome === 'flaky').map((t) => t.key),
    perTest,
  };
}

/**
 * Aggregates per-test outcomes across `--repeat N` runs to compute true per-test churn,
 * retry-masked flakes, and peak guarded-skip ratio.
 */
export function summarizePerTestRepeatStability(runReports = []) {
  const validReports = (Array.isArray(runReports) ? runReports : []).filter(Boolean);
  if (validReports.length === 0) return null;

  const historyByKey = new Map();
  const retryFlakySet = new Set();
  let peakGuardSkipRatioPct = 0;
  let peakGuardedSkips = 0;
  let totalTests = 0;

  for (const rep of validReports) {
    totalTests = Math.max(totalTests, rep.totalTests || 0);
    if ((rep.guardSkipRatioPct || 0) >= peakGuardSkipRatioPct) {
      peakGuardSkipRatioPct = rep.guardSkipRatioPct || 0;
      peakGuardedSkips = rep.guardedSkips || 0;
    }
    for (const t of rep.perTest || []) {
      if (!historyByKey.has(t.key)) historyByKey.set(t.key, []);
      historyByKey.get(t.key).push(t.outcome);
      if (t.outcome === 'flaky') retryFlakySet.add(t.key);
    }
  }

  const churnedTests = [];
  for (const [key, outcomes] of historyByKey.entries()) {
    const distinct = new Set(outcomes);
    if (distinct.size > 1) churnedTests.push(key);
  }

  const guardSkipAlert = totalTests > 0 && peakGuardSkipRatioPct > GUARD_SKIP_ALERT_THRESHOLD_PCT;
  return {
    runsAnalyzed: validReports.length,
    totalTests,
    perTestChurnCount: churnedTests.length,
    churnedTests: churnedTests.slice(0, 10),
    retryMaskedFlakyCount: retryFlakySet.size,
    retryMaskedFlakyTests: [...retryFlakySet].slice(0, 10),
    guardedSkips: peakGuardedSkips,
    guardSkipRatioPct: peakGuardSkipRatioPct,
    guardSkipAlert,
  };
}

export function formatStabilitySummaryLine(stability) {
  if (!stability) return '';
  const total = stability.totalTests || 0;
  const flaky = stability.retryMaskedFlakyCount ?? stability.flaky ?? 0;
  const churn = stability.perTestChurnCount ?? 0;
  const gSkips = stability.guardedSkips || 0;
  const gPct = stability.guardSkipRatioPct || 0;
  const alert = stability.guardSkipAlert ? ' [ALERT >25% GUARD-SKIP]' : '';
  return `STABILITY | tests=${total} | retryFlaky=${flaky} | perTestChurn=${churn} | guardSkips=${gSkips} (${gPct}%)${alert}`;
}
