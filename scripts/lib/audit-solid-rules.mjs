/**
 * Scoped static heuristics for `scripts/audit-solid.mjs`.
 * Keeps `audit-solid.mjs` under the script-size ratchet while eliminating
 * false positives on stateless helpers, read-only specs, and non-data literals.
 */

/**
 * Returns true when a component file is a stateless/rootless helper that does
 * not own a single `root: Locator` container:
 *  - Named `*.helper.ts`, OR
 *  - Pure-function module (exports functions/constants with no `class` declaration).
 *
 * Class-based stateless helpers can also explicitly `implements StatelessHelperContract`
 * from `src/contracts/stateless-helper.contract.ts`.
 */
export function isStatelessHelperComponent(filePath, codeOnly) {
  if (filePath.endsWith('.helper.ts')) return true;
  if (!/\bclass\s+[A-Za-z0-9_]+/.test(codeOnly)) return true;
  return false;
}

/**
 * Returns true when a spec body creates, inputs, or mutates data — i.e., when
 * importing a typed Data Builder is genuinely warranted.
 *
 * Read-only specs (navigation, visibility/heading/table assertions, lookups)
 * return false so they are not forced into unused builder imports that conflict
 * with `tsc --noUnusedLocals`.
 */
export function specCreatesOrMutatesData(specBodyOnly) {
  // 1. Direct Playwright input/upload or HTTP write calls
  if (/\.(?:fill|type|pressSequentially|setInputFiles|post|put|patch)\s*\(/.test(specBodyOnly)) {
    return true;
  }

  // 2. Heuristic domain mutation / form-submission method calls with at least one argument
  //    (excludes read-only filter/search helpers such as `addStatusFilter('Taken')`)
  const mutationCallRe =
    /\.((?:create|add|submit|save|register|login|signIn|signUp|update|edit|fill|seed|checkout|placeOrder|invite|upload)[A-Za-z0-9_]*)\s*\(\s*[^)\s]/g;
  for (const m of specBodyOnly.matchAll(mutationCallRe)) {
    if (!/(?:filter|search)/i.test(m[1])) {
      return true;
    }
  }

  return false;
}

/**
 * Extracts string literals from a spec body that are candidates for
 * `[DIP Magic String Ban]`, excluding non-data UI contexts:
 *  - `test.step('...')` titles
 *  - Navigation calls (`goTo('Admin')`, `navigateTo(...)`, `openTab(...)`, etc.)
 *  - Role / enum / status selection calls (`selectUserRole('Admin')`, `selectRole(...)`, etc.)
 *  - Playwright semantic locator queries (`getByRole`, `getByText`, `getByLabel`, etc.)
 *  - Short single-word UI label assertions (`toHaveText('Admin')`, `toBe('Admin')`, etc.)
 */
export function extractSpecMagicStringLiterals(specBodyOnly) {
  const sanitized = specBodyOnly
    // Strip test.step('...') titles (just like test()/test.describe() titles)
    .replace(/\btest\.step\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\])*\1/g, 'test.step(')
    // Strip navigation target literals (e.g. sideNav.goTo('Admin'))
    .replace(
      /\b(?:goTo|goto|navigateTo|navigate|openModule|openSection|openMenu|openTab|selectMenu|selectModule|selectTab|visit)\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\])*\1\s*\)/g,
      '__nav__()'
    )
    // Strip role/status/enum selection literals (e.g. selectUserRole('Admin'))
    .replace(
      /\b(?:selectRole|selectUserRole|filterByRole|selectStatus|filterByStatus|selectOption)\s*\(\s*(['"`])(?:\\.|(?!\1)[^\\])*\1/g,
      '__enum__('
    )
    // Strip Playwright semantic locator queries (e.g. getByRole('link', { name: 'Admin' }))
    .replace(
      /\bgetBy(?:Role|Text|Label|Title|Placeholder|AltText)\s*\([^)\n]*\)/g,
      '__locator__()'
    )
    // Strip short single-word UI label assertions (e.g. toContainText('Admin'), toBe('Admin')),
    // while keeping multi-word validation messages (e.g. 'Epic sadface: ...') checkable
    .replace(
      /\b(?:toHaveText|toContainText|toHaveTitle|toBe|toEqual|toStrictEqual)\s*\(\s*(['"`])[A-Za-z0-9_-]{1,16}\1\s*\)/g,
      '__labelAssert__()'
    )
    // Strip bare array literals of 2+ short single-word UI labels/module names (e.g. ['Admin', 'PIM', 'Leave'])
    .replace(
      /\[\s*(?:(['"`])[A-Za-z0-9_-]{1,20}\1\s*,\s*)+(['"`])[A-Za-z0-9_-]{1,20}\2\s*,?\s*\]/g,
      '__labelList__'
    );

  return new Set(
    [...sanitized.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])+)\1/g)].map((m) => m[2].trim())
  );
}

const TRACEABILITY_MARKER_RE =
  /(?:defects\/DEFECT-[A-Za-z0-9_.-]+|\bDEFECT-[A-Za-z0-9_.-]+|\b(?:ISSUE|BUG|JIRA)-[A-Za-z0-9_.-]+|#[0-9]{2,}|@skip-reason\s*:)/i;

/**
 * Replaces JS/TS line and block comments with spaces while preserving line breaks
 * and string literals, so regex positions map 1-to-1 to original line numbers.
 */
function blankCommentsPreserveLines(source) {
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

/**
 * Extracts the balanced parenthesized argument content starting at `openParenIdx`.
 */
function extractBalancedArgs(code, openParenIdx) {
  let depth = 0;
  let i = openParenIdx;
  while (i < code.length) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return code.slice(openParenIdx + 1, i);
    }
    i += 1;
  }
  return code.slice(openParenIdx + 1);
}

/**
 * Flags bare `test.skip(...)` / `test.fixme(...)` / `test.fail(...)` declarations in specs that lack
 * defect or issue traceability (`defects/DEFECT-...`, `#123`, `ISSUE-...`, or `@skip-reason:`).
 * Single-line and multi-line conditional runtime guards `test.skip(condition, 'reason')` are allowed.
 */
export function auditSkipTraceability(specRel, rawContent) {
  const findings = [];
  const rawLines = rawContent.split(/\r?\n/);
  const codeOnly = blankCommentsPreserveLines(rawContent);

  const callRe = /\btest\.(skip|fixme|fail)\s*\(/g;
  let match;
  while ((match = callRe.exec(codeOnly)) !== null) {
    const kind = match[1];
    const openParenIdx = match.index + match[0].length - 1;
    const argsText = extractBalancedArgs(codeOnly, openParenIdx);

    // Allow conditional runtime skip guards (single- or multi-line): test.skip(cond, 'non-empty reason')
    if (kind === 'skip' && !/^\s*['"`]/.test(argsText) && !/^\s*$/.test(argsText)) {
      if (/,\s*(['"`])[^'"`]*\S[^'"`]*\1\s*,?\s*$/.test(argsText)) continue;
    }

    const lineIdx = codeOnly.slice(0, match.index).split('\n').length - 1;
    const windowStart = Math.max(0, lineIdx - 5);
    const windowEnd = Math.min(rawLines.length - 1, lineIdx + 5);
    const surrounding = rawLines.slice(windowStart, windowEnd + 1).join('\n');
    if (!TRACEABILITY_MARKER_RE.test(surrounding)) {
      findings.push(
        `[Defect Traceability] ${specRel}:${lineIdx + 1} uses \`test.${kind}(...)\` without a defect or reason reference. File a report in defects/DEFECT-<id>.md (or add an issue/#id or \`@skip-reason:\` comment) instead of silently skipping or masking failures.`
      );
    }
  }

  return findings;
}

/**
 * Flags direct `new <Name>Page(page)` or `new <Name>Component(page)` instantiation
 * inside `tests/**\/*.spec.ts` — specs must receive Page/Component objects via
 * `src/fixtures/app.fixture.ts` (or domain `mergeTests` fixtures) for OCP/ISP DI.
 */
export function auditSpecFixtureDI(specRel, codeWithoutComments) {
  if (/\.setup\.ts$/.test(specRel)) return [];
  const matches = [
    ...codeWithoutComments.matchAll(/\bnew\s+([A-Z][A-Za-z0-9_]*(?:Page|Component))\s*\(/g),
  ];
  if (matches.length === 0) return [];
  const uniqueTypes = [...new Set(matches.map((m) => m[1]))];
  return [
    `[OCP/ISP Fixture DI] ${specRel} directly instantiates ${uniqueTypes.join(', ')} with \`new\`. Register Page/Component objects in src/fixtures/app.fixture.ts (or a domain mergeTests fixture) and inject them via test fixtures.`,
  ];
}

/**
 * Orchestrates pit-of-success spec & scaling checks from a single hook in `audit-solid.mjs`.
 */
export function auditPitOfSuccess({
  root,
  fs,
  path,
  stripComments,
  specFiles,
  apiFilesCount,
  seederFilesCount,
  totalShards,
  violations,
  warnings,
}) {
  let totalTests = 0;

  for (const file of specFiles) {
    const specRel = path.relative(root, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const codeOnly = stripComments(raw);
    totalTests += (codeOnly.match(/\btest(?:\.(?:skip|fixme|only))?\s*\(\s*['"`]/g) || []).length;

    violations.push(...auditSpecFixtureDI(specRel, codeOnly));
    violations.push(...auditSkipTraceability(specRel, raw));
  }

  if (totalTests >= 20 || specFiles.length >= 4) {
    if (apiFilesCount === 0 && seederFilesCount === 0) {
      warnings.push(
        `[API/Seeder Advisory] Suite has ${totalTests} tests across ${specFiles.length} specs with 0 API clients or seeders in src/api/ or src/seeders/. Use API-backed state reading/seeding instead of hardcoding shared UI state to prevent environment churn.`
      );
    }

    const tapesDir = path.join(root, '.exploratory', 'tapes');
    let tapeCount = 0;
    if (fs.existsSync(tapesDir)) {
      tapeCount = fs.readdirSync(tapesDir).filter((f) => f.endsWith('.json')).length;
    }
    if (tapeCount === 0 && totalShards === 0) {
      warnings.push(
        `[Workflow Adherence Advisory] Suite has ${totalTests} tests with 0 Session Tapes (.exploratory/tapes/) and 0 domain shards (.agents/domain/). Use \`npx cortex orchestrate --explore\` and domain shards to maintain traceability and avoid component duplication.`
      );
    }
  }
}

