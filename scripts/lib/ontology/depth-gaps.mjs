/**
 * Operational QE Ontology — Charter Depth Gap Analysis (`scripts/lib/ontology/depth-gaps.mjs`).
 *
 * Addresses #148: Factors negative, boundary/quota, and terminal-state-transition
 * charter depth into `cortex ontology --gaps` and `GATE_OPTIONS` so happy-path-only
 * entities surface as under-probed coverage gaps.
 */

const NEGATIVE_CHARTER_RE = /(?:error|negative|invalid|reject|unauth|forbid|security|auth-fail|conflict|duplicate|idempoten|deny|denied|failure)/i;
const NEGATIVE_CONTENT_RE = /(?:\b(?:negative|invalid|reject(?:ed|s)?|unauthori[sz]ed|forbidden|denied|locked[_ -]?out|conflict|duplicate|idempoten\w*|error\s*banner|validation\s*error|bad\s*request)\b|status\(\)\)\.toBe\(\s*(?:400|401|403|404|409|422)\s*\)|@(?:negative|error-handling|security))/i;

const BOUNDARY_CHARTER_RE = /(?:boundary|quota|limit|edge|overflow|max|min|zero|empty|split|concurrent|threshold|rate-limit)/i;
const BOUNDARY_CONTENT_RE = /(?:\b(?:boundary|quota|allowance|limit|max(?:imum)?|min(?:imum)?|zero|empty|overflow|split\s+request|concurrent|threshold|exceed(?:s|ed)?|cap(?:ped)?)\b|@(?:boundary|boundary-analysis|edge-case))/i;

const TERMINAL_STATE_NAME_RE = /(?:cancel|close|archive|delete|void|expire|complete|reject|revoke|lock|terminate|suspend|disable|refund)/i;
const TERMINAL_CHARTER_RE = /(?:state-transition|lifecycle|terminal|post-cancel|after-cancel|after-close|immutable|reopen)/i;
const TERMINAL_CONTENT_RE = /(?:\b(?:state[- ]transition|terminal[- ]state|after\s+(?:cancel|clos|archiv|delet|void|expir|complet|lock)|cannot\s+(?:mutate|modify|edit|update|cancel|refund|charge)|already\s+(?:cancel|clos|enabled|charged|completed|archived)|post[- ](?:cancel|close|archive|terminal))\b|@(?:state-transition|lifecycle))/i;

/**
 * Evaluates negative, boundary, and terminal-state charter depth for a single covered entity.
 */
export function evaluateEntityCharterDepth(entityRec, boundTapes = [], boundSpecs = []) {
  const states = Array.isArray(entityRec?.states) ? entityRec.states : [];
  const terminalStates = states.filter((s) => TERMINAL_STATE_NAME_RE.test(String(s)));
  const requiresTerminalState = terminalStates.length > 0;

  let hasNegative = false;
  let hasBoundary = false;
  let hasTerminalState = false;

  const terminalStatePattern = terminalStates.length > 0
    ? new RegExp(`\\b(?:${terminalStates.map((s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'i')
    : null;

  for (const tape of boundTapes) {
    const meta = [tape.charter, tape.scenarioId, ...(Array.isArray(tape.tags) ? tape.tags : [])]
      .filter(Boolean)
      .join(' ');
    if (tape.negativeCase || NEGATIVE_CHARTER_RE.test(meta)) hasNegative = true;
    if (BOUNDARY_CHARTER_RE.test(meta)) hasBoundary = true;
    if (TERMINAL_CHARTER_RE.test(meta)) hasTerminalState = true;
    if (terminalStatePattern && terminalStatePattern.test(meta) && NEGATIVE_CHARTER_RE.test(meta)) {
      hasTerminalState = true;
    }
  }

  for (const sp of boundSpecs) {
    const fileAndBody = `${sp.file || ''}\n${sp.content || ''}`;
    if (NEGATIVE_CONTENT_RE.test(fileAndBody)) hasNegative = true;
    if (BOUNDARY_CONTENT_RE.test(fileAndBody)) hasBoundary = true;
    if (TERMINAL_CONTENT_RE.test(fileAndBody)) hasTerminalState = true;
    if (terminalStatePattern && terminalStatePattern.test(fileAndBody) && NEGATIVE_CONTENT_RE.test(fileAndBody)) {
      hasTerminalState = true;
    }
  }

  const missingDimensions = [];
  if (!hasNegative) missingDimensions.push('negative');
  if (!hasBoundary) missingDimensions.push('boundary');
  if (requiresTerminalState && !hasTerminalState) missingDimensions.push('terminal-state');

  const totalDims = requiresTerminalState ? 3 : 2;
  const coveredDims = totalDims - missingDimensions.length;
  const depthScore = Math.round((coveredDims / totalDims) * 100);

  return {
    hasNegative,
    hasBoundary,
    hasTerminalState,
    requiresTerminalState,
    terminalStates,
    missingDimensions,
    depthScore,
  };
}

/**
 * Computes charter-depth gaps across all covered ontology entities.
 * Mutates each covered entity record with `ent.charterDepth`.
 */
export function computeEntityDepthGaps(entityRecords = [], tapes = [], specs = []) {
  const tapeById = new Map(tapes.map((t) => [t.scenarioId, t]));
  const specByFile = new Map(specs.map((s) => [s.file, s]));
  const depthGaps = [];
  const shallowEntities = [];

  for (const ent of entityRecords) {
    const isCovered = (ent.specs?.length || 0) > 0 || (ent.tapes?.length || 0) > 0;
    if (!isCovered) {
      ent.charterDepth = {
        hasNegative: false,
        hasBoundary: false,
        hasTerminalState: false,
        requiresTerminalState: Array.isArray(ent.states) && ent.states.some((s) => TERMINAL_STATE_NAME_RE.test(String(s))),
        terminalStates: [],
        missingDimensions: ['negative', 'boundary'],
        depthScore: 0,
      };
      continue;
    }

    const boundTapes = (ent.tapes || []).map((id) => tapeById.get(id)).filter(Boolean);
    const boundSpecs = (ent.specs || []).map((f) => specByFile.get(f)).filter(Boolean);
    const depth = evaluateEntityCharterDepth(ent, boundTapes, boundSpecs);
    ent.charterDepth = depth;

    if (depth.missingDimensions.length > 0) {
      shallowEntities.push({
        entity: ent.id,
        depthScore: depth.depthScore,
        missingDimensions: depth.missingDimensions,
      });
      const happyPathOnly = !depth.hasNegative && !depth.hasBoundary;
      const priority = happyPathOnly ? 'p1' : 'p2';
      const charter = depth.missingDimensions.includes('negative')
        ? 'error-handling'
        : depth.missingDimensions.includes('terminal-state')
          ? 'state-transition'
          : 'boundary-analysis';
      depthGaps.push({
        kind: 'depth',
        priority,
        target: `${ent.id}:depth(${depth.missingDimensions.join(',')})`,
        entity: ent.id,
        charter,
        depthScore: depth.depthScore,
        missingDimensions: depth.missingDimensions,
        summary: `${happyPathOnly ? 'Happy-path-only' : 'Shallow'} charter depth on ${ent.id} (${depth.depthScore}%): missing ${depth.missingDimensions.join(', ')} coverage`,
      });
    }
  }

  return { depthGaps, shallowEntities };
}
