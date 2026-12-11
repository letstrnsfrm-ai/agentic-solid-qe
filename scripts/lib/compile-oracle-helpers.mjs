/**
 * Compiler helpers for Tri-Layer Behavioral Oracles (`scripts/lib/compile-oracle-helpers.mjs`).
 *
 * Keeps `scripts/compile-tape.mjs` under the script-size ratchet while compiling:
 *   1. First-class `toMatchAriaSnapshot` assertions bound to Builder YAML templates
 *   2. Correlated `MutationReceipt<T>` capture wrappers inside `src/` components
 *      and receipt status/payload assertions in specs (zero `expect()` in `src/`)
 *   3. `expectedAriaSnapshot()` and `expectedRoute()` static Builder methods
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import { buildAriaSnapshotTemplate, isMutatingNetworkContract } from './oracle-synthesizer.mjs';

/**
 * Compiles a `toMatchAriaSnapshot` expectedState into a clean Playwright web-first
 * assertion backed by a typed Data Builder template.
 */
export function compileAriaSnapshotAssertion(targetExpr, valExpr) {
  const arg = valExpr || `'- region'`;
  return `await expect(${targetExpr}).toMatchAriaSnapshot(${arg});`;
}

/**
 * Compiles a `toHaveStatus` expectedState:
 *  - When `targetProperty === 'mutationReceipt'`, asserts against the correlated
 *    in-flight `MutationReceipt` captured by the triggering UI action (`receiptVarName`),
 *    avoiding a redundant out-of-band `executeRequest()` call.
 *  - Otherwise preserves backward-compatible `apiClient.executeRequest(endpoint)` status check.
 */
export function compileStatusAssertion(state, { apiFix, endpointArg, receiptVarName = '' }) {
  const statusMatch = String(state?.expectedValueRef || '').match(/(\d{3})/);
  const expectedStatus = statusMatch ? Number(statusMatch[1]) : 200;
  if (state?.targetProperty === 'mutationReceipt' && receiptVarName) {
    return `expect(${receiptVarName}.status).toBe(${expectedStatus});`;
  }
  return `expect((await ${apiFix}.executeRequest(${endpointArg})).status).toBe(${expectedStatus});`;
}

/**
 * Finds whether a tape has a correlated `mutationReceipt` expectedState anchored
 * to a given semantic step index.
 */
export function findCorrelatedMutationContract(tape, stepIndex) {
  const states = Array.isArray(tape?.expectedStates) ? tape.expectedStates : [];
  const receiptState = states.find(
    (s) =>
      s?.assertionType === 'toHaveStatus' &&
      s?.targetProperty === 'mutationReceipt' &&
      Number(s?.afterStepIndex) === Number(stepIndex)
  );
  if (!receiptState) return null;
  const contracts = Array.isArray(tape?.networkContracts) ? tape.networkContracts : [];
  const mutating = [...contracts].reverse().find((nc) => isMutatingNetworkContract(nc));
  if (!mutating) return null;
  return {
    receiptState,
    contract: mutating,
    receiptVarName: `mutationReceiptStep${stepIndex}`,
  };
}

export const ORACLE_STRING_BUILDER_METHODS = new Set(['expectedRoute', 'expectedAriaSnapshot']);

/**
 * Strips dynamic trailing numeric/UUID path segments so `expectedRoute()` matches
 * across repeated runs that allocate new resource IDs (e.g. `/projects/3/17` -> `/projects`).
 */
export function normalizeExpectedRoute(rawRoute = '/') {
  const clean = String(rawRoute || '/').split('?')[0].split('#')[0].trim() || '/';
  const parts = clean.split('/').filter(Boolean);
  while (parts.length > 1) {
    const tail = parts[parts.length - 1];
    if (/^\d+$/.test(tail) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(tail)) {
      parts.pop();
    } else {
      break;
    }
  }
  return parts.length > 0 ? `/${parts.join('/')}` : '/';
}

/**
 * Renders a typed string-returning static method for synthesized oracle refs
 * (`expectedRoute`, `expectedAriaSnapshot`), preventing duplicate `{ role: 'standard' }` stubs.
 */
export function renderOracleBuilderMethod(methodName, tape) {
  if (methodName === 'expectedRoute') {
    const steps = Array.isArray(tape?.semanticSteps) ? tape.semanticSteps : [];
    const lastStep = steps[steps.length - 1];
    const routeVal = normalizeExpectedRoute(lastStep?.waitForUrl || lastStep?.pageRoute || '/');
    return `  static expectedRoute(): string {\n    return ${JSON.stringify(routeVal)};\n  }`;
  }
  if (methodName === 'expectedAriaSnapshot') {
    const template = buildAriaSnapshotTemplate(tape) || '- region';
    return `  static expectedAriaSnapshot(): string {\n    return ${JSON.stringify(template)};\n  }`;
  }
  return null;
}

/**
 * Emits extra static helper methods on synthesized Data Builders when the tape's
 * `expectedStates` reference `.expectedAriaSnapshot()` or `.expectedRoute()`,
 * skipping any method names already rendered in `emittedMethods`.
 */
export function buildExtraOracleBuilderMethods(tape, builderClassName, emittedMethods = new Set()) {
  const states = Array.isArray(tape?.expectedStates) ? tape.expectedStates : [];
  const refs = states.map((s) => String(s?.expectedValueRef || ''));
  const methods = [];

  for (const methodName of ORACLE_STRING_BUILDER_METHODS) {
    if (emittedMethods.has(methodName)) continue;
    if (refs.some((r) => r.includes(`${builderClassName}.${methodName}()`))) {
      const rendered = renderOracleBuilderMethod(methodName, tape);
      if (rendered) methods.push(rendered);
    }
  }
  return methods;
}

/**
 * Wraps a triggering UI step statement in `captureMutationReceipt(...)` when the tape
 * has a correlated `mutationReceipt` expectedState for that `stepIndex`.
 */
export function wrapStepWithMutationReceipt(stmt, tape, stepIndex, { injectedFixtures, extraImports }) {
  const corr = findCorrelatedMutationContract(tape, stepIndex);
  if (!corr) return { stmt, receiptVarName: '' };
  if (Array.isArray(injectedFixtures) && !injectedFixtures.includes('page')) {
    injectedFixtures.push('page');
  }
  const receiptImport = "import { captureMutationReceipt } from '@shared/api/mutation-receipt.helper';";
  if (Array.isArray(extraImports) && !extraImports.includes(receiptImport)) {
    extraImports.push(receiptImport);
  }
  const urlPattern = String(corr.contract.urlPattern || '/api/');
  const httpMethod = String(corr.contract.method || 'POST').toUpperCase();
  const wrapped = `const ${corr.receiptVarName} = await captureMutationReceipt(\n  page,\n  { urlPattern: ${JSON.stringify(urlPattern)}, method: ${JSON.stringify(httpMethod)} },\n  async () => {\n    ${stmt}\n  }\n);`;
  return { stmt: wrapped, receiptVarName: corr.receiptVarName };
}

/**
 * Compiles a `toHaveURL` assertion, using `expect(page)` directly when `targetComponent === 'page'`
 * (and injecting `page` into test fixtures) instead of invalid `page.url.page()`.
 */
export function compileUrlAssertion(state, { targetExpr, valExpr, injectedFixtures }) {
  const rawUrl = String(state?.expectedValueRef || '').trim();
  const urlArg = valExpr
    ? `new RegExp(String(${valExpr}).replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&'))`
    : `new RegExp(${JSON.stringify(rawUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))})`;
  if (state?.targetComponent === 'page') {
    if (Array.isArray(injectedFixtures) && !injectedFixtures.includes('page')) {
      injectedFixtures.push('page');
    }
    return `await expect(page).toHaveURL(${urlArg});`;
  }
  return `await expect(${targetExpr}.page()).toHaveURL(${urlArg});`;
}

/**
 * Computes the default `routePath` for a synthesized Page Object's `open(routePath = ...)`
 * from the tape's first `goto` step (preserving cross-origin full URLs or same-origin absolute URL pathnames).
 */
export function resolvePageDefaultRoute(tape, domainGraph) {
  const firstGoto = (tape?.semanticSteps || []).find((s) => s?.action === 'goto');
  const rawRoute = firstGoto?.locatorContract?.value || firstGoto?.pageRoute || '/';
  if (tape?.baseUrl && domainGraph?.targetApp?.baseUrl) {
    try {
      if (new URL(tape.baseUrl).origin !== new URL(domainGraph.targetApp.baseUrl).origin) {
        return rawRoute.startsWith('http') ? rawRoute : new URL(rawRoute, tape.baseUrl).toString();
      }
    } catch {
      /* ignore */
    }
  }
  if (/^https?:\/\//i.test(rawRoute)) {
    try {
      const parsed = new URL(rawRoute);
      const baseOrigin = tape?.baseUrl ? new URL(tape.baseUrl).origin : '';
      if (baseOrigin && parsed.origin === baseOrigin) {
        return `${parsed.pathname || '/'}${parsed.search || ''}`;
      }
    } catch {
      /* ignore */
    }
  }
  const usesExpectedRoute = (tape?.expectedStates || []).some((s) =>
    String(s?.expectedValueRef || '').includes('.expectedRoute()')
  );
  if (usesExpectedRoute && rawRoute.startsWith('/') && rawRoute !== '/') {
    return rawRoute;
  }
  return '/';
}

/**
 * Resolves the route argument for `primaryPageFixture.open(...)` on a `goto` step:
 *  - Cross-origin first goto -> `''` (uses Page's full-URL default)
 *  - Same-origin absolute URL or relative path matching Page's default route -> `''` (avoids DIP magic string clash)
 *  - Distinct relative path -> preserves explicit path argument
 */
export function resolveGotoOpenArg(rawTarget, tapeBaseUrl, defaultRoute = '/', { domainGraph = null, firstGotoRoute = '/' } = {}) {
  const val = String(rawTarget || '/').trim() || '/';
  if (/^https?:\/\//i.test(val)) {
    try {
      const parsed = new URL(val);
      const baseOrigin = tapeBaseUrl ? new URL(tapeBaseUrl).origin : '';
      if (baseOrigin && parsed.origin === baseOrigin) {
        const rel = `${parsed.pathname || '/'}${parsed.search || ''}`;
        return rel === '/' || rel === defaultRoute ? '' : rel;
      }
      return '';
    } catch {
      return '';
    }
  }
  if (val.startsWith('/') && tapeBaseUrl && domainGraph?.targetApp?.baseUrl) {
    try {
      if (new URL(tapeBaseUrl).origin !== new URL(domainGraph.targetApp.baseUrl).origin && val === firstGotoRoute) {
        return '';
      }
    } catch {
      /* ignore */
    }
  }
  return val === '/' || val === defaultRoute ? '' : val;
}

/**
 * Generates a SOLID component method wrapper that triggers a UI locator action
 * while capturing a correlated `MutationReceipt` via `captureMutationReceipt()`.
 */
export function renderMutationReceiptComponentMethod({ methodName, locatorProp, urlPattern, httpMethod }) {
  return [
    `  async ${methodName}WithReceipt(): Promise<MutationReceipt> {`,
    `    return captureMutationReceipt(`,
    `      this.page,`,
    `      { urlPattern: ${JSON.stringify(urlPattern)}, method: ${JSON.stringify(httpMethod)} },`,
    `      () => this.${locatorProp}.click()`,
    `    );`,
    `  }`,
  ].join('\n');
}
