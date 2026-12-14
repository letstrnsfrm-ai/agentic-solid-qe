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

const REQUIRED_SETTLE_RUNS = 2;
const COMPACT_TOKEN_BUDGET = 400;

function isRuleAttributedToFailure(rule, { failureText = '', signatures = [], routes = [], targets = [] } = {}) {
  if (rule.signature && signatures.includes(rule.signature)) return true;
  const normTarget = String(rule.targetPath || '').toLowerCase();
  if (normTarget && targets.some((t) => String(t || '').toLowerCase().includes(normTarget))) return true;
  const scopes = Array.isArray(rule.scopes) ? rule.scopes : [];
  if (routes.some((rt) => rt && scopes.includes(`route:${String(rt).toLowerCase()}`))) return true;
  const hay = String(failureText || '').toLowerCase();
  if (!hay) return false;
  if (normTarget && hay.includes(normTarget)) return true;
  if (rule.topic && hay.includes(String(rule.topic).toLowerCase())) return true;
  for (const sc of scopes) {
    if (sc.startsWith('route:') && hay.includes(sc.slice(6))) return true;
    if (sc.startsWith('skill:') && hay.includes(sc.slice(6))) return true;
  }
  return false;
}

/**
 * Evaluates post-run verify/heal health:
 * - On passing runs: increments `healthyRunsSinceApply` only for exercised (`hitCount > 0`) unsettled rules
 *   and marks them `settled` after `REQUIRED_SETTLE_RUNS` healthy runs.
 * - On regressing runs: auto-rolls back only unsettled Tier-1 rules attributed to the failure
 *   (matching signature, route/skill scope, targetPath, or topic) so unrelated flaky runs do not thrash good rules.
 */
export function evaluatePostRunHealth(
  rootDir = process.cwd(),
  {
    source = 'verify',
    passed = true,
    failureCount = 0,
    failureText = '',
    signatures = [],
    routes = [],
    targets = [],
    dryRun = false,
  } = {}
) {
  const loaded = loadEvolveLedger(rootDir);
  if (!loaded.exists || loaded.parseError) {
    return { ok: true, regressed: false, rolledBackIds: [], settledIds: [] };
  }
  const ledger = loaded.ledger;
  const prev = ledger.lastHealth;
  const now = new Date().toISOString();
  const prevFailures = Number(prev?.failureCount) || 0;
  const regressed = !passed && (!prev || prev.passed === true || failureCount > prevFailures);

  const rolledBackIds = [];
  const settledIds = [];
  if (regressed) {
    const candidates = ledger.rules.filter(
      (r) => r.status === 'applied' && r.tier === 1 && !r.settled
    );
    for (const r of candidates) {
      if (!isRuleAttributedToFailure(r, { failureText, signatures, routes, targets })) continue;
      const rb = rollbackRuleById(rootDir, r.id, {
        reason: `auto-rollback-regression:${source}`,
        dryRun,
      });
      if (rb.ok) rolledBackIds.push(r.id);
    }
  } else if (passed) {
    let changed = false;
    for (const r of ledger.rules) {
      if (r.status !== 'applied' || r.tier !== 1 || r.settled) continue;
      if ((Number(r.hitCount) || 0) <= 0) continue;
      r.healthyRunsSinceApply = (Number(r.healthyRunsSinceApply) || 0) + 1;
      changed = true;
      if (r.healthyRunsSinceApply >= REQUIRED_SETTLE_RUNS) {
        r.settled = true;
        settledIds.push(r.id);
      }
    }
    if (changed) saveEvolveLedger(rootDir, ledger, { dryRun });
  }

  const refreshed = loadEvolveLedger(rootDir).ledger;
  refreshed.lastHealth = { ts: now, source, passed: Boolean(passed), failureCount: Number(failureCount) || 0 };
  saveEvolveLedger(rootDir, refreshed, { dryRun });

  return { ok: true, regressed, rolledBackIds, settledIds };
}

export {
  COMPACT_TOKEN_BUDGET,
  captureHealEvolveHook,
  captureOrchestrateEvolveHook,
  captureVerifyEvolveHook,
  formatCompactEvolveHint,
  runLoopEndEvolveHook,
} from './hooks.mjs';
