/**
 * Non-blocking Locator Strength Advisory (`scripts/lib/audit-locator-advisory.mjs`).
 * Inspects Component and Page files (`src/components/`, `src/pages/`) for brittle CSS class
 * selectors, structural pseudo-selectors, deep combinator chains, XPath inside `.locator(...)`
 * calls, and hardcoded positional `.nth(N)` indexing, pushing advisories exclusively into
 * `warnings` (NEVER `violations`).
 * Pure Node.js ESM, zero runtime dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';

const SAFE_ROOT_TAGS = new Set(['body', 'main', 'dialog', 'form', 'header', 'nav', 'footer', 'html']);

const STRUCTURAL_PSEUDO_RE = /:(?:nth-child|nth-of-type|nth-last-child|first-child|last-child)\b/i;
const XPATH_RE = /^(?:xpath=|\(?\/\/)/i;
const CSS_CLASS_RE = /(?:^|[\s>+~,(a-zA-Z0-9*\]])\.[a-zA-Z_-][a-zA-Z0-9_-]*/;
const COMBINATOR_RE = /[>+~]/;

// Matches `.locator('...')`, `.locator("...")`, `.locator(`...`)` linearly without nested quantifiers.
const LOCATOR_CALL_RE = /\.locator\(\s*(?:'([^'\r\n]*)'|"([^"\r\n]*)"|`([^`\r\n]*)`)\s*(?:,|\))/g;
// Matches hardcoded positional `.nth(0)`, `.nth(1)`, etc. (ignores dynamic `.nth(i)` variables).
const NTH_CALL_RE = /\.nth\s*\(\s*(\d+)\s*\)/g;

function stripAttributeBrackets(selector) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '[') {
      depth++;
      continue;
    }
    if (ch === ']' && depth > 0) {
      depth--;
      continue;
    }
    if (depth === 0) out += ch;
  }
  return out;
}

function isAllowlistedCssSelector(withoutAttrs, allowedCssPrefixes) {
  if (!Array.isArray(allowedCssPrefixes) || allowedCssPrefixes.length === 0) return false;
  const classMatches = withoutAttrs.match(/\.[a-zA-Z_-][a-zA-Z0-9_-]*/g);
  if (!classMatches || classMatches.length === 0) return false;
  return classMatches.every((cls) => allowedCssPrefixes.some((prefix) => cls.startsWith(prefix)));
}

function classifyBrittleSelector(rawSelector, allowedCssPrefixes = []) {
  const sel = String(rawSelector || '').trim();
  if (!sel) return null;
  // Skip pure dynamic template interpolation with no static CSS syntax
  if (/^\$\{[^}]+\}$/.test(sel)) return null;

  if (XPATH_RE.test(sel)) {
    return 'XPath selector';
  }
  if (STRUCTURAL_PSEUDO_RE.test(sel)) {
    return 'structural pseudo-selector';
  }

  // Strip attribute selectors (`[data-test="..."]`, `[aria-label="..."]`, `[role="..."]`, `[name="..."]`)
  const withoutAttrs = stripAttributeBrackets(sel).trim();
  if (!withoutAttrs) {
    // Pure attribute contract (e.g. `[data-test="submit"]`, `[aria-label="Close"]`) — safe
    return null;
  }

  // Single `#id` container anchor (e.g. `#header_container`) — safe
  if (/^#[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(withoutAttrs)) {
    return null;
  }

  // Simple semantic root tag or comma-separated list of safe semantic root tags (e.g. `header, nav`, `form, [role="dialog"], main`)
  const commaParts = withoutAttrs.split(',').map((p) => p.trim()).filter(Boolean);
  if (commaParts.length > 0 && commaParts.every((p) => SAFE_ROOT_TAGS.has(p.toLowerCase()))) {
    return null;
  }

  if (CSS_CLASS_RE.test(withoutAttrs)) {
    if (isAllowlistedCssSelector(withoutAttrs, allowedCssPrefixes) && !COMBINATOR_RE.test(withoutAttrs)) {
      return null;
    }
    return 'CSS class selector';
  }

  if (COMBINATOR_RE.test(withoutAttrs)) {
    return 'deep CSS combinator';
  }

  const tokens = withoutAttrs.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    return 'multi-element descendant chain';
  }

  return null;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

const FALLBACK_COMMENT_RE = /@locator-fallback\s*:\s*\S.{8,}/i;

function hasGovernedFallbackComment(rawLines, lineNumber) {
  const idx = lineNumber - 1;
  const current = rawLines[idx] || '';
  const prev = idx > 0 ? rawLines[idx - 1] || '' : '';
  return FALLBACK_COMMENT_RE.test(current) || FALLBACK_COMMENT_RE.test(prev);
}

/**
 * Analyzes a single Component or Page file for brittle `.locator(...)` selectors
 * and hardcoded positional `.nth(N)` indexing.
 * Returns `Array<{ line, selector, reason, message }>`.
 */
export function analyzeComponentLocators(relPath, rawContent, stripCommentsFn, { allowedCssPrefixes = [] } = {}) {
  const raw = String(rawContent || '');
  const rawLines = raw.split(/\r?\n/);
  const source = typeof stripCommentsFn === 'function' ? stripCommentsFn(raw) : raw;
  const normPath = String(relPath || '').replace(/\\/g, '/');
  const findings = [];

  LOCATOR_CALL_RE.lastIndex = 0;
  let match;
  while ((match = LOCATOR_CALL_RE.exec(source)) !== null) {
    const selector = match[1] ?? match[2] ?? match[3] ?? '';
    const reason = classifyBrittleSelector(selector, allowedCssPrefixes);
    if (!reason) continue;
    const line = lineNumberAt(source, match.index);
    if (reason !== 'XPath selector' && reason !== 'structural pseudo-selector' && hasGovernedFallbackComment(rawLines, line)) {
      continue;
    }
    const preview = selector.length > 80 ? `${selector.slice(0, 77)}...` : selector;
    findings.push({
      line,
      selector,
      reason,
      message: `[Locator Strength Advisory] ${normPath}:${line} uses brittle ${reason} in .locator('${preview}'). Prefer semantic locators (getByRole, getByLabel, getByPlaceholder, getByTestId) or stable #id / [data-test*] anchors.`,
    });
  }

  NTH_CALL_RE.lastIndex = 0;
  while ((match = NTH_CALL_RE.exec(source)) !== null) {
    const idx = match[1];
    const line = lineNumberAt(source, match.index);
    if (hasGovernedFallbackComment(rawLines, line)) {
      continue;
    }
    findings.push({
      line,
      selector: `.nth(${idx})`,
      reason: 'positional .nth() indexing',
      message: `[Locator Strength Advisory] ${normPath}:${line} uses positional .nth(${idx}) locator indexing. Prefer semantic scoping (.filter({ hasText }), getByRole, getByLabel, getByPlaceholder, getByTestId).`,
    });
  }

  findings.sort((a, b) => a.line - b.line);
  return findings;
}

const HARD_BRITTLE_REASONS = new Set(['XPath selector', 'structural pseudo-selector']);

/**
 * Audits all discovered component, page, step, and flow files.
 * When `violations` is provided, XPath & structural pseudo-selectors fail as `[Brittle Locator Ban]`
 * and ungoverned CSS class / combinator / `.nth(N)` locators fail as `[Locator Strength Gate]`
 * (unless backed by `@locator-fallback: <reason>` or `allowedCssPrefixes`).
 * When `violations` is omitted, preserves legacy non-blocking advisory behavior in `warnings`.
 */
export function auditLocatorStrength(
  rootDir,
  componentFiles,
  warnings,
  { stripComments, allowedCssPrefixes = [], violations = null } = {}
) {
  if (!Array.isArray(componentFiles) || !Array.isArray(warnings)) return [];
  const allFindings = [];
  for (const filePath of componentFiles) {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
      const findings = analyzeComponentLocators(rel, raw, stripComments, { allowedCssPrefixes });
      for (const f of findings) {
        if (Array.isArray(violations)) {
          const isHardBrittle = HARD_BRITTLE_REASONS.has(f.reason);
          const tag = isHardBrittle ? 'Brittle Locator Ban' : 'Locator Strength Gate';
          const fixHint = isHardBrittle
            ? 'Replace XPath/structural pseudo-selector with semantic getByRole/getByLabel/getByPlaceholder/getByTestId or a stable [data-test*]/#id anchor.'
            : 'Prefer semantic locators (getByRole, getByLabel, getByPlaceholder, getByTestId) or document a justified fallback with `// @locator-fallback: <reason>` (or add prefix to `.audit-solid.json` `allowedCssPrefixes`).';
          const body = f.message.replace(/^\[[^\]]+\]\s*/, '');
          violations.push(`[${tag}] ${body} | Fix: ${fixHint}`);
        } else {
          warnings.push(f.message);
        }
        allFindings.push(f);
      }
    } catch {
      /* non-fatal if a file cannot be read */
    }
  }
  return allFindings;
}
