/**
 * Diff-based Assertion Weakening Guard (`scripts/lib/audit-assertion-diff.mjs`).
 *
 * Compares modified `tests/**\/*.spec.ts` files against `git HEAD` and blocks
 * silent assertion weakening:
 *   1. Net decrease in `expect()` assertions in a modified spec
 *   2. Downgrading a hard `expect(...)` to `expect.soft(...)`
 *   3. Downgrading a strict behavioral/exact matcher (Tier 3) to a partial (Tier 2)
 *      or visibility/existence-only matcher (Tier 1), or Tier 2 to Tier 1
 *   4. Newly wrapping assertions in `try/catch`, `.catch(...)`, or conditional `if (...)`
 *
 * Suppressible for intentional refactors via:
 *   // audit-solid-ignore [Assertion Weakening Guard]: <reason>
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { blankCommentsPreserveLines, findMatchingClose } from './audit-assertion-quality.mjs';

const TIER3_STRICT_MATCHERS = new Set([
  'toHaveText',
  'toHaveValue',
  'toHaveValues',
  'toHaveURL',
  'toHaveTitle',
  'toHaveCount',
  'toHaveAttribute',
  'toHaveCSS',
  'toHaveClass',
  'toHaveRole',
  'toHaveAccessibleName',
  'toHaveAccessibleDescription',
  'toHaveAccessibleErrorMessage',
  'toStrictEqual',
  'toEqual',
  'toBe',
  'toMatchObject',
  'toMatchSnapshot',
  'toHaveScreenshot',
  'toMatchAriaSnapshot',
  'toBeGreaterThan',
  'toBeLessThan',
  'toBeLessThanOrEqual',
  'toBeChecked',
  'toBeDisabled',
  'toBeEnabled',
  'toBeFocused',
  'toBeEditable',
  'toBeEmpty',
  'toHaveLength',
]);

const TIER2_PARTIAL_MATCHERS = new Set([
  'toContainText',
  'toContain',
  'toContainEqual',
  'toContainClass',
  'toMatch',
  'toBeGreaterThanOrEqual',
]);

const TIER1_EXISTENCE_MATCHERS = new Set([
  'toBeVisible',
  'toBeHidden',
  'toBeAttached',
  'toBeInViewport',
  'toBeTruthy',
  'toBeFalsy',
  'toBeDefined',
  'toBeNull',
  'toBeUndefined',
]);

function countGuardedAssertions(codeOnly) {
  let count = 0;

  // 1. `expect(...).matcher(...).catch(...)`
  const expectRe = /\bexpect(?:\.(?:soft|poll))?\s*\(/g;
  let m;
  while ((m = expectRe.exec(codeOnly)) !== null) {
    const openParen = codeOnly.indexOf('(', m.index);
    const closeParen = findMatchingClose(codeOnly, openParen, '(', ')');
    if (closeParen === -1) continue;
    const after = codeOnly.slice(closeParen + 1);
    const mm = after.match(/^\s*(?:\.\s*not\s*)?\.\s*[A-Za-z0-9_]+\s*\(/);
    if (!mm) continue;
    const mOpen = closeParen + 1 + mm[0].length - 1;
    const mClose = findMatchingClose(codeOnly, mOpen, '(', ')');
    if (mClose !== -1 && /^\s*\.\s*catch\s*\(/.test(codeOnly.slice(mClose + 1))) {
      count += 1;
    }
  }

  // 2. `try { ... expect(...) ... } catch` without rethrow
  const tryRe = /\btry\s*\{/g;
  while ((m = tryRe.exec(codeOnly)) !== null) {
    const open = m.index + m[0].length - 1;
    const close = findMatchingClose(codeOnly, open, '{', '}');
    if (close === -1) continue;
    const body = codeOnly.slice(open + 1, close);
    const after = codeOnly.slice(close + 1);
    const catchMatch = after.match(/^\s*catch\s*(?:\([^)]*\))?\s*\{/);
    if (!catchMatch) continue;
    const cOpen = close + 1 + catchMatch[0].length - 1;
    const cClose = findMatchingClose(codeOnly, cOpen, '{', '}');
    if (cClose === -1) continue;
    const catchBody = codeOnly.slice(cOpen + 1, cClose);
    if (!/\bthrow\b/.test(catchBody)) {
      count += (body.match(/\bexpect(?:\.(?:soft|poll))?\s*\(/g) || []).length;
    }
  }

  // 3. Conditional `if (...) { ... expect(...) ... }` without asserting `else`
  const ifRe = /\bif\s*\(/g;
  while ((m = ifRe.exec(codeOnly)) !== null) {
    const condOpen = m.index + m[0].length - 1;
    const condClose = findMatchingClose(codeOnly, condOpen, '(', ')');
    if (condClose === -1) continue;
    const braceMatch = codeOnly.slice(condClose + 1).match(/^\s*\{/);
    if (!braceMatch) continue;
    const open = condClose + 1 + braceMatch[0].length - 1;
    const close = findMatchingClose(codeOnly, open, '{', '}');
    if (close === -1) continue;
    const body = codeOnly.slice(open + 1, close);
    const expectsInIf = (body.match(/\bexpect(?:\.(?:soft|poll))?\s*\(/g) || []).length;
    if (expectsInIf === 0) continue;
    const after = codeOnly.slice(close + 1);
    if (!/^\s*else\b[\s\S]{0,250}?\b(?:expect|throw|test\.fail)\b/.test(after)) {
      count += expectsInIf;
    }
  }

  return count;
}

/**
 * Extracts assertion strength statistics from a spec file.
 */
export function summarizeSpecAssertions(rawContent) {
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  let total = 0;
  let softCount = 0;
  let tier3 = 0;
  let tier2 = 0;
  let tier1 = 0;

  const expectRe = /\bexpect(\s*\.\s*(soft|poll))?\s*\(/g;
  let m;
  while ((m = expectRe.exec(codeOnly)) !== null) {
    total += 1;
    if (m[2] === 'soft') softCount += 1;

    const openParen = codeOnly.indexOf('(', m.index);
    const closeParen = findMatchingClose(codeOnly, openParen, '(', ')');
    if (closeParen === -1) continue;
    const after = codeOnly.slice(closeParen + 1);
    const mm = after.match(/^\s*(?:\.\s*not\s*)?\.\s*([A-Za-z0-9_]+)\s*\(/);
    if (!mm) continue;
    const matcher = mm[1];
    if (TIER3_STRICT_MATCHERS.has(matcher)) tier3 += 1;
    else if (TIER2_PARTIAL_MATCHERS.has(matcher)) tier2 += 1;
    else if (TIER1_EXISTENCE_MATCHERS.has(matcher)) tier1 += 1;
  }

  return {
    total,
    softCount,
    hardCount: total - softCount,
    tier3,
    tier2,
    tier1,
    guardedCount: countGuardedAssertions(codeOnly),
  };
}

/**
 * Compares previous (`oldContent`) and current (`newContent`) versions of a spec
 * and returns `[Assertion Weakening Guard]` violations when assertions were weakened.
 */
export function analyzeSpecAssertionDiff(specRel, oldContent, newContent) {
  if (/\.setup\.ts$|\.teardown\.ts$/.test(specRel)) return [];
  const oldStats = summarizeSpecAssertions(oldContent);
  const newStats = summarizeSpecAssertions(newContent);
  const findings = [];

  if (newStats.total < oldStats.total) {
    findings.push(
      `[Assertion Weakening Guard] ${specRel} reduced total \`expect()\` assertions from ${oldStats.total} to ${newStats.total} vs HEAD. Do not delete assertions to make a failing test pass; log a defect or justify intentional refactors with \`// audit-solid-ignore [Assertion Weakening Guard]: <reason>\`.`
    );
  }

  if (newStats.softCount > oldStats.softCount && newStats.hardCount < oldStats.hardCount) {
    findings.push(
      `[Assertion Weakening Guard] ${specRel} downgraded hard \`expect()\` assertion(s) to \`expect.soft()\` (hard: ${oldStats.hardCount} -> ${newStats.hardCount}, soft: ${oldStats.softCount} -> ${newStats.softCount}). Keep hard assertions on behavioral gates.`
    );
  }

  const strictToWeaker =
    newStats.tier3 < oldStats.tier3 &&
    (newStats.tier2 > oldStats.tier2 || newStats.tier1 > oldStats.tier1);
  const partialToExistence =
    newStats.tier2 < oldStats.tier2 && newStats.tier1 > oldStats.tier1;

  if (strictToWeaker || partialToExistence) {
    findings.push(
      `[Assertion Weakening Guard] ${specRel} downgraded assertion matcher strength vs HEAD (strict: ${oldStats.tier3} -> ${newStats.tier3}, partial: ${oldStats.tier2} -> ${newStats.tier2}, existence/visibility: ${oldStats.tier1} -> ${newStats.tier1}). Do not replace behavioral assertions (toHaveText/toEqual/toHaveCount) with weaker matchers (toContainText/toBeVisible/toBeTruthy).`
    );
  }

  if (newStats.guardedCount > oldStats.guardedCount) {
    findings.push(
      `[Assertion Weakening Guard] ${specRel} newly wrapped ${newStats.guardedCount - oldStats.guardedCount} \`expect()\` assertion(s) inside \`try/catch\`, \`.catch()\`, or conditional \`if (...)\` vs HEAD. Keep assertions unconditional.`
    );
  }

  return findings;
}

/**
 * Runs the diff-based Assertion Weakening Guard against `git HEAD` for any modified
 * spec files present in `specFiles`. Gracefully no-ops outside a git repo or without HEAD.
 */
export function auditSpecAssertionWeakening(rootDir, specFiles) {
  if (!Array.isArray(specFiles) || specFiles.length === 0) return [];
  if (!fs.existsSync(path.join(rootDir, '.git'))) return [];

  const headCheck = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: rootDir,
    encoding: 'utf8',
    timeout: 3000,
  });
  if (headCheck.status !== 0) return [];

  const diffRes = spawnSync('git', ['diff', '--name-only', 'HEAD', '--', 'tests/'], {
    cwd: rootDir,
    encoding: 'utf8',
    timeout: 3000,
  });
  if (diffRes.status !== 0 || !diffRes.stdout) return [];

  const specRelSet = new Set(
    specFiles.map((f) => path.relative(rootDir, f).replace(/\\/g, '/'))
  );
  const violations = [];

  for (const rawLine of diffRes.stdout.split(/\r?\n/)) {
    const relPath = rawLine.trim().replace(/\\/g, '/');
    if (!relPath || !relPath.endsWith('.spec.ts') || !specRelSet.has(relPath)) continue;
    const absPath = path.join(rootDir, relPath);
    if (!fs.existsSync(absPath)) continue;

    const showRes = spawnSync('git', ['show', `HEAD:${relPath}`], {
      cwd: rootDir,
      encoding: 'utf8',
      timeout: 3000,
    });
    if (showRes.status !== 0) continue; // Newly added spec not in HEAD

    const newContent = fs.readFileSync(absPath, 'utf8');
    violations.push(...analyzeSpecAssertionDiff(relPath, showRes.stdout, newContent));
  }

  return violations;
}
