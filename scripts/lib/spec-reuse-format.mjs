#!/usr/bin/env node
/**
 * Formatters, coverage-maturity summaries, and smart explore hooks for the
 * Spec-First Reuse Engine (`scripts/lib/spec-reuse-index.mjs`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { computeReusePlan, sanitizeStepText } from './spec-reuse-index.mjs';

function readTextSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > 1024 * 1024) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Format compact, high-signal reuse lines for `context-pack.mjs` (<= 110 tokens).
 */
export function formatReusePlanLines(plan, { includeSpecs = true } = {}) {
  if (!plan) return [];
  const lines = [];
  if (plan.tier === 'SPEC_REUSE') {
    const tapeBit = plan.bestTape ? ` | tape=${plan.bestTape.scenarioId}` : '';
    lines.push(`REUSE  | SPEC_REUSE (no explore) | spec=${plan.bestSpec?.rel} (${plan.bestSpec?.testCount || 0}t)${tapeBit}`);
    lines.push(`DO     | ${plan.recommendedCommand}`);
  } else if (plan.tier === 'RESUME_EXPLORE') {
    const anchor = plan.bestCheckpoint
      ? `checkpoint=${plan.bestCheckpoint.name}`
      : plan.bestSeeder
        ? `seed=${plan.bestSeeder.rel}`
        : plan.bestSpec
          ? `spec=${plan.bestSpec.rel}`
          : `auth=${plan.bestAuth || 'none'}`;
    lines.push(`REUSE  | RESUME_EXPLORE (skip preamble) | ${anchor}`);
    lines.push(`DO     | ${plan.recommendedCommand}`);
  } else {
    lines.push(`REUSE  | FRESH_EXPLORE (unmapped scope) | specs=${plan.totalSpecs}`);
  }

  if (includeSpecs && Array.isArray(plan.matchedSpecs) && plan.matchedSpecs.length > 0) {
    const topSpec = plan.matchedSpecs[0];
    const fx = topSpec.fixtures.slice(0, 4).join(',');
    const st = topSpec.steps.slice(0, 2).map((x) => sanitizeStepText(x).slice(0, 24)).join('; ');
    const bits = [];
    if (fx) bits.push(`fx:${fx}`);
    if (st) bits.push(`steps:${st}`);
    const more = plan.matchedSpecs.slice(1, 3).map((s) => `${s.rel}(${s.testCount}t)`).join(', ');
    lines.push(`SPECS  | ${topSpec.rel}(${topSpec.testCount}t${bits.length ? ` ${bits.join(' | ')}` : ''})${more ? ` | +${more}` : ''}`);
  }
  return lines;
}

/**
 * Compute repo-level coverage reuse maturity for `analyze-coverage.mjs` & `orchestrate.mjs`.
 */
export function computeCoverageReuseSummary({
  shardsCount = 0,
  uncoveredCount = 0,
  specsCount = 0,
  componentsCount = 0,
  pagesCount = 0,
  apiClientsCount = 0,
} = {}) {
  const coveredShards = Math.max(0, shardsCount - uncoveredCount);
  const coveredRatio = shardsCount > 0 ? coveredShards / shardsCount : specsCount > 0 ? 1 : 0;
  let mode = 'explore-first';
  if (specsCount > 0 && (coveredRatio >= 0.75 || (specsCount >= 3 && componentsCount >= 3))) {
    mode = 'spec-reuse-first';
  } else if (specsCount > 0 || componentsCount > 0) {
    mode = 'hybrid-resume';
  }
  return {
    mode,
    coveredShardRatio: Number(coveredRatio.toFixed(2)),
    reusePreferred: mode !== 'explore-first',
    reusableAssets: {
      specs: specsCount,
      pages: pagesCount,
      components: componentsCount,
      apiClients: apiClientsCount,
    },
    compactLine: `REUSE  | mode=${mode} | covered=${coveredShards}/${shardsCount} shards | assets=${specsCount} specs, ${pagesCount} pages, ${componentsCount} comps, ${apiClientsCount} apis`,
  };
}

/**
 * Smart `--explore start` resolver used by `orchestrate.mjs`.
 * Auto-resolves shard route, prefers saved checkpoints / auth sessions, and emits
 * a compact reuse advisory when existing specs already cover the target route.
 */
export function prepareSmartExploreArgs(rootDir, subArgs, { targetShard = null, bp = null } = {}) {
  const hasFlag = (name) => subArgs.some((a) => a === name || a.startsWith(`${name}=`));
  const hasExplicitStart = hasFlag('--url') || hasFlag('--from-spec') || hasFlag('--checkpoint') || hasFlag('--from-seed');
  const freshIdx = subArgs.indexOf('--fresh');
  const forceFresh = freshIdx !== -1;
  if (forceFresh) subArgs.splice(freshIdx, 1);

  const baseUrl = String(bp?.targetApp?.baseUrl || 'http://localhost:3000').replace(/\/$/, '');
  const rawCandidate = targetShard || bp?.queuePreview?.uncoveredShards?.[0] || 'main';
  const shardSlug = path.basename(String(rawCandidate), '.md').replace(/[^a-z0-9-]/gi, '-').toLowerCase() || 'main';
  let shardRoute = '/';
  const shardFile = path.join(rootDir, '.agents/domain/shards', `${shardSlug}.md`);
  if (fs.existsSync(shardFile)) {
    const m = readTextSafe(shardFile).match(/`(\/[a-zA-Z0-9._/-]*)`/);
    if (m) shardRoute = m[1];
  }

  const plan = computeReusePlan(rootDir, { route: shardRoute, shard: shardSlug, baseUrl });

  if (!hasExplicitStart) {
    if (!forceFresh && plan.bestCheckpoint) {
      subArgs.push('--checkpoint', plan.bestCheckpoint.name);
    } else {
      subArgs.push('--url', `${baseUrl}${shardRoute.startsWith('/') ? shardRoute : `/${shardRoute}`}`);
      if (!forceFresh && !hasFlag('--auth') && plan.bestAuth) {
        subArgs.push('--auth', `.auth/${plan.bestAuth}`);
      }
    }
  }
  if (!hasFlag('--scenario')) {
    subArgs.push('--scenario', `${shardSlug}-p0`);
  }

  return { shardSlug, shardRoute, plan };
}

/**
 * Compact reuse hint for `explore-session.mjs cmdStart` when starting bare `--url`
 * exploration on a route that already has compiled specs & SOLID components.
 */
export function getExploreStartReuseHint(rootDir, { currentUrl = '', scenarioId = '' } = {}) {
  try {
    const route = currentUrl ? new URL(currentUrl).pathname || '/' : '/';
    const plan = computeReusePlan(rootDir, { route, scenario: scenarioId, baseUrl: currentUrl });
    if (plan.tier === 'SPEC_REUSE') {
      return {
        tier: plan.tier,
        spec: plan.bestSpec?.rel || null,
        tape: plan.bestTape?.scenarioId || null,
        recommendedCommand: plan.recommendedCommand,
        message: `REUSE_HINT | Route '${route}' is already covered by ${plan.bestSpec?.rel}. Prefer zero-explore reuse: ${plan.recommendedCommand}`,
      };
    }
    return null;
  } catch {
    return null;
  }
}
