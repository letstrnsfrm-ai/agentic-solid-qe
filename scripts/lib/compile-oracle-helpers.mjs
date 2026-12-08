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
import { buildAriaSnapshotTemplate } from './oracle-synthesizer.mjs';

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
  const mutating = [...contracts]
    .reverse()
    .find((nc) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(nc?.method || '').toUpperCase()));
  if (!mutating) return null;
  return {
    receiptState,
    contract: mutating,
    receiptVarName: `mutationReceiptStep${stepIndex}`,
  };
}

/**
 * Emits extra static helper methods on synthesized Data Builders when the tape's
 * `expectedStates` reference `.expectedAriaSnapshot()` or `.expectedRoute()`.
 */
export function buildExtraOracleBuilderMethods(tape, builderClassName) {
  const states = Array.isArray(tape?.expectedStates) ? tape.expectedStates : [];
  const refs = states.map((s) => String(s?.expectedValueRef || ''));
  const methods = [];

  if (refs.some((r) => r.includes(`${builderClassName}.expectedRoute()`))) {
    const steps = Array.isArray(tape?.semanticSteps) ? tape.semanticSteps : [];
    const lastStep = steps[steps.length - 1];
    const routeVal = lastStep?.waitForUrl || lastStep?.pageRoute || '/';
    methods.push(
      `  static expectedRoute(): string {\n    return ${JSON.stringify(routeVal)};\n  }`
    );
  }

  if (refs.some((r) => r.includes(`${builderClassName}.expectedAriaSnapshot()`))) {
    const template = buildAriaSnapshotTemplate(tape) || '- region';
    methods.push(
      `  static expectedAriaSnapshot(): string {\n    return ${JSON.stringify(template)};\n  }`
    );
  }

  return methods;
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
