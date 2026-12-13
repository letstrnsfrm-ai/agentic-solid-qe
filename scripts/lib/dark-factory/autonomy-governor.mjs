/**
 * Dark Factory Autonomy Policy & Safety Governor.
 *
 * Enforces deterministic safety invariants for Dim & Dark Factory execution:
 *   1. Assertion-Preservation Guard (blocks self-heals that delete or weaken expect() oracles)
 *   2. Gate Policy Engine (auto-approves routine gates in dim/dark; hard-pauses on auth/budget; quarantines regressions)
 *   3. Flake Burn-In Soak Evaluator (requires N/N consecutive clean passes)
 *   4. Auto-Merge Eligibility Governor (5 hard invariants for optional Dark auto-merge)
 */
import fs from 'node:fs';
import path from 'node:path';
import { analyzeSpecAssertionDiff } from '../audit-assertion-diff.mjs';

export const AUTONOMY_POLICY_REL_PATH = '.agents/domain/autonomy-policy.json';
export const VALID_AUTONOMY_MODES = new Set(['guided', 'dim', 'dark']);
export const VALID_MERGE_POLICIES = new Set(['pr_review', 'shadow_promote', 'auto_merge']);

const HARD_PAUSE_GATES = new Set([
  'auth-expired',
  'auth-drift',
  'mfa-required',
  'captcha-required',
  'target-unreachable',
  'unconfigured-url',
]);

const ROUTINE_GATES = new Set([
  'scenario-approval',
  'shard-discovery',
  'tape-clone',
  'tape-compile',
  'safe-locator-heal',
  'ci-init',
  'shadow-promote',
]);

export function defaultPolicyForMode(mode = 'dim') {
  const safeMode = VALID_AUTONOMY_MODES.has(mode) ? mode : 'dim';
  return {
    schemaVersion: '1.0.0',
    mode: safeMode,
    gatePolicy: {
      autoApproveRoutine: safeMode !== 'guided',
      minHealConfidence: safeMode === 'dark' ? 0.85 : 0.75,
      maxConsecutiveFailures: 3,
    },
    soakRuns: safeMode === 'guided' ? 1 : 3,
    shadowMinDistinctRuns: safeMode === 'dark' ? 2 : 1,
    mergePolicy: safeMode === 'guided' ? 'pr_review' : 'shadow_promote',
    assertionGuard: {
      strict: true,
      blockWeakening: true,
    },
    budgetCaps: {
      maxTokensPerGoal: 30000,
      maxWallClockMinutes: 30,
    },
  };
}

export function validateAutonomyPolicy(policy) {
  const errors = [];
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    return { valid: false, errors: ['Autonomy policy must be a JSON object.'] };
  }
  if (policy.schemaVersion !== '1.0.0') {
    errors.push(`schemaVersion must be '1.0.0'.`);
  }
  if (!VALID_AUTONOMY_MODES.has(policy.mode)) {
    errors.push(`mode must be guided|dim|dark (got '${policy.mode}').`);
  }
  if (policy.mergePolicy !== undefined && !VALID_MERGE_POLICIES.has(policy.mergePolicy)) {
    errors.push(`mergePolicy must be pr_review|shadow_promote|auto_merge.`);
  }
  if (policy.soakRuns !== undefined && (!Number.isInteger(policy.soakRuns) || policy.soakRuns < 1 || policy.soakRuns > 10)) {
    errors.push(`soakRuns must be an integer between 1 and 10.`);
  }
  if (
    policy.shadowMinDistinctRuns !== undefined &&
    (!Number.isInteger(policy.shadowMinDistinctRuns) || policy.shadowMinDistinctRuns < 1 || policy.shadowMinDistinctRuns > 10)
  ) {
    errors.push(`shadowMinDistinctRuns must be an integer between 1 and 10.`);
  }
  if (policy.gatePolicy?.minHealConfidence !== undefined) {
    const c = policy.gatePolicy.minHealConfidence;
    if (typeof c !== 'number' || Number.isNaN(c) || c < 0 || c > 1) {
      errors.push(`gatePolicy.minHealConfidence must be a number in [0, 1].`);
    }
  }
  if (policy.budgetCaps?.maxTokensPerGoal !== undefined) {
    const t = policy.budgetCaps.maxTokensPerGoal;
    if (!Number.isInteger(t) || t < 1000) {
      errors.push(`budgetCaps.maxTokensPerGoal must be an integer >= 1000.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function loadAutonomyPolicy(rootDir = process.cwd(), { filePath = AUTONOMY_POLICY_REL_PATH, fallbackMode = 'dim' } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const abs = path.resolve(resolvedRoot, filePath);
  const rel = path.relative(resolvedRoot, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: Autonomy policy path '${filePath}' escapes workspace root.`);
  }
  if (!fs.existsSync(abs)) {
    return { exists: false, policy: defaultPolicyForMode(fallbackMode) };
  }
  if (fs.lstatSync(abs).isSymbolicLink()) {
    throw new Error(`Security Error: Refusing symlinked autonomy policy at '${filePath}'.`);
  }
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const base = defaultPolicyForMode(raw.mode || fallbackMode);
  const merged = {
    ...base,
    ...raw,
    gatePolicy: { ...base.gatePolicy, ...(raw.gatePolicy || {}) },
    assertionGuard: { ...base.assertionGuard, ...(raw.assertionGuard || {}) },
    budgetCaps: { ...base.budgetCaps, ...(raw.budgetCaps || {}) },
  };
  const check = validateAutonomyPolicy(merged);
  if (!check.valid) {
    throw new Error(`Invalid autonomy policy: ${check.errors.join('; ')}`);
  }
  return { exists: true, path: abs, policy: merged };
}

function stripComments(source) {
  return String(source || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function countAssertionSignals(source) {
  const code = stripComments(source);
  const hardExpects = (code.match(/\bexpect\s*\(/g) || []).length;
  const softExpects = (code.match(/\bexpect\.soft\s*\(/g) || []).length;
  const strongMatchers = (
    code.match(/\.(?:toHaveText|toContainText|toHaveValue|toHaveURL|toHaveCount|toEqual|toStrictEqual|toBe|toMatchAriaSnapshot|toHaveAttribute)\s*\(/g) ||
    []
  ).length;
  const emptyValueMatchers = (
    code.match(/\.(?:toHaveText|toContainText|toHaveValue|toEqual|toStrictEqual|toBe)\s*\(\s*(?:''|""|``)\s*\)/g) ||
    []
  ).length;
  const skips = (code.match(/\btest\.(?:skip|fixme)\s*\(/g) || []).length;
  return {
    hardExpects,
    softExpects,
    totalExpects: hardExpects + softExpects,
    strongMatchers,
    emptyValueMatchers,
    skips,
  };
}

/**
 * Assertion-Preservation Guard (static heuristic):
 * Ensures automated self-healing does not delete, comment out, skip, downgrade,
 * or weaken existing business assertions (including replacing values with '').
 */
export function evaluateAssertionPreservation(beforeSource, afterSource, { blockWeakening = true } = {}) {
  const before = countAssertionSignals(beforeSource);
  const after = countAssertionSignals(afterSource);
  const violations = [];

  if (after.totalExpects < before.totalExpects) {
    violations.push(
      `Assertion deletion blocked: expect() count dropped from ${before.totalExpects} to ${after.totalExpects}.`
    );
  }
  if (after.hardExpects < before.hardExpects && after.softExpects > before.softExpects) {
    violations.push(
      `Assertion downgrade blocked: hard expect() converted to expect.soft() (${before.hardExpects} -> ${after.hardExpects}).`
    );
  }
  if (after.skips > before.skips) {
    violations.push(
      `Silent skip blocked: test.skip/test.fixme count increased from ${before.skips} to ${after.skips}.`
    );
  }
  if (blockWeakening && after.strongMatchers < before.strongMatchers) {
    violations.push(
      `Assertion weakening blocked: strong business matchers dropped from ${before.strongMatchers} to ${after.strongMatchers}.`
    );
  }
  if (blockWeakening && after.emptyValueMatchers > before.emptyValueMatchers) {
    violations.push(
      `Assertion weakening blocked: empty-string expectation introduced (${before.emptyValueMatchers} -> ${after.emptyValueMatchers}).`
    );
  }

  if (blockWeakening) {
    const ignoreRe = /audit-solid-ignore/g;
    const ignoresBefore = (String(beforeSource || '').match(ignoreRe) || []).length;
    const ignoresAfter = (String(afterSource || '').match(ignoreRe) || []).length;
    if (ignoresAfter > ignoresBefore) {
      violations.push('Guard bypass blocked: new `audit-solid-ignore` marker inserted during automated heal.');
    }
    // Tier-downgrade and guarded (try/catch/if) assertion checks shared with audit-solid.
    for (const finding of analyzeSpecAssertionDiff('spec', beforeSource, afterSource)) {
      if (/downgraded assertion matcher strength|newly wrapped/.test(finding)) {
        violations.push(finding.replace(/^\[Assertion Weakening Guard\] spec /, 'Assertion weakening blocked: spec '));
      }
    }
  }

  return {
    ok: violations.length === 0,
    before,
    after,
    violations,
    action: violations.length === 0 ? 'allow' : 'quarantine_defect',
  };
}

/**
 * Policy-driven Gate Decision Engine for Dim/Dark Factory execution.
 */
export function evaluateGatePolicy(gate = {}, policy = defaultPolicyForMode('dim'), context = {}) {
  const gateId = String(gate.gateId || '').toLowerCase();
  const category = String(gate.category || '').toLowerCase();
  const tokenUsed = Number(context.tokenUsed ?? 0);
  const maxTokens = Number(policy?.budgetCaps?.maxTokensPerGoal ?? 30000);
  const consecutiveFailures = Number(context.consecutiveFailures ?? 0);
  const maxFailures = Number(policy?.gatePolicy?.maxConsecutiveFailures ?? 3);
  const minConfidence = Number(policy?.gatePolicy?.minHealConfidence ?? 0.75);

  if (HARD_PAUSE_GATES.has(gateId) || HARD_PAUSE_GATES.has(category)) {
    return {
      decision: 'HARD_PAUSE',
      reason: `Gate '${gateId || category}' requires human auth/environment intervention.`,
    };
  }

  if (tokenUsed > maxTokens) {
    return {
      decision: 'HARD_PAUSE',
      reason: `Token budget exceeded (${tokenUsed} > ${maxTokens}).`,
    };
  }

  if (category === 'real-bug' || category === 'assertion-weakening' || category === 'oracle-drift') {
    return {
      decision: 'QUARANTINE_DEFECT',
      reason: `Non-healable '${category}' detected; quarantine and file DEFECT-*.md.`,
    };
  }

  if (consecutiveFailures >= maxFailures) {
    return {
      decision: 'QUARANTINE_DEFECT',
      reason: `Reached max consecutive failures (${consecutiveFailures}/${maxFailures}); quarantining target.`,
    };
  }

  if (gate.confidence !== undefined && Number(gate.confidence) < minConfidence) {
    return {
      decision: 'QUARANTINE_DEFECT',
      reason: `Heal confidence ${gate.confidence} is below policy threshold ${minConfidence}.`,
    };
  }

  const autoApprove = policy?.mode !== 'guided' && policy?.gatePolicy?.autoApproveRoutine === true;
  if (autoApprove && (ROUTINE_GATES.has(gateId) || gate.routine === true)) {
    const options = Array.isArray(gate.options) ? gate.options : [];
    const recommended = options.find((o) => o?.recommended) || options[0] || null;
    return {
      decision: 'AUTO_APPROVE',
      selectedOptionIndex: recommended?.index ?? 1,
      reason: `Auto-approved routine gate '${gateId || 'routine'}' under '${policy.mode}' policy.`,
    };
  }

  return {
    decision: 'ESCALATE_HUMAN',
    reason: `Gate '${gateId || 'unknown'}' requires human review under '${policy?.mode || 'guided'}' policy.`,
  };
}

/**
 * Evaluates multi-run soak burn-in results against policy.soakRuns.
 */
export function evaluateSoakResult(repeatSummary = {}, policy = defaultPolicyForMode('dim')) {
  const requiredRuns = Number(policy?.soakRuns ?? 3);
  const totalRuns = Number(repeatSummary.totalRuns ?? repeatSummary.runs ?? 0);
  const passedRuns = Number(repeatSummary.passedRuns ?? 0);
  const failedRuns = Number(repeatSummary.failedRuns ?? Math.max(0, totalRuns - passedRuns));
  const flakyCount = Number(repeatSummary.flakyCount ?? repeatSummary.flakyTests?.length ?? 0);

  if (totalRuns < requiredRuns) {
    return {
      ok: false,
      action: 'insufficient_soak',
      reason: `Soak burn-in incomplete: ${totalRuns}/${requiredRuns} runs executed.`,
    };
  }
  if (failedRuns > 0 || flakyCount > 0 || passedRuns < requiredRuns) {
    return {
      ok: false,
      action: 'quarantine_flake',
      reason: `Soak burn-in failed: ${passedRuns}/${totalRuns} passed, ${failedRuns} failed, ${flakyCount} flaky.`,
    };
  }
  return {
    ok: true,
    action: 'pass',
    reason: `Soak burn-in passed (${passedRuns}/${requiredRuns} consecutive clean runs, 0 flakes).`,
  };
}

/**
 * Auto-Merge Governor (Phase 6 hard-invariant checker, built into core governor now).
 */
export function evaluateAutoMergeEligibility(checks = {}, policy = defaultPolicyForMode('dark')) {
  if (policy?.mergePolicy !== 'auto_merge') {
    return { eligible: false, reasons: [`Repo mergePolicy is '${policy?.mergePolicy}' (not 'auto_merge').`] };
  }
  const reasons = [];
  if (!checks.solidPassed) reasons.push('audit:solid did not pass with 0 violations.');
  if (!checks.typecheckPassed) reasons.push('tsc --noEmit did not pass.');
  if (!checks.soakPassed) reasons.push(`Soak burn-in (${policy.soakRuns}x) did not pass cleanly.`);
  if (!checks.assertionGuardPassed) reasons.push('Assertion-Preservation Guard failed.');
  if (checks.budgetExceeded) reasons.push('Token budget exceeded.');
  return { eligible: reasons.length === 0, reasons };
}
