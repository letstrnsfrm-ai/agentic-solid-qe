/**
 * Loop-End Evolve Hooks & Compact Orchestrate Surfacing (`scripts/lib/evolve/hooks.mjs`).
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import { estimateTokens } from '../cli-output.mjs';
import {
  clusterFrictionSignals,
  readFrictionSignals,
  recordFrictionSignal,
} from './friction-ledger.mjs';
import { loadEvolveLedger } from './evolve-store.mjs';
import { DEFAULT_MIN_OCCURRENCES, evaluatePostRunHealth } from './distiller.mjs';

export const COMPACT_TOKEN_BUDGET = 400;

/**
 * Safe, non-throwing loop-end hook for verify-fast / heal-drift / orchestrate.
 */
export function runLoopEndEvolveHook(
  rootDir = process.cwd(),
  {
    source = 'verify',
    passed = true,
    failureCount = 0,
    failureText = '',
    routes = [],
    targets = [],
    frictionSignals = [],
  } = {}
) {
  if (process.env.CORTEX_EVOLVE_TELEMETRY === '0') return null;
  try {
    const signatures = [];
    for (const sig of frictionSignals) {
      const rec = recordFrictionSignal(rootDir, { source, ...sig });
      if (rec?.signature) signatures.push(rec.signature);
    }
    const health = evaluatePostRunHealth(rootDir, {
      source,
      passed,
      failureCount,
      failureText,
      signatures,
      routes,
      targets,
    });
    return { health, recorded: frictionSignals.length };
  } catch {
    return null;
  }
}

/**
 * 1-call loop-end hook for `scripts/verify-fast.mjs` with multi-line failure extraction.
 */
export function captureVerifyEvolveHook(rootDir = process.cwd(), res = {}) {
  if (!res || typeof res !== 'object') return null;
  const passed = Boolean(res.ok);
  const out = String(res.failedStage?.output || '');
  const stageName = String(res.failedStage?.name || 'verify');
  const lines = out
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && (/^(?:-\s+\[|❌|Error:|FAIL|AssertionError|\d+\)\s+)/i.test(l) || /failed|violation|budget/i.test(l)));
  const uniqueLines = [...new Set(lines)].slice(0, 3);
  const failureCount = passed ? 0 : Math.max(1, uniqueLines.length);
  const frictionSignals = passed
    ? []
    : (uniqueLines.length > 0 ? uniqueLines : [`${stageName}: verify failed`]).map((line) => ({
        kind: stageName === 'audit' ? 'audit-violation' : 'cli-error',
        summary: `${stageName}: ${line}`,
      }));
  return runLoopEndEvolveHook(rootDir, {
    source: 'verify',
    passed,
    failureCount,
    failureText: out.slice(0, 1200),
    frictionSignals,
  });
}

/**
 * 1-call loop-end hook for `scripts/heal-drift.mjs`.
 * Never records successful `healed` runs as friction.
 */
export function captureHealEvolveHook(rootDir = process.cwd(), res = {}) {
  if (!res || typeof res !== 'object') return null;
  const status = String(res.status || '');
  const passed = status === 'healed' || status === 'dry-run' || status === 'batch-healed';
  const frictionSignals = [];
  const failureSummary = res.rootCause?.summary || res.message || `Heal outcome '${status}'`;
  if (
    !passed &&
    (status === 'rolled-back-regression' ||
      status === 'blocked-shared-blast-radius' ||
      status === 'needs-human-review' ||
      status === 'failed' ||
      status === 'unhealed')
  ) {
    frictionSignals.push({
      kind: status === 'rolled-back-regression' ? 'heal-retry' : 'locator-drift',
      skill: '03-drift-healer',
      summary: failureSummary,
    });
  }
  return runLoopEndEvolveHook(rootDir, {
    source: 'heal',
    passed,
    failureCount: passed ? 0 : 1,
    failureText: passed ? '' : `${status} ${failureSummary}`,
    frictionSignals,
  });
}

/**
 * 1-call loop-end hook for `scripts/orchestrate.mjs`.
 */
export function captureOrchestrateEvolveHook(rootDir = process.cwd(), { rendered = '', useCompact = false } = {}) {
  const frictionSignals = [];
  const tok = estimateTokens(rendered);
  if (useCompact && tok > COMPACT_TOKEN_BUDGET) {
    frictionSignals.push({
      kind: 'token-spike',
      skill: 'agentic-solid-qe',
      suggestedLayer: 'core-script',
      target: 'scripts/orchestrate.mjs',
      summary: `Compact orchestrate output spiked to ~${tok} tokens (budget <= ${COMPACT_TOKEN_BUDGET})`,
    });
  }
  if (frictionSignals.length === 0) return null;
  return runLoopEndEvolveHook(rootDir, {
    source: 'orchestrate',
    passed: true,
    failureCount: 0,
    frictionSignals,
  });
}

/**
 * Formats a compact 1-line EVOLVE status hint for `orchestrate --compact`.
 * Returns empty string when there are no actionable proposals, eligible friction clusters, or stale rules.
 */
export function formatCompactEvolveHint(rootDir = process.cwd()) {
  try {
    const signals = readFrictionSignals(rootDir);
    const clusters = clusterFrictionSignals(signals);
    const eligible = clusters.filter((c) => c.hasHumanCorrection || c.occurrences >= DEFAULT_MIN_OCCURRENCES);
    const loaded = loadEvolveLedger(rootDir);
    const ledger = loaded.ledger;
    const handledSigs = new Set([
      ...ledger.rules.filter((r) => r.status !== 'pending').map((r) => r.signature),
      ...ledger.proposals.map((p) => p.signature),
    ]);
    const readyToReflect = eligible.filter((c) => !handledSigs.has(c.signature)).length;
    const pendingProposals = ledger.proposals.filter((p) => p.status === 'pending').length;
    const pendingRules = ledger.rules.filter((r) => r.status === 'pending').length;
    if (readyToReflect === 0 && pendingProposals === 0 && pendingRules === 0) return '';
    const parts = [];
    if (readyToReflect > 0) parts.push(`${readyToReflect} ready -> npx cortex evolve reflect`);
    if (pendingProposals > 0) parts.push(`${pendingProposals} proposal(s) -> npx cortex evolve proposals`);
    if (pendingRules > 0) parts.push(`${pendingRules} pending rule(s) -> npx cortex evolve status`);
    return `EVOLVE | ${parts.join(' | ')}`;
  } catch {
    return '';
  }
}
