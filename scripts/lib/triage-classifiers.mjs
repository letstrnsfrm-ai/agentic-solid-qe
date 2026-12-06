/**
 * NFR & Shared-Data-Drift root-cause classifiers (`scripts/lib/triage-classifiers.mjs`).
 * Plugs into `scripts/heal-drift.mjs` (`classifyFailureRootCause` and `analyzeAndHealDrift`)
 * to distinguish a11y, perf, security, visual/layout regressions and shared-env data drift
 * without weakening strict `expect()` assertions.
 * Pure Node.js ESM, zero runtime dependencies.
 */

const DEFECT_LOGGABLE_CATEGORIES = new Set([
  'app-regression',
  'a11y-regression',
  'perf-regression',
  'security-regression',
  'visual-regression',
]);

/**
 * Returns true if the failure category represents a product/NFR regression that
 * must be logged as `defects/DEFECT-*.md` rather than auto-healed.
 */
export function isDefectLoggableCategory(category) {
  return DEFECT_LOGGABLE_CATEGORIES.has(String(category || ''));
}

const A11Y_PATTERNS = [
  /\[a11y:(?:axe-core|dom-fallback)\]/i,
  /\b(?:toPassAxeAudit|blockingViolations|axe-core|axe-dependency-missing)\b/i,
  /\b(?:wcag|accessibility\s+(?:violation|audit|regression|failure)|color-contrast|aria-(?:label|required|hidden|roles)|missing\s+accessible\s+name|image-alt)\b/i,
];

const PERF_PATTERNS = [
  /\[perf\]\s*\d+\s*hard failure/i,
  /\b(?:toMeetPerformanceBudget|maxLatencyMs|exceeded\s+(?:hard\s+ceiling|soft\s+target|latency\s+budget|sla))\b/i,
  /\b(?:LCP|lcpMs|CLS|INP|inpMs|TBT|tbtMs|TTFB|ttfbMs|FCP|fcpMs|domContentLoadedMs|loadEventMs|transferBytes|totalTransferBytes|requestCount)\s*=\s*[\d.]+(?:\s*(?:ms|px|bytes))?\s*(?:exceeded|>)/i,
  /\b(?:performance\s+(?:budget|regression)|latency\s+(?:budget|sla)\s+exceeded)\b/i,
  /\b(?:latency\s+SLA\s*(?:\(<=|breaches?)|took\s+\d+(?:\.\d+)?\s*ms\s*\(budget:\s*\d+(?:\.\d+)?\s*ms\))/i,
];

const RUNTIME_ANOMALY_PATTERN = /\[(?:runtimeGuard|pageerror|console\.error)\]/i;

const SECURITY_PATTERNS = [
  /\[security\]\s*\d+\s*hard failure/i,
  /\b(?:toMeetSecurityHygiene|Missing HTTP security header|x-content-type-options|cookie-missing-(?:httponly|secure)|HTTPS page loads insecure http:\/\/|mixed[- ]content)\b/i,
  (t) => /\bAuth cookie\b/i.test(t) && /\bmissing (?:HttpOnly|Secure)\b/i.test(t),
  (t) => /\b(?:content-security-policy|CSP)\b/i.test(t) && /\b(?:unsafe-inline|unsafe-eval|wildcard|weak|missing)\b/i.test(t),
  (t) => /\b(?:localStorage|sessionStorage)\[[^\[\]\r\n]+\]/i.test(t) && /(?:secret|token|jwt|password|pii|credential|leak)/i.test(t),
  /\bsecurity\s+(?:hygiene|header|regression)\s+(?:failure|violation)\b/i,
];

const VISUAL_PATTERNS = [
  /\b(?:toHaveScreenshot|toMatchSnapshot|Screenshot comparison failed)\b/i,
  /\b\d+\s+pixels?\s+\(ratio\s+[\d.]+\s+of\s+all\s+image\s+pixels?\)\s+are\s+different\b/i,
  /\[layout\]\s*\d+\s*hard failure/i,
  /\b(?:Horizontal overflow of \d+px|Broken image detected:)\b/i,
];

const DATA_DRIFT_PATTERNS = [
  /\b(?:no records? found|0 records? found|empty (?:table|list|grid|dataset)|seed(?:ed)?[- ]?(?:data|record|fixture|state)|data[- ]?drift|shared[- ]?(?:env(?:ironment)?|staging)\s+(?:churn|drift|mutation|seed))\b/i,
  /\b(?:already exists|duplicate (?:entry|key|record|username|email)|unique constraint|409\s*conflict|record\s+(?:(?:was|is|has\s+been)\s+)?(?:already\s+)?(?:deleted|removed|modified|missing|mutated)|(?:deleted|removed|modified|mutated)\s+by\s+concurrent\s+(?:run|test|worker|job)|stale (?:data|record|fixture|state)|entity not found)\b/i,
];

function matchesAny(text, patterns) {
  return patterns.some((p) => (typeof p === 'function' ? p(text) : p.test(text)));
}

/**
 * Classifies NFR regressions (`a11y-regression`, `perf-regression`, `security-regression`,
 * `visual-regression`) and shared-environment seed-data churn (`data-drift`).
 *
 * Caller contract: invoke AFTER `auth-drift` and BEFORE generic `isAssertionMismatch`.
 * Returns `null` when none of the specialized categories apply.
 */
export function classifyNfrOrDataDrift(arg = {}) {
  const {
    errorText = '',
    consoleErrors = [],
    httpStatuses = [],
    snapshotUrl = '',
    specPath = '',
    has5xx = false,
  } = arg && typeof arg === 'object' ? arg : {};
  const err = String(errorText || '');
  const statuses = Array.isArray(httpStatuses) ? httpStatuses : [];
  const consoleErrs = Array.isArray(consoleErrors) ? consoleErrors : [];
  void snapshotUrl;
  void specPath;

  if (matchesAny(err, A11Y_PATTERNS)) {
    return {
      category: 'a11y-regression',
      caseId: 9,
      summary: 'Accessibility (WCAG / axe / DOM fallback) violation detected — log defect and never weaken a11y checks.',
      neverWeakenAssertions: true,
      remediation: 'Fix the underlying WCAG / ARIA / contrast / label defect in the application; preserve strict accessibility assertions.',
    };
  }

  if (matchesAny(err, PERF_PATTERNS)) {
    return {
      category: 'perf-regression',
      caseId: 10,
      summary: 'Performance budget or API latency SLA regression detected — log defect and preserve hard ceiling.',
      neverWeakenAssertions: true,
      remediation: 'Profile slow Web Vitals / API latency regressions in the application rather than raising hard performance ceilings.',
    };
  }

  if (matchesAny(err, SECURITY_PATTERNS)) {
    return {
      category: 'security-regression',
      caseId: 11,
      summary: 'Security hygiene regression (headers, cookies, CSP, mixed content, or storage leak) detected.',
      neverWeakenAssertions: true,
      remediation: 'Remediate missing security headers, weak CSP, insecure cookies, or client storage secret leaks in the app.',
    };
  }

  if (matchesAny(err, VISUAL_PATTERNS)) {
    return {
      category: 'visual-regression',
      caseId: 12,
      summary: 'Visual snapshot diff or layout/responsive regression (overflow or broken image) detected.',
      neverWeakenAssertions: true,
      remediation: 'Inspect the visual diff or layout overflow; fix unintended UI regressions or intentionally re-baseline approved screenshots.',
    };
  }

  if (RUNTIME_ANOMALY_PATTERN.test(err)) {
    return {
      category: 'app-regression',
      caseId: has5xx ? 6 : 5,
      summary: has5xx
        ? 'First-party 5xx API/server error detected during test execution.'
        : 'Uncaught runtime JS/console error detected during test execution.',
      neverWeakenAssertions: true,
    };
  }

  // Shared-environment / seed-data drift & SPA interaction races ONLY when server (5xx) and runtime console are clean.
  if (!has5xx && consoleErrs.length === 0) {
    const expValMatch = err.match(/\bExpected(?:\s+(?:string|value))?:\s*["']([^"'\r\n]{2,120})["']/i);
    const recValMatch = err.match(/\bReceived(?:\s+(?:string|value))?:\s*["']([^"'\r\n]{0,200})["']/i);
    const isInputConcatRace =
      /\btoHaveValue\b/i.test(err) &&
      Boolean(expValMatch && recValMatch) &&
      (recValMatch[1] === '' ||
        (recValMatch[1].length > expValMatch[1].length && recValMatch[1].includes(expValMatch[1])));
    const isUnsettledTableRace =
      /\b(?:table|rows?|grid|list|cards?|columnValues)\b/i.test(err) &&
      /\bReceived(?:\s+(?:length|number|count))?:\s*0\b/i.test(err) &&
      !/\bno records? found\b/i.test(err);

    if (isInputConcatRace || isUnsettledTableRace) {
      return {
        category: 'interaction-race',
        caseId: 13,
        raceKind: isInputConcatRace ? 'input-concat-or-rerender' : 'unsettled-table-read',
        summary: isInputConcatRace
          ? 'SPA input interaction race detected (pre-filled concatenation or re-render keystroke drop) — upgrade helper to replaceInput() without weakening expect().'
          : 'Unsettled SPA table/list read race detected (read 0 rows before render settled) — upgrade helper with waitForTableSettled() without weakening expect().',
        neverWeakenAssertions: true,
        remediation: isInputConcatRace
          ? 'Replace raw .fill() in the Component/Page helper with replaceInput() from @shared/ui/spa-widgets.'
          : 'Await waitForTableSettled() from @shared/ui/table-settle before reading rows/cards in the Component/Page helper.',
      };
    }

    const isCountDrift =
      /\bexpect\(locator\)\.toHaveCount\b/i.test(err) &&
      /\bReceived:\s*\d+/i.test(err) &&
      !(/\bTimeoutError\b/i.test(err) && /\bwaiting for\b/i.test(err));
    if (statuses.includes(409) || matchesAny(err, DATA_DRIFT_PATTERNS) || isCountDrift) {
      return {
        category: 'data-drift',
        caseId: 8,
        summary: 'Shared-environment or seed-data churn detected (clean console & API) — re-seed or sample live data.',
        neverWeakenAssertions: true,
        remediation: 'Use StateSeeder (src/seeders/) or sampleLiveValue() + @guard-reason instead of hardcoded shared dataset values or weakening expect().',
      };
    }
  }

  return null;
}
