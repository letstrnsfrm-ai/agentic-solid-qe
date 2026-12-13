/**
 * Domain Hypotheses & Engineer Interview Ledger (`.agents/domain/hypotheses.json`).
 * Tracks unverified domain claims, contradictions, and open engineer questions
 * with deterministic promotion to ontology.json, .agents/overrides/, safety-policy.json, or defects/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { capToTokens } from '../cli-output.mjs';
import { applyOntologyPatch } from '../ontology/mutate.mjs';
import { appendTeamOverride } from './override-writer.mjs';
import { updateSafetyPolicy } from './safety-policy.mjs';
import {
  FORBIDDEN_PROTO_KEYS,
  assertNoSecretsInObject,
  assertNoSecretsInText,
  readSafeWorkspaceJson,
  writeSafeWorkspaceFile,
} from './secret-guard.mjs';

function findExistingDefect(rootDir, hyp) {
  try {
    const dir = path.join(rootDir, 'defects');
    if (!fs.existsSync(dir)) return '';
    const claim = String(hyp.claim || '').trim().toLowerCase();
    for (const name of fs.readdirSync(dir)) {
      if (!/^DEFECT-.*\.md$/.test(name) || name === `DEFECT-${hyp.id}.md`) continue;
      const text = fs.readFileSync(path.join(dir, name), 'utf8').toLowerCase();
      if (text.includes(`\`${String(hyp.id).toLowerCase()}\``) || (claim.length >= 12 && text.includes(claim))) {
        return `defects/${name}`;
      }
    }
  } catch {
    /* fall through to creating a new defect */
  }
  return '';
}

export const HYPOTHESES_REL_PATH = '.agents/domain/hypotheses.json';

export const VALID_HYPOTHESIS_KINDS = new Set([
  'entity',
  'state',
  'transition',
  'action',
  'invariant',
  'persona-permission',
  'env-contract',
  'safety-rule',
  'defect-or-feature',
]);
export const VALID_HYPOTHESIS_STATUSES = new Set(['open', 'confirmed', 'rejected', 'disputed', 'deferred']);
export const VALID_HYPOTHESIS_PRIORITIES = new Set(['p0', 'p1', 'p2']);
export const VALID_HYPOTHESIS_SOURCES = new Set(['show-me', 'probe', 'openapi', 'docs', 'source-scan', 'triage', 'heal', 'human']);
export const VALID_RESOLUTIONS = new Set(['confirm', 'reject', 'defect', 'override', 'dispute', 'defer']);
export const VALID_PATCH_TARGETS = new Set([
  'ontology-entity',
  'ontology-action',
  'ontology-transition',
  'ontology-invariant',
  'ontology-env-contract',
  'override',
  'safety-policy',
]);

const HYP_ID_RE = /^[a-z0-9][a-z0-9-]{2,80}$/;
const ENT_ID_RE = /^[A-Za-z][A-Za-z0-9_-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PRIORITY_RANK = { p0: 0, p1: 1, p2: 2 };
const STATUS_RANK = { disputed: 0, open: 1, deferred: 2, confirmed: 3, rejected: 4 };

const VALID_ROOT_KEYS = new Set(['schemaVersion', 'updatedAt', 'hypotheses']);
const VALID_ITEM_KEYS = new Set([
  'id',
  'kind',
  'status',
  'priority',
  'claim',
  'question',
  'source',
  'entity',
  'action',
  'route',
  'evidence',
  'proposedPatch',
  'createdAt',
  'resolvedAt',
  'resolvedBy',
  'resolution',
  'resolutionNote',
]);

function checkAllowedKeys(obj, allowed, label, errors) {
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) errors.push(`${label} Forbidden prototype key '${k}'.`);
    else if (!allowed.has(k)) errors.push(`${label} Unknown property '${k}'.`);
  }
}

export function slugifyHypothesisId({ entity = '', kind = 'rule', claim = '' } = {}) {
  const base = [entity, kind, claim]
    .filter(Boolean)
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  const full = base.startsWith('hyp-') ? base : `hyp-${base || 'domain-claim'}`;
  return full.slice(0, 80).replace(/-+$/g, '');
}

export function validateHypothesesDoc(doc) {
  const errors = [];
  const warnings = [];
  const label = `[${HYPOTHESES_REL_PATH}]`;
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { valid: false, errors: [`${label} Root must be a JSON object.`], warnings };
  }
  checkAllowedKeys(doc, VALID_ROOT_KEYS, label, errors);
  try {
    assertNoSecretsInObject(doc, HYPOTHESES_REL_PATH);
  } catch (err) {
    errors.push(`${label} ${err.message}`);
  }
  if (doc.schemaVersion !== '1.0.0') errors.push(`${label} Unsupported schemaVersion '${doc.schemaVersion}'.`);
  if (doc.updatedAt !== undefined && (typeof doc.updatedAt !== 'string' || !DATE_RE.test(doc.updatedAt))) {
    errors.push(`${label} Invalid updatedAt '${doc.updatedAt}'. Expected YYYY-MM-DD.`);
  }
  if (!Array.isArray(doc.hypotheses)) {
    errors.push(`${label} 'hypotheses' must be an array.`);
    return { valid: false, errors, warnings };
  }

  const seenIds = new Set();
  doc.hypotheses.forEach((h, idx) => {
    const hLabel = `${label} hypotheses[${idx}]`;
    if (!h || typeof h !== 'object' || Array.isArray(h)) {
      errors.push(`${hLabel} must be an object.`);
      return;
    }
    checkAllowedKeys(h, VALID_ITEM_KEYS, hLabel, errors);
    if (typeof h.id !== 'string' || !HYP_ID_RE.test(h.id)) {
      errors.push(`${hLabel}.id '${h.id}' must match ^[a-z0-9][a-z0-9-]{2,80}$.`);
    } else if (seenIds.has(h.id)) {
      errors.push(`${hLabel}.id '${h.id}' is duplicated.`);
    } else {
      seenIds.add(h.id);
    }
    if (!VALID_HYPOTHESIS_KINDS.has(h.kind)) errors.push(`${hLabel}.kind '${h.kind}' is invalid.`);
    if (!VALID_HYPOTHESIS_STATUSES.has(h.status)) errors.push(`${hLabel}.status '${h.status}' is invalid.`);
    if (!VALID_HYPOTHESIS_PRIORITIES.has(h.priority)) errors.push(`${hLabel}.priority '${h.priority}' must be p0, p1, or p2.`);
    if (typeof h.claim !== 'string' || h.claim.trim().length < 5 || h.claim.length > 400) {
      errors.push(`${hLabel}.claim must be 5..400 characters.`);
    }
    if (typeof h.question !== 'string' || h.question.trim().length < 5 || h.question.length > 400) {
      errors.push(`${hLabel}.question must be 5..400 characters.`);
    }
    if (!VALID_HYPOTHESIS_SOURCES.has(h.source)) errors.push(`${hLabel}.source '${h.source}' is invalid.`);
    if (h.entity !== undefined && (typeof h.entity !== 'string' || !ENT_ID_RE.test(h.entity))) {
      errors.push(`${hLabel}.entity '${h.entity}' is invalid.`);
    }
    if (h.action !== undefined && (typeof h.action !== 'string' || !ENT_ID_RE.test(h.action))) {
      errors.push(`${hLabel}.action '${h.action}' is invalid.`);
    }
    if (h.route !== undefined && (typeof h.route !== 'string' || !h.route.startsWith('/'))) {
      errors.push(`${hLabel}.route '${h.route}' must start with '/'.`);
    }
    if (h.evidence !== undefined && (!Array.isArray(h.evidence) || h.evidence.some((e) => typeof e !== 'string' || !e.trim() || e.length > 300))) {
      errors.push(`${hLabel}.evidence must be an array of non-empty strings (<= 300 chars).`);
    }
    if (h.proposedPatch !== undefined) {
      if (!h.proposedPatch || typeof h.proposedPatch !== 'object' || Array.isArray(h.proposedPatch)) {
        errors.push(`${hLabel}.proposedPatch must be an object.`);
      } else {
        if (!VALID_PATCH_TARGETS.has(h.proposedPatch.target)) {
          errors.push(`${hLabel}.proposedPatch.target '${h.proposedPatch.target}' is invalid.`);
        }
        if (!h.proposedPatch.payload || typeof h.proposedPatch.payload !== 'object' || Array.isArray(h.proposedPatch.payload)) {
          errors.push(`${hLabel}.proposedPatch.payload must be an object.`);
        }
      }
    }
    if (h.resolution !== undefined && !VALID_RESOLUTIONS.has(h.resolution)) {
      errors.push(`${hLabel}.resolution '${h.resolution}' is invalid.`);
    }
  });
  return { valid: errors.length === 0, errors, warnings };
}

export function loadHypotheses(rootDir = process.cwd()) {
  const res = readSafeWorkspaceJson(rootDir, HYPOTHESES_REL_PATH);
  return { exists: res.exists, path: HYPOTHESES_REL_PATH, doc: res.data, parseError: res.parseError };
}

export function addHypothesis(rootDir = process.cwd(), input = {}, { dryRun = false } = {}) {
  assertNoSecretsInObject(input, 'hypothesis');
  const loaded = loadHypotheses(rootDir);
  if (loaded.parseError) return { ok: false, errors: [loaded.parseError] };
  const today = new Date().toISOString().slice(0, 10);
  const doc = loaded.exists && loaded.doc
    ? structuredClone(loaded.doc)
    : { schemaVersion: '1.0.0', updatedAt: today, hypotheses: [] };

  const id = input.id ? String(input.id).trim() : slugifyHypothesisId(input);
  const evList = Array.isArray(input.evidence)
    ? input.evidence.map((e) => String(e).trim()).filter(Boolean)
    : input.evidence
      ? [String(input.evidence).trim()]
      : [];

  const rawSource = String(input.source || 'probe').trim();
  let normalizedSource = rawSource || 'probe';
  let sourceCoerced = null;
  if (!VALID_HYPOTHESIS_SOURCES.has(normalizedSource)) {
    sourceCoerced = { from: normalizedSource, to: 'human' };
    normalizedSource = 'human';
    evList.push(`Source: ${sourceCoerced.from}`.slice(0, 300));
  }

  const existingIdx = doc.hypotheses.findIndex((h) => h.id === id);
  let merged = false;
  let item;

  if (existingIdx >= 0) {
    merged = true;
    const prev = doc.hypotheses[existingIdx];
    const nextPriority = PRIORITY_RANK[input.priority] < PRIORITY_RANK[prev.priority] ? input.priority : prev.priority;
    const nextStatus = prev.status === 'confirmed' && input.status === 'disputed' ? 'disputed' : input.status || prev.status;
    item = {
      ...prev,
      ...(input.claim ? { claim: String(input.claim).trim() } : {}),
      ...(input.question ? { question: String(input.question).trim() } : {}),
      ...(input.proposedPatch ? { proposedPatch: input.proposedPatch } : {}),
      priority: nextPriority,
      status: nextStatus,
      evidence: [...new Set([...(prev.evidence || []), ...evList])],
    };
    doc.hypotheses[existingIdx] = item;
  } else {
    item = {
      id,
      kind: input.kind || 'invariant',
      status: input.status || 'open',
      priority: input.priority || 'p1',
      claim: String(input.claim || '').trim(),
      question: String(input.question || '').trim(),
      source: normalizedSource,
      ...(input.entity ? { entity: String(input.entity).trim() } : {}),
      ...(input.action ? { action: String(input.action).trim() } : {}),
      ...(input.route ? { route: String(input.route).trim() } : {}),
      ...(evList.length > 0 ? { evidence: [...new Set(evList)] } : {}),
      ...(input.proposedPatch ? { proposedPatch: input.proposedPatch } : {}),
      createdAt: today,
    };
    doc.hypotheses.push(item);
  }
  doc.updatedAt = today;

  const check = validateHypothesesDoc(doc);
  if (!check.valid) return { ok: false, errors: check.errors };
  if (!dryRun) {
    writeSafeWorkspaceFile(rootDir, HYPOTHESES_REL_PATH, `${JSON.stringify(doc, null, 2)}\n`, HYPOTHESES_REL_PATH);
  }
  return {
    ok: true,
    written: !dryRun,
    dryRun,
    merged,
    ...(sourceCoerced ? { sourceCoerced } : {}),
    hypothesis: item,
    path: HYPOTHESES_REL_PATH,
  };
}

export function buildInterviewQueue(rootDir = process.cwd(), { limit = 5, entity = '', route = '', includeDeferred = false } = {}) {
  const loaded = loadHypotheses(rootDir);
  if (!loaded.exists || !loaded.doc) {
    return { exists: loaded.exists, totalOpen: 0, totalDisputed: 0, items: [], compactText: 'HYPOTH | none (0 open, 0 disputed)' };
  }
  const all = Array.isArray(loaded.doc.hypotheses) ? loaded.doc.hypotheses : [];
  const totalOpen = all.filter((h) => h.status === 'open').length;
  const totalDisputed = all.filter((h) => h.status === 'disputed').length;

  const filtered = all
    .filter((h) => h.status === 'disputed' || h.status === 'open' || (includeDeferred && h.status === 'deferred'))
    .filter((h) => !entity || String(h.entity || '').toLowerCase() === String(entity).toLowerCase())
    .filter((h) => !route || String(h.route || '').toLowerCase().includes(String(route).toLowerCase()))
    .sort((a, b) => {
      const sDiff = (STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9);
      if (sDiff !== 0) return sDiff;
      const pDiff = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
      if (pDiff !== 0) return pDiff;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || a.id.localeCompare(b.id);
    });

  const items = filtered.slice(0, Math.max(1, limit));
  const lines = [`HYPOTH | open=${totalOpen} disputed=${totalDisputed} showing=${items.length}/${filtered.length}`];
  items.forEach((h, idx) => {
    const scopeTag = [h.entity, h.route].filter(Boolean).join('@');
    lines.push(`${idx + 1}. [${h.status.toUpperCase()} ${h.priority.toUpperCase()}] ${h.id}${scopeTag ? ` (${scopeTag})` : ''}`);
    lines.push(`   Q: ${h.question}`);
    lines.push(`   DO: npx cortex learn hypotheses resolve ${h.id} --decision confirm|override|defect|reject`);
  });

  return {
    exists: true,
    totalOpen,
    totalDisputed,
    items,
    compactText: capToTokens(lines.join('\n'), 400, 'narrow --entity/--route or --limit'),
  };
}

function attachConfirmedProvenance(payload, hyp, by, today) {
  const next = structuredClone(payload);
  const src = hyp.source === 'heal' ? 'triage' : hyp.source;
  const evSummary = Array.isArray(hyp.evidence) && hyp.evidence.length > 0 ? hyp.evidence.join('; ').slice(0, 300) : undefined;
  next.provenance = {
    confidence: 'confirmed',
    source: src,
    verifiedBy: String(by || 'engineer').slice(0, 64),
    verifiedAt: today,
    ...(evSummary ? { evidence: evSummary } : {}),
  };
  return next;
}

export function resolveHypothesis(
  rootDir = process.cwd(),
  { id, decision, note = '', by = 'engineer', topic = '', scope = '', apply = true, dryRun = false } = {}
) {
  if (!VALID_RESOLUTIONS.has(decision)) {
    return { ok: false, errors: [`Invalid decision '${decision}'. Use confirm, reject, override, defect, dispute, or defer.`] };
  }
  assertNoSecretsInText(note, 'resolution note');
  assertNoSecretsInText(by, 'resolvedBy');
  if (topic) assertNoSecretsInText(topic, 'override topic');
  if (scope) assertNoSecretsInText(scope, 'override scope');

  const loaded = loadHypotheses(rootDir);
  if (loaded.parseError) return { ok: false, errors: [loaded.parseError] };
  if (!loaded.exists || !loaded.doc) return { ok: false, errors: [`No ${HYPOTHESES_REL_PATH} found.`] };

  const doc = structuredClone(loaded.doc);
  let idx = doc.hypotheses.findIndex((h) => h.id === id);
  if (idx < 0 && id) {
    const prefixMatches = doc.hypotheses
      .map((h, i) => ({ id: h.id, i }))
      .filter((entry) => entry.id.startsWith(id));
    if (prefixMatches.length === 1) {
      idx = prefixMatches[0].i;
    } else if (prefixMatches.length > 1) {
      return {
        ok: false,
        errors: [
          `Ambiguous hypothesis prefix '${id}' matches ${prefixMatches.length} IDs: ${prefixMatches.map((m) => m.id).join(', ')}. Provide a longer prefix.`,
        ],
      };
    }
  }
  if (idx < 0) return { ok: false, errors: [`Hypothesis '${id}' not found in ${HYPOTHESES_REL_PATH}.`] };

  const today = new Date().toISOString().slice(0, 10);
  const hyp = doc.hypotheses[idx];
  const cleanNote = String(note || '').trim();
  const cleanBy = String(by || 'engineer').trim().slice(0, 64) || 'engineer';
  let appliedEffect = null;

  if (decision === 'confirm') {
    if (apply && hyp.proposedPatch) {
      const { target, payload } = hyp.proposedPatch;
      if (target.startsWith('ontology-')) {
        const p = target === 'ontology-env-contract' ? payload : attachConfirmedProvenance(payload, hyp, cleanBy, today);
        const patchMap = {
          'ontology-entity': { entities: [p] },
          'ontology-action': { actions: [p] },
          'ontology-transition': { transitions: [p] },
          'ontology-invariant': { invariants: [p] },
          'ontology-env-contract': { environmentContract: p },
        };
        const res = applyOntologyPatch(rootDir, patchMap[target], { dryRun });
        if (!res.ok) return { ok: false, errors: res.errors, appliedEffect: res };
        appliedEffect = { target, path: res.path, written: res.written };
      } else if (target === 'override') {
        const res = appendTeamOverride(rootDir, {
          topic: payload.topic || topic || 'domain-quirks',
          scopes: payload.scopes || payload.scope || (scope || (hyp.route ? `route:${hyp.route}` : 'global')),
          rule: payload.rule || cleanNote || hyp.claim,
          owner: cleanBy,
          lastVerified: today,
          dryRun,
        });
        if (!res.ok) return { ok: false, errors: [res.error], appliedEffect: res };
        appliedEffect = { target, path: res.path, written: res.written };
      } else if (target === 'safety-policy') {
        const res = updateSafetyPolicy(rootDir, payload, { dryRun });
        if (!res.ok) return { ok: false, errors: res.errors, appliedEffect: res };
        appliedEffect = { target, path: res.path, written: res.written };
      }
    }
    hyp.status = 'confirmed';
    hyp.resolution = 'confirm';
  } else if (decision === 'override') {
    const derivedTopic = topic || (hyp.entity ? hyp.entity.toLowerCase().replace(/[^a-z0-9-]+/g, '-') : 'domain-quirks');
    const derivedScope = scope || (hyp.route ? `route:${hyp.route}` : 'global');
    const res = appendTeamOverride(rootDir, {
      topic: derivedTopic,
      scopes: derivedScope,
      rule: cleanNote || hyp.claim,
      owner: cleanBy,
      lastVerified: today,
      dryRun,
    });
    if (!res.ok) return { ok: false, errors: [res.error], appliedEffect: res };
    appliedEffect = { target: 'override', path: res.path, written: res.written };
    hyp.status = 'confirmed';
    hyp.resolution = 'override';
  } else if (decision === 'defect') {
    const defectRel = `defects/DEFECT-${hyp.id}.md`;
    const body = [
      `# DEFECT-${hyp.id}: ${hyp.claim}`,
      '',
      `- **Source:** Hypothesis \`${hyp.id}\` (${hyp.source})`,
      `- **Priority:** \`${hyp.priority.toUpperCase()}\``,
      `- **Entity / Route:** ${[hyp.entity, hyp.route].filter(Boolean).join(' · ') || '_unspecified_'}`,
      `- **Confirmed By:** ${cleanBy} (${today})`,
      '',
      '## Question / Oracle Mismatch',
      hyp.question,
      '',
      '## Evidence & Engineer Notes',
      ...(Array.isArray(hyp.evidence) && hyp.evidence.length > 0 ? hyp.evidence.map((e) => `- ${e}`) : ['- _None attached_']),
      ...(cleanNote ? [`- Engineer note: ${cleanNote}`] : []),
      '',
    ].join('\n');
    const existingRel = findExistingDefect(rootDir, hyp);
    if (existingRel) {
      // Link to the matching defect instead of duplicating it.
      const note = [
        '',
        `## Linked hypothesis \`${hyp.id}\` (${today})`,
        hyp.question,
        ...(cleanNote ? [`- Engineer note: ${cleanNote}`] : []),
        '',
      ].join('\n');
      if (!dryRun) {
        const prior = fs.readFileSync(path.join(rootDir, existingRel), 'utf8');
        if (!prior.includes(`Linked hypothesis \`${hyp.id}\``)) {
          writeSafeWorkspaceFile(rootDir, existingRel, `${prior.replace(/\s*$/, '\n')}${note}`, existingRel);
        }
      }
      appliedEffect = { target: 'defect', path: existingRel, written: !dryRun, linkedExisting: true };
    } else {
      if (!dryRun) writeSafeWorkspaceFile(rootDir, defectRel, body, defectRel);
      appliedEffect = { target: 'defect', path: defectRel, written: !dryRun };
    }
    hyp.status = 'confirmed';
    hyp.resolution = 'defect';
  } else if (decision === 'reject') {
    hyp.status = 'rejected';
    hyp.resolution = 'reject';
  } else if (decision === 'dispute') {
    hyp.status = 'disputed';
    hyp.resolution = 'dispute';
    if (cleanNote) hyp.evidence = [...new Set([...(hyp.evidence || []), `Dispute: ${cleanNote}`.slice(0, 300)])];
  } else if (decision === 'defer') {
    hyp.status = 'deferred';
    hyp.resolution = 'defer';
  }

  hyp.resolvedAt = today;
  hyp.resolvedBy = cleanBy;
  if (cleanNote) hyp.resolutionNote = cleanNote.slice(0, 400);
  doc.hypotheses[idx] = hyp;
  doc.updatedAt = today;

  const check = validateHypothesesDoc(doc);
  if (!check.valid) return { ok: false, errors: check.errors };
  if (!dryRun) {
    writeSafeWorkspaceFile(rootDir, HYPOTHESES_REL_PATH, `${JSON.stringify(doc, null, 2)}\n`, HYPOTHESES_REL_PATH);
  }
  return { ok: true, written: !dryRun, dryRun, hypothesis: hyp, appliedEffect };
}
