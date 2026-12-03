/**
 * Ontology binding helpers for `cortex tape patch`.
 * Merges deduplicated ontology entities, actions, transitions, and invariants
 * onto a Session Tape without growing scripts/tape-cli.mjs past its ratchet.
 */

const FLAG_TO_OPT = {
  '--bind-entity': 'bindEntities',
  '--bind-action': 'bindActions',
  '--bind-transition': 'bindTransitions',
  '--bind-invariant': 'bindInvariants',
  '--unbind-entity': 'unbindEntities',
  '--unbind-action': 'unbindActions',
  '--unbind-transition': 'unbindTransitions',
  '--unbind-invariant': 'unbindInvariants',
};

const FIELD_MAP = [
  ['entities', 'unbindEntities', 'bindEntities'],
  ['actions', 'unbindActions', 'bindActions'],
  ['transitions', 'unbindTransitions', 'bindTransitions'],
  ['invariants', 'unbindInvariants', 'bindInvariants'],
];

function mergeUnique(existing = [], additions = []) {
  const base = Array.isArray(existing) ? existing : [];
  const next = additions.map((v) => String(v || '').trim()).filter(Boolean);
  return [...new Set([...base, ...next])];
}

function removeValues(existing = [], removals = []) {
  const base = Array.isArray(existing) ? existing : [];
  const drop = new Set(removals.map((v) => String(v || '').trim()).filter(Boolean));
  return base.filter((v) => !drop.has(v));
}

export function applyOntologyBindings(tape, opts = {}) {
  const clearOntology = Boolean(opts.clearOntology);
  const hasMutations =
    clearOntology ||
    FIELD_MAP.some(([, unbindKey, bindKey]) => (opts[unbindKey]?.length || 0) > 0 || (opts[bindKey]?.length || 0) > 0);
  if (!hasMutations) return;

  const cur = !clearOntology && tape.ontology && typeof tape.ontology === 'object' ? { ...tape.ontology } : {};
  for (const [field, unbindKey, bindKey] of FIELD_MAP) {
    const removals = opts[unbindKey] || [];
    const additions = opts[bindKey] || [];
    if (!removals.length && !additions.length) continue;
    let next = Array.isArray(cur[field]) ? [...cur[field]] : [];
    if (removals.length) next = removeValues(next, removals);
    if (additions.length) next = mergeUnique(next, additions);
    if (next.length > 0) cur[field] = next;
    else delete cur[field];
  }

  if (Object.keys(cur).length > 0) tape.ontology = cur;
  else delete tape.ontology;
}

export function tryConsumeOntologyFlag(args, idx, opts, requireVal) {
  if (args[idx] === '--clear-ontology') {
    opts.clearOntology = true;
    return idx;
  }
  const key = FLAG_TO_OPT[args[idx]];
  if (!key) return null;
  if (!Array.isArray(opts[key])) opts[key] = [];
  opts[key].push(requireVal(args, idx + 1, args[idx]));
  return idx + 1;
}
