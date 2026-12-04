/**
 * Gray-Box Multi-Source Domain Ingest (`npx cortex learn ingest`, Slice 2B).
 * Combines OpenAPI/Swagger specs, Markdown/PRD docs, HAR exports, and Watch traces
 * into `observed` ontology drafts and prioritized engineer interview hypotheses.
 */
import fs from 'node:fs';
import path from 'node:path';
import { capToTokens } from '../cli-output.mjs';
import { isSafeWorkspaceFile } from '../ontology/core.mjs';
import { applyOntologyPatch } from '../ontology/mutate.mjs';
import { addHypothesis } from './hypotheses-store.mjs';
import { extractDomainFromOpenApi, parseOpenApiDocument } from './openapi-parser.mjs';
import { assertNoSecretsInText, readSafeWorkspaceJson } from './secret-guard.mjs';
import { distillWatchTrace, parseHarToWatchTrace } from './watch-distill.mjs';

const NORMATIVE_RULE_RE = /\b(?:must|cannot|can't|never|only\s+[a-z0-9_-]+\s+can|requires?|at least|at most|maximum|minimum|forbidden|blocked when|denied|403|409|422)\b/i;
const ENV_SAFETY_RE = /\b(?:shared staging|seed (?:user|record|account|data)|never delete|protected|synthetic|teardown|cleanup|do not modify)\b/i;
const ROLE_PERM_RE = /\b(?:role|admin|supervisor|underwriter|manager|viewer|member|permission|unauthorized|forbidden|403)\b/i;
const TRANSITION_ARROW_RE = /\b([a-z][a-z0-9_-]{1,24})\s*(?:->|→)\s*([a-z][a-z0-9_-]{1,24})\b/i;
const ROUTE_HINT_RE = /(?:^|\s)(\/[a-zA-Z0-9._/{}-]{1,64})/;

function toKebab(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'rule';
}

function inferEntityFromHeading(heading = '') {
  const words = String(heading || '').replace(/[^a-zA-Z0-9\s]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const stop = new Set(['overview', 'requirements', 'prd', 'spec', 'rules', 'api', 'domain', 'feature', 'user', 'story', 'module']);
  for (const w of words) {
    if (!stop.has(w.toLowerCase()) && w.length >= 3) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    }
  }
  return undefined;
}

export function extractDomainFromMarkdown(mdText = '', { sourceFile = '' } = {}) {
  assertNoSecretsInText(mdText, sourceFile || 'markdown doc');
  const hypotheses = [];
  const seenIds = new Set();
  const docLabel = sourceFile || 'markdown-doc';
  let currentHeading = '';
  let currentEntity;
  let currentRoute = '/';

  for (const rawLine of String(mdText).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('```') || line.startsWith('<!--')) continue;

    const hMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (hMatch) {
      currentHeading = hMatch[1].trim();
      currentEntity = inferEntityFromHeading(currentHeading);
      const rMatch = currentHeading.match(ROUTE_HINT_RE);
      if (rMatch) currentRoute = rMatch[1];
      continue;
    }

    const cleanLine = line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim();
    if (cleanLine.length < 10) continue;
    const rMatch = cleanLine.match(ROUTE_HINT_RE);
    const route = rMatch ? rMatch[1] : currentRoute;

    const transMatch = cleanLine.match(TRANSITION_ARROW_RE);
    if (transMatch) {
      const from = transMatch[1].toLowerCase();
      const to = transMatch[2].toLowerCase();
      const id = `hyp-doc-trans-${toKebab(currentEntity || 'entity')}-${from}-${to}`.slice(0, 80);
      if (!seenIds.has(id)) {
        seenIds.add(id);
        hypotheses.push({
          id,
          kind: 'transition',
          priority: 'p1',
          ...(currentEntity ? { entity: currentEntity } : {}),
          route,
          source: 'docs',
          claim: `${cleanLine.slice(0, 350)}`,
          question: `Confirm state transition '${from} -> ${to}'${currentEntity ? ` on ${currentEntity}` : ''} from ${docLabel}?`,
          evidence: [`${docLabel}${currentHeading ? ` (${currentHeading})` : ''}: ${cleanLine.slice(0, 200)}`],
        });
      }
      continue;
    }

    if (ENV_SAFETY_RE.test(cleanLine)) {
      const id = `hyp-doc-env-${toKebab(cleanLine).slice(0, 60)}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        hypotheses.push({
          id,
          kind: 'env-contract',
          priority: /\b(?:never delete|protected|shared staging)\b/i.test(cleanLine) ? 'p0' : 'p1',
          ...(currentEntity ? { entity: currentEntity } : {}),
          route,
          source: 'docs',
          claim: cleanLine.slice(0, 380),
          question: `Confirm environment/safety constraint: ${cleanLine.slice(0, 300)}?`,
          evidence: [`${docLabel}${currentHeading ? ` (${currentHeading})` : ''}`],
        });
      }
      continue;
    }

    if (NORMATIVE_RULE_RE.test(cleanLine)) {
      const isPerm = ROLE_PERM_RE.test(cleanLine);
      const isHigh = /\b(?:403|forbidden|cannot|never|must)\b/i.test(cleanLine);
      const id = `hyp-doc-${toKebab(cleanLine).slice(0, 62)}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        hypotheses.push({
          id,
          kind: isPerm ? 'persona-permission' : 'invariant',
          priority: isHigh ? 'p0' : 'p1',
          ...(currentEntity ? { entity: currentEntity } : {}),
          route,
          source: 'docs',
          claim: cleanLine.slice(0, 380),
          question: `Confirm documented rule: ${cleanLine.slice(0, 320)}?`,
          evidence: [`${docLabel}${currentHeading ? ` (${currentHeading})` : ''}`],
          ...(currentEntity
            ? {
                proposedPatch: {
                  target: 'ontology-invariant',
                  payload: {
                    id: `inv-${toKebab(currentEntity)}-${toKebab(cleanLine).slice(0, 36)}`,
                    description: cleanLine.slice(0, 240),
                    severity: isHigh ? 'p0' : 'p1',
                    entity: currentEntity,
                  },
                },
              }
            : {}),
        });
      }
    }
  }
  return hypotheses;
}

function collectDocFiles(rootDir, docPaths = []) {
  const out = [];
  for (const raw of docPaths) {
    const abs = path.resolve(rootDir, raw);
    if (!fs.existsSync(abs)) throw new Error(`Doc source not found: '${raw}'.`);
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) throw new Error(`Security Error: Refusing symlinked doc source '${raw}'.`);
    if (st.isDirectory()) {
      for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
        if (entry.isSymbolicLink() || !entry.isFile()) continue;
        if (entry.name.endsWith('.md') || entry.name.endsWith('.txt')) {
          const fileAbs = path.join(abs, entry.name);
          if (isSafeWorkspaceFile(rootDir, fileAbs)) out.push(path.relative(rootDir, fileAbs).replace(/\\/g, '/'));
          if (out.length >= 50) break;
        }
      }
    } else if (isSafeWorkspaceFile(rootDir, abs)) {
      out.push(path.relative(rootDir, abs).replace(/\\/g, '/'));
    } else {
      throw new Error(`Security Error: Refusing unsafe doc file '${raw}' (symlink, outside workspace, or >1MB).`);
    }
  }
  return out;
}

function mergePatches(patches) {
  const entityMap = new Map();
  const actionMap = new Map();
  const seederMap = new Map();
  for (const p of patches) {
    for (const ent of p?.entities || []) {
      if (!entityMap.has(ent.id)) entityMap.set(ent.id, structuredClone(ent));
      else {
        const prev = entityMap.get(ent.id);
        prev.states = [...new Set([...(prev.states || []), ...(ent.states || [])])];
        prev.routes = [...new Set([...(prev.routes || []), ...(ent.routes || [])])];
        for (const pr of ent.properties || []) {
          if (!prev.properties.some((x) => x.name === pr.name)) prev.properties.push(pr);
        }
      }
    }
    for (const act of p?.actions || []) {
      if (!actionMap.has(act.id)) actionMap.set(act.id, structuredClone(act));
    }
    for (const sr of p?.environmentContract?.seederRecipes || []) {
      if (!seederMap.has(sr.entity)) seederMap.set(sr.entity, structuredClone(sr));
    }
  }
  const seederRecipes = [...seederMap.values()];
  return {
    entities: [...entityMap.values()],
    actions: [...actionMap.values()],
    ...(seederRecipes.length > 0 ? { environmentContract: { seederRecipes } } : {}),
  };
}

export function ingestDomainSources(
  rootDir = process.cwd(),
  {
    openapiPaths = [],
    docPaths = [],
    harPaths = [],
    tracePaths = [],
    scenarioId = '',
    emitTape = false,
    applyOntology = false,
    applyHypotheses = false,
    dryRun = false,
  } = {}
) {
  const sourcesProcessed = [];
  const patches = [];
  const hypotheses = [];
  const seenHypIds = new Set();
  const pushHyps = (list) => {
    for (const h of list || []) {
      if (h?.id && !seenHypIds.has(h.id)) {
        seenHypIds.add(h.id);
        hypotheses.push(h);
      }
    }
  };

  for (const rel of openapiPaths) {
    const abs = path.resolve(rootDir, rel);
    if (!isSafeWorkspaceFile(rootDir, abs)) {
      throw new Error(`Security Error: Refusing OpenAPI file '${rel}' (missing, symlink, outside workspace, or >1MB).`);
    }
    const spec = parseOpenApiDocument(fs.readFileSync(abs, 'utf8'), rel);
    const extracted = extractDomainFromOpenApi(spec, { sourceFile: rel });
    patches.push(extracted.ontologyPatch);
    pushHyps(extracted.hypotheses);
    sourcesProcessed.push({ kind: 'openapi', path: rel });
  }

  for (const docRel of collectDocFiles(rootDir, docPaths)) {
    const abs = path.resolve(rootDir, docRel);
    const extractedHyps = extractDomainFromMarkdown(fs.readFileSync(abs, 'utf8'), { sourceFile: docRel });
    pushHyps(extractedHyps);
    sourcesProcessed.push({ kind: 'docs', path: docRel });
  }

  const emittedTapes = [];
  for (const rel of harPaths) {
    const loaded = readSafeWorkspaceJson(rootDir, rel);
    if (!loaded.exists || loaded.parseError) throw new Error(loaded.parseError || `HAR file not found: '${rel}'.`);
    const trace = parseHarToWatchTrace(loaded.data);
    const dist = distillWatchTrace(rootDir, trace, { scenarioId, emitTape, dryRun });
    patches.push(dist.ontologyPatch);
    pushHyps(dist.hypotheses);
    if (dist.applied.tapePath) emittedTapes.push(dist.applied.tapePath);
    sourcesProcessed.push({ kind: 'har', path: rel });
  }

  for (const rel of tracePaths) {
    const loaded = readSafeWorkspaceJson(rootDir, rel);
    if (!loaded.exists || loaded.parseError) throw new Error(loaded.parseError || `Trace file not found: '${rel}'.`);
    const dist = distillWatchTrace(rootDir, loaded.data, { scenarioId, emitTape, dryRun });
    patches.push(dist.ontologyPatch);
    pushHyps(dist.hypotheses);
    if (dist.applied.tapePath) emittedTapes.push(dist.applied.tapePath);
    sourcesProcessed.push({ kind: 'trace', path: rel });
  }

  if (sourcesProcessed.length === 0) {
    throw new Error('Provide at least one source (--openapi, --docs, --har, or --trace).');
  }

  const ontologyPatch = mergePatches(patches);
  const applied = { ontology: null, hypothesesSaved: 0, tapes: emittedTapes };
  if (applyOntology && ontologyPatch.entities.length > 0) {
    applied.ontology = applyOntologyPatch(rootDir, ontologyPatch, { dryRun });
    if (!applied.ontology.ok) {
      return { ok: false, errors: applied.ontology.errors, sourcesProcessed, ontologyPatch, hypotheses };
    }
  }
  if (applyHypotheses && hypotheses.length > 0) {
    for (const h of hypotheses) {
      const res = addHypothesis(rootDir, h, { dryRun });
      if (res.ok) applied.hypothesesSaved += 1;
    }
  }

  const summary = {
    sources: sourcesProcessed.length,
    entities: ontologyPatch.entities.length,
    actions: ontologyPatch.actions.length,
    seederRecipes: ontologyPatch.environmentContract?.seederRecipes?.length || 0,
    hypotheses: hypotheses.length,
  };
  const digestLines = [
    `INGEST | sources=${summary.sources} entities=${summary.entities} actions=${summary.actions} seeders=${summary.seederRecipes} hypotheses=${summary.hypotheses}`,
    ...(ontologyPatch.entities.length ? [`ENT    | ${ontologyPatch.entities.slice(0, 6).map((e) => e.id).join(', ')}`] : []),
    ...(hypotheses.slice(0, 3).map((h) => `HYP    | [${h.priority.toUpperCase()}] ${h.id}: ${h.question}`)),
    ...(emittedTapes.length ? [`TAPES  | ${emittedTapes.join(', ')}`] : []),
  ];

  return {
    ok: true,
    sourcesProcessed,
    summary,
    digestText: capToTokens(digestLines.join('\n'), 400, 'inspect full JSON via --json'),
    ontologyPatch,
    hypotheses,
    applied,
  };
}
