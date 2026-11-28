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
    );

  return new Set(
    [...sanitized.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])+)\1/g)].map((m) => m[2].trim())
  );
}
