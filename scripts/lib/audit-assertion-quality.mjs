/**
 * First-time test & assertion quality static checks for `scripts/audit-solid.mjs`.
 *
 * Blocking violations (non-suppressible — objective test bugs):
 *   - [Zero-Assertion Test]: `test(...)` block with zero `expect()` / `expect.soft()` / `expect.poll()` calls
 *   - [Unawaited Assertion]: async Playwright web-first matcher called without `await`
 *   - [Swallowed Assertion]: `expect(...)` wrapped in `try/catch` (without rethrow) or `.catch(...)`
 *
 * Non-blocking advisories (heuristics):
 *   - [Assertion Quality Advisory]: tautologies, permissive empty-state regexes, sole `toBeDefined`/`toBeTruthy`,
 *     non-retrying `expect(await loc.isVisible())` snapshots, conditional `if (...) { expect(...) }`,
 *     and per-test visibility-only assertions
 *   - [Test Isolation Advisory]: `test.describe.serial` / `mode: 'serial'` without `@serial-reason:`,
 *     and top-level mutable `let` reassigned across multiple `test()` blocks
 */

export const ASYNC_WEB_FIRST_MATCHERS = new Set([
  'toBeAttached',
  'toBeChecked',
  'toBeDisabled',
  'toBeEditable',
  'toBeEmpty',
  'toBeEnabled',
  'toBeFocused',
  'toBeHidden',
  'toBeInViewport',
  'toBeVisible',
  'toContainClass',
  'toContainText',
  'toHaveAccessibleDescription',
  'toHaveAccessibleErrorMessage',
  'toHaveAccessibleName',
  'toHaveAttribute',
  'toHaveCSS',
  'toHaveClass',
  'toHaveCount',
  'toHaveId',
  'toHaveJSProperty',
  'toHaveRole',
  'toHaveScreenshot',
  'toHaveText',
  'toHaveTitle',
  'toHaveURL',
  'toHaveValue',
  'toHaveValues',
  'toMatchAriaSnapshot',
  'toPass',
]);

/**
 * Replaces JS/TS line and block comments with spaces while preserving line breaks
 * and string literals, so regex positions map 1-to-1 to original line numbers.
 */
export function blankCommentsPreserveLines(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < source.length) {
        const c = source[i];
        out += c;
        i += 1;
        if (c === '\\' && i < source.length) {
          out += source[i];
          i += 1;
        } else if (c === quote) {
          break;
        }
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function skipString(code, startIdx) {
  const quote = code[startIdx];
  let i = startIdx + 1;
  while (i < code.length) {
    if (code[i] === '\\') {
      i += 2;
      continue;
    }
    if (code[i] === quote) return i + 1;
    i += 1;
  }
  return i;
}

/**
 * Finds the index of the matching closing delimiter (`)` or `}`) starting at `openIdx`.
 * Returns -1 if unbalanced.
 */
export function findMatchingClose(code, openIdx, openChar = '(', closeChar = ')') {
  let depth = 0;
  let i = openIdx;
  while (i < code.length) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(code, i);
      continue;
    }
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

/**
 * Extracts active `test('title', ... => { ... })` blocks (excluding `test.skip/fixme/fail/describe/...`).
 */
export function extractTestBlocks(codeOnly) {
  const blocks = [];
  const testCallRe = /(?<![.\w$])test\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\r\n])*)\1/g;
  let match;
  while ((match = testCallRe.exec(codeOnly)) !== null) {
    const openParen = codeOnly.indexOf('(', match.index);
    const closeParen = findMatchingClose(codeOnly, openParen, '(', ')');
    if (closeParen === -1) continue;
    const callBody = codeOnly.slice(openParen + 1, closeParen);
    const arrowIdx = callBody.indexOf('=>');
    let bodyStartInCall = -1;
    if (arrowIdx !== -1) {
      const braceIdx = callBody.indexOf('{', arrowIdx);
      if (braceIdx !== -1) bodyStartInCall = braceIdx;
    } else {
      const fnMatch = /\bfunction\b[^{]*\{/.exec(callBody);
      if (fnMatch) bodyStartInCall = fnMatch.index + fnMatch[0].length - 1;
    }
    if (bodyStartInCall === -1) continue;
    const absBraceOpen = openParen + 1 + bodyStartInCall;
    const absBraceClose = findMatchingClose(codeOnly, absBraceOpen, '{', '}');
    if (absBraceClose === -1) continue;
    blocks.push({
      title: match[2].trim(),
      startLine: lineAt(codeOnly, match.index),
      startIndex: match.index,
      bodyStartIndex: absBraceOpen + 1,
      bodyEndIndex: absBraceClose,
      body: codeOnly.slice(absBraceOpen + 1, absBraceClose),
    });
  }
  return blocks;
}

/**
 * Blocking assertion checks for specs (`tests/**\/*.spec.ts`):
 *   - [Zero-Assertion Test]
 *   - [Unawaited Assertion]
 *   - [Swallowed Assertion]
 */
export function auditSpecAssertionBlocking(specRel, rawContent) {
  if (/\.setup\.ts$|\.teardown\.ts$/.test(specRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const violations = [];

  // 1. [Zero-Assertion Test]
  const testBlocks = extractTestBlocks(codeOnly);
  for (const blk of testBlocks) {
    if (!/\bexpect(?:\.(?:soft|poll|configure))?\s*\(/.test(blk.body)) {
      violations.push(
        `[Zero-Assertion Test] ${specRel}:${blk.startLine} test(${JSON.stringify(blk.title)}) contains 0 assertions. Add at least one behavioral expect() assertion so regressions are detected.`
      );
    }
  }

  // 2. [Unawaited Assertion] & 3a. [Swallowed Assertion] via `.catch(...)`
  const expectRe = /\bexpect(?:\.(?:soft|poll))?\s*\(/g;
  let m;
  while ((m = expectRe.exec(codeOnly)) !== null) {
    const openParen = codeOnly.indexOf('(', m.index);
    const closeParen = findMatchingClose(codeOnly, openParen, '(', ')');
    if (closeParen === -1) continue;
    const afterExpect = codeOnly.slice(closeParen + 1);
    const matcherMatch = afterExpect.match(/^\s*(?:\.\s*not\s*)?\.\s*([A-Za-z0-9_]+)\s*\(/);
    if (!matcherMatch) continue;
    const matcherName = matcherMatch[1];
    const matcherOpenParen = closeParen + 1 + matcherMatch[0].length - 1;
    const matcherCloseParen = findMatchingClose(codeOnly, matcherOpenParen, '(', ')');
    const line = lineAt(codeOnly, m.index);

    // Check `.catch(...)` chained directly on an expect() call
    if (matcherCloseParen !== -1) {
      const trailing = codeOnly.slice(matcherCloseParen + 1);
      if (/^\s*\.\s*catch\s*\(/.test(trailing)) {
        violations.push(
          `[Swallowed Assertion] ${specRel}:${line} chains \`.catch(...)\` on \`expect(...).${matcherName}()\`, silently swallowing assertion failures. Let assertions fail naturally.`
        );
      }
    }

    // Check missing `await` on async web-first matchers
    if (ASYNC_WEB_FIRST_MATCHERS.has(matcherName)) {
      const prefixWindow = codeOnly.slice(Math.max(0, m.index - 120), m.index);
      const isAwaitedOrHandled =
        /\b(?:await|return)\s+$/.test(prefixWindow) ||
        /=>\s*$/.test(prefixWindow) ||
        /\b(?:const|let|var)\s+[A-Za-z0-9_$]+\s*=\s*$/.test(prefixWindow) ||
        /\bPromise\.(?:all|allSettled|race|any)\s*\(\s*\[[\s\S]*$/.test(prefixWindow) ||
        /\.push\s*\(\s*$/.test(prefixWindow);
      if (!isAwaitedOrHandled) {
        violations.push(
          `[Unawaited Assertion] ${specRel}:${line} calls async web-first matcher \`${matcherName}()\` without \`await\`. Prefix with \`await expect(...)\` so the test does not silently pass without asserting.`
        );
      }
    }
  }

  // 3b. [Swallowed Assertion] via `try { ... expect(...) ... } catch (...) { ...without throw... }`
  const tryRe = /\btry\s*\{/g;
  while ((m = tryRe.exec(codeOnly)) !== null) {
    const tryOpen = m.index + m[0].length - 1;
    const tryClose = findMatchingClose(codeOnly, tryOpen, '{', '}');
    if (tryClose === -1) continue;
    const tryBody = codeOnly.slice(tryOpen + 1, tryClose);
    if (!/\bexpect(?:\.(?:soft|poll))?\s*\(/.test(tryBody)) continue;

    const afterTry = codeOnly.slice(tryClose + 1);
    const catchMatch = afterTry.match(/^\s*catch\s*(?:\([^)]*\))?\s*\{/);
    if (!catchMatch) continue; // `try { ... } finally { ... }` without catch is safe
    const catchOpen = tryClose + 1 + catchMatch[0].length - 1;
    const catchClose = findMatchingClose(codeOnly, catchOpen, '{', '}');
    if (catchClose === -1) continue;
    const catchBody = codeOnly.slice(catchOpen + 1, catchClose);
    if (!/\bthrow\b/.test(catchBody) && !/\btest\.fail\s*\(/.test(catchBody)) {
      const line = lineAt(codeOnly, m.index);
      violations.push(
        `[Swallowed Assertion] ${specRel}:${line} wraps \`expect()\` in a \`try/catch\` block that does not rethrow. Let assertions fail naturally or log a tracked defect instead of swallowing failures.`
      );
    }
  }

  return violations;
}

/**
 * Non-blocking assertion quality advisories for weak, tautological, non-retrying,
 * or conditional assertions in specs (`tests/**\/*.spec.ts`).
 */
export function auditSpecAssertionQuality(specRel, rawContent, { excludePromoted = false } = {}) {
  if (/\.setup\.ts$|\.teardown\.ts$/.test(specRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const advisories = [];

  let match;
  if (!excludePromoted) {
    // 1. Tautological `toBeGreaterThanOrEqual(0)`
    const gteZeroRe = /\.toBeGreaterThanOrEqual\s*\(\s*0\s*\)/g;
    while ((match = gteZeroRe.exec(codeOnly)) !== null) {
      const line = lineAt(codeOnly, match.index);
      advisories.push(
        `[Assertion Quality Advisory] ${specRel}:${line} uses tautological \`toBeGreaterThanOrEqual(0)\`. Assert an exact expected count or a strict lower bound (> 0).`
      );
    }

    // 2. Identical literal tautologies: `expect(true).toBe(true)`, `expect(1).toEqual(1)`, etc.
    const literalTautologyRe =
      /\bexpect(?:\.soft)?\s*\(\s*(true|false|null|undefined|\d+|'[^'\r\n]*'|"[^"\r\n]*")\s*\)\s*\.(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/g;
    while ((match = literalTautologyRe.exec(codeOnly)) !== null) {
      const line = lineAt(codeOnly, match.index);
      advisories.push(
        `[Assertion Quality Advisory] ${specRel}:${line} uses tautological literal assertion \`expect(${match[1]})...\`. Assert real application state instead.`
      );
    }

    // 3. Match-anything wildcard regexes: `.toHaveURL(/.*/)`, `.toMatch(/^.*$/)`, `.toHaveText(/.*/)`
    const wildcardRegexRe =
      /\.(?:toHaveURL|toHaveText|toContainText|toMatch|toHaveTitle)\s*\(\s*\/\^?\.\*\$?\/[gimsuy]*\s*\)/g;
    while ((match = wildcardRegexRe.exec(codeOnly)) !== null) {
      const line = lineAt(codeOnly, match.index);
      advisories.push(
        `[Assertion Quality Advisory] ${specRel}:${line} uses a match-anything wildcard regex (\`/.*/\`). Assert a specific route, heading, or domain value.`
      );
    }
  }

  // 4. Permissive OR-regex accepting empty-state text
  const permissiveEmptyRe =
    /\.(?:toHaveText|toContainText)\s*\(\s*\/[^/\n]*\|[^/\n]*No\s+(?:Records?\s+Found|Posts?\s+Available|Results?|Data)[^/\n]*\/[gimsuy]*\s*\)/gi;
  while ((match = permissiveEmptyRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, match.index);
    advisories.push(
      `[Assertion Quality Advisory] ${specRel}:${line} uses a permissive OR-regex accepting empty-state text. Seed deterministic data via API fixtures and assert the exact expected rows or state.`
    );
  }

  if (!excludePromoted) {
    // 5. Non-retrying locator snapshot assertions: `expect(await loc.isVisible()).toBe(true)`
    const nonRetryingRe =
      /\bexpect(?:\.soft)?\s*\(\s*await\s+[^()\n]*\.(isVisible|isHidden|isEnabled|isDisabled|isChecked|isEditable|textContent|innerText|count|inputValue)\s*\([^)\n]*\)\s*\)/g;
    while ((match = nonRetryingRe.exec(codeOnly)) !== null) {
      const line = lineAt(codeOnly, match.index);
      advisories.push(
        `[Assertion Quality Advisory] ${specRel}:${line} asserts on non-retrying \`await ...${match[1]}()\`. Prefer auto-retrying web-first assertions (\`await expect(locator).toBeVisible() / toHaveText() / toHaveCount()\`).`
      );
    }
  }

  // 6. Conditional assertions: `if (... isVisible / count ...) { ... expect(...) ... }` without asserting `else`
  const condIfRe = /\bif\s*\(/g;
  while ((match = condIfRe.exec(codeOnly)) !== null) {
    const condOpen = match.index + match[0].length - 1;
    const condClose = findMatchingClose(codeOnly, condOpen, '(', ')');
    if (condClose === -1) continue;
    const condExpr = codeOnly.slice(condOpen + 1, condClose);
    if (!/\.(?:isVisible|isHidden|isEnabled|isDisabled|isChecked|count)\s*\(/.test(condExpr)) continue;
    const afterCond = codeOnly.slice(condClose + 1);
    const braceMatch = afterCond.match(/^\s*\{/);
    if (!braceMatch) continue;
    const openBrace = condClose + 1 + braceMatch[0].length - 1;
    const closeBrace = findMatchingClose(codeOnly, openBrace, '{', '}');
    if (closeBrace === -1) continue;
    const ifBody = codeOnly.slice(openBrace + 1, closeBrace);
    if (!/\bexpect(?:\.(?:soft|poll))?\s*\(/.test(ifBody)) continue;
    const afterIf = codeOnly.slice(closeBrace + 1);
    const hasAssertingElse = /^\s*else\b[\s\S]{0,250}?\b(?:expect|throw|test\.fail)\b/.test(afterIf);
    if (!hasAssertingElse) {
      const line = lineAt(codeOnly, match.index);
      advisories.push(
        `[Assertion Quality Advisory] ${specRel}:${line} gates \`expect()\` inside a conditional \`if (...)\` branch without an asserting \`else\`. Seed deterministic preconditions so assertions always execute.`
      );
    }
  }

  // 7. Per-test visibility-only or sole-existence (`toBeDefined`/`toBeTruthy`) checks
  const testBlocks = extractTestBlocks(codeOnly);
  if (testBlocks.length > 0) {
    for (const blk of testBlocks) {
      const total = (blk.body.match(/\bexpect(?:\.(?:soft|poll))?\s*\(/g) || []).length;
      if (total === 0) continue;
      const visOnly = (blk.body.match(/\.toBe(?:Visible|Attached|Hidden)\s*\(/g) || []).length;
      if (total >= 3 && visOnly === total) {
        advisories.push(
          `[Assertion Quality Advisory] ${specRel}:${blk.startLine} test(${JSON.stringify(blk.title)}) has ${total} assertion(s) that only check visibility. Add behavioral or data assertions (toHaveText, toHaveValue, toHaveURL, toHaveCount).`
        );
      }
      const weakExistOnly = (blk.body.match(/\.toBe(?:Defined|Truthy)\s*\(/g) || []).length;
      if (weakExistOnly === total) {
        advisories.push(
          `[Assertion Quality Advisory] ${specRel}:${blk.startLine} test(${JSON.stringify(blk.title)}) only checks \`toBeDefined()\`/\`toBeTruthy()\`. Assert concrete values or domain state instead.`
        );
      }
    }
  } else {
    const totalExpects = (codeOnly.match(/\bexpect(?:\.soft)?\s*\(/g) || []).length;
    const visibilityOnlyExpects = (codeOnly.match(/\.toBe(?:Visible|Attached|Hidden)\s*\(/g) || []).length;
    if (totalExpects >= 4 && visibilityOnlyExpects === totalExpects) {
      advisories.push(
        `[Assertion Quality Advisory] ${specRel} has ${totalExpects} assertion(s) that only check visibility. Add behavioral or data assertions (toHaveText, toHaveValue, toHaveURL, toHaveCount) to verify real business state.`
      );
    }
  }

  return advisories;
}

/**
 * Non-blocking test isolation advisories for specs (`tests/**\/*.spec.ts`):
 *   - `test.describe.serial(...)` or `mode: 'serial'` without `@serial-reason:`
 *   - Shared mutable `let` declared outside `test()` and reassigned inside `test()` across >= 2 tests
 */
export function auditSpecTestIsolation(specRel, rawContent, { excludePromoted = false } = {}) {
  if (/\.setup\.ts$|\.teardown\.ts$/.test(specRel)) return [];
  const raw = String(rawContent || '');
  const rawLines = raw.split(/\r?\n/);
  const codeOnly = blankCommentsPreserveLines(raw);
  const advisories = [];

  // 1. Serial mode without `@serial-reason:`
  const serialRe = /\btest\.describe\.serial\s*\(|\bmode\s*:\s*['"`]serial['"`]/g;
  let match;
  while ((match = serialRe.exec(codeOnly)) !== null) {
    const line = lineAt(codeOnly, match.index);
    const windowStart = Math.max(0, line - 4);
    const windowEnd = Math.min(rawLines.length - 1, line + 2);
    const surrounding = rawLines.slice(windowStart, windowEnd + 1).join('\n');
    if (!/@serial-reason\s*:\s*\S+/i.test(surrounding)) {
      advisories.push(
        `[Test Isolation Advisory] ${specRel}:${line} uses serial test execution without \`@serial-reason: <reason>\`. Keep tests independent for parallel CI sharding or document why serial ordering is required.`
      );
    }
  }

  // 2. Shared mutable `let` reassigned inside `test()` blocks when >= 2 tests exist
  if (!excludePromoted) {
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
          advisories.push(
            `[Test Isolation Advisory] ${specRel}:${line} mutates shared \`let ${varName}\` across \`test()\` blocks. Keep state isolated per test or inject via Playwright fixtures.`
          );
        }
      }
    }
  }

  return advisories;
}
