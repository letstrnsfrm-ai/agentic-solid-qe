/**
 * True Multi-Dimensional Coverage Matrix & Execution-Verified Status Indexer.
 * Maps Shards/Routes & Ontology Entities x Coverage Dimensions (functional + 6 NFR)
 * x Runtime Execution Status (`reports/.coverage-state.json`).
 * Pure Node.js ESM, zero external dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';

export const COVERAGE_DIMENSIONS = ['functional', 'a11y', 'perf', 'security', 'visual', 'layout', 'resilience'];
export const NFR_DIMENSIONS = ['a11y', 'perf', 'security', 'visual', 'layout', 'resilience'];

const MAX_RUNTIME_STATE_BYTES = 2 * 1024 * 1024;
const RUNTIME_STATE_REL_PATH = path.join('reports', '.coverage-state.json');

const SPEC_DIM_RULES = [
  ['a11y', '@a11y', /@a11y\b|toPassAxeAudit|a11yCollector|toMatchAriaSnapshot/i, /a11y|accessibility/],
  ['perf', '@perf', /@perf\b|toMeetPerformanceBudget|perfCollector/i, /perf|performance/],
  ['security', '@security', /@security\b|toMeetSecurityHygiene|securityCollector/i, /security/],
  ['visual', '@visual', /@visual\b|toHaveScreenshot/i, /visual/],
  ['layout', '@layout', /@layout\b|layoutCollector|checkLayout|hasHorizontalOverflow|toHaveNoHorizontalOverflow|toHaveNoBrokenImages/i, /layout|responsive/],
  ['resilience', '@resilience', /@resilience\b|@chaos\b|chaos-network-500|setOffline\s*\(\s*true\s*\)|route\.abort\s*\(/i, /resilience|chaos/],
];

const TAPE_DIM_CHARTERS = [
  ['a11y', ['accessibility', 'accessibility-audit'], '@a11y'],
  ['perf', ['performance-budget', 'performance'], '@perf'],
  ['security', ['security-hygiene', 'security'], '@security'],
  ['visual', ['visual-regression', 'visual'], '@visual'],
  ['layout', ['layout', 'responsive-layout'], '@layout'],
  ['resilience', ['chaos-network-500', 'state-interruption', 'resilience'], '@resilience'],
];

const FUNCTIONAL_CHARTERS = new Set([
  'happy-path-baseline',
  'boundary-analysis',
  'multi-persona-auth',
  'api-contract',
  'cross-portal-handoff',
]);

export function normalizeRelPath(p) {
  return String(p || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Safely read `<rootDir>/reports/.coverage-state.json` (<= 2 MB, blocks traversal/symlinks).
 * Tolerates additive M5 fields (`runtimeAnomalies`, `nfrAnnotations`).
 */
export function readRuntimeCoverageState(rootDir) {
  if (!rootDir || typeof rootDir !== 'string') return null;
  try {
    const resolvedRoot = path.resolve(rootDir);
    const statePath = path.resolve(resolvedRoot, RUNTIME_STATE_REL_PATH);
    const rel = path.relative(resolvedRoot, statePath);
    if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(statePath)) return null;
    if (fs.lstatSync(path.dirname(statePath)).isSymbolicLink()) return null;
    const st = fs.lstatSync(statePath);
    if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_RUNTIME_STATE_BYTES) return null;
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Build Map<normSpecFile, { status, passed, failed, skipped, total, ranAt }>
 * from `runtimeState.tests` (primary) and `runtimeState.specs` (fallback).
 */
export function indexSpecExecutionStatus(runtimeState) {
  const map = new Map();
  if (!runtimeState || typeof runtimeState !== 'object') return map;

  const ensureEntry = (normFile) => {
    let entry = map.get(normFile);
    if (!entry) {
      entry = { status: 'unverified', passed: 0, failed: 0, skipped: 0, total: 0, ranAt: null };
      map.set(normFile, entry);
    }
    return entry;
  };

  if (runtimeState.tests && typeof runtimeState.tests === 'object' && !Array.isArray(runtimeState.tests)) {
    for (const [key, val] of Object.entries(runtimeState.tests)) {
      if (!val || typeof val !== 'object') continue;
      const sepIdx = key.indexOf('::');
      const normSpec = normalizeRelPath(sepIdx !== -1 ? key.slice(0, sepIdx) : key);
      if (!normSpec) continue;
      const entry = ensureEntry(normSpec);
      const st = String(val.status || '').toLowerCase();
      if (st === 'passed' || st === 'flaky') entry.passed += 1;
      else if (st === 'failed' || st === 'timedout' || st === 'interrupted') entry.failed += 1;
      else if (st === 'skipped') entry.skipped += 1;
      entry.total += 1;
      if (val.ranAt && (!entry.ranAt || String(val.ranAt) > String(entry.ranAt))) entry.ranAt = String(val.ranAt);
    }
  }

  if (runtimeState.specs && typeof runtimeState.specs === 'object' && !Array.isArray(runtimeState.specs)) {
    for (const [rawSpec, val] of Object.entries(runtimeState.specs)) {
      if (!val || typeof val !== 'object') continue;
      const normSpec = normalizeRelPath(rawSpec);
      if (!normSpec || map.has(normSpec)) continue;
      const entry = ensureEntry(normSpec);
      const passed = Number(val.passed) || 0;
      const failed = Number(val.failed) || 0;
      const skipped = Number(val.skipped) || 0;
      if (passed + failed + skipped > 0) {
        Object.assign(entry, { passed, failed, skipped, total: passed + failed + skipped });
      } else {
        const st = String(val.status || '').toLowerCase();
        if (st === 'passed' || st === 'flaky') entry.passed = 1;
        else if (st === 'failed' || st === 'timedout' || st === 'interrupted') entry.failed = 1;
        else if (st === 'skipped') entry.skipped = 1;
        entry.total = entry.passed + entry.failed + entry.skipped;
      }
      if (val.ranAt) entry.ranAt = String(val.ranAt);
    }
  }

  for (const entry of map.values()) {
    entry.status =
      entry.failed > 0 ? 'failed' : entry.passed > 0 ? 'passed' : entry.skipped > 0 ? 'skipped' : 'unverified';
  }
  return map;
}

/**
 * Classify an ontology record's execution status (`'uncovered' | 'failing' | 'verified-passing' | 'unverified'`).
 */
export function classifyRecordExecution(rec, specStatusMap) {
  const recSpecs = Array.isArray(rec?.specs) ? rec.specs : [];
  const recTapes = Array.isArray(rec?.tapes) ? rec.tapes : [];
  if (recSpecs.length === 0 && recTapes.length === 0) return 'uncovered';
  if (recSpecs.length === 0) return 'unverified';

  let hasPassing = false;
  for (const sp of recSpecs) {
    const info = specStatusMap?.get(normalizeRelPath(sp));
    if (!info) continue;
    if (info.status === 'failed') return 'failing';
    if (info.status === 'passed') hasPassing = true;
  }
  return hasPassing ? 'verified-passing' : 'unverified';
}

function indexAnnotationsBySpec(runtimeState) {
  const bySpec = new Map();
  for (const ann of Array.isArray(runtimeState?.nfrAnnotations) ? runtimeState.nfrAnnotations : []) {
    const norm = normalizeRelPath(ann?.specFile);
    if (!norm) continue;
    if (!bySpec.has(norm)) bySpec.set(norm, []);
    bySpec.get(norm).push(String(ann.type || '').toLowerCase());
  }
  return bySpec;
}

function detectSpecDimensions(spec, annotationsBySpec) {
  const normFile = normalizeRelPath(spec?.file);
  const tags = Array.isArray(spec?.tags) ? spec.tags.map((t) => String(t).toLowerCase()) : [];
  const combined = `${tags.join(' ')} ${Array.isArray(spec?.tests) ? spec.tests.join(' ') : ''} ${String(spec?.rawContent || '')}`;
  const annTypes = annotationsBySpec.get(normFile) || [];
  const dims = new Set();

  for (const [dim, tag, contentRe, annRe] of SPEC_DIM_RULES) {
    if (tags.includes(tag) || contentRe.test(combined) || annTypes.some((t) => annRe.test(t))) {
      dims.add(dim);
    }
  }
  if (tags.includes('@chaos')) dims.add('resilience');

  const hasFunctionalTag =
    tags.some((t) => ['@p0', '@smoke', '@regression', '@e2e', '@functional'].includes(t)) ||
    /@(?:p0|smoke|regression|e2e|functional)\b/i.test(combined);
  if (hasFunctionalTag || dims.size === 0) dims.add('functional');
  return dims;
}

function detectTapeDimensions(tape) {
  const charter = String(tape?.charter || '').trim().toLowerCase();
  const tags = Array.isArray(tape?.tags) ? tape.tags.map((t) => String(t).toLowerCase()) : [];
  const dims = new Set();

  for (const [dim, charters, tag] of TAPE_DIM_CHARTERS) {
    if (charters.includes(charter) || tags.includes(tag)) dims.add(dim);
  }
  if (tags.includes('@chaos')) dims.add('resilience');
  if (charter !== 'invalid-json' && (dims.size === 0 || FUNCTIONAL_CHARTERS.has(charter))) {
    dims.add('functional');
  }
  return dims;
}

function buildRowCells(matchedSpecs, matchedTapes, specStatusMap) {
  const cells = {};
  for (const dim of COVERAGE_DIMENSIONS) {
    const dimSpecs = matchedSpecs.filter((s) => s.dims.has(dim)).map((s) => s.file);
    const dimTapes = matchedTapes.filter((t) => t.dims.has(dim)).map((t) => t.scenarioId);
    if (dimSpecs.length === 0 && dimTapes.length === 0) {
      cells[dim] = { status: 'uncovered', covered: false, specs: [], tapes: [], passed: 0, failed: 0, skipped: 0 };
      continue;
    }
    if (dimSpecs.length === 0) {
      cells[dim] = { status: 'unverified', covered: true, specs: [], tapes: dimTapes, passed: 0, failed: 0, skipped: 0 };
      continue;
    }
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    for (const sf of dimSpecs) {
      const info = specStatusMap.get(sf);
      if (!info) continue;
      passed += info.passed;
      failed += info.failed;
      skipped += info.skipped;
    }
    const status = failed > 0 ? 'failing' : passed > 0 ? 'verified-passing' : skipped > 0 ? 'skipped' : 'unverified';
    cells[dim] = { status, covered: true, specs: dimSpecs, tapes: dimTapes, passed, failed, skipped };
  }
  return cells;
}

function matchShardArtifacts(shard, normSpecs, normTapes) {
  const shardKey = String(shard?.id || path.basename(String(shard?.file || shard?.path || ''), '.md')).trim().toLowerCase();
  const routes = Array.isArray(shard?.routes) ? shard.routes.filter(Boolean) : [];
  const caps = Array.isArray(shard?.publishedCapabilities) ? shard.publishedCapabilities.filter(Boolean) : [];

  const matchedTapes = normTapes.filter(
    (t) => shardKey && (t.scenarioId.toLowerCase().includes(shardKey) || t.title.toLowerCase().includes(shardKey))
  );
  const matchedTapeIds = new Set(matchedTapes.map((t) => t.scenarioId));
  const compiledSpecSet = new Set(matchedTapes.map((t) => normalizeRelPath(t.compiledToSpec)).filter(Boolean));

  const matchedSpecs = normSpecs.filter((s) => {
    const base = path.basename(s.file, '.spec.ts').toLowerCase();
    return (
      (Boolean(shardKey) && (base.includes(shardKey) || s.rawContent.toLowerCase().includes(shardKey))) ||
      routes.some((r) => r && r !== '/' && s.rawContent.includes(r)) ||
      caps.some((c) => c && s.rawContent.includes(c)) ||
      compiledSpecSet.has(s.file)
    );
  });

  const matchedSpecFiles = new Set(matchedSpecs.map((s) => s.file));
  for (const t of normTapes) {
    if (!matchedTapeIds.has(t.scenarioId) && t.compiledToSpec && matchedSpecFiles.has(t.compiledToSpec)) {
      matchedTapeIds.add(t.scenarioId);
      matchedTapes.push(t);
    }
  }
  return { shardKey, routes, matchedSpecs, matchedTapes };
}

/**
 * Build the multi-dimensional Coverage Matrix across shards, ontology entities, specs, tapes, and runtime state.
 */
export function buildCoverageMatrix({ shards = [], specs = [], tapes = [], ontology = null, runtimeState = null } = {}) {
  const safeShards = Array.isArray(shards) ? shards : [];
  const safeSpecs = Array.isArray(specs) ? specs : [];
  const safeTapes = Array.isArray(tapes) ? tapes : [];
  const specStatusMap = indexSpecExecutionStatus(runtimeState);
  const annotationsBySpec = indexAnnotationsBySpec(runtimeState);

  const normSpecs = safeSpecs
    .map((s) => {
      const file = normalizeRelPath(typeof s === 'string' ? s : s?.file);
      if (!file) return null;
      const obj = typeof s === 'string' ? { file } : { ...s, file };
      return {
        file,
        rawContent: String(obj.rawContent || ''),
        tags: Array.isArray(obj.tags) ? obj.tags : [],
        tests: Array.isArray(obj.tests) ? obj.tests : [],
        dims: detectSpecDimensions(obj, annotationsBySpec),
      };
    })
    .filter(Boolean);
  const specByFile = new Map(normSpecs.map((s) => [s.file, s]));

  const normTapes = safeTapes
    .map((t) => {
      if (!t || typeof t !== 'object') return null;
      const scenarioId = String(t.scenarioId || path.basename(String(t.file || ''), '.json') || '').trim();
      if (!scenarioId) return null;
      return {
        scenarioId,
        title: String(t.title || ''),
        charter: String(t.charter || ''),
        compiledToSpec: t.compiledToSpec ? normalizeRelPath(t.compiledToSpec) : null,
        dims: detectTapeDimensions(t),
      };
    })
    .filter(Boolean);
  const tapeById = new Map(normTapes.map((t) => [t.scenarioId, t]));

  const rows = [];
  for (const shard of safeShards) {
    if (!shard || typeof shard !== 'object') continue;
    const { shardKey, routes, matchedSpecs, matchedTapes } = matchShardArtifacts(shard, normSpecs, normTapes);
    const id = `shard:${shardKey || rows.length + 1}`;
    rows.push({
      id,
      kind: 'shard',
      label: String(shard.title || shardKey || id),
      routes,
      specs: matchedSpecs.map((s) => s.file),
      tapes: matchedTapes.map((t) => t.scenarioId),
      cells: buildRowCells(matchedSpecs, matchedTapes, specStatusMap),
    });
  }

  const compiledEntities =
    ontology?.semanticIndex?.byEntity && typeof ontology.semanticIndex.byEntity === 'object'
      ? Object.values(ontology.semanticIndex.byEntity)
      : null;
  const rawEntities = !compiledEntities && Array.isArray(ontology?.entities) ? ontology.entities : null;

  if (compiledEntities) {
    for (const ent of compiledEntities) {
      if (!ent?.id) continue;
      const matchedSpecs = (Array.isArray(ent.specs) ? ent.specs : [])
        .map((sf) => (typeof sf === 'string' ? normalizeRelPath(sf) : ''))
        .filter(Boolean)
        .map((norm) => specByFile.get(norm) || { file: norm, dims: new Set(['functional']) });
      const matchedTapes = (Array.isArray(ent.tapes) ? ent.tapes : [])
        .filter((sid) => typeof sid === 'string' && sid.trim().length > 0)
        .map((sid) => {
          const cleanId = sid.trim();
          return tapeById.get(cleanId) || { scenarioId: cleanId, dims: new Set(['functional']) };
        });
      rows.push({
        id: `entity:${ent.id}`,
        kind: 'entity',
        label: String(ent.name || ent.id),
        routes: Array.isArray(ent.routes) ? ent.routes : [],
        specs: matchedSpecs.map((s) => s.file),
        tapes: matchedTapes.map((t) => t.scenarioId),
        cells: buildRowCells(matchedSpecs, matchedTapes, specStatusMap),
      });
    }
  } else if (rawEntities) {
    for (const ent of rawEntities) {
      if (!ent?.id) continue;
      const entRoutes = Array.isArray(ent.routes) ? ent.routes : [];
      const entComps = Array.isArray(ent.components) ? ent.components : [];
      const matchedSpecs = normSpecs.filter(
        (s) =>
          s.rawContent.includes(`@entity:${ent.id}`) ||
          entRoutes.some((r) => r && r !== '/' && s.rawContent.includes(r)) ||
          entComps.some((c) => c && s.rawContent.includes(c))
      );
      rows.push({
        id: `entity:${ent.id}`,
        kind: 'entity',
        label: String(ent.name || ent.id),
        routes: entRoutes,
        specs: matchedSpecs.map((s) => s.file),
        tapes: [],
        cells: buildRowCells(matchedSpecs, [], specStatusMap),
      });
    }
  }

  if (rows.length === 0 && (normSpecs.length > 0 || normTapes.length > 0)) {
    rows.push({
      id: 'unmapped',
      kind: 'unmapped',
      label: 'Workspace Specs & Tapes',
      routes: [],
      specs: normSpecs.map((s) => s.file),
      tapes: normTapes.map((t) => t.scenarioId),
      cells: buildRowCells(normSpecs, normTapes, specStatusMap),
    });
  }

  const byDimension = Object.fromEntries(
    COVERAGE_DIMENSIONS.map((d) => [d, { covered: 0, total: rows.length, verifiedPassing: 0, unverified: 0, failing: 0 }])
  );
  let functionalCovered = 0;
  let nfrCovered = 0;
  let verifiedPassing = 0;
  let unverified = 0;
  let failing = 0;

  for (const row of rows) {
    for (const dim of COVERAGE_DIMENSIONS) {
      const cell = row.cells[dim];
      if (!cell?.covered) continue;
      byDimension[dim].covered += 1;
      if (dim === 'functional') functionalCovered += 1;
      else nfrCovered += 1;
      if (cell.status === 'verified-passing') {
        verifiedPassing += 1;
        byDimension[dim].verifiedPassing += 1;
      } else if (cell.status === 'failing') {
        failing += 1;
        byDimension[dim].failing += 1;
      } else {
        unverified += 1;
        byDimension[dim].unverified += 1;
      }
    }
  }

  return {
    dimensions: [...COVERAGE_DIMENSIONS],
    rows,
    summary: {
      functionalCovered,
      functionalTotal: rows.length,
      nfrCovered,
      nfrTotal: rows.length * NFR_DIMENSIONS.length,
      verifiedPassing,
      unverified,
      failing,
      byDimension,
      runtimeAnomaliesCount: Array.isArray(runtimeState?.runtimeAnomalies)
        ? runtimeState.runtimeAnomalies.filter((a) => a && typeof a === 'object' && !Array.isArray(a)).length
        : 0,
    },
  };
}
