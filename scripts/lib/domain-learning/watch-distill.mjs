/**
 * Watch Trace & HAR Distillation Engine (Slice 2A).
 * Converts passive Show-Me browser interactions, live engineer notes, and HAR/API traffic
 * into schema-valid observed Ontology entities/actions/seederRecipes, Hypotheses, and v1 Session Tapes.
 * Never persists raw secrets, tokens, passwords, or PII values.
 */
import { capToTokens } from '../cli-output.mjs';
import { applyOntologyPatch } from '../ontology/mutate.mjs';
import { addHypothesis } from './hypotheses-store.mjs';
import { assertNoSecretsInObject, writeSafeWorkspaceFile } from './secret-guard.mjs';

const STATIC_ASSET_RE = /\.(?:js|mjs|css|png|jpe?g|gif|svg|webp|woff2?|ttf|eot|ico|map)(?:$|\?)/i;
const PII_FIELD_RE = /(?:email|phone|mobile|ssn|first_?name|last_?name|full_?name|address|postal|zip|dob|birth|card|iban|account_?number|tax_?id)/i;
const SECRET_KEY_RE = /(?:pass(?:word|wd|code)?|secret|token|api[_-]?key|access[_-]?key|auth[_-]?token|cvv|cvc|private[_-]?key)/i;
const SAFE_PROP_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ENUM_STATE_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/i;
const UUID_SEG_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONGO_ID_RE = /^[0-9a-f]{24}$/i;
const NUMERIC_ID_RE = /^\d+$/;
const NON_RESOURCE_SEGMENTS = new Set(['api', 'v1', 'v2', 'v3', 'v4', 'rest', 'graphql', 'app', 'public', 'internal', '{id}']);
const VALID_TAPE_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

function toKebab(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}

function toPascal(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('') || 'Entity';
}

function singularize(word) {
  const w = String(word || '').trim();
  if (w.length <= 3) return w;
  if (/ies$/i.test(w)) return `${w.slice(0, -3)}y`;
  if (/(?:ches|shes|xes|sses)$/i.test(w)) return w.slice(0, -2);
  if (/s$/i.test(w) && !/(?:ss|us|is|status)$/i.test(w)) return w.slice(0, -1);
  return w;
}

export function normalizeApiPathPattern(rawUrl) {
  let pathname = '/';
  const s = String(rawUrl || '/').trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      pathname = new URL(s).pathname || '/';
    } catch {
      pathname = '/';
    }
  } else {
    pathname = s.split(/[?#]/)[0] || '/';
    if (!pathname.startsWith('/')) pathname = `/${pathname}`;
  }
  const segs = pathname.split('/').filter(Boolean).map((seg) => {
    if (UUID_SEG_RE.test(seg) || MONGO_ID_RE.test(seg) || NUMERIC_ID_RE.test(seg)) return '{id}';
    return seg;
  });
  return `/${segs.join('/')}`;
}

export function inferJsonShape(value) {
  const sample = Array.isArray(value) ? value[0] : value;
  if (!sample || typeof sample !== 'object' || Array.isArray(sample)) {
    return { properties: [], summary: '', stateHint: null };
  }
  const properties = [];
  const summaryParts = [];
  let stateHint = null;
  for (const key of Object.keys(sample).slice(0, 20)) {
    if (!SAFE_PROP_NAME_RE.test(key) || SECRET_KEY_RE.test(key)) continue;
    const val = sample[key];
    const kind = val === null ? 'null' : Array.isArray(val) ? 'array' : typeof val;
    const pii = PII_FIELD_RE.test(key);
    properties.push({ name: key, type: kind, ...(pii ? { pii: true } : {}) });
    if (summaryParts.length < 6) summaryParts.push(`${key}: ${kind}`);
    if (!pii && /^(?:status|state|stage|lifecycle)$/i.test(key) && typeof val === 'string' && ENUM_STATE_RE.test(val.trim())) {
      stateHint = val.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
    }
  }
  const summary = summaryParts.length > 0 ? `{ ${summaryParts.join(', ')} }` : '';
  return { properties, summary, stateHint };
}

function inferEntityFromPath(pathPattern) {
  const segs = String(pathPattern || '/').split('/').filter(Boolean);
  for (let i = segs.length - 1; i >= 0; i -= 1) {
    const clean = segs[i].toLowerCase();
    if (NON_RESOURCE_SEGMENTS.has(clean) || /^\{.*\}$/.test(clean)) continue;
    const pascal = toPascal(singularize(segs[i]));
    if (/^[A-Za-z][A-Za-z0-9_-]*$/.test(pascal)) return pascal;
  }
  return null;
}

export function parseHarToWatchTrace(harObj = {}) {
  const entries = Array.isArray(harObj?.log?.entries) ? harObj.log.entries : [];
  let baseUrl = '';
  const routes = new Set();
  const apiEvents = [];

  for (const entry of entries) {
    const req = entry?.request;
    const res = entry?.response;
    if (!req?.url || !req?.method) continue;
    const urlStr = String(req.url);
    if (STATIC_ASSET_RE.test(urlStr)) continue;
    let parsedUrl;
    try {
      parsedUrl = new URL(urlStr);
    } catch {
      continue;
    }
    if (!baseUrl && (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:')) {
      baseUrl = parsedUrl.origin;
    }
    const method = String(req.method || 'GET').toUpperCase();
    const status = Number(res?.status || 0);
    const mime = String(res?.content?.mimeType || '').toLowerCase();
    const pathPattern = normalizeApiPathPattern(urlStr);

    if (method === 'GET' && mime.includes('text/html')) {
      routes.add(parsedUrl.pathname || '/');
      continue;
    }
    const isJsonOrMutation = mime.includes('json') || pathPattern.startsWith('/api') || method !== 'GET';
    if (!isJsonOrMutation) continue;

    let reqShape = { properties: [], summary: '', stateHint: null };
    let resShape = { properties: [], summary: '', stateHint: null };
    try {
      if (req.postData?.text) reqShape = inferJsonShape(JSON.parse(req.postData.text));
    } catch { /* non-JSON body ignored */ }
    try {
      if (res?.content?.text) resShape = inferJsonShape(JSON.parse(res.content.text));
    } catch { /* non-JSON response ignored */ }

    const routeHint = req.headers?.find((h) => /^referer$/i.test(String(h?.name || '')))?.value;
    const pageRoute = routeHint ? normalizeApiPathPattern(routeHint) : '/';
    if (pageRoute && pageRoute !== '/') routes.add(pageRoute);

    apiEvents.push({
      method,
      pathPattern,
      status,
      route: pageRoute,
      requestShape: reqShape,
      responseShape: resShape,
    });
  }

  return {
    baseUrl: baseUrl || 'http://localhost:3000',
    persona: 'standard',
    startedAt: harObj?.log?.pages?.[0]?.startedDateTime || new Date().toISOString(),
    routes: [...routes],
    interactions: [],
    apiEvents,
    notes: [],
  };
}

function parseEngineerNote(noteObj, defaultEntity, defaultRoute) {
  const rawText = typeof noteObj === 'string' ? noteObj : String(noteObj?.text || '');
  const text = rawText.trim();
  if (!text) return null;
  const entity = (typeof noteObj === 'object' ? noteObj.entity : '') || defaultEntity || undefined;
  const route = (typeof noteObj === 'object' ? noteObj.route : '') || defaultRoute || '/';
  const kindOpt = typeof noteObj === 'object' ? noteObj.kind : '';

  const protectMatch = text.match(/^\/protect\s+(\S+)(?:\s+(.*))?$/i);
  if (protectMatch || kindOpt === 'protect') {
    const identifier = (protectMatch ? protectMatch[1] : text.split(/\s+/)[0]).slice(0, 128);
    const reason = (protectMatch ? protectMatch[2] : text) || 'Marked protected during Show-Me walkthrough';
    const targetEnt = entity || 'Application';
    return {
      id: `hyp-protect-${toKebab(identifier)}`.slice(0, 80),
      kind: 'env-contract',
      priority: 'p0',
      entity: targetEnt,
      route,
      source: 'show-me',
      claim: `Record '${identifier}' on ${targetEnt} must never be modified or deleted by tests.`,
      question: `Confirm protected record '${identifier}' (${reason}) in environmentContract?`,
      evidence: [`Engineer Show-Me note: ${text.slice(0, 200)}`],
      proposedPatch: {
        target: 'ontology-env-contract',
        payload: { protectedRecords: [{ entity: targetEnt, identifier, reason: reason.slice(0, 240) }] },
      },
    };
  }
  const cleanClaim = text.replace(/^\/(?:rule|quirk|safety)\s+/i, '').trim();
  if (text.toLowerCase().startsWith('/quirk ') || kindOpt === 'quirk') {
    return {
      id: `hyp-quirk-${toKebab(cleanClaim).slice(0, 56)}`,
      kind: 'env-contract',
      priority: 'p1',
      ...(entity ? { entity } : {}),
      route,
      source: 'show-me',
      claim: cleanClaim.slice(0, 400),
      question: `Save team override for route '${route}': ${cleanClaim.slice(0, 320)}?`,
      evidence: [`Engineer Show-Me note: ${cleanClaim.slice(0, 200)}`],
      proposedPatch: {
        target: 'override',
        payload: { topic: entity ? toKebab(entity) : 'domain-quirks', scopes: [`route:${route}`], rule: cleanClaim.slice(0, 350) },
      },
    };
  }
  const isSafety = text.toLowerCase().startsWith('/safety ') || kindOpt === 'safety';
  return {
    id: `hyp-note-${toKebab(cleanClaim).slice(0, 56)}`,
    kind: isSafety ? 'safety-rule' : 'invariant',
    priority: 'p1',
    ...(entity ? { entity } : {}),
    route,
    source: 'show-me',
    claim: cleanClaim.slice(0, 400),
    question: `Confirm ${isSafety ? 'safety rule' : 'domain rule'}: ${cleanClaim.slice(0, 320)}?`,
    evidence: [`Engineer Show-Me note: ${cleanClaim.slice(0, 200)}`],
  };
}

function buildDraftTapeFromTrace(trace, scenarioSlug, entityList) {
  const baseUrl = /^https?:\/\//i.test(String(trace.baseUrl || '')) ? String(trace.baseUrl) : 'http://localhost:3000';
  const compName = `${entityList[0]?.id || 'Workflow'}FlowComponent`;
  const steps = [];
  for (const item of Array.isArray(trace.interactions) ? trace.interactions : []) {
    const act = item?.action === 'type' ? 'fill' : item?.action === 'select' ? 'selectOption' : item?.action || 'click';
    const pageRoute = item?.route || trace.routes?.[0] || '/';
    if (act === 'goto') {
      steps.push({ stepIndex: steps.length + 1, intent: `Navigate to ${pageRoute}`, businessStep: `Navigate to ${pageRoute}`, pageRoute, action: 'goto', componentCandidate: compName, locatorContract: { strategy: 'url', value: pageRoute } });
    } else if (['click', 'fill', 'selectOption', 'press', 'check', 'uncheck'].includes(act)) {
      const label = String(item?.name || item?.label || item?.placeholder || item?.testId || 'Continue').slice(0, 120);
      const strategy = item?.testId ? 'getByTestId' : item?.role ? 'getByRole' : item?.label ? 'getByLabel' : 'getByText';
      const locatorContract = { strategy, ...(strategy === 'getByRole' ? { role: String(item.role || 'button') } : {}), value: strategy === 'getByTestId' ? String(item.testId) : label };
      steps.push({
        stepIndex: steps.length + 1, intent: `${act} ${label}`, businessStep: `Interact with ${label}`, pageRoute, action: act,
        ...(act === 'fill' || act === 'selectOption' ? { inputDataRef: 'WorkflowDataBuilder.defaultInput()' } : {}),
        ...(act === 'press' ? { key: String(item?.key || 'Enter') } : {}),
        componentCandidate: compName, locatorContract,
      });
    }
  }
  if (steps.length === 0) {
    const r = trace.routes?.[0] || '/';
    steps.push({ stepIndex: 1, intent: `Navigate to ${r}`, businessStep: `Open ${r}`, pageRoute: r, action: 'goto', componentCandidate: compName, locatorContract: { strategy: 'url', value: r } });
  }
  const seenNet = new Set();
  const networkContracts = [];
  for (const ev of Array.isArray(trace.apiEvents) ? trace.apiEvents : []) {
    const m = String(ev?.method || '').toUpperCase();
    const cleanPat = String(ev?.pathPattern || '/').replace(/\s+/g, '').replace(/\$\{/g, '');
    const key = `${m} ${cleanPat} ${ev?.status || 200}`;
    if (!VALID_TAPE_METHODS.has(m) || !cleanPat || seenNet.has(key)) continue;
    seenNet.add(key);
    networkContracts.push({ urlPattern: cleanPat, method: m, expectedStatus: Number(ev.status) || 200, ...(ev.responseShape?.summary ? { responseSchemaSummary: ev.responseShape.summary.slice(0, 220) } : {}) });
  }
  const personaRole = /^[a-z0-9_-]+$/.test(String(trace.persona || '')) ? trace.persona : 'standard';
  const authPath = trace.storageStatePath && /^\.auth\/[a-z0-9_-]+\.json$/.test(trace.storageStatePath) ? trace.storageStatePath : null;
  const finalRoute = steps[steps.length - 1]?.pageRoute || '/';
  return {
    schemaVersion: '1.0.0',
    scenarioId: scenarioSlug,
    title: `Show Me ${toPascal(scenarioSlug)} Flow`,
    charter: 'happy-path-baseline',
    tags: ['@p0', '@smoke'],
    recordedAt: trace.startedAt || new Date().toISOString(),
    baseUrl,
    persona: { role: personaRole, dataBuilderRef: 'UserBuilder.standardUser()', ...(authPath ? { storageStatePath: authPath } : {}) },
    preconditions: ['Captured during interactive engineer Show-Me walkthrough'],
    semanticSteps: steps,
    networkContracts,
    expectedStates: [{ description: `User arrives on ${finalRoute}`, businessStep: 'Verify resulting route state', assertionType: 'toHaveURL', targetComponent: compName, targetProperty: 'page', expectedValueRef: 'WorkflowDataBuilder.expectedRoute()' }],
  };
}

export function distillWatchTrace(
  rootDir = process.cwd(),
  trace = {},
  { scenarioId = '', applyOntology = false, applyHypotheses = false, emitTape = false, dryRun = false } = {}
) {
  assertNoSecretsInObject(trace, 'watch trace');
  const entityMap = new Map();
  const actionMap = new Map();
  const seederByEntity = new Map();
  const hypotheses = [];
  const seenHypIds = new Set();
  const pushHyp = (h) => {
    if (h && !seenHypIds.has(h.id)) {
      seenHypIds.add(h.id);
      hypotheses.push(h);
    }
  };

  const ensureEntity = (id, route = '/') => {
    if (!entityMap.has(id)) {
      entityMap.set(id, {
        id,
        name: id,
        description: `Observed domain entity ${id} discovered during Show-Me walkthrough.`,
        states: ['initial', 'active'],
        properties: [],
        routes: route ? [route] : ['/'],
        provenance: { confidence: 'observed', source: 'show-me', evidence: 'Inferred from live browser traffic/routes' },
      });
    } else if (route && !entityMap.get(id).routes.includes(route)) {
      entityMap.get(id).routes.push(route);
    }
    return entityMap.get(id);
  };

  for (const ev of Array.isArray(trace.apiEvents) ? trace.apiEvents : []) {
    const method = String(ev?.method || 'GET').toUpperCase();
    if (!VALID_TAPE_METHODS.has(method)) continue;
    const pathPattern = normalizeApiPathPattern(ev.pathPattern || ev.url || '/');
    const entId = inferEntityFromPath(pathPattern);
    if (!entId) continue;
    const ent = ensureEntity(entId, ev.route || '/');

    for (const shape of [ev.requestShape, ev.responseShape]) {
      for (const prop of shape?.properties || []) {
        if (!ent.properties.some((p) => p.name === prop.name)) ent.properties.push(prop);
      }
      if (shape?.stateHint && !ent.states.includes(shape.stateHint)) ent.states.push(shape.stateHint);
    }

    const verb = method === 'POST' ? 'create' : method === 'DELETE' ? 'delete' : method === 'GET' ? 'view' : 'update';
    const actId = `${verb}${entId}`;
    if (!actionMap.has(actId)) {
      actionMap.set(actId, {
        id: actId,
        name: `${toPascal(verb)} ${entId}`,
        targetEntity: entId,
        routes: ev.route ? [ev.route] : [],
        apiEndpoints: [{ method, pathPattern }],
        provenance: { confidence: 'observed', source: 'show-me', evidence: `${method} ${pathPattern}` },
      });
    } else {
      const existingAct = actionMap.get(actId);
      if (!existingAct.apiEndpoints.some((e) => e.method === method && e.pathPattern === pathPattern)) {
        existingAct.apiEndpoints.push({ method, pathPattern });
      }
    }

    if (method === 'POST' || method === 'DELETE') {
      const rec = seederByEntity.get(entId) || { entity: entId, notes: 'Observed during Show-Me API capture' };
      if (method === 'POST' && !rec.createEndpoint) rec.createEndpoint = { method, pathPattern };
      if (method === 'DELETE' && !rec.teardownEndpoint) rec.teardownEndpoint = { method, pathPattern };
      seederByEntity.set(entId, rec);
    }

    const status = Number(ev.status || 0);
    if (status === 403 || status === 400 || status === 409 || status === 422) {
      const invId = `inv-${toKebab(entId)}-${method.toLowerCase()}-${status}`;
      pushHyp({
        id: `hyp-${toKebab(entId)}-${method.toLowerCase()}-${status}`.slice(0, 80),
        kind: status === 403 ? 'persona-permission' : 'invariant',
        priority: status === 403 ? 'p0' : 'p1',
        entity: entId,
        action: actId,
        route: ev.route || '/',
        source: 'show-me',
        claim: `${method} ${pathPattern} returned HTTP ${status} during walkthrough.`,
        question: `Confirm ${status === 403 ? 'permission guard' : 'business rule'} enforced when ${method} ${pathPattern} returns HTTP ${status}?`,
        evidence: [`Observed ${method} ${pathPattern} -> HTTP ${status}`],
        proposedPatch: {
          target: 'ontology-invariant',
          payload: {
            id: invId,
            description: `${method} ${pathPattern} enforces rule (HTTP ${status} boundary).`,
            severity: status === 403 ? 'p0' : 'p1',
            entity: entId,
            action: actId,
            enforcedBy: { apiEndpoints: [`${method} ${pathPattern}`] },
          },
        },
      });
    } else if (status >= 500) {
      pushHyp({
        id: `hyp-5xx-${toKebab(entId)}-${method.toLowerCase()}`.slice(0, 80),
        kind: 'defect-or-feature',
        priority: 'p0',
        entity: entId,
        action: actId,
        route: ev.route || '/',
        source: 'show-me',
        claim: `${method} ${pathPattern} failed with HTTP ${status} during Show-Me walkthrough.`,
        question: `Confirm whether HTTP ${status} on ${method} ${pathPattern} is an application defect?`,
        evidence: [`Observed ${method} ${pathPattern} -> HTTP ${status}`],
      });
    }
  }

  for (const r of Array.isArray(trace.routes) ? trace.routes : []) {
    if (r && r !== '/' && entityMap.size === 0) {
      const entId = inferEntityFromPath(r);
      if (entId) ensureEntity(entId, r);
    }
  }

  const defaultEntity = [...entityMap.keys()][0] || '';
  const defaultRoute = trace.routes?.[0] || '/';
  for (const n of Array.isArray(trace.notes) ? trace.notes : []) {
    const h = parseEngineerNote(n, defaultEntity, defaultRoute);
    if (h) pushHyp(h);
  }

  const entities = [...entityMap.values()];
  const actions = [...actionMap.values()];
  const seederRecipes = [...seederByEntity.values()].filter((r) => r.createEndpoint);
  const ontologyPatch = {
    entities,
    actions,
    ...(seederRecipes.length > 0 ? { environmentContract: { seederRecipes } } : {}),
  };

  const applied = { ontology: null, hypothesesSaved: 0, tapePath: null };
  if (applyOntology && entities.length > 0) {
    applied.ontology = applyOntologyPatch(rootDir, ontologyPatch, { dryRun });
  }
  if (applyHypotheses && hypotheses.length > 0) {
    for (const h of hypotheses) {
      const res = addHypothesis(rootDir, h, { dryRun });
      if (res.ok) applied.hypothesesSaved += 1;
    }
  }

  let draftTape = null;
  if (emitTape) {
    const slug = toKebab(scenarioId || `show-me-${entities[0]?.id || 'flow'}`);
    draftTape = buildDraftTapeFromTrace(trace, slug, entities);
    const tapeRel = `.exploratory/tapes/${slug}.json`;
    if (!dryRun) writeSafeWorkspaceFile(rootDir, tapeRel, `${JSON.stringify(draftTape, null, 2)}\n`, tapeRel);
    applied.tapePath = tapeRel;
  }

  const summary = {
    entities: entities.length,
    actions: actions.length,
    seederRecipes: seederRecipes.length,
    hypotheses: hypotheses.length,
    routes: (trace.routes || []).length,
    apiEvents: (trace.apiEvents || []).length,
  };
  const digestLines = [
    `WATCH  | entities=${summary.entities} actions=${summary.actions} seeders=${summary.seederRecipes} hypotheses=${summary.hypotheses}`,
    ...(entities.length ? [`ENT    | ${entities.slice(0, 6).map((e) => `${e.id}(${e.properties.length}p)`).join(', ')}`] : []),
    ...(hypotheses.slice(0, 3).map((h) => `HYP    | [${h.priority.toUpperCase()}] ${h.id}: ${h.question}`)),
    ...(applied.tapePath ? [`TAPE   | ${applied.tapePath}`] : []),
  ];

  return {
    summary,
    digestText: capToTokens(digestLines.join('\n'), 400, 'inspect full JSON via --json'),
    ontologyPatch,
    hypotheses,
    seederRecipes,
    draftTape,
    applied,
  };
}
