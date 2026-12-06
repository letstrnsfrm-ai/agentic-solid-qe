/**
 * SPA Widget & Live-Data Resilience Compiler Helpers (`scripts/lib/compile-spa-helpers.mjs`).
 * Extends `scripts/compile-tape.mjs` without growing the monolith past its line ratchet:
 *   - Emits governed `// @locator-fallback: <reason>` annotations on CSS fallback locators
 *   - Resolves `capturedVariable:<name>` in step `inputDataRef`
 *   - Compiles `replaceInput`, `chooseCustomOption`, `fillTypeahead`, `settleTable`,
 *     `sampleLive`, and `guardNonEmpty` steps into `@shared/ui/spa-widgets` & `@shared/ui/table-settle` calls
 *   - Emits explicit `@guard-reason:` runtime `test.skip()` guards when shared datasets are empty
 * Pure Node.js ESM, zero runtime dependencies.
 */

export const SPA_STEP_ACTIONS = new Set([
  'replaceInput',
  'chooseCustomOption',
  'fillTypeahead',
  'settleTable',
  'sampleLive',
  'guardNonEmpty',
]);

function sanitizeComment(raw) {
  return String(raw || '').replace(/[\r\n*]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function formatGovernedLocatorInit(propName, expr, locatorContract) {
  if (locatorContract?.strategy === 'locator' && typeof locatorContract.fallbackReason === 'string' && locatorContract.fallbackReason.trim()) {
    const reason = sanitizeComment(locatorContract.fallbackReason);
    return `    // @locator-fallback: ${reason}\n    this.${propName} = ${expr};`;
  }
  return `    this.${propName} = ${expr};`;
}

export function resolveStepInputExpr(inputDataRef, parseBuilderRefFn, assertSafeJsIdentifierFn) {
  if (typeof inputDataRef === 'string' && inputDataRef.startsWith('capturedVariable:')) {
    const varName = inputDataRef.slice('capturedVariable:'.length);
    return {
      expr: assertSafeJsIdentifierFn(varName, 'capturedVariable inputDataRef'),
      isCapturedVar: true,
    };
  }
  const parsed = typeof parseBuilderRefFn === 'function' ? parseBuilderRefFn(inputDataRef) : null;
  return {
    expr: parsed?.callExpression || 'undefined',
    isCapturedVar: false,
  };
}

function buildSettleOptionsArg(step) {
  const parts = [];
  if (step.spinnerSelector) parts.push(`spinner: ${JSON.stringify(step.spinnerSelector)}`);
  if (step.emptyStateSelector) parts.push(`emptyState: ${JSON.stringify(step.emptyStateSelector)}`);
  return parts.length > 0 ? `, { ${parts.join(', ')} }` : '';
}

function buildPortalOptionsArg(step) {
  if (!step.optionSelector) return '';
  return `, { optionSelector: ${JSON.stringify(step.optionSelector)} }`;
}

/**
 * Compiles SPA widget and live-data stability steps.
 * Returns `{ stmt, handlesCapture }` or `null` if `step.action` is not a SPA action.
 */
export function compileSpaStepAction(
  step,
  { locRef, inputExpr, injectedFixtures, spaImportsUsed, capturedVarsDeclared, assertSafeJsIdentifier }
) {
  if (!SPA_STEP_ACTIONS.has(step.action)) return null;

  const ensurePageFixture = () => {
    if (!injectedFixtures.includes('page')) injectedFixtures.push('page');
  };

  if (step.action === 'replaceInput') {
    spaImportsUsed.add('replaceInput');
    return { stmt: `await replaceInput(${locRef}, String(${inputExpr}));`, handlesCapture: false };
  }

  if (step.action === 'chooseCustomOption') {
    ensurePageFixture();
    spaImportsUsed.add('chooseCustomOption');
    const optsArg = buildPortalOptionsArg(step);
    return { stmt: `await chooseCustomOption(page, ${locRef}, String(${inputExpr})${optsArg});`, handlesCapture: false };
  }

  if (step.action === 'fillTypeahead') {
    ensurePageFixture();
    spaImportsUsed.add('fillTypeahead');
    const optsArg = buildPortalOptionsArg(step);
    const matchArg = optsArg ? `, undefined${optsArg}` : '';
    return { stmt: `await fillTypeahead(page, ${locRef}, String(${inputExpr})${matchArg});`, handlesCapture: false };
  }

  if (step.action === 'settleTable') {
    ensurePageFixture();
    spaImportsUsed.add('waitForTableSettled');
    const optsArg = buildSettleOptionsArg(step);
    return { stmt: `await waitForTableSettled(page, ${locRef}${optsArg});`, handlesCapture: false };
  }

  if (step.action === 'sampleLive') {
    ensurePageFixture();
    spaImportsUsed.add('sampleLiveValue');
    const optsArg = buildSettleOptionsArg(step);
    const capVar = step.capturesVariable
      ? assertSafeJsIdentifier(step.capturesVariable, 'capturesVariable')
      : 'sampledLiveValue';
    capturedVarsDeclared.add(capVar);
    const reason = sanitizeComment(step.guardReason || 'Live dataset returned no non-empty rows to sample');
    const stmt = [
      `const ${capVar}Sample = await sampleLiveValue(page, ${locRef}${optsArg});`,
      `test.skip(!${capVar}Sample, ${JSON.stringify(`@guard-reason: ${reason}`)});`,
      `${capVar} = ${capVar}Sample ?? '';`,
    ].join('\n');
    return { stmt, handlesCapture: true };
  }

  if (step.action === 'guardNonEmpty') {
    ensurePageFixture();
    spaImportsUsed.add('waitForTableSettled');
    const optsArg = buildSettleOptionsArg(step);
    const reason = sanitizeComment(step.guardReason || 'Shared environment dataset is currently empty');
    const countVar = `liveRowCountStep${step.stepIndex || 1}`;
    const stmt = [
      `const ${countVar} = await waitForTableSettled(page, ${locRef}${optsArg});`,
      `test.skip(${countVar} === 0, ${JSON.stringify(`@guard-reason: ${reason}`)});`,
    ].join('\n');
    return { stmt, handlesCapture: false };
  }

  return null;
}

export function buildSpaImportLines(spaImportsUsed) {
  const lines = [];
  const widgetFns = ['chooseCustomOption', 'fillTypeahead', 'replaceInput', 'sampleLiveValue'].filter((fn) =>
    spaImportsUsed.has(fn)
  );
  if (widgetFns.length > 0) {
    lines.push(`import { ${widgetFns.join(', ')} } from '@shared/ui/spa-widgets';`);
  }
  if (spaImportsUsed.has('waitForTableSettled')) {
    lines.push(`import { waitForTableSettled } from '@shared/ui/table-settle';`);
  }
  return lines;
}
