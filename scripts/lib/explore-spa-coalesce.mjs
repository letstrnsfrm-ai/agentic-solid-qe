/**
 * Explore SPA Composite Capture, Auto-Coalescing & Passive Ontology Distillation
 * (`scripts/lib/explore-spa-coalesce.mjs`).
 *
 * Bridges `scripts/explore-session.mjs` with `scripts/lib/domain-learning/watch-distill.mjs`:
 *   1. Supports explicit high-level SPA actions (`chooseCustomOption`, `fillTypeahead`,
 *      `replaceInput`, `settleTable`, `sampleLive`, `guardNonEmpty`).
 *   2. Auto-coalesces `click(combobox/select trigger)` + `click(role=option / portalScope)`
 *      sequences inside `finalizeDraftTape` into a single `chooseCustomOption` step.
 *   3. Synthesizes concrete `expectedStates` (URL, captured variable, or non-root element)
 *      instead of shallow `root.toBeVisible` when `expectedStates` is empty.
 *   4. Passively distills `networkContracts` + routes into `.agents/domain/ontology.json`
 *      (`observed` entities/actions/seederRecipes) and auto-binds `tape.ontology`.
 * Pure Node.js ESM, zero runtime dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { distillWatchTrace } from './domain-learning/watch-distill.mjs';

export const SPA_EXPLORE_ACTIONS = new Set([
  'chooseCustomOption',
  'fillTypeahead',
  'replaceInput',
  'settleTable',
  'sampleLive',
  'guardNonEmpty',
]);

export const SPA_VALUE_ACTIONS = new Set(['chooseCustomOption', 'fillTypeahead', 'replaceInput']);

export function normalizeExploreAction(action) {
  if (action === 'type') return 'fill';
  if (action === 'select') return 'selectOption';
  if (action === 'chooseOption' || action === 'customSelect') return 'chooseCustomOption';
  if (action === 'typeahead' || action === 'autocomplete') return 'fillTypeahead';
  if (action === 'replace' || action === 'clearFill') return 'replaceInput';
  if (action === 'settle' || action === 'waitTable') return 'settleTable';
  if (action === 'sample') return 'sampleLive';
  if (action === 'guardEmpty') return 'guardNonEmpty';
  return action;
}

function isCustomDropdownTrigger(step) {
  if (!step || step.action !== 'click') return false;
  const lc = step.locatorContract || {};
  const role = String(lc.role || '').toLowerCase();
  if (role === 'combobox' || role === 'listbox') return true;
  const val = `${lc.value || ''} ${step.intent || ''}`.toLowerCase();
  return /\b(?:select|dropdown|combobox)\b|\.oxd-select|\bdata-select\b/.test(val);
}

function isPortalOptionClick(step) {
  if (!step || step.action !== 'click') return false;
  const lc = step.locatorContract || {};
  if (String(lc.role || '').toLowerCase() === 'option') return true;
  if (lc.portalScope === true) return true;
  return false;
}

/**
 * Coalesces adjacent `click(trigger) + click(option)` steps into `chooseCustomOption`,
 * returning `{ steps, indexMap }` where `indexMap` maps old 1-based stepIndex -> new 1-based stepIndex.
 */
export function coalesceCompositeSpaSteps(steps = [], scenarioId = 'scenario') {
  const out = [];
  const indexMap = new Map();
  const builderStem =
    String(scenarioId || 'scenario')
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join('') || 'Scenario';
  const builderClass = `${/^\d/.test(builderStem) ? `Scenario${builderStem}` : builderStem}DataBuilder`;

  let i = 0;
  while (i < steps.length) {
    const cur = steps[i];
    const next = steps[i + 1];
    if (isCustomDropdownTrigger(cur) && isPortalOptionClick(next)) {
      const newIdx = out.length + 1;
      const optionLabel = String(next.locatorContract?.value || '').trim();
      const fieldKey =
        String(cur.locatorContract?.value || 'option')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim()
          .split(/\s+/)
          .map((w, idx) => (idx === 0 ? w : w[0].toUpperCase() + w.slice(1)))
          .join('') || 'option';
      const merged = {
        ...cur,
        stepIndex: newIdx,
        action: 'chooseCustomOption',
        intent: `chooseCustomOption ${optionLabel || cur.locatorContract?.value || 'option'}`,
        inputDataRef: cur.inputDataRef || `${builderClass}.defaultData().${fieldKey}`,
        ...(next.locatorContract?.strategy === 'locator' && next.locatorContract?.value
          ? { optionSelector: next.locatorContract.value }
          : {}),
      };
      out.push(merged);
      indexMap.set(cur.stepIndex, newIdx);
      indexMap.set(next.stepIndex, newIdx);
      i += 2;
      continue;
    }
    const newIdx = out.length + 1;
    out.push({ ...cur, stepIndex: newIdx });
    indexMap.set(cur.stepIndex, newIdx);
    i += 1;
  }

  return { steps: out, indexMap };
}

/**
 * Remaps `afterStepIndex` / `capturedAtStep` through `indexMap` after coalescing.
 */
export function remapStepIndices(items = [], key, indexMap) {
  if (!Array.isArray(items) || !(indexMap instanceof Map) || indexMap.size === 0) return items;
  return items.map((item) => {
    if (item && typeof item[key] === 'number' && indexMap.has(item[key])) {
      return { ...item, [key]: indexMap.get(item[key]) };
    }
    return item;
  });
}

/**
 * Synthesizes meaningful `expectedStates` when an explore session finishes with none recorded,
 * avoiding shallow `root.toBeVisible` bloat where route, captured variable, or network evidence exists.
 */
import { synthesizeTriLayerExpectedStates } from './oracle-synthesizer.mjs';

export function synthesizeMeaningfulExpectedStates(finalized) {
  return synthesizeTriLayerExpectedStates(finalized);
}

/**
 * Passively distills `networkContracts` and explored routes into `.agents/domain/ontology.json`
 * (`observed` entities, actions, and `seederRecipes`) and auto-binds `finalized.ontology`.
 */
export function autoDistillExploreOntology(finalized, rootDir) {
  if (!finalized || !rootDir) return { distilled: false, entities: [], actions: [] };
  const contracts = Array.isArray(finalized.networkContracts) ? finalized.networkContracts : [];
  if (contracts.length === 0) return { distilled: false, entities: [], actions: [] };

  try {
    const apiEvents = contracts.map((nc) => ({
      method: nc.method || 'GET',
      url: nc.urlPattern || '/',
      status: Number(nc.expectedStatus || 200),
      ...(nc.responseSchemaSummary ? { responseSummary: nc.responseSchemaSummary } : {}),
    }));
    const steps = (Array.isArray(finalized.semanticSteps) ? finalized.semanticSteps : []).map((st) => ({
      action: st.action,
      route: st.pageRoute || '/',
      intent: st.intent || '',
    }));
    const trace = {
      sessionId: finalized.scenarioId || 'explore-session',
      baseUrl: finalized.baseUrl || 'http://localhost:3000',
      persona: finalized.persona?.role || 'standard',
      steps,
      apiEvents,
      notes: [],
    };
    const res = distillWatchTrace(rootDir, trace, {
      scenarioId: finalized.scenarioId || '',
      applyOntology: true,
      applyHypotheses: false,
      emitTape: false,
    });

    const ontPath = path.join(rootDir, '.agents/domain/ontology.json');
    let entityIds = [];
    let actionIds = [];
    if (fs.existsSync(ontPath)) {
      const ont = JSON.parse(fs.readFileSync(ontPath, 'utf8'));
      const validEntities = new Set((ont.entities || []).map((e) => e.id));
      const validActions = new Set((ont.actions || []).map((a) => a.id));
      entityIds = (res.ontologyPatch?.entities || []).map((e) => e.id).filter((id) => validEntities.has(id));
      actionIds = (res.ontologyPatch?.actions || []).map((a) => a.id).filter((id) => validActions.has(id));
    }

    if (entityIds.length > 0 || actionIds.length > 0) {
      const existing = finalized.ontology || {};
      finalized.ontology = {
        ...existing,
        ...(entityIds.length > 0 ? { entities: [...new Set([...(existing.entities || []), ...entityIds])] } : {}),
        ...(actionIds.length > 0 ? { actions: [...new Set([...(existing.actions || []), ...actionIds])] } : {}),
      };
    }

    return {
      distilled: true,
      entities: entityIds,
      actions: actionIds,
      seederRecipes: res.seederRecipes?.length || 0,
    };
  } catch {
    return { distilled: false, entities: [], actions: [] };
  }
}
