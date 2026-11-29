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
};

function mergeUnique(existing = [], additions = []) {
  const base = Array.isArray(existing) ? existing : [];
  const next = additions.map((v) => String(v || '').trim()).filter(Boolean);
  return [...new Set([...base, ...next])];
}

export function applyOntologyBindings(tape, opts = {}) {
  const {
    bindEntities = [],
    bindActions = [],
    bindTransitions = [],
    bindInvariants = [],
  } = opts;
  if (!bindEntities.length && !bindActions.length && !bindTransitions.length && !bindInvariants.length) {
    return;
  }
  const cur = tape.ontology && typeof tape.ontology === 'object' ? { ...tape.ontology } : {};
  if (bindEntities.length) cur.entities = mergeUnique(cur.entities, bindEntities);
  if (bindActions.length) cur.actions = mergeUnique(cur.actions, bindActions);
  if (bindTransitions.length) cur.transitions = mergeUnique(cur.transitions, bindTransitions);
  if (bindInvariants.length) cur.invariants = mergeUnique(cur.invariants, bindInvariants);
  tape.ontology = cur;
}

export function tryConsumeOntologyFlag(args, idx, opts, requireVal) {
  const key = FLAG_TO_OPT[args[idx]];
  if (!key) return null;
  if (!Array.isArray(opts[key])) opts[key] = [];
  opts[key].push(requireVal(args, idx + 1, args[idx]));
  return idx + 1;
}
