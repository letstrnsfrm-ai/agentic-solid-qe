/**
 * SPA Widget, Governed CSS Fallback & Live-Data Guard Validator (`scripts/lib/tape-spa-validator.mjs`).
 * Enforces anti-abuse guardrails on Session Tape `locatorContract` and SPA actions:
 *   - `strategy: "locator"` requires `fallbackReason` (>= 10 non-whitespace chars)
 *   - Hard-bans XPath (`xpath=`, `//`) and structural pseudo-selectors (`:nth-child`, `:nth-of-type`, etc.)
 *   - Validates optional SPA selectors (`optionSelector`, `spinnerSelector`, `emptyStateSelector`)
 *   - Validates `guardReason` (>= 10 chars; required on `guardNonEmpty`)
 *   - Supports `capturedVariable:<name>` in `inputDataRef`
 * Pure Node.js ESM, zero runtime dependencies.
 */

const XPATH_RE = /^(?:xpath=|\(?\/\/)/i;
const STRUCTURAL_PSEUDO_RE = /:(?:nth-child|nth-of-type|nth-last-child|first-child|last-child)\b/i;
const UNSAFE_SELECTOR_CHARS_RE = /[\r\n`]/;
const CAPTURED_VAR_REF_RE = /^capturedVariable:([a-zA-Z][a-zA-Z0-9_]*)$/;

export function isSafeInputDataRef(rawExpr, isSafeMemberRefFn) {
  if (typeof rawExpr !== 'string') return false;
  if (CAPTURED_VAR_REF_RE.test(rawExpr)) return true;
  return typeof isSafeMemberRefFn === 'function' ? isSafeMemberRefFn(rawExpr) : false;
}

export function validateGovernedLocatorContract(locatorContract, contextLabel, errors) {
  if (!locatorContract || typeof locatorContract !== 'object') return;
  if (locatorContract.strategy !== 'locator') return;

  const sel = String(locatorContract.value ?? '').trim();
  if (!sel) {
    errors.push(`${contextLabel} locatorContract.value must be a non-empty CSS selector when strategy is 'locator'.`);
  } else {
    if (UNSAFE_SELECTOR_CHARS_RE.test(sel)) {
      errors.push(`${contextLabel} locatorContract.value contains disallowed control/backtick characters.`);
    }
    if (XPATH_RE.test(sel)) {
      errors.push(`${contextLabel} XPath selector '${sel}' is forbidden in Session Tapes. Use semantic locators or a stable CSS/attribute anchor.`);
    }
    if (STRUCTURAL_PSEUDO_RE.test(sel)) {
      errors.push(`${contextLabel} Structural pseudo-selector '${sel}' (:nth-child/:first-child/etc.) is forbidden in Session Tapes.`);
    }
  }

  const reason = typeof locatorContract.fallbackReason === 'string' ? locatorContract.fallbackReason.trim() : '';
  if (reason.length < 10) {
    errors.push(
      `${contextLabel} strategy 'locator' requires locatorContract.fallbackReason (>= 10 chars) explaining why no semantic role/label/testId anchor exists.`
    );
  }
}

export function validateSpaStepExtensions(step, stepLabel, declaredCapturedVars, errors) {
  if (!step || typeof step !== 'object') return;
  validateGovernedLocatorContract(step.locatorContract, stepLabel, errors);

  for (const field of ['optionSelector', 'spinnerSelector', 'emptyStateSelector']) {
    if (step[field] === undefined) continue;
    const val = typeof step[field] === 'string' ? step[field].trim() : '';
    if (!val || val.length > 120 || UNSAFE_SELECTOR_CHARS_RE.test(val)) {
      errors.push(`${stepLabel} Invalid ${field} '${step[field]}'.`);
    } else if (XPATH_RE.test(val) || STRUCTURAL_PSEUDO_RE.test(val)) {
      errors.push(`${stepLabel} ${field} '${val}' must not use XPath or structural pseudo-selectors.`);
    }
  }

  if (step.guardReason !== undefined) {
    const gr = typeof step.guardReason === 'string' ? step.guardReason.trim() : '';
    if (gr.length < 10 || gr.length > 240) {
      errors.push(`${stepLabel} guardReason must be 10–240 characters.`);
    }
  } else if (step.action === 'guardNonEmpty') {
    errors.push(`${stepLabel} Action 'guardNonEmpty' requires a 'guardReason' (>= 10 chars) for @guard-reason traceability.`);
  }

  if (typeof step.inputDataRef === 'string') {
    const m = step.inputDataRef.match(CAPTURED_VAR_REF_RE);
    if (m && declaredCapturedVars instanceof Set && !declaredCapturedVars.has(m[1])) {
      errors.push(`${stepLabel} inputDataRef references undeclared capturedVariable '${m[1]}'.`);
    }
  }
}
