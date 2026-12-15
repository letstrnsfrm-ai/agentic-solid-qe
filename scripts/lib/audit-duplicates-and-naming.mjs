/**
 * Deterministic Naming Conventions, Business-Facing Test Titles, and
 * Duplicate / Shared-Module Detection (`scripts/lib/audit-duplicates-and-naming.mjs`).
 *
 * Prevents multi-agent drift:
 *   - [Naming Convention Gate]: kebab-case filenames + role suffixes in `src/` and `tests/`
 *   - [Business Language Rule]: bans UI mechanics jargon in `test()` and `test.describe()` titles
 *   - [Test Title Readability]: rejects opaque ID-only titles (`test 1`, `TC-123`)
 *   - [Duplicate Exported Symbol]: blocks duplicate exported classes/interfaces/functions across `src/`
 *   - [Duplicate Module Filename]: blocks duplicate module basenames across `src/` (except `index.ts`)
 *   - [Duplicate Test Title]: blocks duplicate normalized `test()` titles across `tests/`
 *   - [Duplicate Locator Similarity]: detects >= 70% locator overlap across modules (diff-ratchet
 *     to violation when newly introduced, otherwise warning) with reuse/promotion guidance
 *
 * Pure Node.js ESM, zero runtime dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { blankCommentsPreserveLines, findMatchingClose } from './audit-assertion-quality.mjs';

const KEBAB_TS_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9-]+)*\.ts$/;

const IMPLEMENTATION_JARGON_RE =
  /\b(?:click|press|hover|locator|selector|xpath|css|dom|getbyrole|getbylabel|getbytestid|getbyplaceholder|getbytext|input\s+field|checkbox|dropdown|data-testid)\b/i;

const ROLE_DIR_SUFFIX_RULES = [
  { match: /^(?:src\/pages|src\/domains\/[^/]+\/pages)\//, suffixes: ['.page.ts'], label: '*.page.ts' },
  { match: /^(?:src\/components|src\/shared\/components|src\/domains\/[^/]+\/components)\//, suffixes: ['.component.ts', '.helper.ts'], label: '*.component.ts or *.helper.ts' },
  { match: /^(?:src\/steps|src\/domains\/[^/]+\/steps)\//, suffixes: ['.step.ts'], label: '*.step.ts' },
  { match: /^(?:src\/flows|src\/domains\/[^/]+\/flows)\//, suffixes: ['.flow.ts'], label: '*.flow.ts' },
  { match: /^(?:src\/data|src\/domains\/[^/]+\/data)\//, suffixes: ['.builder.ts', '.helper.ts', '.types.ts'], label: '*.builder.ts' },
  { match: /^(?:src\/seeders|src\/domains\/[^/]+\/seeders)\//, suffixes: ['.seeder.ts', '-seeder.ts'], label: '*.seeder.ts' },
  { match: /^(?:src\/api|src\/domains\/[^/]+\/api)\//, suffixes: ['.client.ts', '.api.ts', '.helper.ts', '.bridge.ts'], label: '*.client.ts or *.api.ts' },
  { match: /^(?:src\/fixtures|src\/domains\/[^/]+\/fixtures)\//, suffixes: ['.fixture.ts'], label: '*.fixture.ts' },
  { match: /^src\/contracts\//, suffixes: ['.contract.ts'], label: '*.contract.ts' },
  { match: /^tests\//, suffixes: ['.spec.ts', '.setup.ts', '.teardown.ts'], label: '*.spec.ts (or .setup.ts/.teardown.ts)' },
];

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Audits file naming conventions across `src/` and `tests/`.
 */
export function auditFileNaming(rootDir, files) {
  const violations = [];
  for (const absPath of files) {
    const rel = path.relative(rootDir, absPath).replace(/\\/g, '/');
    const base = path.basename(rel);
    if (!base.endsWith('.ts') || base.endsWith('.d.ts')) continue;

    if (!KEBAB_TS_RE.test(base)) {
      violations.push(
        `[Naming Convention Gate] ${rel} does not use kebab-case filename '${base}'. | Fix: Rename to lowercase kebab-case (e.g. '${base.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/_/g, '-').toLowerCase()}').`
      );
      continue;
    }

    if (base === 'index.ts') continue;
    for (const rule of ROLE_DIR_SUFFIX_RULES) {
      if (rule.match.test(rel)) {
        if (!rule.suffixes.some((s) => base.endsWith(s))) {
          violations.push(
            `[Naming Convention Gate] ${rel} does not match required role suffix (${rule.label}). | Fix: Rename '${base}' to end with ${rule.label} or move it to the matching directory.`
          );
        }
        break;
      }
    }
  }
  return violations;
}

/**
 * Strips `@tag` tokens and `(Compiled from Session Tape: ...)` provenance notes
 * before evaluating whether a test or describe title is business-facing.
 */
function cleanBusinessTitle(rawTitle) {
  return String(rawTitle || '')
    .replace(/\(\s*Compiled from Session Tape:[^)]*\)/gi, '')
    .replace(/\[[^\]]*@[a-z0-9_-]+[^\]]*\]/gi, '')
    .replace(/@[a-z0-9_-]+/gi, '')
    .trim();
}

const BUILTIN_ALLOWED_BUSINESS_TERMS = ['Shadow DOM'];

function escapeRegexLiteral(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Removes built-in allowed technical domain phrases (e.g. "Shadow DOM") and
 * optional repo-level `.audit-solid.json` `allowedBusinessTerms` before running
 * the UI-mechanics jargon check.
 */
export function stripAllowedBusinessTerms(text, allowedBusinessTerms = [], { onConfigTermMatch = null } = {}) {
  let out = String(text || '');
  for (const raw of BUILTIN_ALLOWED_BUSINESS_TERMS) {
    const pattern = escapeRegexLiteral(raw).replace(/\s+/g, '\\s+');
    out = out.replace(new RegExp(`\\b${pattern}\\b`, 'gi'), ' ');
  }
  const configured = Array.isArray(allowedBusinessTerms) ? allowedBusinessTerms : [];
  for (const raw of configured) {
    const term = String(raw || '').trim();
    if (!term) continue;
    const pattern = escapeRegexLiteral(term).replace(/\s+/g, '\\s+');
    const re = new RegExp(`\\b${pattern}\\b`, 'gi');
    if (re.test(out)) {
      if (typeof onConfigTermMatch === 'function') onConfigTermMatch(term);
      out = out.replace(re, ' ');
    }
  }
  return out;
}

/**
 * Audits `test('...')` and `test.describe('...')` titles for UI-mechanics jargon
 * and opaque ID-only titles (`test 1`, `TC-123`).
 */
export function auditSpecBusinessTitles(specRel, rawContent, { allowedBusinessTerms = [], suppressed = null } = {}) {
  const normRel = String(specRel || '').replace(/\\/g, '/');
  if (/\.setup\.ts$|\.teardown\.ts$/.test(normRel)) return [];
  const codeOnly = blankCommentsPreserveLines(String(rawContent || ''));
  const violations = [];

  const titleRe = /(?<![.\w$])test(?:\.(?:describe|only|skip|fixme))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\r\n])*)\1/g;
  let m;
  while ((m = titleRe.exec(codeOnly)) !== null) {
    const isDescribe = m[0].includes('test.describe');
    const rawTitle = m[2].trim();
    const cleaned = cleanBusinessTitle(rawTitle);
    const line = lineAt(codeOnly, m.index);

    const matchedConfigTerms = [];
    const strippedBuiltinOnly = stripAllowedBusinessTerms(cleaned, []);
    const strippedAll = stripAllowedBusinessTerms(cleaned, allowedBusinessTerms, {
      onConfigTermMatch: (t) => matchedConfigTerms.push(t),
    });
    const jargonMatch = strippedAll.match(IMPLEMENTATION_JARGON_RE);
    if (jargonMatch) {
      const kind = isDescribe ? 'test.describe' : 'test';
      violations.push(
        `[Business Language Rule] ${normRel}:${line} uses UI implementation jargon ('${jargonMatch[0]}') in ${kind}(${JSON.stringify(rawTitle)}). | Fix: Rewrite the title in business-facing language describing user intent or outcome so anyone can understand it.`
      );
      continue;
    }
    if (Array.isArray(suppressed) && matchedConfigTerms.length > 0 && IMPLEMENTATION_JARGON_RE.test(strippedBuiltinOnly)) {
      suppressed.push({
        rule: 'Business Language Rule',
        file: normRel,
        line,
        source: '.audit-solid.json',
        reason: `allowedBusinessTerms: ${matchedConfigTerms.join(', ')}`,
      });
    }

    if (!isDescribe) {
      const wordsWithoutIds = cleaned
        .replace(/\b(?:tc|test|case|spec|bug|issue|jira)[-_#]?\d+\b/gi, '')
        .replace(/[^a-zA-Z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter((w) => w.length >= 2 && /[a-zA-Z]/.test(w));
      if (wordsWithoutIds.length < 2) {
        violations.push(
          `[Test Title Readability] ${normRel}:${line} uses an opaque or overly terse test title ${JSON.stringify(rawTitle)}. | Fix: Use a descriptive business-facing title (at least 2 meaningful words) explaining the scenario and expected outcome.`
        );
      }
    }
  }

  return violations;
}

/**
 * Extracts normalized locator signatures from a component/page/flow file for similarity checks.
 */
function extractLocatorSignatureSet(codeOnly) {
  const sigs = new Set();
  const locRe = /\b(?:getByRole|getByLabel|getByPlaceholder|getByTestId|getByText|getByTitle|getByAltText|locator)\s*\(\s*([^)\r\n]{1,120})\)/g;
  let m;
  while ((m = locRe.exec(codeOnly)) !== null) {
    const normalized = m[0].replace(/\s+/g, ' ').replace(/"/g, "'").trim();
    sigs.add(normalized);
  }
  return sigs;
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Audits `src/` and `tests/` for duplicate exported symbols, duplicate filenames,
 * duplicate test titles, and high locator-set similarity across modules.
 */
export function auditDuplicatesAndSharedModules(
  rootDir,
  { srcFiles = [], specFiles = [], changedFilesSet = null, similarityThreshold = 0.7 } = {}
) {
  const violations = [];
  const warnings = [];

  // 1. Duplicate exported symbols & duplicate basenames across src/
  const symbolToFiles = new Map();
  const baseToFiles = new Map();
  const locatorProfiles = [];

  for (const absPath of srcFiles) {
    if (!fs.existsSync(absPath)) continue;
    const rel = path.relative(rootDir, absPath).replace(/\\/g, '/');
    const base = path.basename(rel);
    if (base !== 'index.ts') {
      const list = baseToFiles.get(base) || [];
      list.push(rel);
      baseToFiles.set(base, list);
    }

    let raw;
    try {
      raw = fs.readFileSync(absPath, 'utf8');
    } catch {
      continue;
    }
    const codeOnly = blankCommentsPreserveLines(raw);

    const exportRe = /\bexport\s+(?:abstract\s+)?(?:class|interface|function)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
    let m;
    while ((m = exportRe.exec(codeOnly)) !== null) {
      const sym = m[1];
      const line = lineAt(codeOnly, m.index);
      const list = symbolToFiles.get(sym) || [];
      list.push({ rel, line });
      symbolToFiles.set(sym, list);
    }

    if (/\.(?:component|page|step|flow)\.ts$/.test(rel)) {
      const sigs = extractLocatorSignatureSet(codeOnly);
      if (sigs.size >= 3) {
        locatorProfiles.push({ rel, sigs });
      }
    }
  }

  for (const [sym, entries] of symbolToFiles.entries()) {
    const uniqueFiles = [...new Map(entries.map((e) => [e.rel, e])).values()];
    if (uniqueFiles.length > 1) {
      const primary = uniqueFiles[0];
      for (let i = 1; i < uniqueFiles.length; i += 1) {
        const dup = uniqueFiles[i];
        violations.push(
          `[Duplicate Exported Symbol] ${dup.rel}:${dup.line} exports '${sym}', which already exists in ${primary.rel}:${primary.line}. | Fix: Reuse '${sym}' from ${primary.rel} or promote it to src/shared/ instead of duplicating it.`
        );
      }
    }
  }

  for (const [base, fileList] of baseToFiles.entries()) {
    if (fileList.length > 1) {
      const sorted = [...fileList].sort();
      for (let i = 1; i < sorted.length; i += 1) {
        violations.push(
          `[Duplicate Module Filename] ${sorted[i]} duplicates filename '${base}' already defined at ${sorted[0]}. | Fix: Consolidate into a single module or promote the shared implementation to src/shared/.`
        );
      }
    }
  }

  // 2. Duplicate normalized test() titles (scoped by enclosing test.describe() path)
  const extractDescribeRanges = (code) => {
    const ranges = [];
    const descRe = /\btest\.describe(?:\.(?:serial|parallel|only|skip|fixme))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\r\n])*)\1/g;
    let dm;
    while ((dm = descRe.exec(code)) !== null) {
      const openParen = code.indexOf('(', dm.index);
      const closeParen = findMatchingClose(code, openParen, '(', ')');
      if (closeParen === -1) continue;
      const bodyStart = code.indexOf('{', openParen);
      if (bodyStart === -1 || bodyStart > closeParen) continue;
      const bodyEnd = findMatchingClose(code, bodyStart, '{', '}');
      if (bodyEnd === -1) continue;
      const title = cleanBusinessTitle(dm[2].trim()).toLowerCase().replace(/\s+/g, ' ');
      ranges.push({ title, start: bodyStart, end: bodyEnd });
    }
    return ranges;
  };

  const titleToLocations = new Map();
  for (const absPath of specFiles) {
    if (!fs.existsSync(absPath)) continue;
    const rel = path.relative(rootDir, absPath).replace(/\\/g, '/');
    let raw;
    try {
      raw = fs.readFileSync(absPath, 'utf8');
    } catch {
      continue;
    }
    const codeOnly = blankCommentsPreserveLines(raw);
    const describeRanges = extractDescribeRanges(codeOnly);
    const testTitleRe = /(?<![.\w$])test(?:\.(?:only|skip|fixme))?\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\r\n])*)\1/g;
    let m;
    while ((m = testTitleRe.exec(codeOnly)) !== null) {
      const rawTitle = m[2].trim();
      const norm = cleanBusinessTitle(rawTitle).toLowerCase().replace(/\s+/g, ' ');
      if (!norm) continue;
      const describeScope = describeRanges
        .filter((r) => m.index >= r.start && m.index <= r.end)
        .map((r) => r.title)
        .filter(Boolean)
        .join(' > ');
      const key = `${describeScope}::${norm}`;
      const line = lineAt(codeOnly, m.index);
      const list = titleToLocations.get(key) || [];
      list.push({ rel, line, rawTitle });
      titleToLocations.set(key, list);
    }
  }

  for (const locs of titleToLocations.values()) {
    if (locs.length > 1) {
      const first = locs[0];
      for (let i = 1; i < locs.length; i += 1) {
        const dup = locs[i];
        violations.push(
          `[Duplicate Test Title] ${dup.rel}:${dup.line} duplicates test title ${JSON.stringify(dup.rawTitle)} already defined at ${first.rel}:${first.line}. | Fix: Merge duplicate test coverage, differentiate the business scenario, or namespace under distinct test.describe() blocks.`
        );
      }
    }
  }

  // 3. High locator-set similarity across components/pages/flows (diff-ratchet)
  for (let i = 0; i < locatorProfiles.length; i += 1) {
    for (let j = i + 1; j < locatorProfiles.length; j += 1) {
      const a = locatorProfiles[i];
      const b = locatorProfiles[j];
      const sim = jaccardSimilarity(a.sigs, b.sigs);
      if (sim >= similarityThreshold) {
        const pct = Math.round(sim * 100);
        const isNewlyTouched =
          changedFilesSet instanceof Set &&
          changedFilesSet.size > 0 &&
          (changedFilesSet.has(a.rel) || changedFilesSet.has(b.rel));
        const target = changedFilesSet?.has(b.rel) ? b.rel : a.rel;
        const existing = target === b.rel ? a.rel : b.rel;
        const msg = `[Duplicate Locator Similarity] ${target} shares ${pct}% of its locators with ${existing}. | Fix: Reuse ${existing} or extract the shared UI region into src/shared/components/.`;
        if (isNewlyTouched) {
          violations.push(msg);
        } else {
          warnings.push(msg);
        }
      }
    }
  }

  return { violations, warnings };
}
