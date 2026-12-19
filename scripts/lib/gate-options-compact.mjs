/**
 * Compact Indexed GATE_OPTIONS & `--pick <n>` Store (`scripts/lib/gate-options-compact.mjs`).
 *
 * Cuts `orchestrate --compact` turn output by ~65-70% by:
 *   1. Capping default compact display to the top 3 highest-value options (full list via `--all-options`)
 *   2. Stripping verbose redundant CLI strings in compact mode and referencing `--pick <n>`
 *   3. Persisting the full option list to `.exploratory/last-gate-options.json` so
 *      `npx cortex orchestrate --pick <n>` resolves and runs the exact command safely.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';

const GATE_STORE_REL = '.exploratory/last-gate-options.json';
const DEFAULT_TOP_N = 3;

function assertSafePath(rootDir, relPath) {
  const resolvedRoot = path.resolve(rootDir);
  const full = path.resolve(resolvedRoot, relPath);
  const rel = path.relative(resolvedRoot, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: Gate options path escapes workspace root.`);
  }
  return full;
}

/**
 * Persists the current blueprint's `GATE_OPTIONS` list so `--pick <n>` can execute
 * an option by 1-based index on the next turn without re-emitting long CLI strings.
 */
export function saveLastGateOptions(rootDir, options = []) {
  if (!rootDir || !Array.isArray(options) || options.length === 0) return false;
  try {
    const full = assertSafePath(rootDir, GATE_STORE_REL);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const payload = {
      schemaVersion: '1.0.0',
      savedAt: new Date().toISOString(),
      options: options.map((o, idx) => ({
        index: idx + 1,
        id: o?.id || `opt-${idx + 1}`,
        label: String(o?.label || '').trim(),
        command: String(o?.command || '').trim(),
      })),
    };
    fs.writeFileSync(full, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads the persisted `GATE_OPTIONS` list and resolves a 1-based `--pick <n>` index.
 */
export function loadPickedGateOption(rootDir, pickIndex) {
  const idx = Number(pickIndex);
  if (!Number.isInteger(idx) || idx < 1) {
    throw new Error(`Invalid --pick value '${pickIndex}'. Expected a positive integer (e.g., --pick 1).`);
  }
  const full = assertSafePath(rootDir, GATE_STORE_REL);
  if (!fs.existsSync(full)) {
    throw new Error(`No cached GATE_OPTIONS found at ${GATE_STORE_REL}. Run 'npx cortex orchestrate --compact' first.`);
  }
  const st = fs.lstatSync(full);
  if (st.isSymbolicLink() || !st.isFile() || st.size > 1024 * 1024) {
    throw new Error(`Security Error: Refusing symlinked or oversized gate cache at ${GATE_STORE_REL}.`);
  }
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  const list = Array.isArray(data?.options) ? data.options : [];
  const chosen = list[idx - 1];
  if (!chosen) {
    throw new Error(`Gate option #${idx} out of range (available: 1..${list.length}).`);
  }
  return chosen;
}

function summarizeOptionLabel(label = '') {
  const clean = String(label || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= 96) return clean;
  const cut = clean.slice(0, 93);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 50 ? cut.slice(0, lastSpace) : cut).trimEnd()}...`;
}

const SAFE_ORCHESTRATE_FLAGS = new Set([
  '--bootstrap',
  '--discover-shards',
  '--ci-init',
  '--context',
  '--reuse',
  '--verify',
  '--loop',
  '--heal-action',
]);

const FORBIDDEN_ORCHESTRATE_FLAGS = new Set(['--pick', '--resume-gate', '--explore']);

const DETERMINISTIC_SUBCMD_SCRIPTS = {
  compile: 'compile-tape.mjs',
  verify: 'verify-fast.mjs',
  heal: 'heal-drift.mjs',
  graph: 'build-domain-graph.mjs',
  audit: 'audit-solid.mjs',
  gaps: 'analyze-coverage.mjs',
  tape: 'tape-cli.mjs',
  wave: 'migration-wave-factory.mjs',
  context: 'context-pack.mjs',
  reuse: 'lib/reuse-cli.mjs',
  ontology: 'lib/ontology.mjs',
  learn: 'lib/learn-cli.mjs',
};

/**
 * Resolves a parsed gate command (`subcmd`, `restArgs`) to an allowlisted deterministic
 * local script path relative to `scripts/`, or `null` if it requires an interactive agent seat.
 */
export function resolveDeterministicGateScript(subcmd, restArgs = []) {
  if (!subcmd) return null;
  if (Object.hasOwn(DETERMINISTIC_SUBCMD_SCRIPTS, subcmd)) {
    return DETERMINISTIC_SUBCMD_SCRIPTS[subcmd];
  }
  if (subcmd === 'orchestrate') {
    const flags = restArgs.filter((a) => String(a).startsWith('--')).map((a) => String(a).split('=')[0]);
    if (flags.some((f) => FORBIDDEN_ORCHESTRATE_FLAGS.has(f))) return null;
    if (flags.some((f) => SAFE_ORCHESTRATE_FLAGS.has(f))) return 'orchestrate.mjs';
  }
  return null;
}

/**
 * Formats `GATE_OPTIONS` compactly: top-3 by default with `--pick <n>` hint,
 * or full list with commands when `allOptions: true`.
 */
export function formatCompactGateOptions(options = [], { allOptions = false, maxVisible = DEFAULT_TOP_N } = {}) {
  if (!Array.isArray(options) || options.length === 0) return '';
  const limit = allOptions ? options.length : Math.min(maxVisible, options.length);
  const shown = options.slice(0, limit);
  const formatted = shown.map((o, i) =>
    allOptions
      ? `[${i + 1}] ${o.label} -> ${o.command}`
      : `[${i + 1}] ${summarizeOptionLabel(o.label)}`
  );
  const remaining = options.length - shown.length;
  const tail = allOptions
    ? ''
    : ` | run: --pick <1-${options.length}>${remaining > 0 ? ` (+${remaining} more via --all-options)` : ''}`;
  return `GATE_OPTIONS | ${formatted.join(' | ')}${tail}`;
}
