/**
 * Tri-Layer Behavioral Oracle Synthesizer (`scripts/lib/oracle-synthesizer.mjs`).
 *
 * Replaces shallow single-assertion fallback synthesis with a correlated Tri-Layer
 * Oracle whenever mutating actions, network contracts, captured variables, or ARIA
 * container snapshots are available:
 *   Layer 1: Correlated in-flight mutation receipt contract (`toHaveStatus` / `toMatchObject`
 *            linked to the triggering UI submit step via `correlatedNetworkIndex`)
 *   Layer 2: Concrete Tier-3 UI outcome assertion (`toHaveURL`, `toContainText`, `toHaveValue`)
 *            bound to `capturedVariables`, `inputDataRef`, or destination route
 *   Layer 3: Builder-parameterized `toMatchAriaSnapshot` template for multi-field containers
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const READ_ONLY_RPC_PATTERNS = [
  /\/web\/action\/load(?:[/?]|$)/i,
  /\/web\/session\/get_session_info(?:[/?]|$)/i,
  /\/mail\/data(?:[/?]|$)/i,
  /\/call_kw\/[^/]+\/(?:get_views|load_views|web_read|web_read_group|web_search_read|search_read|search_count|read_progress_bar|name_search|has_group|onchange|fields_get|check_access_rights|default_get|read)(?:[/?]|$)/i,
  /\/web\/webclient\/(?:load_menus|translations)(?:[/?]|$)/i,
  /\/bus\/websocket_worker_bundle(?:[/?]|$)/i,
  /\/web\/image(?:[/?]|$)/i,
];

/**
 * Returns true when an HTTP endpoint is a read-only JSON-RPC/framework query
 * (which uses HTTP POST by protocol convention, e.g. Odoo `call_kw/<model>/web_read`).
 */
export function isReadOnlyRpcEndpoint(urlPattern = '') {
  const url = String(urlPattern || '').trim();
  if (!url) return false;
  return READ_ONLY_RPC_PATTERNS.some((re) => re.test(url));
}

/**
 * Returns true when a recorded network contract represents an actual state mutation
 * rather than a read-only JSON-RPC POST query.
 */
export function isMutatingNetworkContract(nc) {
  const method = String(nc?.method || '').toUpperCase();
  if (!MUTATING_METHODS.has(method)) return false;
  if (method === 'POST' && isReadOnlyRpcEndpoint(nc?.urlPattern)) return false;
  return true;
}

function toPascalStem(raw, fallback = 'Scenario') {
  const stem = String(raw || fallback)
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');
  if (!stem) return fallback;
  return /^\d/.test(stem) ? `Scenario${stem}` : stem;
}

/**
 * Normalizes a live ARIA snapshot string into a deterministic, Builder-safe
 * Playwright `toMatchAriaSnapshot` template by parameterizing dynamic IDs,
 * ISO dates, currency amounts, and UUIDs as regex matchers.
 */
export function parameterizeAriaSnapshot(rawSnapshot = '') {
  const lines = String(rawSnapshot || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s*\[ref=e\d+\]/g, '').trimEnd())
    .filter((l) => l.trim().length > 0)
    .slice(0, 18);

  return lines
    .map((line) =>
      line
        // UUIDs
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/[0-9a-f-]{36}/')
        // ISO dates / timestamps
        .replace(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?\b/g, '/\\d{4}-\\d{2}-\\d{2}[^"]*/')
        // Currency figures ($1,234.56)
        .replace(/\$\d[\d,]*(?:\.\d{2})?/g, '/\\$[\\d,]+(?:\\.\\d{2})?/')
        // Prefixed order/policy/claim/quote IDs (e.g. ORD-90123, POL-2026-0042)
        .replace(/\b([A-Z]{2,5})-\d[\w-]{2,}\b/g, '/$1-[\\w-]+/')
    )
    .join('\n');
}

/**
 * Synthesizes a compact ARIA snapshot template from a tape's steps/route when
 * no raw snapshot excerpt was recorded, focusing on structural landmarks/headings.
 */
export function buildAriaSnapshotTemplate(tape = {}) {
  if (typeof tape.ariaSnapshotExcerpt === 'string' && tape.ariaSnapshotExcerpt.trim()) {
    return parameterizeAriaSnapshot(tape.ariaSnapshotExcerpt);
  }
  const steps = Array.isArray(tape.semanticSteps) ? tape.semanticSteps : [];
  const lastStep = steps[steps.length - 1];
  const entries = [];
  const seen = new Set();
  for (const st of steps.slice(-4)) {
    const loc = st?.locatorContract;
    if (!loc || loc.strategy !== 'getByRole' || !loc.role) continue;
    const role = String(loc.role).toLowerCase();
    if (!['heading', 'button', 'status', 'alert', 'link', 'textbox'].includes(role)) continue;
    const label = String(loc.value || '').trim();
    const key = `${role}:${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(label ? `- ${role} ${JSON.stringify(label)}` : `- ${role}`);
  }
  if (entries.length === 0 && lastStep?.componentCandidate) {
    entries.push(`- region`);
  }
  return entries.join('\n');
}

/**
 * Finds the best triggering step index for a mutating network contract
 * (preferring the last submit/click/press step before the end of the tape).
 */
export function findMutatingTriggerStep(steps = []) {
  const list = Array.isArray(steps) ? steps : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const st = list[i];
    const act = String(st?.action || '');
    const hint = `${st?.intent || ''} ${st?.locatorContract?.value || ''}`.toLowerCase();
    if (
      (act === 'click' || act === 'press') &&
      /\b(submit|save|create|add|confirm|bind|approve|pay|checkout|finish|place|send|post|update|delete|continue)\b/.test(
        hint
      )
    ) {
      return st;
    }
  }
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.action === 'click' || list[i]?.action === 'press') return list[i];
  }
  return list[list.length - 1] || null;
}

/**
 * Synthesizes a correlated Tri-Layer Oracle when a finalized tape has zero
 * explicit `expectedStates`, avoiding shallow visibility-only assertions.
 */
export function synthesizeTriLayerExpectedStates(finalized) {
  if (!finalized || (Array.isArray(finalized.expectedStates) && finalized.expectedStates.length > 0)) {
    return finalized?.expectedStates || [];
  }
  const steps = Array.isArray(finalized.semanticSteps) ? finalized.semanticSteps : [];
  const lastStep = steps[steps.length - 1] || {
    stepIndex: 1,
    componentCandidate: 'MainSectionComponent',
    businessStep: 'Verify workflow outcome',
    pageRoute: '/',
  };
  const builderClass = `${toPascalStem(finalized.scenarioId, 'Scenario')}DataBuilder`;
  const states = [];
  const actorSpread = lastStep.actor ? { actor: lastStep.actor } : {};

  // Layer 1 (Primary UI Outcome): Concrete Tier-3 UI Value / Captured Variable / Destination Route
  const captured = Array.isArray(finalized.capturedVariables) ? finalized.capturedVariables : [];
  if (captured.length > 0) {
    const cv = captured[captured.length - 1];
    states.push({
      description: `Verify captured '${cv.name}' is reflected in ${lastStep.componentCandidate}`,
      businessStep: lastStep.businessStep || 'Verify workflow outcome',
      targetComponent: lastStep.componentCandidate,
      targetProperty: 'root',
      assertionType: 'toContainText',
      expectedValueRef: `capturedVariable:${cv.name}`,
      afterStepIndex: lastStep.stepIndex,
      ...actorSpread,
    });
  }

  const navRoute =
    lastStep.waitForUrl || (lastStep.pageRoute && lastStep.pageRoute !== '/' ? lastStep.pageRoute : '');
  if (navRoute && !states.some((s) => s.assertionType === 'toHaveURL')) {
    states.push({
      description: `Verify route navigates to ${navRoute}`,
      businessStep: lastStep.businessStep || 'Verify navigation outcome',
      targetComponent: 'page',
      targetProperty: 'url',
      assertionType: 'toHaveURL',
      expectedValueRef: `${builderClass}.expectedRoute()`,
      afterStepIndex: lastStep.stepIndex,
      ...actorSpread,
    });
  }

  // If a form input was filled and no captured variable exists, assert the input/value parity
  if (captured.length === 0) {
    const filledStep = [...steps]
      .reverse()
      .find((s) => s?.action === 'fill' && s?.inputDataRef && !/password|secret|token/i.test(s.inputDataRef));
    if (filledStep && !navRoute) {
      states.push({
        description: `Verify ${filledStep.componentCandidate} reflects submitted value`,
        businessStep: lastStep.businessStep || 'Verify workflow outcome',
        targetComponent: lastStep.componentCandidate,
        targetProperty: 'root',
        assertionType: 'toContainText',
        expectedValueRef: filledStep.inputDataRef,
        afterStepIndex: lastStep.stepIndex,
        ...actorSpread,
      });
    }
  }

  // Layer 2: Correlated In-Flight Mutation Receipt Contract (when mutating API contract observed)
  const networkContracts = Array.isArray(finalized.networkContracts) ? finalized.networkContracts : [];
  const mutatingNc = [...networkContracts].reverse().find((nc) => isMutatingNetworkContract(nc));

  if (mutatingNc) {
    const triggerStep = findMutatingTriggerStep(steps) || lastStep;
    const statusCode = Number(mutatingNc.expectedStatus) || 200;
    const targetComp =
      mutatingNc.clientCandidate || triggerStep.componentCandidate || lastStep.componentCandidate;
    states.push({
      description: `Verify ${mutatingNc.method} ${mutatingNc.urlPattern} returns correlated HTTP ${statusCode} mutation receipt`,
      businessStep: triggerStep.businessStep || 'Verify mutation network receipt',
      targetComponent: targetComp,
      targetProperty: 'mutationReceipt',
      assertionType: 'toHaveStatus',
      expectedValueRef: `${builderClass}.expectedStatus${statusCode}()`,
      afterStepIndex: triggerStep.stepIndex,
      ...(triggerStep.actor ? { actor: triggerStep.actor } : actorSpread),
    });
  }

  // Layer 3: Structural ARIA Snapshot on multi-step / mutating flows (parameterized in Data Builder)
  // Avoid synthesizing stale pre-click form controls when the final action navigated to a new route without a post-action snapshot.
  const navigatedAwayWithoutExcerpt =
    Boolean(lastStep.waitForUrl) &&
    lastStep.waitForUrl !== lastStep.pageRoute &&
    !finalized.ariaSnapshotExcerpt;
  const hasAriaEvidence =
    Boolean(finalized.ariaSnapshotExcerpt) ||
    (mutatingNc && steps.length >= 3 && !navigatedAwayWithoutExcerpt);
  if (hasAriaEvidence) {
    states.push({
      description: `Verify ${lastStep.componentCandidate} structural ARIA snapshot`,
      businessStep: lastStep.businessStep || 'Verify structural UI outcome',
      targetComponent: lastStep.componentCandidate,
      targetProperty: 'root',
      assertionType: 'toMatchAriaSnapshot',
      expectedValueRef: `${builderClass}.expectedAriaSnapshot()`,
      afterStepIndex: lastStep.stepIndex,
      ...actorSpread,
    });
  }

  // Final Fallback: non-root interactive target if available, else root visibility
  if (states.length === 0) {
    const loc = lastStep.locatorContract;
    const useLoc = loc && loc.strategy !== 'url' && loc.strategy !== 'apiEndpoint' ? loc : undefined;
    states.push({
      description: `Verify ${lastStep.componentCandidate} outcome is visible`,
      businessStep: lastStep.businessStep || 'Verify workflow outcome',
      targetComponent: lastStep.componentCandidate,
      targetProperty: useLoc ? 'outcomeTarget' : 'root',
      ...(useLoc ? { locatorContract: useLoc } : {}),
      assertionType: 'toBeVisible',
      expectedValueRef: 'true',
      afterStepIndex: lastStep.stepIndex,
      ...actorSpread,
    });
  }

  return states;
}
