/**
 * Dark Factory Declarative Goal Spec Engine (`cortex goal`).
 *
 * Validates objective + oracle contracts (solving the Oracle Problem),
 * compiles goal oracles into Operational QE Ontology invariants, and plans
 * Spec-First Reuse execution tiers (`SPEC_REUSE` -> `RESUME_EXPLORE` -> `FRESH_EXPLORE`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadOntology, applyOntologyPatch, compileOntologyIndex } from '../ontology.mjs';
import { runReuseAdvisor } from '../reuse-cli.mjs';
import { seedOntologyFile } from '../ontology/infer.mjs';
import { findClaimedOracles } from './verify-goal-runner.mjs';
import { assertNoSecretsInObject } from '../domain-learning/secret-guard.mjs';

export const GOALS_REL_PATH = '.agents/domain/goals.json';
export const VALID_RISK_TIERS = new Set(['p0', 'p1', 'p2']);
export const VALID_CADENCES = new Set(['on-deploy', 'nightly', 'on-demand']);
export const VALID_SAFETY_MODES = new Set(['observe-only', 'sandbox-mutate', 'full-e2e']);
export const VALID_ORACLE_TYPES = new Set(['ui', 'api', 'url', 'invariant', 'nfr']);

const ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/;
const ORACLE_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const RISK_ORDER = { p0: 0, p1: 1, p2: 2 };

export function resolveSafeGoalPath(rootDir, filePath = GOALS_REL_PATH) {
  const resolvedRoot = path.resolve(rootDir);
  const full = path.resolve(resolvedRoot, filePath);
  const rel = path.relative(resolvedRoot, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: Goal file '${filePath}' escapes workspace root.`);
  }
  let cur = full;
  while (cur !== resolvedRoot) {
    try {
      if (fs.lstatSync(cur).isSymbolicLink()) {
        throw new Error(`Security Error: Refusing to follow symlink at '${path.relative(resolvedRoot, cur)}'.`);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return full;
}

export function loadGoals(rootDir = process.cwd(), { filePath = GOALS_REL_PATH } = {}) {
  const abs = resolveSafeGoalPath(rootDir, filePath);
  if (!fs.existsSync(abs)) {
    return { exists: false, path: abs, data: null };
  }
  const raw = fs.readFileSync(abs, 'utf8');
  const data = JSON.parse(raw);
  return { exists: true, path: abs, data };
}

export function validateGoals(doc) {
  const errors = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { valid: false, errors: ['Goals document must be a JSON object.'] };
  }
  if (doc.schemaVersion !== '1.0.0') {
    errors.push(`schemaVersion must be '1.0.0' (got '${doc.schemaVersion}').`);
  }
  if (!Array.isArray(doc.goals) || doc.goals.length === 0) {
    errors.push('goals must be a non-empty array.');
    return { valid: false, errors };
  }

  try {
    assertNoSecretsInObject(doc, 'goals.json');
  } catch (err) {
    errors.push(err.message);
  }

  const seenIds = new Set();
  for (let i = 0; i < doc.goals.length; i += 1) {
    const g = doc.goals[i];
    const prefix = `goals[${i}]`;
    if (!g || typeof g !== 'object' || Array.isArray(g)) {
      errors.push(`${prefix} must be an object.`);
      continue;
    }
    if (typeof g.id !== 'string' || !ID_RE.test(g.id)) {
      errors.push(`${prefix}.id must be lowercase kebab-case (3-64 chars), got '${g.id}'.`);
    } else if (seenIds.has(g.id)) {
      errors.push(`Duplicate goal id '${g.id}'.`);
    } else {
      seenIds.add(g.id);
    }

    if (typeof g.objective !== 'string' || g.objective.trim().length < 8) {
      errors.push(`${prefix}.objective must be a descriptive string (>= 8 chars).`);
    }
    if (!Array.isArray(g.routes) || g.routes.length === 0 || g.routes.some((r) => typeof r !== 'string' || !r.trim())) {
      errors.push(`${prefix}.routes must be a non-empty array of route strings.`);
    }
    if (typeof g.persona !== 'string' || !g.persona.trim()) {
      errors.push(`${prefix}.persona must be a non-empty string.`);
    }
    if (!VALID_RISK_TIERS.has(g.riskTier)) {
      errors.push(`${prefix}.riskTier must be one of p0|p1|p2 (got '${g.riskTier}').`);
    }
    if (g.cadence !== undefined && !VALID_CADENCES.has(g.cadence)) {
      errors.push(`${prefix}.cadence must be one of on-deploy|nightly|on-demand.`);
    }
    if (g.safetyMode !== undefined && !VALID_SAFETY_MODES.has(g.safetyMode)) {
      errors.push(`${prefix}.safetyMode must be one of observe-only|sandbox-mutate|full-e2e.`);
    }
    if (g.tokenBudget !== undefined && (!Number.isInteger(g.tokenBudget) || g.tokenBudget < 1000)) {
      errors.push(`${prefix}.tokenBudget must be an integer >= 1000.`);
    }

    if (!Array.isArray(g.oracles)) {
      errors.push(`${prefix}.oracles must be an array.`);
    } else {
      if ((g.riskTier === 'p0' || g.riskTier === 'p1') && g.oracles.length === 0) {
        errors.push(
          `${prefix} ('${g.id || i}'): ${g.riskTier.toUpperCase()} goals require at least 1 verifiable oracle to prevent silent false greens.`
        );
      }
      const seenOracles = new Set();
      for (let j = 0; j < g.oracles.length; j += 1) {
        const o = g.oracles[j];
        const oPrefix = `${prefix}.oracles[${j}]`;
        if (!o || typeof o !== 'object') {
          errors.push(`${oPrefix} must be an object.`);
          continue;
        }
        if (typeof o.id !== 'string' || !ORACLE_ID_RE.test(o.id)) {
          errors.push(`${oPrefix}.id must be lowercase kebab-case (2-64 chars).`);
        } else if (seenOracles.has(o.id)) {
          errors.push(`${prefix}: duplicate oracle id '${o.id}'.`);
        } else {
          seenOracles.add(o.id);
        }
        if (typeof o.description !== 'string' || o.description.trim().length < 6) {
          errors.push(`${oPrefix}.description must be >= 6 chars.`);
        }
        if (!VALID_ORACLE_TYPES.has(o.type)) {
          errors.push(`${oPrefix}.type must be one of ui|api|url|invariant|nfr.`);
        }
        if (o.expected !== undefined && (typeof o.expected !== 'string' || o.expected.length > 240)) {
          errors.push(`${oPrefix}.expected must be a string (<= 240 chars).`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

export function slugifyGoalId(raw, prefix = 'goal') {
  const slug = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const full = slug.startsWith(`${prefix}-`) ? slug : `${prefix}-${slug || 'objective'}`;
  return full.slice(0, 63);
}

export function buildStarterGoalsFromOntology(rootDir = process.cwd()) {
  const today = new Date().toISOString().slice(0, 10);
  const loadedOnt = loadOntology(rootDir);
  const ont = loadedOnt?.ontology || null;
  if (ont && Array.isArray(ont.invariants) && ont.invariants.length > 0) {
    const goals = ont.invariants.slice(0, 5).map((inv) => ({
      id: slugifyGoalId(inv.id.replace(/^inv-/, ''), 'goal'),
      objective: inv.description,
      squad: 'default',
      routes: inv.enforcedBy?.routes?.length ? inv.enforcedBy.routes : ['/'],
      persona: inv.personas?.[0] || 'standard',
      ...(inv.entity ? { entity: inv.entity } : {}),
      ...(inv.action ? { action: inv.action } : {}),
      riskTier: VALID_RISK_TIERS.has(inv.severity) ? inv.severity : 'p1',
      cadence: inv.severity === 'p0' ? 'on-deploy' : 'nightly',
      safetyMode: 'observe-only',
      tokenBudget: 25000,
      oracles: [
        {
          id: slugifyGoalId(inv.id.replace(/^inv-/, ''), 'ora').replace(/^ora-/, ''),
          description: inv.description,
          type: 'invariant',
        },
      ],
    }));
    return { schemaVersion: '1.0.0', updatedAt: today, goals };
  }

  return {
    schemaVersion: '1.0.0',
    updatedAt: today,
    goals: [
      {
        id: 'goal-core-smoke',
        objective: 'Verify primary application entry route loads cleanly and core flow completes.',
        squad: 'default',
        routes: ['/'],
        persona: 'standard',
        riskTier: 'p0',
        cadence: 'on-deploy',
        safetyMode: 'observe-only',
        tokenBudget: 25000,
        oracles: [
          {
            id: 'entry-route-renders',
            description: 'Landing route returns HTTP 200 with zero console errors and interactive primary action.',
            type: 'ui',
          },
        ],
      },
    ],
  };
}

export function initGoalsFile(rootDir = process.cwd(), { force = false, dryRun = false, filePath = GOALS_REL_PATH } = {}) {
  const abs = resolveSafeGoalPath(rootDir, filePath);
  if (fs.existsSync(abs) && !force) {
    return { ok: true, alreadyExists: true, path: abs, dryRun };
  }
  const starter = buildStarterGoalsFromOntology(rootDir);
  const check = validateGoals(starter);
  if (!check.valid) {
    return { ok: false, path: abs, errors: check.errors, dryRun };
  }
  if (!dryRun) {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, `${JSON.stringify(starter, null, 2)}\n`, 'utf8');
  }
  return { ok: true, alreadyExists: false, path: abs, dryRun, data: starter };
}

export function compileGoalsToOntologyInvariants(goals = [], existingOntology = null) {
  const existingById = new Map((existingOntology?.invariants || []).map((inv) => [inv.id, inv]));
  const entityIds = new Set((existingOntology?.entities || []).map((e) => e.id));
  const actionIds = new Set((existingOntology?.actions || []).map((a) => a.id));
  const defaultEntity = existingOntology?.entities?.[0]?.id || 'Application';
  const compiled = [];
  const emittedIds = new Set();

  for (const goal of goals) {
    const resolvedEntity = goal.entity && entityIds.has(goal.entity) ? goal.entity : defaultEntity;
    const resolvedAction = goal.action && actionIds.has(goal.action) ? goal.action : undefined;
    for (const oracle of goal.oracles || []) {
      const invId = `inv-${goal.id}-${oracle.id}`.slice(0, 80);
      if (emittedIds.has(invId)) continue;
      emittedIds.add(invId);
      const nextDesc = oracle.expected ? `${oracle.description} (Expected: ${oracle.expected})` : oracle.description;
      const nextSeverity = goal.riskTier || 'p1';
      const nextRoutes = goal.routes || ['/'];
      const prev = existingById.get(invId);
      const unchanged =
        prev &&
        prev.description === nextDesc &&
        prev.severity === nextSeverity &&
        JSON.stringify(prev.enforcedBy?.routes || []) === JSON.stringify(nextRoutes);
      if (unchanged) continue;
      compiled.push({
        id: invId,
        description: nextDesc,
        severity: nextSeverity,
        entity: resolvedEntity,
        ...(resolvedAction ? { action: resolvedAction } : {}),
        personas: [goal.persona || 'standard'],
        enforcedBy: {
          routes: nextRoutes,
        },
      });
    }
  }
  return compiled;
}

export function syncGoalsToOntology(rootDir = process.cwd(), { dryRun = false, filePath = GOALS_REL_PATH } = {}) {
  const loaded = loadGoals(rootDir, { filePath });
  if (!loaded.exists) {
    return { ok: false, errors: [`Goals file not found at ${filePath}. Run 'npx cortex goal init'.`] };
  }
  const check = validateGoals(loaded.data);
  if (!check.valid) return { ok: false, errors: check.errors };

  let ont = loadOntology(rootDir)?.ontology || null;
  if (!ont) {
    // Lazily seed a minimal ontology so first-run sync never dead-ends.
    try {
      if (!dryRun) seedOntologyFile(rootDir, {});
      ont = loadOntology(rootDir)?.ontology || null;
    } catch {
      ont = null;
    }
  }
  if (!ont) {
    return { ok: false, errors: ['Ontology not found and auto-seed failed. Run `npx cortex ontology --seed` first.'] };
  }
  const newInvariants = compileGoalsToOntologyInvariants(loaded.data.goals, ont);
  if (newInvariants.length === 0) {
    return { ok: true, addedCount: 0, dryRun, message: 'All goal oracles are already synced to ontology.' };
  }
  const res = applyOntologyPatch(rootDir, { invariants: newInvariants }, { dryRun });
  return { ...res, addedCount: newInvariants.length };
}

export function planGoals(rootDir = process.cwd(), { goalId = '', filePath = GOALS_REL_PATH } = {}) {
  const loaded = loadGoals(rootDir, { filePath });
  if (!loaded.exists) {
    return { ok: false, errors: [`Goals file not found at ${filePath}. Run 'npx cortex goal init'.`] };
  }
  const check = validateGoals(loaded.data);
  if (!check.valid) return { ok: false, errors: check.errors };

  const selected = goalId
    ? loaded.data.goals.filter((g) => g.id === goalId)
    : [...loaded.data.goals].sort((a, b) => (RISK_ORDER[a.riskTier] ?? 9) - (RISK_ORDER[b.riskTier] ?? 9));

  if (goalId && selected.length === 0) {
    return { ok: false, errors: [`Goal '${goalId}' not found in ${filePath}.`] };
  }

  let uncoveredInvIds = new Set();
  try {
    const idx = compileOntologyIndex(rootDir);
    if (idx?.gaps?.uncoveredInvariants) {
      uncoveredInvIds = new Set(idx.gaps.uncoveredInvariants.map((x) => x.id));
    }
  } catch {
    /* optional ontology */
  }

  const plans = selected.map((goal) => {
    const primaryRoute = goal.routes[0] || '/';
    const reuse = runReuseAdvisor(rootDir, {
      route: primaryRoute,
      entity: goal.entity || '',
      action: goal.action || '',
      squad: goal.squad && goal.squad !== 'default' ? goal.squad : '',
    });
    const oracleIds = (goal.oracles || []).map((o) => `inv-${goal.id}-${o.id}`.slice(0, 80));
    const uncoveredOracles = oracleIds.filter((id) => uncoveredInvIds.has(id)).length;
    const claims = findClaimedOracles(rootDir, goal.oracles || []);
    return {
      id: goal.id,
      riskTier: goal.riskTier,
      cadence: goal.cadence || 'on-demand',
      safetyMode: goal.safetyMode || 'sandbox-mutate',
      persona: goal.persona,
      routes: goal.routes,
      oracleCount: (goal.oracles || []).length,
      uncoveredOracles,
      claimedOracles: claims.claimed,
      unclaimedOracles: claims.unclaimed,
      reuseTier: reuse.tier,
      matchedSpecs: reuse.matchedSpecs || [],
      recommendedCommand: reuse.recommendedCommand || `npx cortex orchestrate --autonomous loop --goal "${goal.objective}"`,
      reason: reuse.reason,
    };
  });

  return { ok: true, count: plans.length, plans };
}

export function formatGoalPlanCompact(planResult) {
  if (!planResult.ok) {
    return `GOALS_ERR | ${(planResult.errors || ['Unknown error']).join('; ')}`;
  }
  const lines = [`GOALS  | count:${planResult.count}`];
  for (const p of planResult.plans.slice(0, 6)) {
    const specs = p.matchedSpecs.length > 0 ? `specs:${p.matchedSpecs.length}` : 'specs:0';
    lines.push(
      `GOAL   | [${p.riskTier.toUpperCase()}] ${p.id} | ${p.reuseTier} | ${specs} | oracles:${p.oracleCount} (claimed:${(p.claimedOracles || []).length}${(p.unclaimedOracles || []).length > 0 ? ` unclaimed:${p.unclaimedOracles.join(',')}` : ''}) | ${p.routes[0]} -> ${p.recommendedCommand}`
    );
  }
  if (planResult.plans.length > 6) {
    lines.push(`MORE   | +${planResult.plans.length - 6} additional goal(s) (pass --id <goalId> or --json)`);
  }
  return lines.join('\n');
}
