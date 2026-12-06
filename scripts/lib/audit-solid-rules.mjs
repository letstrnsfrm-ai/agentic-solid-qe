/**
 * Scoped static heuristics for `scripts/audit-solid.mjs`.
 * Keeps `audit-solid.mjs` under the script-size ratchet while eliminating
 * false positives on stateless helpers, read-only specs, and non-data literals.
 */
import { auditSpecSafetyBridge } from './audit-safety-bridge.mjs';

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
  /(?:defects\/DEFECT-[A-Za-z0-9_.-]+|\bDEFECT-[A-Za-z0-9_.-]+|\b(?:ISSUE|BUG|JIRA)-[A-Za-z0-9_.-]+|#[0-9]{2,}|@(?:skip|guard)-reason\s*:)/i;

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
 * Flags direct DOM queries (`page.locator(...)`, `page.getByRole(...)`, `page.getByText(...)`,
 * `page.frameLocator(...)`, etc.) inside `tests/**\/*.spec.ts`. Specs should delegate element
 * discovery to Page/Component objects (`src/pages/`, `src/components/`) injected via fixtures.
 */
export function auditSpecLocatorEncapsulation(specRel, rawContent) {
  if (/\.setup\.ts$/.test(specRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const findings = [];
  const rawPageQueryRe =
    /\bpage\.(locator|getBy(?:Role|Label|Placeholder|Text|TestId|AltText|Title)|frameLocator|\$\$?)\s*\(/g;

  let match;
  while ((match = rawPageQueryRe.exec(codeOnly)) !== null) {
    const method = match[1];
    const line = codeOnly.slice(0, match.index).split('\n').length;
    findings.push(
      `[SRP Locator Encapsulation] ${specRel}:${line} queries the DOM directly via \`page.${method}(...)\`. Encapsulate locators inside src/pages/ or src/components/ (preferring getByRole, getByLabel, getByPlaceholder, getByTestId) and inject them via src/fixtures/app.fixture.ts.`
    );
  }

  return findings;
}

const MAX_LOCAL_SPEC_TIMEOUT_MS = 60_000;

/**
 * Flags local `retries` overrides and inflated `timeout` (> 60s) inside `tests/**\/*.spec.ts`.
 * Retry and timeout policies belong centrally in `playwright.config.ts` so flaky tests and
 * latency regressions are surfaced rather than hidden per-file.
 */
export function auditSpecCiPolicyHygiene(specRel, rawContent) {
  if (/\.setup\.ts$/.test(specRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const findings = [];

  const configureRe = /\btest\.describe\.configure\s*\(/g;
  let match;
  while ((match = configureRe.exec(codeOnly)) !== null) {
    const openParenIdx = match.index + match[0].length - 1;
    const argsText = extractBalancedArgs(codeOnly, openParenIdx);
    const line = codeOnly.slice(0, match.index).split('\n').length;

    if (/\bretries\s*:\s*[1-9]\d*/.test(argsText)) {
      findings.push(
        `[CI Policy Hygiene] ${specRel}:${line} overrides \`retries\` inside \`test.describe.configure(...)\`. Keep retry policy centralized in playwright.config.ts and quarantine chronic flakes with a linked defect instead.`
      );
    }

    const timeoutMatch = argsText.match(/\btimeout\s*:\s*([0-9_]+)/);
    if (timeoutMatch) {
      const ms = Number(timeoutMatch[1].replace(/_/g, ''));
      if (Number.isFinite(ms) && ms > MAX_LOCAL_SPEC_TIMEOUT_MS) {
        findings.push(
          `[CI Policy Hygiene] ${specRel}:${line} sets local timeout (${ms}ms > ${MAX_LOCAL_SPEC_TIMEOUT_MS}ms) in \`test.describe.configure(...)\`. Keep timeout budgets centralized in playwright.config.ts so latency regressions are not masked.`
        );
      }
    }
  }

  const setTimeoutRe = /\btest\.setTimeout\s*\(\s*([0-9_]+)\s*\)/g;
  while ((match = setTimeoutRe.exec(codeOnly)) !== null) {
    const ms = Number(match[1].replace(/_/g, ''));
    if (Number.isFinite(ms) && ms > MAX_LOCAL_SPEC_TIMEOUT_MS) {
      const line = codeOnly.slice(0, match.index).split('\n').length;
      findings.push(
        `[CI Policy Hygiene] ${specRel}:${line} sets local timeout (${ms}ms > ${MAX_LOCAL_SPEC_TIMEOUT_MS}ms) via \`test.setTimeout(...)\`. Keep timeout budgets centralized in playwright.config.ts.`
      );
    }
  }

  return findings;
}

/**
 * Non-blocking determinism advisory for specs that accumulate conditional branching
 * (`if (...)`) or multiple runtime `test.skip(cond, ...)` guards to survive shared state.
 */
export function auditSpecDeterminism(specRel, rawContent) {
  if (/\.setup\.ts$/.test(specRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const advisories = [];

  const runtimeSkips = [
    ...codeOnly.matchAll(/\btest\.skip\s*\(\s*(?!['"`\s)])/g),
  ].length;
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
 * Non-blocking assertion quality advisory for weak or tautological assertions in specs:
 *  - `toBeGreaterThanOrEqual(0)` (always true for lengths/counts)
 *  - Permissive OR-regexes accepting both records and empty states (`|No Records Found`)
 *  - Visibility-only specs (>= 4 assertions, all `.toBeVisible()` / `.toBeAttached()`)
 */
export function auditSpecAssertionQuality(specRel, rawContent) {
  if (/\.setup\.ts$/.test(specRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const advisories = [];

  let match;
  const gteZeroRe = /\.toBeGreaterThanOrEqual\s*\(\s*0\s*\)/g;
  while ((match = gteZeroRe.exec(codeOnly)) !== null) {
    const line = codeOnly.slice(0, match.index).split('\n').length;
    advisories.push(
      `[Assertion Quality Advisory] ${specRel}:${line} uses tautological \`toBeGreaterThanOrEqual(0)\`. Assert an exact expected count or a strict lower bound (> 0).`
    );
  }

  const permissiveEmptyRe =
    /\.(?:toHaveText|toContainText)\s*\(\s*\/[^/\n]*\|[^/\n]*No\s+(?:Records?\s+Found|Posts?\s+Available|Results?|Data)[^/\n]*\/[gimsuy]*\s*\)/gi;
  while ((match = permissiveEmptyRe.exec(codeOnly)) !== null) {
    const line = codeOnly.slice(0, match.index).split('\n').length;
    advisories.push(
      `[Assertion Quality Advisory] ${specRel}:${line} uses a permissive OR-regex accepting empty-state text. Seed deterministic data via API fixtures and assert the exact expected rows or state.`
    );
  }

  const totalExpects = (codeOnly.match(/\bexpect(?:\.soft)?\s*\(/g) || []).length;
  const visibilityOnlyExpects = (codeOnly.match(/\.toBe(?:Visible|Attached|Hidden)\s*\(/g) || []).length;
  if (totalExpects >= 4 && visibilityOnlyExpects === totalExpects) {
    advisories.push(
      `[Assertion Quality Advisory] ${specRel} has ${totalExpects} assertion(s) that only check visibility. Add behavioral or data assertions (toHaveText, toHaveValue, toHaveURL, toHaveCount) to verify real business state.`
    );
  }

  return advisories;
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
  let specsUsingApiOrSeeder = 0;
  let specsUsingNfr = 0;

  for (const file of specFiles) {
    const specRel = path.relative(root, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const codeOnly = stripComments(raw);
    totalTests += (codeOnly.match(/\btest(?:\.(?:skip|fixme|only))?\s*\(\s*['"`]/g) || []).length;

    if (/\b(?:apiClient|[a-zA-Z0-9_]*Seeder)\b/.test(codeOnly)) {
      specsUsingApiOrSeeder += 1;
    }
    if (/\b(?:a11yCollector|perfCollector|securityCollector|layoutCollector)\b|@nfr\b/.test(codeOnly)) {
      specsUsingNfr += 1;
    }

    violations.push(...auditSpecFixtureDI(specRel, codeOnly));
    violations.push(...auditSpecLocatorEncapsulation(specRel, raw));
    violations.push(...auditSpecCiPolicyHygiene(specRel, raw));
    const safetyBridge = auditSpecSafetyBridge(root, specRel, raw, { stripComments });
    violations.push(...safetyBridge.violations);
    warnings.push(...safetyBridge.warnings);
    violations.push(...auditSkipTraceability(specRel, raw));
    warnings.push(...auditSpecDeterminism(specRel, raw));
    warnings.push(...auditSpecAssertionQuality(specRel, raw));
    warnings.push(...auditSpecLiveDataResilience(specRel, raw));
  }

  let fixturesUseAutoNfr = false;
  let fixturesUseAutoSeeder = false;
  const fixturesDir = path.join(root, 'src', 'fixtures');
  if (fs.existsSync(fixturesDir)) {
    for (const entry of fs.readdirSync(fixturesDir)) {
      if (!entry.endsWith('.ts')) continue;
      const fxCode = stripComments(fs.readFileSync(path.join(fixturesDir, entry), 'utf8'));
      if (/attachRuntimeGuard\s*\([\s\S]*?auto\s*:\s*true/.test(fxCode)) {
        fixturesUseAutoNfr = true;
      }
      if (/\.seed\s*\(/.test(fxCode)) {
        fixturesUseAutoSeeder = true;
      }
    }
  }

  if (totalTests >= 20 || specFiles.length >= 4) {
    if (apiFilesCount === 0 && seederFilesCount === 0) {
      warnings.push(
        `[API/Seeder Advisory] Suite has ${totalTests} tests across ${specFiles.length} specs with 0 API clients or seeders in src/api/ or src/seeders/. Use API-backed state reading/seeding instead of hardcoding shared UI state to prevent environment churn.`
      );
    } else if (specsUsingApiOrSeeder === 0 && !fixturesUseAutoSeeder) {
      warnings.push(
        `[API/Seeder Advisory] Suite has ${totalTests} tests across ${specFiles.length} specs, but 0 specs or fixtures invoke an API client or StateSeeder. Use API-backed seeding + fixture teardown instead of UI-only setup.`
      );
    }

    if (specsUsingNfr === 0 && !fixturesUseAutoNfr) {
      warnings.push(
        `[NFR Activation Advisory] Suite has ${totalTests} tests across ${specFiles.length} specs with 0 specs or auto fixtures invoking NFR telemetry (runtimeGuard, a11yCollector, perfCollector, securityCollector, layoutCollector) or @nfr tags. Add at least one @nfr check on critical routes.`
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

export function auditSpecLiveDataResilience(specRel, rawContent) {
  if (/\.setup\.ts$/.test(specRel)) return [];
  const raw = String(rawContent || '');
  const codeOnly = blankCommentsPreserveLines(raw);
  const warnings = [];
  const hasDynamicData = /\b(?:StateSeeder|stateSeeder|sampleLiveValue|uniqueSuffix|\.seed\s*\(|\.create[A-Z])/.test(codeOnly);
  if (!hasDynamicData) {
    const staticFilterRe = /\.(?:filterBy[A-Za-z0-9_]*|searchBy[A-Za-z0-9_]*|selectFilter[A-Za-z0-9_]*)\s*\(\s*(['"`])([A-Za-z][A-Za-z0-9_-]*\s+[A-Za-z0-9 _-]{2,})\1/g;
    for (const m of codeOnly.matchAll(staticFilterRe)) {
      const line = codeOnly.slice(0, m.index).split('\n').length;
      warnings.push(
        `[Unseeded Filter Assumption Advisory] ${specRel}:${line} filters by static value '${m[2]}' without StateSeeder or sampleLiveValue(). Prefer StateSeeder or sampleLiveValue() to prevent shared-environment data-drift.`
      );
    }
  }
  const condSkipRe = /\btest\.skip\s*\(\s*([^'"`\s,][^,]*),\s*(['"`])([^'"`]+)\2/g;
  for (const m of codeOnly.matchAll(condSkipRe)) {
    if (!/@guard-reason\s*:/i.test(m[3])) {
      const line = codeOnly.slice(0, m.index).split('\n').length;
      warnings.push(
        `[Runtime Guard Hygiene Advisory] ${specRel}:${line} uses conditional test.skip() without '@guard-reason:'. Tag runtime empty-state guards with '@guard-reason: ...' so verify/CI can track guard-skip ratios.`
      );
    }
  }
  return warnings;
}

