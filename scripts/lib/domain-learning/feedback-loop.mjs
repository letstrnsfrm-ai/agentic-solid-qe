/**
 * Day-2 Contradiction-to-Hypothesis Feedback Loop (Slice 3).
 * Converts semantic test failures, heal triage mismatches, and runtime anomalies
 * into `disputed` / `open` hypotheses with 1-step defect|confirm|override resolution
 * without ever silently overwriting confirmed ontology truth.
 */
import path from 'node:path';
import { capToTokens } from '../cli-output.mjs';
import { loadOntology } from '../ontology/core.mjs';
import { addHypothesis, loadHypotheses } from './hypotheses-store.mjs';
import { detectSecretViolation } from './secret-guard.mjs';
import { normalizeApiPathPattern } from './watch-distill.mjs';

const SEMANTIC_HEAL_CATEGORIES = new Set([
  'app-regression',
  'data-drift',
  'nfr-a11y',
  'nfr-perf',
  'nfr-security',
  'nfr-visual',
]);

function toKebab(raw) {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'contradiction';
}

function sanitizeSnippet(raw, maxLen = 220) {
  const cleaned = String(raw || '')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]{2,})?/g, '[REDACTED_JWT]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|sk_live_[A-Za-z0-9]{8,})\b/g, '[REDACTED_KEY]')
    .replace(/[\r\n]+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (detectSecretViolation(cleaned)) return '[REDACTED_SENSITIVE_SNIPPET]';
  return cleaned.slice(0, maxLen);
}

export function buildContradictionGateOptions(hypothesisId, { entity = '', route = '' } = {}) {
  const topic = toKebab(entity || 'domain-quirks');
  const scope = route && route.startsWith('/') ? `route:${route}` : 'global';
  return [
    {
      decision: 'defect',
      label: 'File real bug defect report (defects/DEFECT-*.md)',
      command: `npx cortex learn hypotheses resolve ${hypothesisId} --decision defect --note "Confirmed product regression"`,
    },
    {
      decision: 'confirm',
      label: 'Confirm intentional product change into ontology.json',
      command: `npx cortex learn hypotheses resolve ${hypothesisId} --decision confirm --note "Confirmed intended product change"`,
    },
    {
      decision: 'override',
      label: 'Save environment/test quirk to .agents/overrides/',
      command: `npx cortex learn hypotheses resolve ${hypothesisId} --decision override --topic ${topic} --scope ${scope} --note "Shared environment quirk"`,
    },
  ];
}

export function recordDomainContradiction(
  rootDir = process.cwd(),
  {
    source = 'triage',
    category = 'app-regression',
    specPath = '',
    route = '',
    entity = '',
    action = '',
    invariantId = '',
    invariantDescription = '',
    severity = 'p1',
    expected = '',
    actual = '',
    evidence = [],
    dryRun = false,
  } = {}
) {
  const slugBase = invariantId || (specPath ? path.basename(specPath, '.spec.ts') : '') || entity || category;
  const hypothesisId = `hyp-contra-${toKebab(slugBase)}`.slice(0, 80).replace(/-+$/, '');
  const cleanExpected = sanitizeSnippet(expected || invariantDescription, 200);
  const cleanActual = sanitizeSnippet(actual, 200);
  const claim = cleanExpected
    ? `Observed ${category} contradicted '${cleanExpected}'.`
    : `Observed ${category} discrepancy${entity ? ` on ${entity}` : ''}${specPath ? ` (${specPath})` : ''}.`;
  const question = cleanActual
    ? `Observed '${cleanActual}' vs expected rule — is this a defect, intended product change, or env quirk?`
    : `Confirm whether ${category} on ${entity || specPath || 'target route'} is a defect, intended change, or env quirk?`;

  const evList = [
    ...(specPath ? [`Spec: ${specPath}`] : []),
    `Category: ${category}`,
    ...(cleanActual ? [`Observed: ${cleanActual}`] : []),
    ...(Array.isArray(evidence) ? evidence : [evidence]).map((e) => sanitizeSnippet(e, 240)).filter(Boolean),
  ];

  const cleanEntity = entity && /^[A-Za-z][A-Za-z0-9_-]*$/.test(entity) ? entity : undefined;
  const cleanAction = action && /^[A-Za-z][A-Za-z0-9_-]*$/.test(action) ? action : undefined;
  const cleanRoute = route && route.startsWith('/') ? route : undefined;
  const cleanSev = ['p0', 'p1', 'p2'].includes(severity) ? severity : 'p1';

  const hypInput = {
    id: hypothesisId,
    kind: invariantId ? 'invariant' : category === 'data-drift' ? 'env-contract' : 'defect-or-feature',
    status: 'disputed',
    priority: cleanSev,
    claim: claim.slice(0, 400),
    question: question.slice(0, 400),
    source: source === 'heal' ? 'heal' : 'triage',
    ...(cleanEntity ? { entity: cleanEntity } : {}),
    ...(cleanAction ? { action: cleanAction } : {}),
    ...(cleanRoute ? { route: cleanRoute } : {}),
    evidence: [...new Set(evList)].slice(0, 8),
    ...(invariantId && cleanEntity && cleanActual
      ? {
          proposedPatch: {
            target: 'ontology-invariant',
            payload: {
              id: invariantId,
              description: cleanActual.length >= 5 ? cleanActual : `Updated rule for ${invariantId}`,
              severity: cleanSev,
              entity: cleanEntity,
            },
          },
        }
      : {}),
  };

  const addRes = addHypothesis(rootDir, hypInput, { dryRun });
  if (!addRes.ok) return { ok: false, errors: addRes.errors };
  const resolutionOptions = buildContradictionGateOptions(hypothesisId, { entity: cleanEntity, route: cleanRoute });
  const lines = [
    `DISPUT | ${hypothesisId} (${dryRun ? 'dry-run' : 'saved'}) [${cleanSev.toUpperCase()}]`,
    `CLAIM  | ${addRes.hypothesis.claim}`,
    ...resolutionOptions.map((o, i) => `  [${i + 1}] ${o.decision}: ${o.command}`),
  ];
  return {
    ok: true,
    hypothesis: addRes.hypothesis,
    resolutionOptions,
    compactText: capToTokens(lines.join('\n'), 400, 'use --json for full details'),
  };
}

const INV_STOP_WORDS = new Set(['from', 'that', 'with', 'this', 'user', 'when', 'must', 'then', 'into']);

function selectRelevantInvariant(invs = [], errorText = '') {
  const errLower = String(errorText || '').toLowerCase();
  if (!invs.length) return null;
  if (!errLower) return invs.find((i) => i.severity === 'p0') || invs[0] || null;
  let best = null;
  let bestScore = 0;
  for (const inv of invs) {
    const tokens = new Set(
      `${inv.id || ''} ${inv.entity || ''} ${inv.description || ''}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 4 && !INV_STOP_WORDS.has(t))
    );
    let hits = 0;
    for (const tok of tokens) {
      if (errLower.includes(tok)) hits += 1;
    }
    if (hits > 0) {
      const score = hits * 10 + (inv.severity === 'p0' ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = inv;
      }
    }
  }
  return best || invs.find((i) => i.severity === 'p0') || invs[0] || null;
}

export function captureHealContradiction(
  rootDir,
  { rootCause, ontologyContext, specPath = '', errorText = '', record = false, dryRun = false } = {}
) {
  if (!rootCause || !SEMANTIC_HEAL_CATEGORIES.has(rootCause.category)) {
    return { triggered: false };
  }
  if (!ontologyContext && !record) {
    return { triggered: false };
  }

  const invs = Array.isArray(ontologyContext?.invariants) ? ontologyContext.invariants : [];
  const topInv = selectRelevantInvariant(invs, errorText);
  const entity = topInv?.entity || ontologyContext?.entities?.[0] || '';
  const action = ontologyContext?.actions?.[0] || '';
  const severity = topInv?.severity || (rootCause.category === 'app-regression' ? 'p0' : 'p1');

  const hypState = loadHypotheses(rootDir);
  const shouldPersist = !dryRun && (Boolean(record) || hypState.exists);
  const slugBase = topInv?.id || (specPath ? path.basename(specPath, '.spec.ts') : '') || entity || rootCause.category;
  const hypothesisId = `hyp-contra-${toKebab(slugBase)}`.slice(0, 80).replace(/-+$/, '');
  const resolutionOptions = buildContradictionGateOptions(hypothesisId, { entity });

  let persisted = false;
  if (shouldPersist) {
    const res = recordDomainContradiction(rootDir, {
      source: 'heal',
      category: rootCause.category,
      specPath,
      entity,
      action,
      invariantId: topInv?.id || '',
      invariantDescription: topInv?.description || '',
      severity,
      expected: topInv?.description || rootCause.summary || '',
      actual: errorText,
      evidence: [rootCause.summary].filter(Boolean),
      dryRun: false,
    });
    persisted = Boolean(res.ok);
  }

  return {
    triggered: true,
    persisted,
    hypothesisId,
    invariantId: topInv?.id || null,
    entity: entity || null,
    category: rootCause.category,
    resolutionOptions,
    compactLine: `DISPUT | ${hypothesisId} (${persisted ? 'saved' : 'preview'}) -> npx cortex learn hypotheses resolve ${hypothesisId} --decision defect|confirm|override`,
  };
}

export function ingestRuntimeAnomalies(rootDir = process.cwd(), anomaliesInput = [], { record = true, dryRun = false } = {}) {
  const list = Array.isArray(anomaliesInput) ? anomaliesInput : Array.isArray(anomaliesInput?.anomalies) ? anomaliesInput.anomalies : [];
  const ontLoaded = loadOntology(rootDir);
  const ont = ontLoaded.exists && ontLoaded.ontology ? ontLoaded.ontology : null;

  const hypotheses = [];
  const seen = new Set();
  let recordedCount = 0;

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const kind = String(item.kind || item.type || 'runtime-anomaly');
    const urlStr = String(item.url || '/');
    const routePath = normalizeApiPathPattern(urlStr);
    const dedupKey = `${kind}:${routePath}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const matchedEnt = (ont?.entities || []).find((e) => (e.routes || []).some((r) => routePath.startsWith(r)));
    const is5xx = kind === 'http-5xx';
    const isDisputed = Boolean(matchedEnt);
    const cleanMsg = sanitizeSnippet(item.message || `${kind} on ${routePath}`, 200);
    const hypothesisId = `hyp-anom-${toKebab(kind)}-${toKebab(routePath)}`.slice(0, 80).replace(/-+$/, '');

    const hInput = {
      id: hypothesisId,
      kind: 'defect-or-feature',
      status: isDisputed ? 'disputed' : 'open',
      priority: is5xx ? 'p0' : 'p1',
      ...(matchedEnt?.id ? { entity: matchedEnt.id } : {}),
      ...(routePath.startsWith('/') ? { route: routePath } : {}),
      source: 'triage',
      claim: `Runtime ${kind} observed at ${routePath}: ${cleanMsg}`.slice(0, 400),
      question: `Confirm whether ${kind} at ${routePath} is a real defect, expected negative state, or env quirk?`,
      evidence: [
        ...(item.specFile ? [`Spec: ${item.specFile}`] : []),
        `Anomaly (${kind}): ${cleanMsg}`,
      ],
    };

    if (record && !dryRun) {
      const res = addHypothesis(rootDir, hInput, { dryRun: false });
      if (res.ok) {
        recordedCount += 1;
        hypotheses.push(res.hypothesis);
      }
    } else {
      hypotheses.push(hInput);
    }
  }

  const digest = [
    `ANOMAL | count=${list.length} unique=${hypotheses.length} recorded=${recordedCount}`,
    ...hypotheses.slice(0, 4).map((h) => `  - [${h.status.toUpperCase()} ${h.priority.toUpperCase()}] ${h.id}: ${h.claim}`),
  ];

  return {
    ok: true,
    count: list.length,
    recordedCount,
    hypotheses,
    compactText: capToTokens(digest.join('\n'), 400, 'use --json for all anomalies'),
  };
}
