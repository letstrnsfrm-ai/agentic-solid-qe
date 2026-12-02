/**
 * NFR, Network Latency SLA, and Resilience Chaos compilation helpers for `compile-tape.mjs`.
 * Zero external dependencies.
 */

export const NFR_ASSERTION_TYPES = new Set([
  'toPassAxeAudit',
  'toMeetPerformanceBudget',
  'toMeetSecurityHygiene',
]);

export const SAFE_ABORT_ERROR_CODES = new Set([
  'aborted',
  'accessdenied',
  'addressunreachable',
  'blockedbyclient',
  'blockedbyresponse',
  'connectionaborted',
  'connectionclosed',
  'connectionfailed',
  'connectionrefused',
  'connectionreset',
  'internetdisconnected',
  'namenotresolved',
  'timedout',
  'failed',
]);

const NFR_FIXTURE_SPECS = [
  { assertionType: 'toPassAxeAudit', propName: 'a11yCollector', typeName: 'AccessibilityCollector' },
  { assertionType: 'toMeetPerformanceBudget', propName: 'perfCollector', typeName: 'PerformanceCollector' },
  { assertionType: 'toMeetSecurityHygiene', propName: 'securityCollector', typeName: 'SecurityHygieneCollector' },
];

/**
 * Returns fixture wiring entries required by NFR assertions in `expectedStates`.
 */
export function getNfrFixtureEntries(expectedStates) {
  const states = Array.isArray(expectedStates) ? expectedStates : [];
  const entries = [];
  for (const nf of NFR_FIXTURE_SPECS) {
    if (states.some((s) => s?.assertionType === nf.assertionType)) {
      entries.push({
        propName: nf.propName,
        typeName: nf.typeName,
        importAlias: '@shared/nfr',
        kind: 'nfr',
      });
    }
  }
  return entries;
}

/**
 * Compiles a single NFR expectedState assertion into Playwright TS statements.
 */
export function compileNfrAssertion(state, { valExpr, index }) {
  const varIdx = Number.isInteger(index) && index > 0 ? index : 1;
  if (state.assertionType === 'toPassAxeAudit') {
    const policyExpr = valExpr || 'NfrBudgetBuilder.wcagAA()';
    return `const a11yReport${varIdx} = await a11yCollector.audit(page, ${policyExpr});\n      for (const w of a11yReport${varIdx}.warnings) test.info().annotations.push({ type: 'a11y-warning', description: \`\${w.id}: \${w.help}\` });\n      expect(a11yReport${varIdx}.blockingViolations, a11yReport${varIdx}.summary).toEqual([]);`;
  }
  if (state.assertionType === 'toMeetPerformanceBudget') {
    const policyExpr = valExpr || 'NfrBudgetBuilder.webVitalsStandard()';
    return `const perfReport${varIdx} = await perfCollector.audit(page, ${policyExpr});\n      for (const w of perfReport${varIdx}.softWarnings) test.info().annotations.push({ type: 'perf-warning', description: w.message });\n      expect(perfReport${varIdx}.hardFailures, perfReport${varIdx}.summary).toEqual([]);`;
  }
  if (state.assertionType === 'toMeetSecurityHygiene') {
    const policyExpr = valExpr || 'NfrBudgetBuilder.securityBaseline()';
    return `const securityReport${varIdx} = await securityCollector.audit(page, ${policyExpr});\n      for (const w of securityReport${varIdx}.warnings) test.info().annotations.push({ type: 'security-warning', description: w.message });\n      expect(securityReport${varIdx}.hardFailures, securityReport${varIdx}.summary).toEqual([]);`;
  }
  return null;
}

/**
 * Strips any hardcoded `http(s)://origin` prefix from a route/URL pattern so
 * generated `.spec.ts` files never violate `[DIP Hardcoded URL Ban]`.
 */
export function stripOriginFromPattern(rawPattern) {
  const trimmed = String(rawPattern || '/api/**').trim();
  let pathOnly = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      return new URL(trimmed).pathname || '/';
    } catch {
      pathOnly = trimmed.replace(/^https?:\/\/[^/]+/i, '') || '/';
    }
  }
  const clean = pathOnly.replace(/[#?].*$/, '');
  return clean || '/';
}

/**
 * Normalizes a route pattern into a Playwright glob without hardcoded origins.
 */
export function normalizeRouteGlob(rawPattern) {
  const stripped = stripOriginFromPattern(rawPattern);
  if (stripped.startsWith('**')) return stripped;
  return `**${stripped.startsWith('/') ? '' : '/'}${stripped}`;
}

/**
 * Converts a normalized path/glob pattern into a safe JS RegExp source string.
 */
function globPatternToRegexSource(pattern) {
  const noLeadingGlob = String(pattern || '/').replace(/^\*\*\/?/, '/');
  const escaped = noLeadingGlob.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  return escaped.replace(/\*\*|\*/g, (m) => (m === '**' ? '.*' : '[^/]*'));
}

/**
 * Compiles `networkContracts[].maxLatencyMs` SLA checks into a deterministic
 * `page.on('request')` / `page.on('response')` preamble and final verification step.
 */
export function compileNetworkLatencyChecks(tape) {
  const rules = (Array.isArray(tape?.networkContracts) ? tape.networkContracts : [])
    .filter((nc) => nc && !nc.chaosFaultInjected && Number.isInteger(nc.maxLatencyMs) && nc.maxLatencyMs > 0)
    .map((nc) => {
      const cleanPattern = stripOriginFromPattern(nc.urlPattern);
      return {
        method: String(nc.method || 'GET').toUpperCase(),
        pattern: cleanPattern,
        regexSource: globPatternToRegexSource(cleanPattern),
        maxLatencyMs: nc.maxLatencyMs,
      };
    });

  if (rules.length === 0) {
    return { hasChecks: false, preambleLines: [], stepBlock: null };
  }

  const ruleLines = rules.map(
    (r) =>
      `      { method: ${JSON.stringify(r.method)}, pattern: ${JSON.stringify(r.pattern)}, regex: new RegExp(${JSON.stringify(r.regexSource)}), maxLatencyMs: ${r.maxLatencyMs} },`
  );

  const preambleLines = [
    `    const slaRequestStarts = new Map<unknown, number>();`,
    `    const slaBreaches: string[] = [];`,
    `    const slaRules = [`,
    ...ruleLines,
    `    ];`,
    `    const slaObservedMax: number[] = slaRules.map(() => 0);`,
    `    page.on('request', (req) => {`,
    `      slaRequestStarts.set(req, Date.now());`,
    `    });`,
    `    page.on('response', (res) => {`,
    `      const req = res.request();`,
    `      const startedAt = slaRequestStarts.get(req);`,
    `      if (startedAt === undefined) return;`,
    `      slaRequestStarts.delete(req);`,
    `      const elapsedMs = Date.now() - startedAt;`,
    `      const reqMethod = req.method().toUpperCase();`,
    `      let reqPath = res.url();`,
    `      try { reqPath = new URL(res.url()).pathname; } catch { /* keep raw */ }`,
    `      for (let i = 0; i < slaRules.length; i += 1) {`,
    `        const rule = slaRules[i];`,
    `        if (rule.method === reqMethod && rule.regex.test(reqPath)) {`,
    `          if (elapsedMs > slaObservedMax[i]) slaObservedMax[i] = elapsedMs;`,
    `          if (elapsedMs > rule.maxLatencyMs) {`,
    `            const msg = \`\${reqMethod} \${rule.pattern} took \${elapsedMs}ms (budget: \${rule.maxLatencyMs}ms)\`;`,
    `            slaBreaches.push(msg);`,
    `            test.info().annotations.push({ type: 'perf-sla', description: msg });`,
    `          }`,
    `        }`,
    `      }`,
    `    });`,
  ];

  const ruleAssertions = rules.map(
    (r, idx) =>
      `expect(slaObservedMax[${idx}], ${JSON.stringify(`${r.method} ${r.pattern} latency SLA (<= ${r.maxLatencyMs}ms)`)}).toBeLessThanOrEqual(${r.maxLatencyMs});`
  );

  const stepBlock = {
    title: 'Verify network latency SLA budgets',
    matchKeys: new Set(),
    statements: [
      ...ruleAssertions,
      `expect(slaBreaches, \`Network latency SLA breaches:\\n\${slaBreaches.join('\\n')}\`).toEqual([]);`,
    ],
    stepIndices: [Infinity],
  };

  return { hasChecks: true, preambleLines, stepBlock };
}

/**
 * Parses optional chaos hints from `step.locatorContract?.hint`
 * (e.g. `offline`, `offline:false`, `abort`, `abort:timedout`, `delay:2000`, `delayMs:1200`).
 */
function parseChaosHint(rawHint) {
  const hint = String(rawHint || '').trim().toLowerCase();
  if (!hint) return {};
  if (hint === 'offline' || hint === 'offline:true') {
    return { mode: 'offline', offline: true };
  }
  if (hint === 'offline:false' || hint === 'online') {
    return { mode: 'offline', offline: false };
  }
  const abortMatch = hint.match(/^abort(?::([a-z]+))?$/);
  if (abortMatch) {
    const code = abortMatch[1] && SAFE_ABORT_ERROR_CODES.has(abortMatch[1]) ? abortMatch[1] : 'failed';
    return { mode: 'abort', abortErrorCode: code };
  }
  const delayMatch = hint.match(/^delay(?:_?ms)?:(\d+)(?:ms)?$/);
  if (delayMatch) {
    const ms = Math.max(0, Math.min(60000, Number.parseInt(delayMatch[1], 10)));
    return { mode: 'delay', delayMs: ms };
  }
  return {};
}

/**
 * Compiles a `route` chaos step supporting `offline`, `abort`, `delayMs`,
 * and default 5xx `fulfill` modes.
 */
export function compileChaosRouteStep(step, tape) {
  const rawPattern = step?.locatorContract?.value || '/api/**';
  const routeGlob = normalizeRouteGlob(rawPattern);
  const contracts = Array.isArray(tape?.networkContracts) ? tape.networkContracts : [];
  const chaosNc = contracts.find((nc) => nc?.chaosFaultInjected) || contracts[0] || null;
  const hint = parseChaosHint(step?.locatorContract?.hint);

  const stepHasOffline = typeof step?.offline === 'boolean';
  const stepHasAbort = step?.abort === true || typeof step?.abort === 'string';
  const stepHasDelay = Number.isInteger(step?.delayMs);
  const ncHasOffline = typeof chaosNc?.offline === 'boolean';
  const ncHasAbort = chaosNc?.abort === true || typeof chaosNc?.abort === 'string';
  const ncHasDelay = Number.isInteger(chaosNc?.delayMs);

  const stepMode =
    step?.chaosMode ||
    (stepHasOffline ? 'offline' : null) ||
    (stepHasAbort ? 'abort' : null) ||
    (stepHasDelay ? 'delay' : null) ||
    hint.mode ||
    null;

  const ncMode =
    chaosNc?.chaosMode ||
    (ncHasOffline ? 'offline' : null) ||
    (ncHasAbort ? 'abort' : null) ||
    (ncHasDelay ? 'delay' : null) ||
    null;

  const mode = stepMode || ncMode || 'fulfill';

  if (mode === 'offline') {
    const isOffline = stepHasOffline
      ? step.offline
      : typeof hint.offline === 'boolean'
        ? hint.offline
        : ncHasOffline
          ? chaosNc.offline
          : true;
    return {
      stmt: `await context.setOffline(${isOffline});`,
      requiredFixtures: ['context'],
    };
  }

  if (mode === 'abort') {
    const rawCode =
      step?.abortErrorCode ||
      (typeof step?.abort === 'string' ? step.abort : null) ||
      hint.abortErrorCode ||
      chaosNc?.abortErrorCode ||
      (typeof chaosNc?.abort === 'string' ? chaosNc.abort : null) ||
      'failed';
    const normalizedCode = String(rawCode).trim().toLowerCase();
    const errorCode = SAFE_ABORT_ERROR_CODES.has(normalizedCode) ? normalizedCode : 'failed';
    return {
      stmt: `await page.route(${JSON.stringify(routeGlob)}, (route) => route.abort(${JSON.stringify(errorCode)}));`,
      requiredFixtures: ['page'],
    };
  }

  if (mode === 'delay') {
    const rawDelay = stepHasDelay
      ? step.delayMs
      : hint.delayMs !== undefined
        ? hint.delayMs
        : ncHasDelay
          ? chaosNc.delayMs
          : undefined;
    const delayMs = Number.isInteger(rawDelay) ? Math.max(0, Math.min(60000, rawDelay)) : 1000;
    const statusCode = Number(chaosNc?.expectedStatus) || 0;
    const terminalAction =
      chaosNc?.chaosFaultInjected && statusCode >= 400
        ? `route.fulfill({ status: ${statusCode}, contentType: 'application/json', body: JSON.stringify({ error: 'Injected chaos fault' }) })`
        : 'route.continue()';
    return {
      stmt: `await page.route(${JSON.stringify(routeGlob)}, async (route) => { await new Promise((resolve) => setTimeout(resolve, ${delayMs})); await ${terminalAction}; });`,
      requiredFixtures: ['page'],
    };
  }

  const statusCode = Number(chaosNc?.expectedStatus) || 500;
  return {
    stmt: `await page.route(${JSON.stringify(routeGlob)}, (route) => route.fulfill({ status: ${statusCode}, contentType: 'application/json', body: JSON.stringify({ error: 'Injected chaos fault' }) }));`,
    requiredFixtures: ['page'],
  };
}
