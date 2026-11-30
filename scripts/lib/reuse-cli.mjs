#!/usr/bin/env node
/**
 * Cortex Spec-First Reuse Advisor CLI (`npx cortex reuse`).
 *
 * Evaluates existing Playwright specs, Session Tapes, SOLID Pages/Components/Builders/API
 * clients, checkpoints, seeders, and auth sessions for a target scope and outputs a
 * deterministic 3-tier reuse plan (`SPEC_REUSE` | `RESUME_EXPLORE` | `FRESH_EXPLORE`)
 * so agents rely on already-built specs rather than re-exploring the live app.
 *
 * Usage:
 *   npx cortex reuse [--route <path>] [--shard <id>] [--entity <Entity>]
 *                    [--action <Action>] [--squad <squad>] [--scenario <id>] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeReusePlan, formatReusePlanLines } from './spec-reuse-index.mjs';
import { resolveContextOntologySlice } from './ontology.mjs';

const __filename = fileURLToPath(import.meta.url);

function readBaseUrl(rootDir) {
  try {
    const p = path.join(rootDir, '.agents/domain/domain-memory.md');
    if (!fs.existsSync(p) || fs.lstatSync(p).isSymbolicLink()) return 'http://localhost:3000';
    const raw = fs.readFileSync(p, 'utf8');
    const m = raw.match(/Base URL[^`]*`([^`]+)`/i) || raw.match(/https?:\/\/[^\s)>`]+/);
    return m ? (m[1] || m[0]) : 'http://localhost:3000';
  } catch {
    return 'http://localhost:3000';
  }
}

export function runReuseAdvisor(
  rootDir = process.cwd(),
  { route = '', shard = '', entity = '', action = '', squad = '', scenario = '' } = {}
) {
  const baseUrl = readBaseUrl(rootDir);
  const ontologySlice = entity || action ? resolveContextOntologySlice(rootDir, { entity, action }) : null;
  const effectiveRoute = route || ontologySlice?.entity?.routes?.[0] || '';
  const plan = computeReusePlan(rootDir, {
    route: effectiveRoute,
    shard,
    entity,
    action,
    squad,
    scenario,
    baseUrl,
    ontologySlice,
  });
  return plan;
}

export function formatReuseAdvisorOutput(plan) {
  const lines = formatReusePlanLines(plan, { includeSpecs: true });
  lines.push(`WHY    | ${plan.reason}`);
  if (plan.exploreFallbackCommand && plan.tier === 'SPEC_REUSE') {
    lines.push(`DELTA  | Only if new unmapped UI exists: ${plan.exploreFallbackCommand}`);
  }
  return lines.join('\n');
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(
      'Usage: npx cortex reuse [--route <path>] [--shard <id>] [--entity <Entity>] [--action <Action>] [--squad <squad>] [--scenario <id>] [--json]'
    );
    process.exit(0);
  }
  const getVal = (flag) => {
    const idx = args.indexOf(flag);
    if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
    const eq = args.find((a) => a.startsWith(`${flag}=`));
    return eq ? eq.slice(flag.length + 1) : '';
  };
  const plan = runReuseAdvisor(process.cwd(), {
    route: getVal('--route'),
    shard: getVal('--shard'),
    entity: getVal('--entity'),
    action: getVal('--action'),
    squad: getVal('--squad'),
    scenario: getVal('--scenario'),
  });
  if (args.includes('--json')) {
    console.log(JSON.stringify(plan, null, 2));
  } else {
    console.log(formatReuseAdvisorOutput(plan));
  }
}
