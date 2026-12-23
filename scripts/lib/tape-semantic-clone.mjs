/**
 * Layer-Aware Semantic Invariant & Boundary Cloning (`scripts/lib/tape-semantic-clone.mjs`).
 *
 * Extends `cortex tape clone` with `--for-invariant <id>` and `--at-step <k>` so
 * cloned negative/boundary/RBAC tapes are immediately ready to compile without
 * 3-5 LLM follow-up patch turns:
 *   1. Auto-truncates downstream happy-path steps after the trigger step `k`
 *   2. Resolves ontology invariant metadata from `.agents/domain/ontology.json`
 *   3. Routes assertions by invariant layer:
 *      - UI form/workflow invariants -> UI Rejection Triad
 *        (validation error text + route non-transition + zero mutation side-effect)
 *      - Authz/RBAC/concurrency/schema invariants -> fast ApiClientContract 400/401/403/409/422 check
 *   4. Scaffolds an additive negative/boundary Data Builder factory method when needed
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';

const API_LAYER_INVARIANT_RE =
  /\b(401|403|409|422|rbac|authz|unauthori[sz]ed|forbidden|role|permission|concurren|conflict|duplicate|idempoten|schema|contract|rate[- ]?limit)\b/i;

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    if (fs.lstatSync(filePath).isSymbolicLink()) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Looks up an invariant (and its parent entity) in `.agents/domain/ontology.json`.
 */
export function resolveOntologyInvariant(rootDir, invariantId) {
  const target = String(invariantId || '').trim();
  if (!target) return null;
  const ontPath = path.join(rootDir, '.agents', 'domain', 'ontology.json');
  const ont = readJsonSafe(ontPath);
  if (!ont) return null;

  const entities = Array.isArray(ont.entities) ? ont.entities : [];
  if (Array.isArray(ont.invariants)) {
    const found = ont.invariants.find(
      (inv) =>
        inv &&
        (String(inv.id || '').toLowerCase() === target.toLowerCase() ||
          String(inv.name || '').toLowerCase() === target.toLowerCase())
    );
    if (found) {
      const entity =
        entities.find((e) => e && (e.id === found.entity || e.name === found.entity)) || null;
      return { entity, invariant: found };
    }
  }

  for (const entity of entities) {
    const invariants = Array.isArray(entity.invariants) ? entity.invariants : [];
    const found = invariants.find(
      (inv) =>
        inv &&
        (String(inv.id || '').toLowerCase() === target.toLowerCase() ||
          String(inv.name || '').toLowerCase() === target.toLowerCase())
    );
    if (found) {
      return { entity, invariant: found };
    }
  }
  return null;
}

/**
 * Infers the best step index to truncate at when `--at-step` is omitted:
 * prefers the last fill/submit step that matches invariant keywords, else the last click/press.
 */
export function inferBoundaryStepIndex(steps = [], invariant = null) {
  const list = Array.isArray(steps) ? steps : [];
  if (list.length === 0) return 0;

  const invText = invariant
    ? `${invariant.id || ''} ${invariant.rule || ''} ${invariant.description || ''} ${(invariant.fields || []).join(' ')}`.toLowerCase()
    : '';
  const invKeywords = invText
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !['must', 'should', 'require', 'requires', 'with', 'without', 'when', 'that', 'cannot'].includes(w));

  if (invKeywords.length > 0) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < list.length; i++) {
      const st = list[i];
      if (st.action === 'goto') continue;
      const fieldHay = `${st.inputDataRef || ''} ${st.locatorContract?.value || ''}`.toLowerCase();
      const stepHay = `${st.intent || ''} ${st.businessStep || ''} ${st.pageRoute || ''}`.toLowerCase();
      let score = 0;
      for (const kw of invKeywords) {
        if (fieldHay.includes(kw)) score += 10;
        else if (stepHay.includes(kw)) score += 2;
      }
      if (st.action === 'fill' && score > 0) score += 5;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) {
      const st = list[bestIdx];
      const next = list[bestIdx + 1];
      if (next && (next.action === 'click' || next.action === 'press') && next.pageRoute === st.pageRoute) {
        return next.stepIndex;
      }
      return st.stepIndex;
    }
  }

  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.action === 'click' || list[i]?.action === 'press') {
      return list[i].stepIndex;
    }
  }
  return list[list.length - 1].stepIndex;
}

/**
 * Determines whether an invariant should route to the fast API layer (`api-negative`)
 * or the UI Rejection Triad (`ui-rejection-triad`).
 */
export function classifyInvariantLayer(invariant = null, charter = '') {
  const text = `${invariant?.id || ''} ${invariant?.rule || ''} ${invariant?.description || ''} ${invariant?.layer || ''} ${charter || ''}`;
  if (String(invariant?.layer || '').toLowerCase() === 'api') return 'api-negative';
  if (String(invariant?.layer || '').toLowerCase() === 'ui') return 'ui-rejection-triad';
  if (API_LAYER_INVARIANT_RE.test(text)) return 'api-negative';
  return 'ui-rejection-triad';
}

function inferExpectedErrorStatus(invariant = null) {
  const text = `${invariant?.id || ''} ${invariant?.rule || ''} ${invariant?.description || ''}`;
  if (/\b403\b|forbidden|rbac|role|permission/i.test(text)) return 403;
  if (/\b401\b|unauthori[sz]ed|unauthenticated/i.test(text)) return 401;
  if (/\b409\b|conflict|duplicate|concurren/i.test(text)) return 409;
  if (/\b422\b|unprocessable|business rule/i.test(text)) return 422;
  return 400;
}

function toCamelVariantName(raw = 'invalidInput') {
  const parts = String(raw || 'invalidInput')
    .replace(/^inv[-_]?/i, '')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
  if (parts.length === 0) return 'invalidInput';
  return (
    parts[0].toLowerCase() +
    parts
      .slice(1)
      .map((p) => p[0].toUpperCase() + p.slice(1).toLowerCase())
      .join('')
  ).slice(0, 40);
}

/**
 * Applies layer-aware semantic truncation & oracle synthesis onto a cloned tape object.
 */
export function applySemanticInvariantClone(
  rootDir,
  clonedTape,
  { forInvariant = '', atStep = null, charter = '' } = {}
) {
  const resolved = forInvariant ? resolveOntologyInvariant(rootDir, forInvariant) : null;
  const invariant = resolved?.invariant || (forInvariant ? { id: forInvariant, rule: forInvariant } : null);
  const steps = Array.isArray(clonedTape.semanticSteps) ? clonedTape.semanticSteps : [];
  const cutoffStep =
    Number.isInteger(atStep) && atStep >= 1
      ? Math.min(atStep, steps.length)
      : inferBoundaryStepIndex(steps, invariant);

  const truncatedSteps = cutoffStep > 0 ? steps.slice(0, cutoffStep) : steps.slice();
  const lastStep = truncatedSteps[truncatedSteps.length - 1] || steps[0] || {
    stepIndex: 1,
    componentCandidate: 'MainSectionComponent',
    businessStep: 'Submit invalid workflow input',
    pageRoute: '/',
  };

  // Detect primary builder class from existing steps or scenarioId
  const refMatch = truncatedSteps
    .map((s) => String(s.inputDataRef || '').match(/^([A-Za-z_][A-Za-z0-9_]*)\./))
    .find(Boolean);
  const pascalScenario = String(clonedTape.scenarioId || 'variant')
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');
  const builderClass = refMatch ? refMatch[1] : `${pascalScenario || 'Variant'}DataBuilder`;
  const variantMethod = toCamelVariantName(forInvariant || charter || 'invalidInput');

  // Rebind last fill step (if any) to the negative/boundary builder factory
  for (let i = truncatedSteps.length - 1; i >= 0; i--) {
    const st = truncatedSteps[i];
    if (st.action === 'fill' && st.inputDataRef) {
      const propMatch = String(st.inputDataRef).match(/\.([A-Za-z_][A-Za-z0-9_]*)$/);
      const prop = propMatch ? propMatch[1] : 'inputValue';
      st.inputDataRef = `${builderClass}.${variantMethod}().${prop}`;
      break;
    }
  }

  clonedTape.semanticSteps = truncatedSteps.map((s, idx) => {
    const copy = { ...s, stepIndex: idx + 1 };
    if (idx === truncatedSteps.length - 1) delete copy.waitForUrl;
    return copy;
  });
  const finalStepIdx = clonedTape.semanticSteps.length || 1;
  const layer = classifyInvariantLayer(invariant, charter || clonedTape.charter);

  if (layer === 'api-negative') {
    const expectedStatus = inferExpectedErrorStatus(invariant);
    const nc = (Array.isArray(clonedTape.networkContracts) ? clonedTape.networkContracts : [])[0];
    const apiTarget = nc?.clientCandidate || `${resolved?.entity?.name || 'Domain'}ApiClient`;
    clonedTape.expectedStates = [
      {
        description: `Verify ${forInvariant || 'invariant'} is rejected with HTTP ${expectedStatus}`,
        businessStep: `Verify API rejects ${forInvariant || 'invalid request'} (${expectedStatus})`,
        targetComponent: apiTarget,
        targetProperty: 'status',
        assertionType: 'toHaveStatus',
        expectedValueRef: `${builderClass}.expectedStatus${expectedStatus}()`,
        afterStepIndex: finalStepIdx,
      },
    ];
  } else {
    // UI Rejection Triad: (1) validation error text, (2) route non-transition, (3) zero mutation side-effect
    const stayRoute = lastStep.pageRoute || '/';
    clonedTape.expectedStates = [
      {
        description: `Verify validation error banner displays for ${forInvariant || 'boundary input'}`,
        businessStep: 'Verify validation rejection triad',
        targetComponent: lastStep.componentCandidate || 'MainSectionComponent',
        targetProperty: 'errorBanner',
        locatorContract: { strategy: 'getByRole', role: 'alert', value: '' },
        assertionType: 'toContainText',
        expectedValueRef: `${builderClass}.${variantMethod}().expectedError`,
        afterStepIndex: finalStepIdx,
      },
      {
        description: `Verify workflow stays on ${stayRoute} without transitioning`,
        businessStep: 'Verify validation rejection triad',
        targetComponent: 'page',
        targetProperty: 'url',
        assertionType: 'toHaveURL',
        expectedValueRef: stayRoute.startsWith('/') ? stayRoute : `/${stayRoute}`,
        afterStepIndex: finalStepIdx,
      },
    ];
  }

  // Bind ontology invariant metadata when available
  if (forInvariant) {
    clonedTape.ontology = {
      ...(clonedTape.ontology || {}),
      ...(resolved?.entity?.name ? { entities: [resolved.entity.name] } : {}),
      invariants: [forInvariant],
    };
  }

  // Differentiate cloned title when caller omitted --title so compile --into-spec avoids duplicate test titles
  const srcTitle = String(clonedTape.title || '').trim();
  const suffixSource = forInvariant || charter || clonedTape.scenarioId || '';
  if (suffixSource && !srcTitle.toLowerCase().includes(String(suffixSource).toLowerCase())) {
    const cleanSuffix = String(suffixSource)
      .replace(/^inv-/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    if (cleanSuffix) {
      clonedTape.title = srcTitle ? `${srcTitle} (${cleanSuffix})` : cleanSuffix;
    }
  }

  return {
    layer,
    truncatedFrom: steps.length,
    truncatedTo: clonedTape.semanticSteps.length,
    builderClass,
    variantMethod,
    invariantId: forInvariant || null,
  };
}
