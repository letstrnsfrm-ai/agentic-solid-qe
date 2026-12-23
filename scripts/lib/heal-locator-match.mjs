/**
 * Deterministic Locator Matching, Snapshot Priority & Safe Line Patching (`scripts/lib/heal-locator-match.mjs`).
 *
 * Extracted from `scripts/heal-drift.mjs` to keep the monolith under the line ratchet while fixing:
 *   1. Fresh `error-context.md` `# Page snapshot` YAML taking priority over stale `.agent-browser/*.yml`.
 *   2. Playwright 1.64 `Location: tests/...` parsing in `error-context.md`.
 *   3. Matching class field initializers (`readonly btn = ...`) and getter/method returns (`return this.page...`),
 *      regex alternation locators (`/create a bucket|add bucket/i`), and trailing `.first()`/`.last()`.
 *   4. Conservative semantic action-synonym scoring (role-locked, still fail-closed when ambiguous).
 *   5. In-place expression patching preserving indentation, `return`/`readonly`, and trailing `.first()`/`.last()`.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */

const ACTION_SYNONYM_GROUPS = [
  ['save', 'store', 'persist', 'update', 'apply', 'keep'],
  ['create', 'add', 'new', 'compose', 'make', 'insert'],
  ['delete', 'remove', 'trash', 'discard', 'erase', 'destroy'],
  ['edit', 'modify', 'rename', 'change', 'alter'],
  ['cancel', 'close', 'dismiss', 'abort'],
  ['submit', 'confirm', 'send', 'post', 'commit'],
  ['login', 'signin', 'sign'],
  ['logout', 'signout', 'exit'],
  ['search', 'find', 'filter', 'lookup'],
  ['settings', 'preferences', 'config', 'configuration'],
  ['back', 'return', 'previous'],
  ['changes', 'modifications', 'edits', 'updates'],
  ['item', 'record', 'entry', 'dish', 'recipe', 'task', 'project'],
];

const SYNONYM_INDEX = new Map();
for (let g = 0; g < ACTION_SYNONYM_GROUPS.length; g++) {
  for (const word of ACTION_SYNONYM_GROUPS[g]) {
    if (!SYNONYM_INDEX.has(word)) SYNONYM_INDEX.set(word, new Set());
    SYNONYM_INDEX.get(word).add(g);
  }
}

export function areActionSynonyms(tokA, tokB) {
  if (!tokA || !tokB || tokA === tokB) return false;
  const ga = SYNONYM_INDEX.get(tokA);
  const gb = SYNONYM_INDEX.get(tokB);
  if (!ga || !gb) return false;
  for (const g of ga) {
    if (gb.has(g)) return true;
  }
  return false;
}

/**
 * Extracts Playwright spec path from `error-context.md` content, supporting both
 * `Test:/Spec:/File:` headers and Playwright 1.64 `- Location: tests/...:line:col`.
 */
export function extractErrorContextSpecPath(content) {
  const text = String(content || '');
  const headerMatch = text.match(/(?:Test|Spec|File):\s*([^\n]+)/i);
  if (headerMatch) return headerMatch[1].trim();
  const locMatch = text.match(/^\s*-\s*Location:\s*([^\n]+)/im);
  if (locMatch) {
    return locMatch[1].trim().replace(/:\d+(?::\d+)?$/, '').replace(/\\/g, '/');
  }
  return null;
}

/**
 * Extracts an embedded `# Page snapshot` YAML block from Playwright error text / `error-context.md`.
 */
export function extractEmbeddedSnapshotYaml(errorText) {
  const text = String(errorText || '');
  const headed = text.match(/# Page snapshot[\s\S]*?```yaml\r?\n([\s\S]*?)```/i);
  if (headed) return headed[1];
  const anyFenced = text.match(/```yaml\r?\n([\s\S]*?)```/i);
  if (anyFenced) return anyFenced[1];
  const bare = text.match(/# Page snapshot\s*\r?\n([\s\S]+)/i);
  if (bare) return bare[1];
  return '';
}

/**
 * Chooses the freshest ARIA snapshot YAML for scoring.
 * Explicit caller snapshot always wins; otherwise prefer telemetry or `error-context.md`
 * from the actual failing run over a potentially stale `.agent-browser/*.yml` file.
 */
export function selectBestSnapshotText({
  optionsSnapshotText = '',
  hasExplicitSnapshot = false,
  explicitSnapshotFileText = '',
  primaryRecSnapshotText = '',
  artifactErrorText = '',
  fallbackErrorText = '',
  latestDirSnapshotText = '',
} = {}) {
  if (optionsSnapshotText) return { snapshotText: optionsSnapshotText, source: 'option-text' };
  if (hasExplicitSnapshot && explicitSnapshotFileText) {
    return { snapshotText: explicitSnapshotFileText, source: 'option-file' };
  }
  if (primaryRecSnapshotText) return { snapshotText: primaryRecSnapshotText, source: 'telemetry' };
  const embedded =
    extractEmbeddedSnapshotYaml(artifactErrorText) || extractEmbeddedSnapshotYaml(fallbackErrorText);
  if (embedded) return { snapshotText: embedded, source: 'error-context' };
  if (latestDirSnapshotText) return { snapshotText: latestDirSnapshotText, source: 'snapshot-dir' };
  return { snapshotText: '', source: 'none' };
}

/**
 * Extracts human label text from a semantic locator expression, handling both quoted strings
 * and regex literals (including alternations like `/create a bucket|add bucket/i`).
 */
export function extractLocatorLabelText(expr) {
  const text = String(expr || '');
  const nameOption = text.match(/name\s*:\s*(?:'([^']*)'|"([^"]*)"|\/((?:\\\/|[^/])+)\/[gimsuy]*)/i);
  if (nameOption) {
    return (nameOption[1] ?? nameOption[2] ?? nameOption[3] ?? '')
      .replace(/\\(.)/g, '$1')
      .replace(/[\^$|()[\]{}*+?]/g, ' ')
      .trim();
  }
  const direct = text.match(/getBy(?:Label|Placeholder|Text|AltText|Title|TestId)\(\s*(?:'([^']*)'|"([^"]*)"|\/((?:\\\/|[^/])+)\/[gimsuy]*)/i);
  if (direct) {
    return (direct[1] ?? direct[2] ?? direct[3] ?? '')
      .replace(/\\(.)/g, '$1')
      .replace(/[\^$|()[\]{}*+?]/g, ' ')
      .trim();
  }
  return '';
}

/**
 * Strips trailing `.first()` / `.last()` from a locator expression for matching/patching.
 */
export function splitTrailingSelectorModifier(expr) {
  const text = String(expr || '').trim();
  const m = text.match(/^(.*?)(\.(?:first|last)\(\))$/);
  if (m) return { core: m[1].trim(), trailing: m[2] };
  return { core: text, trailing: '' };
}

const ROLE_NOISE_TOKENS = new Set([
  'button',
  'btn',
  'link',
  'input',
  'field',
  'textbox',
  'checkbox',
  'radio',
  'combobox',
  'select',
  'tab',
  'heading',
  'menuitem',
  'menu',
  'dialog',
  'modal',
  'element',
  'control',
]);

export function filterLabelQueryTokens(tokens) {
  const arr = [...tokens].filter(Boolean);
  const filtered = arr.filter((t) => !ROLE_NOISE_TOKENS.has(t));
  return new Set(filtered.length > 0 ? filtered : arr);
}

/**
 * Scores a single token overlap between query tokens and snapshot node tokens,
 * adding conservative action-synonym credit when `roleMatches` is true.
 */
export function computeTokenOverlapScore(rawQueryTokens, nodeTokens, roleMatches = false) {
  const queryTokens = filterLabelQueryTokens(rawQueryTokens);
  let overlap = 0;
  let synonymHits = 0;
  for (const t of queryTokens) {
    if (nodeTokens.has(t)) {
      overlap += 1;
      continue;
    }
    let matchedPartial = false;
    for (const nt of nodeTokens) {
      if (nt.includes(t) || t.includes(nt)) {
        overlap += 0.6;
        matchedPartial = true;
        break;
      }
    }
    if (!matchedPartial && roleMatches) {
      for (const nt of nodeTokens) {
        if (areActionSynonyms(t, nt)) {
          overlap += 0.85;
          synonymHits += 1;
          break;
        }
      }
    }
  }
  const denom = Math.max(1, Math.min(queryTokens.size, nodeTokens.size || 1));
  const tokenScore = queryTokens.size > 0 ? Math.min(1, overlap / denom) : 0;
  return { tokenScore, synonymHits };
}

function findFramePrefix(rhs) {
  if (!rhs.startsWith('frameLocator(')) return '';
  let i = 'frameLocator('.length;
  let depth = 1;
  let quote = null;
  while (i < rhs.length && depth > 0) {
    const ch = rhs[i];
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
    }
    i++;
  }
  if (depth === 0 && rhs[i] === '.') return rhs.slice(0, i + 1);
  return '';
}

const LOCATOR_DECL_PATTERNS = [
  // Constructor assignment: this.saveBtn = this.page.getByRole(...);
  { kind: 'assign', re: /^(\s*this\.([a-zA-Z0-9_]+)\s*=\s*)(this\.root\.|this\.page\.|page\.)(.+);(\s*)$/ },
  // Class field initializer: readonly saveBtn = this.page.getByRole(...);
  { kind: 'field', re: /^(\s*(?:(?:public|private|protected)\s+)?(?:readonly\s+)?([a-zA-Z0-9_]+)\s*(?::\s*Locator\s*)?=\s*)(this\.root\.|this\.page\.|page\.)(.+);(\s*)$/ },
  // Getter or method return: return this.page.getByRole(...);
  { kind: 'return', re: /^(\s*return\s+)(this\.root\.|this\.page\.|page\.)(.+);(\s*)$/ },
];

function extractEnclosingMethodName(lines, lineIndex) {
  for (let j = lineIndex - 1; j >= Math.max(0, lineIndex - 6); j--) {
    const m = lines[j].match(/^\s*(?:public\s+|private\s+|protected\s+)?(?:get\s+|async\s+)?([a-zA-Z0-9_]+)\s*\([^)]*\)/);
    if (m) return m[1];
  }
  return 'locator';
}

function scoreLocatorLineMatch(rhs, propName, failingLocator, tokenizeFn) {
  const { core: rhsCore } = splitTrailingSelectorModifier(rhs);
  const { core: failCore } = splitTrailingSelectorModifier(failingLocator);
  if (failingLocator && (rhs.includes(failingLocator) || (failCore && rhsCore.includes(failCore)))) {
    return 100;
  }
  const labelText = extractLocatorLabelText(failCore || failingLocator);
  const locTokens = tokenizeFn(labelText || failingLocator);
  if (locTokens.length === 0) return 0;

  // Enforce role match when failingLocator specifies getByRole('...')
  const failRole = String(failingLocator || '').match(/getByRole\(['"]([a-z]+)['"]/i)?.[1]?.toLowerCase();
  const rhsRole = String(rhs || '').match(/getByRole\(['"]([a-z]+)['"]/i)?.[1]?.toLowerCase();
  if (failRole && rhsRole && failRole !== rhsRole) return 0;

  const rhsLabel = extractLocatorLabelText(rhs);
  const rhsTokens = new Set([...tokenizeFn(rhsLabel || rhs), ...tokenizeFn(propName)]);
  const hits = locTokens.filter((t) => rhsTokens.has(t) || rhs.toLowerCase().includes(t)).length;
  if (hits === locTokens.length) return 60 + hits;
  // Regex alternation support: e.g. /create a bucket|add bucket/i where Playwright logged one branch
  if (/\/[^/]+\|[^/]+\//.test(rhs) && hits >= Math.max(1, Math.floor(locTokens.length / 2))) {
    return 40 + hits;
  }
  return 0;
}

/**
 * Finds the best matching Component/Page/Step locator declaration line across SOLID files.
 */
export function findBestComponentLocatorMatch(
  componentFiles,
  projectRoot,
  failingLocator,
  readTextSafe,
  tokenizeFn,
  toRelPath,
  { specPath = '', errorText = '', getAffectedSpecs = null } = {}
) {
  const normSpec = String(specPath || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const errLower = String(errorText || '').replace(/\\/g, '/').toLowerCase();
  let best = null;
  for (const file of componentFiles) {
    const content = readTextSafe(file);
    if (!content) continue;
    const relPath = toRelPath(projectRoot, file);
    const relLower = relPath.toLowerCase();
    const baseLower = relLower.split('/').pop() || '';
    let fileContextBonus = 0;
    if (errLower && (errLower.includes(relLower) || (baseLower && errLower.includes(baseLower)))) {
      fileContextBonus += 50;
    }
    if (normSpec && typeof getAffectedSpecs === 'function') {
      try {
        const affected = getAffectedSpecs(relPath) || [];
        if (affected.some((sp) => String(sp || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase() === normSpec)) {
          fileContextBonus += 35;
        }
      } catch {
        /* ignore impact graph lookup failure */
      }
    }
    // Also check class name mentioned in Playwright stack trace / Test source
    const classMatch = content.match(/export\s+class\s+([A-Za-z0-9_]+)/);
    if (classMatch && errLower && errLower.includes(classMatch[1].toLowerCase())) {
      fileContextBonus += 45;
    }

    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      let matched = null;
      for (const pat of LOCATOR_DECL_PATTERNS) {
        const m = lines[i].match(pat.re);
        if (!m) continue;
        if (pat.kind === 'return') {
          matched = {
            kind: 'return',
            lead: m[1],
            propName: extractEnclosingMethodName(lines, i),
            basePrefix: m[2],
            rhs: m[3],
            trail: m[4],
          };
        } else {
          matched = {
            kind: pat.kind,
            lead: m[1],
            propName: m[2],
            basePrefix: m[3],
            rhs: m[4],
            trail: m[5],
          };
        }
        break;
      }
      if (!matched) continue;
      // Avoid matching `this.root = this.page.locator(...)` unless failingLocator explicitly targets it
      if (matched.propName === 'root' && !/locator\(['"]main['"]\)/i.test(String(failingLocator || ''))) continue;

      const baseScore = scoreLocatorLineMatch(matched.rhs, matched.propName, failingLocator, tokenizeFn);
      if (baseScore <= 0) continue;
      const totalScore = baseScore + fileContextBonus;
      if (!best || totalScore > best.score) {
        const framePrefix = findFramePrefix(matched.rhs);
        const prefix = framePrefix ? `${matched.basePrefix}${framePrefix}` : matched.basePrefix;
        const { trailing } = splitTrailingSelectorModifier(matched.rhs);
        best = {
          score: totalScore,
          filePath: file,
          relPath,
          propertyName: matched.propName,
          lineIndex: i,
          currentExpr: matched.rhs,
          prefix,
          basePrefix: matched.basePrefix,
          lead: matched.lead,
          trail: matched.trail,
          trailingModifier: trailing,
          kind: matched.kind,
        };
      }
    }
  }
  return best;
}

/**
 * Rewrites a matched Component/Page locator line while preserving indentation,
 * `return`/`readonly`/`this.prop =` syntax, and trailing `.first()`/`.last()`.
 */
export function patchComponentLocatorLine(componentMatch, cleanExpr) {
  const effectivePrefix =
    cleanExpr.startsWith('frameLocator(') && componentMatch.basePrefix
      ? componentMatch.basePrefix
      : componentMatch.prefix;
  const hasTrailingInNew = /\.(?:first|last)\(\)$/.test(cleanExpr);
  const trailing = !hasTrailingInNew && componentMatch.trailingModifier ? componentMatch.trailingModifier : '';
  if (typeof componentMatch.lead === 'string') {
    return `${componentMatch.lead}${effectivePrefix}${cleanExpr}${trailing};${componentMatch.trail || ''}`;
  }
  return `    this.${componentMatch.propertyName} = ${effectivePrefix}${cleanExpr}${trailing};`;
}
