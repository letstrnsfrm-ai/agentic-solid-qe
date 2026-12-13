/**
 * Dark Factory Byproduct Output Contract — Goal Run Verdict.
 *
 * Emits a standardized, secret-checked JSON verdict and Markdown digest
 * linking each Goal Objective to verified oracles, byproduct SOLID specs,
 * healed locators, filed defects, soak burn-in, and auto-merge eligibility.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { assertNoSecretsInObject } from '../domain-learning/secret-guard.mjs';

export const VERDICTS_DIR_REL = '.agents/domain/verdicts';
export const VALID_VERDICT_STATUSES = new Set([
  'passed',
  'defect_found',
  'quarantined',
  'blocked_auth',
  'budget_exceeded',
]);

function safeSlug(raw, fallback = 'run') {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return s || fallback;
}

export function buildGoalVerdict({
  goalId,
  runId = `run-${crypto.randomBytes(4).toString('hex')}`,
  status = 'passed',
  mode = 'dim',
  oraclesVerified = [],
  specsCreated = [],
  specsHealed = [],
  specsPromoted = [],
  defectsFiled = [],
  soakResult = null,
  tokenUsed = 0,
  autoMergeEligible = false,
  branchName = null,
  prUrl = null,
  summary = '',
  gateOptions = [],
  unclaimedOracles = [],
  filesTouched = [],
} = {}) {
  if (!goalId || typeof goalId !== 'string') {
    throw new Error('goalId is required to build a Goal Run Verdict.');
  }
  if (!VALID_VERDICT_STATUSES.has(status)) {
    throw new Error(`Invalid verdict status '${status}'.`);
  }
  const promotedList = Array.isArray(specsPromoted) ? specsPromoted : [];
  const verdict = {
    schemaVersion: '1.0.0',
    goalId: safeSlug(goalId, 'goal'),
    runId: safeSlug(runId, 'run'),
    generatedAt: new Date().toISOString(),
    mode,
    status,
    oraclesVerified: Array.isArray(oraclesVerified) ? oraclesVerified : [],
    specsCreated: Array.isArray(specsCreated) ? specsCreated : [],
    specsHealed: Array.isArray(specsHealed) ? specsHealed : [],
    ...(promotedList.length > 0 ? { specsPromoted: promotedList } : {}),
    defectsFiled: Array.isArray(defectsFiled) ? defectsFiled : [],
    soakResult: soakResult || { ok: status === 'passed', passedRuns: 0, requiredRuns: 0 },
    tokenUsed: Number.isFinite(Number(tokenUsed)) ? Math.max(0, Math.floor(Number(tokenUsed))) : 0,
    autoMergeEligible: Boolean(autoMergeEligible),
    ...(branchName ? { branchName: String(branchName) } : {}),
    ...(prUrl ? { prUrl: String(prUrl) } : {}),
    ...(summary ? { summary: String(summary).slice(0, 500) } : {}),
    ...(Array.isArray(gateOptions) && gateOptions.length > 0
      ? {
          gateOptions: gateOptions.map((o, i) => ({
            index: Number(o?.index || i + 1),
            label: String(o?.label || ''),
            command: String(o?.command || ''),
            ...(o?.recommended ? { recommended: true } : {}),
          })),
        }
      : {}),
    ...(Array.isArray(unclaimedOracles) && unclaimedOracles.length > 0 ? { unclaimedOracles: unclaimedOracles.map(String) } : {}),
    ...(Array.isArray(filesTouched) && filesTouched.length > 0 ? { filesTouched: filesTouched.map(String) } : {}),
  };
  assertNoSecretsInObject(verdict, 'goal-verdict');
  return verdict;
}

export function writeGoalVerdict(rootDir = process.cwd(), verdict) {
  assertNoSecretsInObject(verdict, 'goal-verdict');
  const resolvedRoot = path.resolve(rootDir);
  const dir = path.resolve(resolvedRoot, VERDICTS_DIR_REL);
  const relDir = path.relative(resolvedRoot, dir);
  if (relDir.startsWith('..') || path.isAbsolute(relDir)) {
    throw new Error('Security Error: Verdicts directory escapes workspace root.');
  }
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${safeSlug(verdict.goalId)}-${safeSlug(verdict.runId)}.json`;
  const abs = path.join(dir, fileName);
  fs.writeFileSync(abs, `${JSON.stringify(verdict, null, 2)}\n`, 'utf8');
  return { path: abs, relPath: path.relative(resolvedRoot, abs).replace(/\\/g, '/') };
}

export function formatVerdictMarkdown(verdict) {
  const badge =
    verdict.status === 'passed'
      ? '✅ PASSED'
      : verdict.status === 'defect_found'
        ? '🐞 DEFECT FOUND'
        : verdict.status === 'blocked_auth'
          ? '🔐 BLOCKED (AUTH)'
          : '⚠️ QUARANTINED';

  const promotedSuffix = Array.isArray(verdict.specsPromoted) && verdict.specsPromoted.length > 0
    ? `, promoted=${verdict.specsPromoted.length}`
    : '';
  const lines = [
    `### Dark Factory Goal Verdict — \`${verdict.goalId}\` (${badge})`,
    `- **Run:** \`${verdict.runId}\` · **Mode:** \`${verdict.mode}\` · **Tokens:** \`${verdict.tokenUsed}\``,
    `- **Oracles Verified:** ${verdict.oraclesVerified.length} · **Soak:** ${verdict.soakResult?.ok ? 'PASS' : 'FAIL'}`,
    `- **Byproduct Specs:** created=${verdict.specsCreated.length}, healed=${verdict.specsHealed.length}${promotedSuffix}, defects=${verdict.defectsFiled.length}`,
    `- **Auto-Merge Eligible:** ${verdict.autoMergeEligible ? 'yes' : 'no'}`,
  ];
  if (verdict.defectsFiled.length > 0) {
    lines.push(`- **Defects Filed:** ${verdict.defectsFiled.map((d) => `\`${d}\``).join(', ')}`);
  }
  if (verdict.summary) {
    lines.push(`- **Summary:** ${verdict.summary}`);
  }
  if (Array.isArray(verdict.unclaimedOracles) && verdict.unclaimedOracles.length > 0) {
    lines.push(`- **Unclaimed Oracles (no @oracle test):** ${verdict.unclaimedOracles.map((o) => `\`${o}\``).join(', ')}`);
  }
  if (verdict.oraclesVerified.length > 0) {
    lines.push(`- **Verified:** ${verdict.oraclesVerified.map((o) => `\`${o}\``).join(', ')}`);
  }
  if (verdict.soakResult) {
    lines.push(`- **Soak Detail:** ${verdict.soakResult.passedRuns}/${verdict.soakResult.requiredRuns} clean runs`);
  }
  if (verdict.prUrl) {
    lines.push(`- **PR:** ${verdict.prUrl}`);
  }
  if (Array.isArray(verdict.gateOptions) && verdict.gateOptions.length > 0) {
    lines.push('', 'GATE_OPTIONS:');
    for (const o of verdict.gateOptions) {
      lines.push(`${o.index}. ${o.label}${o.command ? ` — \`${o.command}\`` : ''}${o.recommended ? ' (recommended)' : ''}`);
    }
  }
  return lines.join('\n');
}
