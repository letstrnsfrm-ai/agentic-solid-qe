/**
 * Determinism & Multi-Squad Layout Helpers for `scripts/audit-solid.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { blankCommentsPreserveLines, findMatchingClose } from './audit-assertion-quality.mjs';

/**
 * Non-blocking determinism advisory for specs that accumulate conditional branching
 * (`if (...)`) or multiple unreasoned runtime `test.skip(cond)` guards to survive shared state.
 * Reasoned guards (`test.skip(cond, 'reason')` or `@guard-reason:` / `DEFECT-` markers) are exempt.
 */
export function auditSpecDeterminism(specRel, rawContent) {
  if (/\.setup\.ts$/.test(specRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const advisories = [];

  const rawLines = String(rawContent || '').split('\n');
  const runtimeSkips = [...codeOnly.matchAll(/\btest\.skip\s*\(\s*(?!['"`\s)])/g)].filter((m) => {
    const open = m.index + m[0].indexOf('(');
    const close = findMatchingClose(codeOnly, open);
    const args = close > open ? codeOnly.slice(open + 1, close) : '';
    if (/,\s*(['"`])[^'"`\n]{3,}\1\s*$/.test(args)) return false;
    const lineNo = codeOnly.slice(0, m.index).split('\n').length - 1;
    const ctx = `${rawLines[lineNo - 1] || ''}\n${rawLines[lineNo] || ''}`;
    return !/@guard-reason\s*:|DEFECT-/i.test(ctx);
  }).length;
  if (runtimeSkips >= 3) {
    advisories.push(
      `[Determinism Advisory] ${specRel} contains ${runtimeSkips} runtime \`test.skip(condition, ...)\` guards. Seed deterministic preconditions via API fixtures (StateSeeder) instead of skipping on shared-environment drift.`
    );
  }

  const branchCount = (codeOnly.match(/^\s*if\s*\(/gm) || []).length;
  if (branchCount >= 3) {
    advisories.push(
      `[Determinism Advisory] ${specRel} contains ${branchCount} conditional \`if (...)\` branches. Keep specs linear and deterministic by seeding known state via API fixtures.`
    );
  }

  return advisories;
}

/**
 * Returns true when the workspace uses multi-squad `src/domains/<squad>/` layout.
 * Single-app repos (organizing specs under `tests/<module>/` only) return false so
 * `[Shared Promotion Advisory]` does not fire false positives.
 */
export function detectMultiSquadLayout(rootDir) {
  try {
    const domainsDir = path.join(rootDir, 'src', 'domains');
    return (
      fs.existsSync(domainsDir) &&
      fs.readdirSync(domainsDir, { withFileTypes: true }).some((e) => e.isDirectory())
    );
  } catch {
    return false;
  }
}
