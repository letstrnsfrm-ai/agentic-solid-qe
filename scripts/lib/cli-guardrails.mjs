/**
 * Shared CLI destructive-flag guardrails for subcommand delegation boundaries.
 *
 * Used by both `scripts/sync-skills.mjs` (top-level `cortex <cmd>`) and
 * `scripts/orchestrate.mjs` (`cortex orchestrate --<subworkflow>`).
 * Flags that change state destructively are stripped at subcommand boundaries
 * unless explicitly allowlisted for that subcommand.
 */

export const DESTRUCTIVE_FLAGS = new Set([
  '--apply',
  '--force',
  '--reset',
  '--delete',
  '--remove',
  '--overwrite',
  '--yes',
  '--purge',
  '--destroy',
  '--wipe',
  '--force-shared',
  '--force-spec',
  '--apply-patches',
  '--clean',
]);

export const DESTRUCTIVE_FLAG_ALLOWLIST = {
  compile: new Set(['--apply', '--force-spec']),
  heal: new Set(['--apply', '--force-shared']),
  // NOTE: '--apply' is deliberately NOT allowed for 'heal-action' — the
  // orchestrate --heal-action apply branch prepends '--apply' itself after
  // filtering, so a user-supplied '--apply' forwarded here cannot override
  // '--dry-run' in heal-drift.mjs and mutate during a dry run.
  'heal-action': new Set(['--force-shared']),
  migrate: new Set(['--apply']),
  upgrade: new Set(['--force', '--apply-patches']),
  ontology: new Set(['--force', '--apply']),
  learn: new Set(['--apply', '--force']),
  goal: new Set(['--force']),
  promote: new Set(['--apply']),
  orchestrate: new Set(['--reset', '--force-shared']),
  status: new Set(['--reset']),
};

function safeLabel(value) {
  if (typeof value === 'symbol') return value.toString();
  try {
    return String(value ?? '');
  } catch {
    return Object.prototype.toString.call(value);
  }
}

export function filterDelegatedArgs(
  subcommand,
  args = [],
  { allowlist = DESTRUCTIVE_FLAG_ALLOWLIST, boundaryLabel = subcommand } = {}
) {
  const rawAllowed =
    allowlist &&
    typeof allowlist === 'object' &&
    (typeof subcommand === 'string' || typeof subcommand === 'symbol') &&
    Object.hasOwn(allowlist, subcommand)
      ? allowlist[subcommand]
      : null;
  const allowed = rawAllowed && typeof rawAllowed.has === 'function' ? rawAllowed : new Set();
  const kept = [];
  for (const arg of args) {
    if (typeof arg === 'string' && arg.startsWith('--')) {
      const flag = arg.split('=')[0];
      if (DESTRUCTIVE_FLAGS.has(flag) && !allowed.has(flag)) {
        console.warn(
          `⚠️  Stripped '${flag}' at the '${safeLabel(boundaryLabel)}' boundary: it is not a documented flag of that subcommand.`
        );
        continue;
      }
    }
    kept.push(arg);
  }
  return kept;
}
