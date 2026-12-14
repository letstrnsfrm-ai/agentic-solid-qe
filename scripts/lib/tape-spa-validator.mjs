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
const DATASET_REF_RE = /^dataset:([a-zA-Z_][a-zA-Z0-9_]*)$/;
const DATASET_TAG_RE = /^@[a-z0-9-]+$/;
const FORBIDDEN_DATASET_KEYS = new Set([
  '__proto__',
  'prototype',
  'constructor',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

export function parseDatasetRef(rawExpr) {
  if (typeof rawExpr !== 'string') return null;
  const m = rawExpr.match(DATASET_REF_RE);
  if (!m || FORBIDDEN_DATASET_KEYS.has(m[1])) return null;
  return m[1];
}

export function isSafeInputDataRef(rawExpr, isSafeMemberRefFn) {
  if (typeof rawExpr !== 'string') return false;
  if (CAPTURED_VAR_REF_RE.test(rawExpr)) return true;
  if (parseDatasetRef(rawExpr)) return true;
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

export function validateTapeDatasets(tape, file, checkUnknownKeysFn, errors) {
  const availableKeys = new Set();
  const seenNames = new Set();

  if (tape.datasets !== undefined) {
    if (!Array.isArray(tape.datasets)) {
      errors.push(`[${file}] datasets must be an array.`);
    } else {
      const validDatasetKeys = new Set(['name', 'tags', 'values']);
      for (const ds of tape.datasets) {
        if (!ds || typeof ds !== 'object' || Array.isArray(ds)) {
          errors.push(`[${file}] datasets entry must be a non-null object.`);
          continue;
        }
        checkUnknownKeysFn(ds, validDatasetKeys, `[${file} datasets]`, errors);
        if (typeof ds.name !== 'string' || !ds.name.trim() || ds.name.length > 120) {
          errors.push(`[${file}] datasets.name must be a non-empty string <= 120 chars.`);
        } else {
          const normName = ds.name.trim();
          if (seenNames.has(normName)) {
            errors.push(`[${file}] Duplicate datasets.name '${normName}'. Dataset row names must be unique.`);
          }
          seenNames.add(normName);
        }
        if (ds.tags !== undefined) {
          if (!Array.isArray(ds.tags) || ds.tags.some((t) => typeof t !== 'string' || !DATASET_TAG_RE.test(t))) {
            errors.push(`[${file}] datasets.tags must be an array of @kebab-case tags.`);
          }
        }
        if (!ds.values || typeof ds.values !== 'object' || Array.isArray(ds.values)) {
          errors.push(`[${file}] datasets.values must be a non-null object.`);
        } else {
          for (const key of Object.getOwnPropertyNames(ds.values)) {
            if (FORBIDDEN_DATASET_KEYS.has(key) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
              errors.push(`[${file}] Unsafe datasets.values key '${key}'.`);
            } else {
              availableKeys.add(key);
            }
            const val = ds.values[key];
            if (typeof val !== 'string' && typeof val !== 'number' && typeof val !== 'boolean') {
              errors.push(`[${file}] datasets.values['${key}'] must be a primitive string, number, or boolean.`);
            }
          }
        }
      }
    }
  }

  // Cross-check any explicit dataset:<field> references in semanticSteps & expectedStates
  const referencedFields = [];
  for (const step of Array.isArray(tape.semanticSteps) ? tape.semanticSteps : []) {
    const field = parseDatasetRef(step?.inputDataRef);
    if (field) referencedFields.push({ field, loc: `semanticSteps[${step.stepIndex ?? '?'}].inputDataRef` });
  }
  for (const state of Array.isArray(tape.expectedStates) ? tape.expectedStates : []) {
    const field = parseDatasetRef(state?.expectedValueRef);
    if (field) referencedFields.push({ field, loc: `expectedStates.expectedValueRef` });
  }
  if (referencedFields.length > 0) {
    if (!Array.isArray(tape.datasets) || tape.datasets.length === 0) {
      errors.push(`[${file}] Tape uses 'dataset:${referencedFields[0].field}' in ${referencedFields[0].loc} but has no datasets rows.`);
    } else {
      for (const { field, loc } of referencedFields) {
        if (!availableKeys.has(field)) {
          errors.push(`[${file}] ${loc} references 'dataset:${field}', which is not present in any datasets[].values row.`);
        }
      }
    }
  }
}

