/**
 * Deterministic Playwright Best-Practice & Objective Assertion Quality Checks
 * (`scripts/lib/audit-playwright-practices.mjs`).
 *
 * Enforces objective Playwright & test-automation guardrails across BOTH `src/`
 * and `tests/` so multiple agents receive immediate, fix-oriented feedback:
 *   - [Flaky Wait Ban]: `waitForTimeout()`, `waitForLoadState('networkidle')`, raw `setTimeout()`
 *   - [Playwright Anti-Pattern]: `page.pause()`, legacy `.$()` / `.$$()` / `.elementHandle()` /
 *     `.waitForSelector()`, and `{ force: true }` action bypasses
 *   - [Inflated Action Timeout]: per-action / assertion `{ timeout: N }` > maxActionTimeoutMs (default 15s)
 *   - Promoted objective assertion & isolation bugs:
 *     - [Tautological Assertion]: `toBeGreaterThanOrEqual(0)`, `expect(true).toBe(true)`, match-anything wildcard regex
 *     - [Non-Retrying Assertion]: `expect(await loc.isVisible() / count() / textContent() ...)`
 *     - [Shared Mutable Test State]: top-level `let` reassigned across >= 2 `test()` blocks
 *
 * Pure Node.js ESM, zero runtime dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  blankCommentsPreserveLines,
  extractTestBlocks,
} from './audit-assertion-quality.mjs';

export const DEFAULT_MAX_ACTION_TIMEOUT_MS = 15_000;

const PAUSE_EXEMPT_FILES = new Set([
  'src/shared/ui/explore-handshake.ts',
]);

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Inspects a single TypeScript file (`src/` or `tests/`) for Playwright anti-patterns,
 * flaky waits, and inflated per-action timeouts.
 * Returns `string[]` blocking violations with concrete `| Fix:` guidance.
 */
export function analyzePlaywrightFile(
  relPath,
  rawContent,
  { maxActionTimeoutMs = DEFAULT_MAX_ACTION_TIMEOUT_MS, warnings = null } = {}
) {
  const normRel = String(relPath || '').replace(/\\/g, '/');
  if (/\.setup\.ts$|\.teardown\.ts$/.test(normRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const violations = [];
  let m;

  // 1. [Flaky Wait Ban] — across both src/ and tests/
  const waitTimeoutRe = /\.waitForTimeout\s*\(/g;
  while ((m = waitTimeoutRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, m.index);
    violations.push(
      `[Flaky Wait Ban] ${normRel}:${line} calls \`waitForTimeout()\`. | Fix: Replace arbitrary sleep with web-first \`await expect(locator).toBeVisible()\`, \`locator.waitFor()\`, or \`page.waitForResponse()\`.`
    );
  }

  const networkIdleRe = /\.waitForLoadState\s*\(\s*['"]networkidle['"]\s*\)/g;
  while ((m = networkIdleRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, m.index);
    violations.push(
      `[Flaky Wait Ban] ${normRel}:${line} calls \`waitForLoadState('networkidle')\`. | Fix: Wait for a specific UI element (\`await expect(locator).toBeVisible()\`) or API response (\`page.waitForResponse()\`) instead of flaky networkidle.`
    );
  }

  const rawLines = String(rawContent || '').split(/\r?\n/);
  const timerReasonRe = /@timer-reason\s*:\s*\S.{4,}/i;
  if (!normRel.startsWith('src/shared/')) {
    const rawSetTimeoutRe = /\b(?:globalThis\.)?setTimeout\s*\(/g;
    while ((m = rawSetTimeoutRe.exec(codeOnly)) !== null) {
      const line = lineAt(codeOnly, m.index);
      const curLine = rawLines[line - 1] || '';
      const prevLine = line > 1 ? rawLines[line - 2] || '' : '';
      if (timerReasonRe.test(curLine) || timerReasonRe.test(prevLine)) continue;
      violations.push(
        `[Flaky Wait Ban] ${normRel}:${line} uses raw \`setTimeout()\`. | Fix: Remove timer-based sleeps and use Playwright auto-waiting locators, \`expect.poll()\`, or \`waitForResponse()\` (or document legitimate backoff/polling with \`// @timer-reason: <reason>\`).`
      );
    }
  }

  // 2. [Playwright Anti-Pattern] — page.pause(), legacy elementHandle/$/$$/waitForSelector, { force: true }
  if (!PAUSE_EXEMPT_FILES.has(normRel)) {
    const pauseRe = /\bpage\.pause\s*\(/g;
    while ((m = pauseRe.exec(codeOnly)) !== null) {
      const line = lineAt(codeOnly, m.index);
      violations.push(
        `[Playwright Anti-Pattern] ${normRel}:${line} calls \`page.pause()\`, which hangs headless CI runs. | Fix: Remove \`page.pause()\` before committing.`
      );
    }
  }

  const legacyHandleRe = /\.(?:elementHandle|waitForSelector|\$\$?)\s*\(/g;
  while ((m = legacyHandleRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, m.index);
    const method = m[0].slice(1).replace(/\s*\($/, '');
    violations.push(
      `[Playwright Anti-Pattern] ${normRel}:${line} uses legacy DOM handle API \`.${method}()\`. | Fix: Use auto-retrying Playwright Locators (\`getByRole\`, \`getByLabel\`, \`getByTestId\`, or \`locator.waitFor()\`) instead.`
    );
  }

  const forceReasonRe = /@force-reason\s*:\s*\S.{4,}/i;
  const genericForceReasonRe = /@force-reason\s*:\s*compiled from session tape locatorContract\.force\b/i;
  const forceTrueRe = /\{[^{}\r\n]*\bforce\s*:\s*true\b[^{}\r\n]*\}/g;
  while ((m = forceTrueRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, m.index);
    const curLine = rawLines[line - 1] || '';
    const prevLine = line > 1 ? rawLines[line - 2] || '' : '';
    if (forceReasonRe.test(curLine) || forceReasonRe.test(prevLine)) {
      if (Array.isArray(warnings) && (genericForceReasonRe.test(curLine) || genericForceReasonRe.test(prevLine))) {
        warnings.push(
          `[Playwright Advisory] ${normRel}:${line} uses generic compiled \`@force-reason\` fallback. | Fix: Replace with a specific domain justification (e.g. custom-styled radio/overlay) or remove \`{ force: true }\`.`
        );
      }
      continue;
    }
    violations.push(
      `[Playwright Anti-Pattern] ${normRel}:${line} passes \`{ force: true }\`, bypassing Playwright actionability checks. | Fix: Dismiss blocking overlays/spinners or scroll into view instead of forcing clicks/fills (or document with \`// @force-reason: <reason>\`).`
    );
  }

  // 3. [Inflated Action Timeout] — Playwright action/assertion { timeout: N } > maxActionTimeoutMs (default 15s)
  const pwTimeoutCallRe =
    /\.(?:click|dblclick|fill|type|press|pressSequentially|check|uncheck|hover|focus|tap|selectOption|setInputFiles|clear|dragTo|scrollIntoViewIfNeeded|waitFor|waitForSelector|waitForEvent|waitForResponse|waitForRequest|waitForURL|waitForLoadState|waitForFunction|goto|reload|goBack|goForward|screenshot|textContent|innerText|innerHTML|inputValue|getAttribute|isVisible|isHidden|isEnabled|isDisabled|isChecked|isEditable|toBeVisible|toBeHidden|toBeAttached|toBeEnabled|toBeDisabled|toBeChecked|toBeEditable|toBeEmpty|toBeFocused|toBeInViewport|toHaveText|toContainText|toHaveValue|toHaveValues|toHaveCount|toHaveURL|toHaveTitle|toHaveAttribute|toHaveClass|toContainClass|toHaveCSS|toHaveId|toHaveRole|toHaveAccessibleName|toHaveAccessibleDescription|toHaveAccessibleErrorMessage|toHaveScreenshot|toMatchAriaSnapshot|toPass)\s*\([^)\r\n]*\{[^{}\r\n]*\btimeout\s*:\s*([0-9_]+)\b/g;
  while ((m = pwTimeoutCallRe.exec(codeOnly)) !== null) {
    const ms = Number(m[1].replace(/_/g, ''));
    if (Number.isFinite(ms) && ms > maxActionTimeoutMs) {
      const line = lineAt(codeOnly, m.index);
      violations.push(
        `[Inflated Action Timeout] ${normRel}:${line} sets local \`{ timeout: ${ms} }\` (> ${maxActionTimeoutMs}ms). | Fix: Remove inflated per-action timeout overrides and rely on centralized playwright.config.ts budgets or wait for a deterministic API/UI signal.`
      );
    }
  }

  return violations;
}

/**
 * Audits all `src/` and `tests/` files for Playwright best practices.
 * Note: `waitForTimeout` / `networkidle` in specs are also handled here with line numbers
 * and `| Fix:` hints; callers should avoid duplicating those checks in `audit-solid.mjs`.
 */
export function auditPlaywrightPractices(
  rootDir,
  { srcFiles = [], specFiles = [], maxActionTimeoutMs = DEFAULT_MAX_ACTION_TIMEOUT_MS, warnings = null } = {}
) {
  const violations = [];
  const seen = new Set();
  for (const absPath of [...srcFiles, ...specFiles]) {
    if (seen.has(absPath)) continue;
    seen.add(absPath);
    if (!fs.existsSync(absPath)) continue;
    try {
      const raw = fs.readFileSync(absPath, 'utf8');
      const rel = path.relative(rootDir, absPath).replace(/\\/g, '/');
      violations.push(...analyzePlaywrightFile(rel, raw, { maxActionTimeoutMs, warnings }));
    } catch {
      /* read failures are reported by audit-solid.mjs */
    }
  }
  return violations;
}

/**
 * Promoted objective assertion & test-isolation bugs (blocking violations).
 * Previously warning-only heuristics in `audit-assertion-quality.mjs`, now hard-failed:
 *   1. Tautological `toBeGreaterThanOrEqual(0)`
 *   2. Tautological literal `expect(true).toBe(true)` / `expect(1).toEqual(1)`
 *   3. Match-anything wildcard regexes
 *   4. Non-retrying locator snapshot `expect(await loc.isVisible()).toBe(true)`
 *   5. Shared mutable `let` reassigned across >= 2 `test()` blocks
 */
export function auditSpecObjectiveQuality(specRel, rawContent) {
  const normRel = String(specRel || '').replace(/\\/g, '/');
  if (/\.setup\.ts$|\.teardown\.ts$/.test(normRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const violations = [];
  let match;

  // 1. Tautological toBeGreaterThanOrEqual(0)
  const gteZeroRe = /\.toBeGreaterThanOrEqual\s*\(\s*0\s*\)/g;
  while ((match = gteZeroRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, match.index);
    violations.push(
      `[Tautological Assertion] ${normRel}:${line} uses \`toBeGreaterThanOrEqual(0)\`, which can never fail for counts/lengths. | Fix: Assert an exact expected count (\`toHaveCount(N)\`) or strict lower bound (\`toBeGreaterThan(0)\`).`
    );
  }

  // 2. Identical literal tautologies
  const literalTautologyRe =
    /\bexpect(?:\.soft)?\s*\(\s*(true|false|null|undefined|\d+|'[^'\r\n]*'|"[^"\r\n]*")\s*\)\s*\.(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/g;
  while ((match = literalTautologyRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, match.index);
    violations.push(
      `[Tautological Assertion] ${normRel}:${line} compares identical literals (\`expect(${match[1]})...\`). | Fix: Assert live application state via Page/Component locators or API responses.`
    );
  }

  // 3. Match-anything wildcard regexes
  const wildcardRegexRe =
    /\.(?:toHaveURL|toHaveText|toContainText|toMatch|toHaveTitle)\s*\(\s*\/\^?\.\*\$?\/[gimsuy]*\s*\)/g;
  while ((match = wildcardRegexRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, match.index);
    violations.push(
      `[Tautological Assertion] ${normRel}:${line} uses a match-anything wildcard regex (\`/.*/\`). | Fix: Assert a specific route pattern, heading, or domain value.`
    );
  }

  // 4. Non-retrying locator snapshot assertions
  const nonRetryingRe =
    /\bexpect(?:\.soft)?\s*\(\s*await\s+[^()\n]*\.(isVisible|isHidden|isEnabled|isDisabled|isChecked|isEditable|textContent|innerText|count|inputValue)\s*\([^)\n]*\)\s*\)/g;
  while ((match = nonRetryingRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, match.index);
    violations.push(
      `[Non-Retrying Assertion] ${normRel}:${line} asserts on a point-in-time snapshot \`await ...${match[1]}()\`. | Fix: Use auto-retrying web-first assertions (\`await expect(locator).toBeVisible() / toHaveText() / toHaveCount() / toHaveValue()\`).`
    );
  }

  // 5. Shared mutable `let` declared outside `test()` and reassigned inside `test()` when >= 2 tests exist
  const testBlocks = extractTestBlocks(codeOnly);
  if (testBlocks.length >= 2) {
    let outsideTests = '';
    let cursor = 0;
    for (const blk of testBlocks) {
      outsideTests += codeOnly.slice(cursor, blk.bodyStartIndex);
      outsideTests += ' '.repeat(blk.bodyEndIndex - blk.bodyStartIndex);
      cursor = blk.bodyEndIndex;
    }
    outsideTests += codeOnly.slice(cursor);

    const letRe = /(?:^|[;\n])\s*let\s+([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
    const seenVars = new Set();
    while ((match = letRe.exec(outsideTests)) !== null) {
      const varName = match[1];
      if (seenVars.has(varName)) continue;
      const before = outsideTests.slice(Math.max(0, match.index - 20), match.index);
      if (/\bfor\s*\(\s*$/.test(before)) continue;
      const assignRe = new RegExp(`\\b${varName}\\s*(?:=(?!=)|\\+=|-=|\\+\\+|--)`);
      const mutatingBlocks = testBlocks.filter((b) => assignRe.test(b.body));
      if (mutatingBlocks.length >= 1) {
        seenVars.add(varName);
        const line = lineAt(codeOnly, match.index);
        violations.push(
          `[Shared Mutable Test State] ${normRel}:${line} mutates shared \`let ${varName}\` across \`test()\` blocks. | Fix: Move state inside each \`test()\` or inject isolated per-test state via Playwright fixtures / StateSeeder.`
        );
      }
    }
  }

  return violations;
}
