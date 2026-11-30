#!/usr/bin/env node
/**
 * Spec-First Reuse Index & Coverage-Aware Token-Efficiency Engine.
 *
 * As a consumer repository's automated coverage grows over time, this module
 * shifts agent workflows away from redundant live browser exploration toward
 * reusing already-built Playwright specs, Session Tapes, SOLID Pages/Components,
 * Data Builders, API Clients, Checkpoints, and State Seeders:
 *
 *   Tier 1: SPEC_REUSE     — Zero browser exploration (clone/patch tape or extend spec)
 *   Tier 2: RESUME_EXPLORE — Delta-only exploration (--checkpoint / --from-seed / --from-spec)
 *   Tier 3: FRESH_EXPLORE  — Greenfield discovery (only for truly unmapped routes/entities)
 */
import fs from 'node:fs';
import path from 'node:path';

const MAX_SCAN_BYTES = 1024 * 1024;
const NON_TEST_TAGS = new Set([
  '@fixtures',
  '@data',
  '@pages',
  '@components',
  '@contracts',
  '@domains',
  '@shared',
  '@playwright',
]);

function readTextSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_SCAN_BYTES) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function readJsonSafe(filePath) {
  const raw = readTextSafe(filePath);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function walkFiles(dir, predicate = () => true) {
  if (!fs.existsSync(dir)) return [];
  try {
    if (fs.lstatSync(dir).isSymbolicLink()) return [];
  } catch {
    return [];
  }
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git', 'dist', '.agent-browser', '.playwright-cli'].includes(entry.name)) continue;
      out.push(...walkFiles(full, predicate));
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out.sort();
}

function sanitizeSlug(raw, fallback = 'new-variant') {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || fallback;
}

export function sanitizeStepText(raw) {
  return String(raw || '')
    .replace(/[\r\n\t"`$\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function extractKeywordsFromText(raw) {
  return String(raw || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2 && !['html', 'spec', 'test', 'tests', 'page', 'component', 'builder', 'client', 'step', 'src', 'md', 'ts', 'js'].includes(w));
}

/**
 * Scan `tests/**\/*.spec.ts` into a compact, structured Spec Catalog with
 * test titles, `test.step()` resume anchors, fixtures, imported SOLID symbols,
 * and linked Session Tape IDs.
 */
export function scanSpecCatalog(rootDir = process.cwd(), { squad = '' } = {}) {
  const normSquad = String(squad || '').trim().toLowerCase();
  const files = walkFiles(path.join(rootDir, 'tests'), (f) => f.endsWith('.spec.ts'));
  const specs = [];

  for (const full of files) {
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    if (normSquad && !rel.toLowerCase().includes(normSquad)) continue;
    const src = readTextSafe(full);
    if (!src) continue;

    const testTitles = [...src.matchAll(/\btest\s*\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1].trim());
    const steps = [...new Set([...src.matchAll(/test\.step\(\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1].trim()))];
    const tags = [...new Set([...src.matchAll(/@[a-zA-Z0-9_-]+/g)].map((m) => m[0]))].filter(
      (t) => !NON_TEST_TAGS.has(t)
    );
    const fixtures = [
      ...new Set(
        [...src.matchAll(/async\s*\(\s*\{([^}]+)\}/g)]
          .flatMap((m) => m[1].split(',').map((s) => s.trim().split(':')[0].trim()))
          .filter((f) => f && f !== 'page' && f !== 'request' && f !== 'browser' && f !== 'context')
      ),
    ];
    const importedSymbols = [
      ...new Set(
        [...src.matchAll(/import\s+\{([^}]+)\}\s+from\s+['"](?:@|(?:\.\.?\/)+src\/)[^'"]+['"]/g)]
          .flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()))
          .filter(Boolean)
      ),
    ];
    const linkedTapeIds = [
      ...new Set([
        ...[...src.matchAll(/tapes\/([a-zA-Z0-9_-]+)\.json/g)].map((m) => m[1]),
        ...[...src.matchAll(/Compiled from Session Tape:\s*([a-zA-Z0-9_-]+)/gi)].map((m) => m[1]),
      ]),
    ];
    const routes = [
      ...new Set(
        [...src.matchAll(/['"`](\/[a-zA-Z0-9._:/{}-]{2,})['"`]/g)]
          .map((m) => m[1])
          .filter((r) => !r.startsWith('/api/') && !/\.(?:ts|js|json|png|jpg)$/.test(r))
      ),
    ];

    specs.push({
      rel,
      testCount: testTitles.length,
      testTitles: testTitles.slice(0, 8),
      tags,
      steps,
      fixtures,
      importedSymbols,
      linkedTapeIds,
      routes,
    });
  }

  return specs;
}

export function scanCheckpoints(rootDir = process.cwd()) {
  const dir = path.join(rootDir, '.exploratory/checkpoints');
  return walkFiles(dir, (f) => f.endsWith('.json')).map((full) => {
    const data = readJsonSafe(full) || {};
    return {
      name: path.basename(full, '.json'),
      rel: path.relative(rootDir, full).replace(/\\/g, '/'),
      url: typeof data.url === 'string' ? data.url : '',
      savedAt: typeof data.savedAt === 'string' ? data.savedAt : '',
    };
  });
}

export function scanSeeders(rootDir = process.cwd()) {
  const seeders = [
    ...walkFiles(path.join(rootDir, 'src/seeders'), (f) => /\.seeder\.(?:ts|mjs|js)$/.test(f)),
    ...walkFiles(path.join(rootDir, 'scripts'), (f) => /^seed-[a-zA-Z0-9_.-]+\.m?js$/.test(path.basename(f))),
  ];
  return seeders.map((full) => ({
    name: path.basename(full).replace(/\.(?:seeder\.)?(?:ts|mjs|js)$/, ''),
    rel: path.relative(rootDir, full).replace(/\\/g, '/'),
  }));
}

function scanAuthSessions(rootDir = process.cwd()) {
  const authDir = path.join(rootDir, '.auth');
  if (!fs.existsSync(authDir)) return [];
  try {
    if (fs.lstatSync(authDir).isSymbolicLink()) return [];
    return fs
      .readdirSync(authDir)
      .filter((f) => f.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
}

function scanTapesQuick(rootDir = process.cwd()) {
  const tapesDir = path.join(rootDir, '.exploratory/tapes');
  return walkFiles(tapesDir, (f) => f.endsWith('.json')).map((full) => {
    const d = readJsonSafe(full) || {};
    const scenarioId = d.scenarioId || path.basename(full, '.json');
    const stepText = (Array.isArray(d.semanticSteps) ? d.semanticSteps : [])
      .map((s) => `${s.pageRoute || ''} ${s.componentCandidate || ''} ${s.businessStep || ''}`)
      .join(' ');
    return {
      scenarioId,
      title: d.title || '',
      charter: d.charter || '',
      steps: Array.isArray(d.semanticSteps) ? d.semanticSteps.length : 0,
      tags: Array.isArray(d.tags) ? d.tags : [],
      entities: Array.isArray(d.ontology?.entities) ? d.ontology.entities : [],
      stepText,
    };
  });
}

function scoreKeywords(haystack, keywords) {
  if (!haystack || keywords.length === 0) return 0;
  const hay = String(haystack).toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    if (hay.includes(kw)) score += 6 + Math.min(kw.length, 10);
  }
  return score;
}

/**
 * Extract domain capability & route keywords from matched shards and ontology slices
 * so architecture/spec matching captures indirectly named widgets (e.g. FnolFormComponent
 * under /claims).
 */
export function collectEnrichedScopeKeywords({
  route = '',
  shard = '',
  entity = '',
  action = '',
  scenario = '',
  shards = [],
  ontologySlice = null,
} = {}) {
  const kwSet = new Set();
  const add = (val) => {
    for (const w of extractKeywordsFromText(val)) kwSet.add(w);
  };
  add(route);
  add(shard);
  add(entity);
  add(action);
  add(scenario);
  for (const sh of shards || []) {
    add(sh.title || '');
    add(path.basename(sh.rel || sh.path || '', '.md'));
    for (const r of sh.routes || []) add(r);
    for (const cap of sh.publishedCapabilities || []) add(cap);
  }
  if (ontologySlice?.entity) {
    add(ontologySlice.entity.id);
    for (const r of ontologySlice.entity.routes || []) add(r);
    for (const c of ontologySlice.entity.components || []) add(c);
    for (const b of ontologySlice.entity.dataBuilders || []) add(b);
  }
  if (ontologySlice?.action) {
    add(ontologySlice.action.id);
    for (const c of ontologySlice.action.components || []) add(c);
  }
  return [...kwSet];
}

/**
 * Compute a deterministic 3-tier Spec-First Reuse Plan (`SPEC_REUSE`, `RESUME_EXPLORE`,
 * or `FRESH_EXPLORE`) for a given route, shard, entity, action, or scenario.
 */
export function computeReusePlan(
  rootDir = process.cwd(),
  {
    route = '',
    shard = '',
    entity = '',
    action = '',
    squad = '',
    scenario = '',
    baseUrl = '',
    shards = [],
    arch = null,
    tapes = null,
    ontologySlice = null,
  } = {}
) {
  const catalog = scanSpecCatalog(rootDir, { squad });
  const tapeList = Array.isArray(tapes) ? tapes : scanTapesQuick(rootDir);
  const checkpoints = scanCheckpoints(rootDir);
  const seeders = scanSeeders(rootDir);
  const authSessions = scanAuthSessions(rootDir);

  const keywords = collectEnrichedScopeKeywords({ route, shard, entity, action, scenario, shards, ontologySlice });
  const normRoute = String(route || '').trim().toLowerCase();
  const ontologySpecSet = new Set([
    ...(ontologySlice?.entity?.specs || []),
    ...(ontologySlice?.action?.specs || []),
  ]);
  const ontologyTapeSet = new Set([
    ...(ontologySlice?.entity?.tapes || []),
    ...(ontologySlice?.action?.tapes || []),
  ]);
  const hasExplicitScope = Boolean(route || shard || entity || action || scenario);

  // Score specs against scope
  const primarySlug = sanitizeSlug(shard || entity || normRoute.replace(/^\/+/, ''), '');
  const scoredSpecs = catalog
    .map((spec) => {
      let score = 0;
      const specBase = path.basename(spec.rel, '.spec.ts').toLowerCase();
      if (ontologySpecSet.has(spec.rel)) score += 60;
      if (primarySlug && primarySlug.length >= 3 && specBase.includes(primarySlug)) score += 40;
      if (normRoute && normRoute !== '/' && spec.routes.some((r) => r.toLowerCase().includes(normRoute) || normRoute.includes(r.toLowerCase()))) {
        score += 35;
      }
      const hay = [
        spec.rel,
        spec.testTitles.join(' '),
        spec.steps.join(' '),
        spec.fixtures.join(' '),
        spec.importedSymbols.join(' '),
        spec.linkedTapeIds.join(' '),
      ].join(' ');
      score += scoreKeywords(hay, keywords);
      return { ...spec, _score: score };
    })
    .sort((a, b) => b._score - a._score || b.testCount - a.testCount || a.rel.localeCompare(b.rel));

  const matchedSpecs = hasExplicitScope
    ? scoredSpecs.filter((s) => s._score > 0).slice(0, 3)
    : scoredSpecs.slice(0, 3);
  const bestSpec = matchedSpecs[0] || null;
  const prereqSpec = bestSpec || scoredSpecs.find((s) => /auth|login|baseline|p0/i.test(s.rel)) || scoredSpecs[0] || null;

  // Score tapes against scope
  const scoredTapes = tapeList
    .map((t) => {
      let score = 0;
      if (ontologyTapeSet.has(t.scenarioId)) score += 60;
      if (bestSpec?.linkedTapeIds?.includes(t.scenarioId)) score += 50;
      const hay = `${t.scenarioId} ${t.title || ''} ${t.stepText || ''} ${(t.entities || []).join(' ')}`;
      score += scoreKeywords(hay, keywords);
      return { ...t, _score: score };
    })
    .sort((a, b) => b._score - a._score || a.scenarioId.localeCompare(b.scenarioId));
  const bestTape = (hasExplicitScope ? scoredTapes.find((t) => t._score > 0) : scoredTapes[0]) || null;

  // Score checkpoints & seeders
  const bestCheckpoint =
    checkpoints
      .map((ck) => ({ ...ck, _score: scoreKeywords(`${ck.name} ${ck.url}`, keywords) }))
      .sort((a, b) => b._score - a._score)[0] || null;
  const matchedCheckpoint = bestCheckpoint && (!hasExplicitScope || bestCheckpoint._score > 0) ? bestCheckpoint : null;

  const bestSeeder =
    seeders
      .map((sd) => ({ ...sd, _score: scoreKeywords(`${sd.name} ${sd.rel}`, keywords) }))
      .sort((a, b) => b._score - a._score)[0] || null;
  const matchedSeeder = bestSeeder && (!hasExplicitScope || bestSeeder._score > 0) ? bestSeeder : null;

  const bestAuth = authSessions[0] || null;

  const archCounts = arch
    ? {
        pages: (arch.pages || []).length,
        components: (arch.components || []).length,
        builders: (arch.builders || []).length,
        apiClients: (arch.apiClients || []).length,
      }
    : { pages: 0, components: 0, builders: 0, apiClients: 0 };
  const hasExistingBuildingBlocks =
    (bestSpec && (bestSpec.fixtures.length > 0 || bestSpec.importedSymbols.length > 0)) ||
    archCounts.pages > 0 ||
    archCounts.components > 0 ||
    archCounts.apiClients > 0;

  const isStrongSpecMatch = Boolean(bestSpec && (!hasExplicitScope || bestSpec._score >= 20));
  const targetScenario = sanitizeSlug(
    scenario || (isStrongSpecMatch && bestTape ? `${bestTape.scenarioId}-variant` : shard || entity || route || 'new-scenario')
  );
  const cleanBase = String(baseUrl || 'http://localhost:3000').replace(/\/$/, '');
  const cleanRoute = route && String(route).startsWith('/') ? route : '/';
  const targetUrl = `${cleanBase}${cleanRoute}`;
  const resumeStep = isStrongSpecMatch && bestSpec?.steps?.length
    ? sanitizeStepText(bestSpec.steps[Math.max(0, bestSpec.steps.length - 2)] || bestSpec.steps[0])
    : prereqSpec?.steps?.length
      ? sanitizeStepText(prereqSpec.steps.find((s) => /auth|login|sign\s*in/i.test(s)) || prereqSpec.steps[0])
      : null;

  let tier = 'FRESH_EXPLORE';
  let reason = 'No covering spec, checkpoint, or prerequisite flow found for this scope.';
  let recommendedCommand = `npx cortex explore start --url ${targetUrl} --scenario ${targetScenario}`;
  let exploreFallbackCommand = null;

  if (isStrongSpecMatch && hasExistingBuildingBlocks) {
    tier = 'SPEC_REUSE';
    reason = `Covered by ${bestSpec.rel} (${bestSpec.testCount} test(s)) + existing SOLID symbols; skip browser re-exploration.`;
    if (bestTape) {
      recommendedCommand = `npx cortex orchestrate --tape clone ${bestTape.scenarioId} ${targetScenario} --charter boundary-analysis --tags @p1,@regression`;
    } else {
      recommendedCommand = `npx cortex context --spec ${bestSpec.rel}`;
    }
    exploreFallbackCommand = `npx cortex explore start --from-spec ${bestSpec.rel}${resumeStep ? ` --until-step "${resumeStep}"` : ''} --scenario ${targetScenario}`;
  } else if (matchedCheckpoint) {
    tier = 'RESUME_EXPLORE';
    reason = `Checkpoint '${matchedCheckpoint.name}' available; <1s state restore avoids re-exploring login/setup.`;
    recommendedCommand = `npx cortex explore start --checkpoint ${matchedCheckpoint.name} --scenario ${targetScenario}`;
  } else if (matchedSeeder) {
    tier = 'RESUME_EXPLORE';
    reason = `State seeder '${matchedSeeder.rel}' available; seed backend state directly instead of UI preamble.`;
    recommendedCommand = `npx cortex explore start --from-seed ${matchedSeeder.rel} --url ${targetUrl} --scenario ${targetScenario}`;
  } else if (prereqSpec) {
    tier = 'RESUME_EXPLORE';
    reason = `Reuse existing spec ${prereqSpec.rel} to reach Point A instead of re-exploring login/setup.`;
    recommendedCommand = `npx cortex explore start --from-spec ${prereqSpec.rel}${resumeStep ? ` --until-step "${resumeStep}"` : ''} --scenario ${targetScenario}`;
  } else if (bestAuth) {
    tier = 'RESUME_EXPLORE';
    reason = `Saved auth session '.auth/${bestAuth}' available; skip login exploration.`;
    recommendedCommand = `npx cortex explore start --url ${targetUrl} --auth .auth/${bestAuth} --scenario ${targetScenario}`;
  }

  return {
    tier,
    reason,
    bestSpec: bestSpec ? { rel: bestSpec.rel, testCount: bestSpec.testCount, fixtures: bestSpec.fixtures, steps: bestSpec.steps, score: bestSpec._score } : null,
    bestTape: bestTape ? { scenarioId: bestTape.scenarioId, steps: bestTape.steps, tags: bestTape.tags, score: bestTape._score } : null,
    bestCheckpoint: matchedCheckpoint ? { name: matchedCheckpoint.name, rel: matchedCheckpoint.rel, url: matchedCheckpoint.url } : null,
    bestSeeder: matchedSeeder ? { name: matchedSeeder.name, rel: matchedSeeder.rel } : null,
    bestAuth,
    resumeStep,
    recommendedCommand,
    exploreFallbackCommand,
    matchedSpecs: matchedSpecs.map(({ _score, ...rest }) => rest),
    totalSpecs: catalog.length,
    totalTests: catalog.reduce((sum, s) => sum + s.testCount, 0),
  };
}

export {
  formatReusePlanLines,
  computeCoverageReuseSummary,
  prepareSmartExploreArgs,
  getExploreStartReuseHint,
} from './spec-reuse-format.mjs';
