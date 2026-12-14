/**
 * Two-Tier Recursive Self-Improvement Distiller (`scripts/lib/evolve/distiller.mjs`).
 *
 * - Clusters passive friction signals (`>= 2` occurrences or explicit human correction)
 * - Tier-1 (`override`): auto-applies low-risk local overrides into `.agents/overrides/`
 *   via `override-writer.mjs` with provenance, TTL, and rollback snapshots.
 * - Tier-1 (`shared-helper`): queues human-gated local proposal in `.agents/improvements/`.
 * - Tier-2 (`core-skill` | `core-script`): never mutates core skills/scripts in-place;
 *   emits air-gapped, secret-scrubbed, URL-redacted bundles into `.agents/improvements/`.
 * - Post-run health evaluator automatically rolls back newly auto-applied Tier-1 overrides
 *   if the next verify/heal run regresses.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { TOKEN_BUDGETS, capToTokens, estimateTokens } from '../cli-output.mjs';
import { appendTeamOverride } from '../domain-learning/override-writer.mjs';
import {
  assertNoSecretsInObject,
  assertNoSecretsInText,
  assertSafeWritePath,
  writeSafeWorkspaceFile,
} from '../domain-learning/secret-guard.mjs';
import {
  clusterFrictionSignals,
  readFrictionSignals,
  recordFrictionSignal,
  sanitizeFrictionText,
} from './friction-ledger.mjs';
import {
  DEFAULT_TTL_DAYS,
  loadEvolveLedger,
  rollbackRuleById,
  saveEvolveLedger,
  upsertProposalRecord,
  upsertRuleRecord,
} from './evolve-store.mjs';

export const IMPROVEMENTS_DIR_REL = '.agents/improvements';
export const DEFAULT_MIN_OCCURRENCES = 2;

function toKebab(raw, fallback = 'evolved-quirks') {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || fallback;
}

function buildRuleScopes(cluster) {
  const scopes = [];
  if (cluster.route && cluster.route.startsWith('/')) scopes.push(`route:${cluster.route.toLowerCase()}`);
  if (cluster.skill) scopes.push(`skill:${cluster.skill.toLowerCase()}`);
  return scopes.length > 0 ? scopes : ['global'];
}

function buildOverrideTopic(cluster) {
  if (cluster.route && cluster.route.startsWith('/')) {
    return toKebab(`evolved-${cluster.route.replace(/^\/+/, '')}`, 'evolved-quirks');
  }
  if (cluster.skill) return toKebab(`evolved-${cluster.skill}`, 'evolved-quirks');
  return toKebab(`evolved-${cluster.kind || 'quirks'}`, 'evolved-quirks');
}

function buildActionableRuleText(cluster) {
  if (cluster.ruleHint && cluster.ruleHint.length >= 6) {
    return sanitizeFrictionText(cluster.ruleHint, { maxLen: 220 });
  }
  const base = sanitizeFrictionText(cluster.latestSummary, { maxLen: 180 });
  return `Avoid recurring ${cluster.kind} (${cluster.occurrences}x): ${base}`;
}

function captureOverrideSnapshot(rootDir, relPath) {
  const absPath = assertSafeWritePath(rootDir, path.join(rootDir, relPath), relPath);
  if (!fs.existsSync(absPath)) {
    return { existed: false, previousContent: null };
  }
  return { existed: true, previousContent: fs.readFileSync(absPath, 'utf8') };
}

/**
 * Writes an air-gapped, secret-scrubbed proposal bundle to `.agents/improvements/<id>.md` + `.json`.
 */
export function writeSanitizedProposalBundle(rootDir, cluster, { tier = 2, dryRun = false } = {}) {
  const id = `prop-${toKebab(cluster.signature, 'gap')}`.slice(0, 64);
  const mdRel = `${IMPROVEMENTS_DIR_REL}/${id}.md`;
  const jsonRel = `${IMPROVEMENTS_DIR_REL}/${id}.json`;
  const targetKind = cluster.suggestedLayer || 'core-skill';
  const targetPath =
    cluster.target ||
    (targetKind === 'core-skill'
      ? `.agents/skills/${cluster.skill || 'agentic-solid-qe'}/SKILL.md`
      : targetKind === 'shared-helper'
        ? 'src/shared/ui/evolved-helper.ts'
        : 'scripts/orchestrate.mjs');

  const cleanSummary = sanitizeFrictionText(cluster.latestSummary, { redactUrls: true, maxLen: 220 });
  const cleanHint = sanitizeFrictionText(cluster.ruleHint || '', { redactUrls: true, maxLen: 220 });
  const cleanSamples = (cluster.samples || [])
    .slice(0, 3)
    .map((s) => sanitizeFrictionText(s, { redactUrls: true, maxLen: 180 }))
    .filter(Boolean);

  const proposedSnippet =
    cleanHint ||
    `Add deterministic handling/guidance for recurring '${cluster.kind}' pattern: ${cleanSummary}`;
  const estimatedDeltaTokens = estimateTokens(proposedSnippet);
  const budgetCap =
    targetKind === 'core-skill' ? TOKEN_BUDGETS.skillMd : TOKEN_BUDGETS.referenceMd;

  const mdLines = [
    `# Improvement Proposal: ${id}`,
    '',
    `- **Tier:** Tier-${tier} (${targetKind})`,
    `- **Target:** \`${targetPath}\``,
    `- **Signature:** \`${cluster.signature}\``,
    `- **Occurrences:** ${cluster.occurrences}${cluster.hasHumanCorrection ? ' (includes human correction)' : ''}`,
    `- **Estimated Token Delta:** +${estimatedDeltaTokens} tok (target cap: ${budgetCap} tok)`,
    `- **Privacy:** Air-gapped local bundle (secrets & proprietary URLs scrubbed)`,
    '',
    '## Problem Summary',
    cleanSummary,
    '',
    '## Sanitized Evidence',
    ...(cleanSamples.length > 0 ? cleanSamples.map((s) => `- ${s}`) : ['- (no additional samples)']),
    '',
    '## Proposed Patch / Guidance Sketch',
    '```diff',
    `--- a/${targetPath}`,
    `+++ b/${targetPath}`,
    `+ ${proposedSnippet}`,
    '```',
    '',
  ];
  const mdContent = mdLines.join('\n');
  assertNoSecretsInText(mdContent, `proposal ${id}`);

  const meta = {
    schemaVersion: '1.0.0',
    id,
    tier,
    targetKind,
    targetPath,
    signature: cluster.signature,
    kind: cluster.kind,
    occurrences: cluster.occurrences,
    hasHumanCorrection: Boolean(cluster.hasHumanCorrection),
    estimatedDeltaTokens,
    budgetCap,
    summary: cleanSummary,
    proposedChange: proposedSnippet,
    samples: cleanSamples,
    createdAt: new Date().toISOString(),
    airGapped: true,
  };
  assertNoSecretsInObject(meta, `proposal-meta ${id}`);

  if (!dryRun) {
    writeSafeWorkspaceFile(rootDir, mdRel, mdContent, mdRel);
    writeSafeWorkspaceFile(rootDir, jsonRel, JSON.stringify(meta, null, 2) + '\n', jsonRel);
  }

  return { ok: true, id, mdRel, jsonRel, meta, written: !dryRun };
}

/**
 * Distills recurring friction signals into Tier-1 local overrides (auto-applied when safe)
 * and Tier-1/Tier-2 pending proposal bundles in `.agents/improvements/`.
 */
export function distillFrictionSignals(
  rootDir = process.cwd(),
  { minOccurrences = DEFAULT_MIN_OCCURRENCES, autoApplyTier1 = true, dryRun = false } = {}
) {
  const signals = readFrictionSignals(rootDir);
  const clusters = clusterFrictionSignals(signals);
  const eligible = clusters.filter(
    (c) => c.hasHumanCorrection || c.occurrences >= minOccurrences
  );

  const loaded = loadEvolveLedger(rootDir);
  const ledger = loaded.ledger;
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();

  const appliedRules = [];
  const queuedProposals = [];
  const skipped = [];

  for (const cluster of eligible) {
    const existingRule = ledger.rules.find((r) => r.signature === cluster.signature);
    if (existingRule && (existingRule.status === 'applied' || existingRule.status === 'rolled-back')) {
      skipped.push({ signature: cluster.signature, reason: `already-${existingRule.status}` });
      continue;
    }

    if (cluster.suggestedLayer === 'override') {
      const topic = buildOverrideTopic(cluster);
      const scopes = buildRuleScopes(cluster);
      const ruleText = buildActionableRuleText(cluster);
      const targetRel = `.agents/overrides/${topic}.md`;
      const ruleId = `rule-${toKebab(cluster.signature, 'ovr')}`.slice(0, 64);

      if (autoApplyTier1) {
        const snapshot = captureOverrideSnapshot(rootDir, targetRel);
        const ovrRes = appendTeamOverride(rootDir, {
          topic,
          scopes,
          rule: ruleText,
          owner: 'cortex-evolve',
          lastVerified: today,
          dryRun,
        });
        if (!ovrRes.ok) {
          skipped.push({ signature: cluster.signature, reason: ovrRes.error || 'override-budget-exceeded' });
          continue;
        }
        const rec = upsertRuleRecord(ledger, {
          id: ruleId,
          tier: 1,
          status: 'applied',
          signature: cluster.signature,
          kind: cluster.kind,
          targetPath: targetRel,
          topic,
          scopes,
          ruleText,
          occurrences: cluster.occurrences,
          hitCount: 0,
          appliedAt: now,
          lastVerified: today,
          ttlDays: DEFAULT_TTL_DAYS,
          provenance: { sources: cluster.sources, hasHumanCorrection: cluster.hasHumanCorrection },
          rollbackSnapshot: snapshot,
        });
        appliedRules.push(rec);
      } else {
        const rec = upsertRuleRecord(ledger, {
          id: ruleId,
          tier: 1,
          status: 'pending',
          signature: cluster.signature,
          kind: cluster.kind,
          targetPath: targetRel,
          topic,
          scopes,
          ruleText,
          occurrences: cluster.occurrences,
          hitCount: 0,
          createdAt: now,
          ttlDays: DEFAULT_TTL_DAYS,
          provenance: { sources: cluster.sources, hasHumanCorrection: cluster.hasHumanCorrection },
        });
        appliedRules.push(rec);
      }
      continue;
    }

    // Tier-1 shared-helper or Tier-2 core-skill / core-script -> sanitized local proposal bundle
    const existingProp = ledger.proposals.find((p) => p.signature === cluster.signature && p.status !== 'retired');
    if (existingProp) {
      existingProp.occurrences = cluster.occurrences;
      skipped.push({ signature: cluster.signature, reason: 'proposal-already-queued' });
      continue;
    }

    const tier = cluster.suggestedLayer === 'shared-helper' ? 1 : 2;
    const bundle = writeSanitizedProposalBundle(rootDir, cluster, { tier, dryRun });
    const propRec = upsertProposalRecord(ledger, {
      id: bundle.id,
      tier,
      targetKind: bundle.meta.targetKind,
      targetPath: bundle.meta.targetPath,
      status: 'pending',
      bundlePath: bundle.mdRel,
      metaPath: bundle.jsonRel,
      signature: cluster.signature,
      occurrences: cluster.occurrences,
      estimatedDeltaTokens: bundle.meta.estimatedDeltaTokens,
      createdAt: now,
      retiredByVersion: null,
    });
    queuedProposals.push(propRec);
  }

  if (appliedRules.length > 0 || queuedProposals.length > 0 || !loaded.exists) {
    saveEvolveLedger(rootDir, ledger, { dryRun });
  }

  const lines = [
    `EVOLVE | signals=${signals.length} clusters=${clusters.length} eligible=${eligible.length} applied=${appliedRules.length} proposals=${queuedProposals.length}${dryRun ? ' (dry-run)' : ''}`,
    ...appliedRules.slice(0, 3).map((r) => `  + [T1 ${r.status.toUpperCase()}] ${r.id} -> ${r.targetPath}`),
    ...queuedProposals.slice(0, 3).map((p) => `  ? [T${p.tier} PROPOSAL] ${p.id} -> ${p.bundlePath} (${p.targetPath})`),
  ];

  return {
    ok: true,
    totalSignals: signals.length,
    totalClusters: clusters.length,
    eligibleCount: eligible.length,
    appliedRules,
    queuedProposals,
    skipped,
    compactText: capToTokens(lines.join('\n'), 400, 'use --json for full details'),
  };
}

/**
 * Evaluates post-run verify/heal health and auto-rolls back any Tier-1 rules
 * applied since the last healthy baseline if the current run regressed.
 */
export function evaluatePostRunHealth(
  rootDir = process.cwd(),
  { source = 'verify', passed = true, failureCount = 0, dryRun = false } = {}
) {
  const loaded = loadEvolveLedger(rootDir);
  if (!loaded.exists || loaded.parseError) {
    return { ok: true, regressed: false, rolledBackIds: [] };
  }
  const ledger = loaded.ledger;
  const prev = ledger.lastHealth;
  const now = new Date().toISOString();
  const prevFailures = Number(prev?.failureCount) || 0;
  const regressed = !passed && (!prev || prev.passed === true || failureCount > prevFailures);

  const rolledBackIds = [];
  if (regressed) {
    const baselineTs = prev?.ts ? Date.parse(prev.ts) : 0;
    const recentAutoRules = ledger.rules.filter((r) => {
      if (r.status !== 'applied' || r.tier !== 1) return false;
      const appliedMs = Date.parse(r.appliedAt || '');
      return Number.isFinite(appliedMs) && appliedMs >= baselineTs;
    });
    for (const r of recentAutoRules) {
      const rb = rollbackRuleById(rootDir, r.id, {
        reason: `auto-rollback-regression:${source}`,
        dryRun,
      });
      if (rb.ok) rolledBackIds.push(r.id);
    }
  }

  const refreshed = loadEvolveLedger(rootDir).ledger;
  refreshed.lastHealth = { ts: now, source, passed: Boolean(passed), failureCount: Number(failureCount) || 0 };
  saveEvolveLedger(rootDir, refreshed, { dryRun });

  return { ok: true, regressed, rolledBackIds };
}

/**
 * Safe, non-throwing loop-end hook for verify-fast / heal-drift / orchestrate.
 */
export function runLoopEndEvolveHook(
  rootDir = process.cwd(),
  { source = 'verify', passed = true, failureCount = 0, frictionSignals = [] } = {}
) {
  if (process.env.CORTEX_EVOLVE_TELEMETRY === '0') return null;
  try {
    for (const sig of frictionSignals) {
      recordFrictionSignal(rootDir, { source, ...sig });
    }
    const health = evaluatePostRunHealth(rootDir, { source, passed, failureCount });
    return { health, recorded: frictionSignals.length };
  } catch {
    return null;
  }
}

/**
 * 1-call loop-end hook for `scripts/heal-drift.mjs`.
 */
export function captureHealEvolveHook(rootDir = process.cwd(), res = {}) {
  if (!res || typeof res !== 'object') return null;
  const status = String(res.status || '');
  const passed = status === 'healed' || status === 'dry-run' || status === 'batch-healed';
  const frictionSignals = [];
  if (status === 'rolled-back-regression' || status === 'blocked-shared-blast-radius' || status === 'healed') {
    const cls = res.classification || res.rootCause?.category || status;
    const summary = res.rootCause?.summary || res.message || `Heal outcome '${status}' (${cls})`;
    frictionSignals.push({
      kind: status === 'rolled-back-regression' ? 'heal-retry' : 'locator-drift',
      skill: '03-drift-healer',
      summary,
    });
  }
  return runLoopEndEvolveHook(rootDir, {
    source: 'heal',
    passed,
    failureCount: passed ? 0 : 1,
    frictionSignals,
  });
}

/**
 * 1-call loop-end hook for `scripts/orchestrate.mjs`.
 */
export function captureOrchestrateEvolveHook(rootDir = process.cwd(), { rendered = '', useCompact = false } = {}) {
  const frictionSignals = [];
  const tok = estimateTokens(rendered);
  if (useCompact && tok > 650) {
    frictionSignals.push({
      kind: 'token-spike',
      skill: 'agentic-solid-qe',
      suggestedLayer: 'core-script',
      target: 'scripts/orchestrate.mjs',
      summary: `Compact orchestrate output spiked to ~${tok} tokens (budget <= 650)`,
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
