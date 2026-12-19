/**
 * Shared safety helpers for CLI exploration & orchestration scripts.
 */

import { redactSecretsInText } from './domain-learning/secret-guard.mjs';

function scrubArg(arg) {
  return redactSecretsInText(
    String(arg)
      .replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[REDACTED]@')
      .replace(/([?&](?:api[_-]?key|token|secret|sig|signature|key|password)=)[^&#]*/gi, '$1[REDACTED]')
  );
}

/**
 * Formats agent-browser CLI args for error messages without leaking
 * sensitive form inputs (`fill`/`type`), `eval` JS/storage payloads,
 * or embedded URL credentials/query secrets.
 */
export function formatSafeBrowserArgs(args = []) {
  const list = Array.isArray(args) ? args.map(String) : [];
  if (list.length === 0) return '';
  const verbIdx = list.findIndex((a) => !a.startsWith('-'));
  if (verbIdx < 0) return list.map(scrubArg).join(' ');
  const verb = list[verbIdx].toLowerCase();
  if (verb === 'eval') {
    return [...list.slice(0, verbIdx + 1).map(scrubArg), '<eval>'].join(' ');
  }
  if ((verb === 'fill' || verb === 'type') && list.length > verbIdx + 2) {
    return [...list.slice(0, verbIdx + 2).map(scrubArg), '[REDACTED]'].join(' ');
  }
  return list.map(scrubArg).join(' ');
}

/**
 * Validates that a relative Playwright spec path resides under `tests/`
 * with no `..` traversal segments.
 */
export function isSafeSpecPath(rawPath) {
  const p = String(rawPath || '').trim().replace(/\\/g, '/');
  return /^tests\/(?!.*\.\.)[a-zA-Z0-9_./-]+\.spec\.ts$/.test(p);
}
