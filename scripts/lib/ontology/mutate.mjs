/**
 * Operational QE Ontology — Deterministic Patch / Upsert Engine.
 * Safely creates or mutates `.agents/domain/ontology.json` with secret hygiene,
 * prototype-pollution checks, and pre-write schema/referential validation.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ONTOLOGY_REL_PATH, assertSafeWorkspaceWriteTarget, loadOntology } from './core.mjs';
import { validateOntology } from './validate.mjs';
import { assertNoSecretsInObject } from '../domain-learning/secret-guard.mjs';

function uniqueStrings(existing = [], incoming = []) {
  return [...new Set([...(Array.isArray(existing) ? existing : []), ...(Array.isArray(incoming) ? incoming : [])].filter((v) => typeof v === 'string' && v.trim()))];
}

function mergeArrayByKey(existing = [], incoming = [], keyFn, mergeItem) {
  const out = Array.isArray(existing) ? existing.map((x) => structuredClone(x)) : [];
  const indexByKey = new Map();
  out.forEach((item, idx) => {
    const k = keyFn(item);
    if (k) indexByKey.set(k, idx);
  });
  for (const raw of Array.isArray(incoming) ? incoming : []) {
    if (!raw || typeof raw !== 'object') continue;
    const item = structuredClone(raw);
    const k = keyFn(item);
    if (k && indexByKey.has(k)) {
      const idx = indexByKey.get(k);
      out[idx] = mergeItem(out[idx], item);
    } else {
      if (k) indexByKey.set(k, out.length);
      out.push(item);
    }
  }
  return out;
}

function mergeEntity(prev, next) {
  const merged = { ...prev, ...next };
  if (prev.states || next.states) merged.states = uniqueStrings(prev.states, next.states);
  if (prev.routes || next.routes) merged.routes = uniqueStrings(prev.routes, next.routes);
  if (prev.components || next.components) merged.components = uniqueStrings(prev.components, next.components);
  if (prev.dataBuilders || next.dataBuilders) merged.dataBuilders = uniqueStrings(prev.dataBuilders, next.dataBuilders);
  if (prev.properties || next.properties) {
    merged.properties = mergeArrayByKey(prev.properties, next.properties, (p) => p?.name, (a, b) => ({ ...a, ...b }));
  }
  if (prev.transitions || next.transitions) {
    merged.transitions = mergeArrayByKey(
      prev.transitions,
      next.transitions,
      (t) => (t?.from && t?.to && t?.viaAction ? `${t.from}->${t.to}:${t.viaAction}` : null),
      (a, b) => ({ ...a, ...b })
    );
  }
  return merged;
}

function mergeAction(prev, next) {
  const merged = { ...prev, ...next };
  if (prev.actorPersonas || next.actorPersonas) merged.actorPersonas = uniqueStrings(prev.actorPersonas, next.actorPersonas);
  if (prev.mutatesEntities || next.mutatesEntities) merged.mutatesEntities = uniqueStrings(prev.mutatesEntities, next.mutatesEntities);
  if (prev.routes || next.routes) merged.routes = uniqueStrings(prev.routes, next.routes);
  if (prev.components || next.components) merged.components = uniqueStrings(prev.components, next.components);
  if (prev.apiEndpoints || next.apiEndpoints) {
    merged.apiEndpoints = mergeArrayByKey(
      prev.apiEndpoints,
      next.apiEndpoints,
      (e) => (e?.method && e?.pathPattern ? `${e.method} ${e.pathPattern}` : null),
      (a, b) => ({ ...a, ...b })
    );
  }
  return merged;
}

function mergeEnvironmentContract(prev = {}, next = {}) {
  const merged = { ...prev, ...next };
  if (prev.syntheticData || next.syntheticData) {
    merged.syntheticData = { ...(prev.syntheticData || {}), ...(next.syntheticData || {}) };
  }
  if (prev.protectedRecords || next.protectedRecords) {
    merged.protectedRecords = mergeArrayByKey(
      prev.protectedRecords,
      next.protectedRecords,
      (r) => (r?.entity && r?.identifier ? `${r.entity}::${r.identifier}` : null),
      (a, b) => ({ ...a, ...b })
    );
  }
  if (prev.personaMatrix || next.personaMatrix) {
    merged.personaMatrix = mergeArrayByKey(
      prev.personaMatrix,
      next.personaMatrix,
      (p) => p?.persona,
      (a, b) => ({
        ...a,
        ...b,
        ...(a.allowedActions || b.allowedActions ? { allowedActions: uniqueStrings(a.allowedActions, b.allowedActions) } : {}),
        ...(a.deniedActions || b.deniedActions ? { deniedActions: uniqueStrings(a.deniedActions, b.deniedActions) } : {}),
        ...(a.preconditions || b.preconditions ? { preconditions: uniqueStrings(a.preconditions, b.preconditions) } : {}),
      })
    );
  }
  if (prev.seederRecipes || next.seederRecipes) {
    merged.seederRecipes = mergeArrayByKey(
      prev.seederRecipes,
      next.seederRecipes,
      (r) => r?.entity,
      (a, b) => ({ ...a, ...b })
    );
  }
  return merged;
}

function inferDomainSlug(rootDir) {
  const memPath = path.join(rootDir, '.agents/domain/domain-memory.md');
  if (fs.existsSync(memPath)) {
    try {
      const mem = fs.readFileSync(memPath, 'utf8');
      const m = mem.match(/\*\*Application Name:\*\*\s*(.+)/i) || mem.match(/\*\*App Name:\*\*\s*(.+)/i);
      if (m) {
        const slug = m[1].replace(/\([^)]*\)/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        if (slug) return slug;
      }
    } catch {
      /* fallback */
    }
  }
  return 'target-domain';
}

export function applyOntologyPatch(
  rootDir = process.cwd(),
  patch = {},
  { dryRun = false, checkSrcSymbols = false, createIfMissing = true } = {}
) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return { ok: false, errors: ['Ontology patch must be a JSON object.'], warnings: [] };
  }
  try {
    assertNoSecretsInObject(patch, 'ontology patch');
  } catch (err) {
    return { ok: false, errors: [err.message], warnings: [] };
  }

  const loaded = loadOntology(rootDir);
  if (loaded.parseError) {
    return { ok: false, errors: [loaded.parseError], warnings: [] };
  }
  if (!loaded.exists && !createIfMissing) {
    return { ok: false, errors: [`Missing ${ONTOLOGY_REL_PATH}.`], warnings: [] };
  }

  const today = new Date().toISOString().slice(0, 10);
  const base = loaded.exists && loaded.ontology
    ? structuredClone(loaded.ontology)
    : {
        schemaVersion: '1.0.0',
        domain: inferDomainSlug(rootDir),
        description: 'Operational QE Ontology learned through exploration and engineer confirmation.',
        lastVerified: today,
        entities: [],
        links: [],
        actions: [],
        invariants: [],
      };

  if (typeof patch.domain === 'string' && patch.domain.trim()) base.domain = patch.domain.trim();
  if (typeof patch.description === 'string' && patch.description.trim()) base.description = patch.description.trim();
  base.lastVerified = typeof patch.lastVerified === 'string' ? patch.lastVerified : today;

  if (Array.isArray(patch.entities)) {
    base.entities = mergeArrayByKey(base.entities, patch.entities, (e) => e?.id, mergeEntity);
  }
  if (Array.isArray(patch.links)) {
    base.links = mergeArrayByKey(base.links, patch.links, (l) => l?.id, (a, b) => ({ ...a, ...b }));
  }
  if (Array.isArray(patch.actions)) {
    base.actions = mergeArrayByKey(base.actions, patch.actions, (a) => a?.id, mergeAction);
  }
  if (Array.isArray(patch.invariants)) {
    base.invariants = mergeArrayByKey(base.invariants, patch.invariants, (i) => i?.id, (a, b) => ({ ...a, ...b }));
  }
  if (Array.isArray(patch.transitions)) {
    for (const tr of patch.transitions) {
      if (!tr || typeof tr !== 'object' || !tr.entity) {
        return { ok: false, errors: ['Each patch.transitions entry requires entity, from, to, and viaAction.'], warnings: [] };
      }
      const ent = (base.entities || []).find((e) => e.id === tr.entity);
      if (!ent) {
        return { ok: false, errors: [`patch.transitions references unknown entity '${tr.entity}'.`], warnings: [] };
      }
      const cleanTr = {
        from: tr.from,
        to: tr.to,
        viaAction: tr.viaAction,
        ...(tr.guard !== undefined ? { guard: tr.guard } : {}),
        ...(tr.provenance !== undefined ? { provenance: tr.provenance } : {}),
      };
      ent.transitions = mergeArrayByKey(
        ent.transitions,
        [cleanTr],
        (t) => (t?.from && t?.to && t?.viaAction ? `${t.from}->${t.to}:${t.viaAction}` : null),
        (a, b) => ({ ...a, ...b })
      );
      ent.states = uniqueStrings(ent.states, [tr.from, tr.to]);
    }
  }
  if (patch.environmentContract && typeof patch.environmentContract === 'object') {
    base.environmentContract = mergeEnvironmentContract(base.environmentContract, patch.environmentContract);
  }

  const validation = validateOntology(base, { rootDir, checkSrcSymbols });
  if (!validation.valid) {
    return { ok: false, errors: validation.errors, warnings: validation.warnings, ontology: base };
  }

  const targetAbs = assertSafeWorkspaceWriteTarget(rootDir, path.join(rootDir, ONTOLOGY_REL_PATH), ONTOLOGY_REL_PATH);
  if (!dryRun) {
    fs.mkdirSync(path.dirname(targetAbs), { recursive: true });
    fs.writeFileSync(targetAbs, `${JSON.stringify(base, null, 2)}\n`, 'utf8');
  }

  return {
    ok: true,
    written: !dryRun,
    dryRun,
    path: ONTOLOGY_REL_PATH,
    ontology: base,
    warnings: validation.warnings,
    summary: {
      entities: base.entities.length,
      links: base.links.length,
      actions: base.actions.length,
      invariants: base.invariants.length,
    },
  };
}
