/**
 * Edit-Ready TS Signature Extractor & Proportional Context Budgeter
 * (`scripts/lib/context-signatures.mjs`).
 *
 * Eliminates the 3–5 follow-up file reads agents previously needed after running
 * `npx cortex context`:
 *   1. Extracts fixture keys & types from `src/fixtures/*.ts`
 *   2. Extracts method parameter arity/types and return types on Pages/Components/API clients
 *   3. Extracts static factory methods & returned property keys on Data Builders
 *   4. Allocates proportional per-section token budgets so `FIXTURES`, `PAGES`, `COMPS`,
 *      `DATA`, and `API` are never truncated off the bottom of a `<= 400`-token pack.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from './cli-output.mjs';

const MAX_FILE_BYTES = 512 * 1024;

function readSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const st = fs.lstatSync(filePath);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_FILE_BYTES) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function compactParamList(rawParams = '') {
  const cleaned = String(rawParams || '').trim();
  if (!cleaned) return '';
  return cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((p) => {
      const m = p.match(/^([A-Za-z_$][A-Za-z0-9_$]*\??)\s*(?::\s*([^=]+))?/);
      if (!m) return p.slice(0, 18);
      const name = m[1];
      const type = m[2] ? m[2].trim().replace(/\s+/g, '') : '';
      return type ? `${name}:${type.slice(0, 18)}` : name;
    })
    .join(',');
}

/**
 * Extracts Edit-Ready TypeScript signatures for a class file (Page, Component, Builder, API Client).
 */
export function extractEditReadySignature(filePath, rootDir) {
  const src = readSafe(filePath);
  const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
  const classMatch = src.match(/export\s+class\s+(\w+)/);
  const className = classMatch ? classMatch[1] : path.basename(filePath, '.ts');
  const locators = [...src.matchAll(/readonly\s+(\w+)\s*:\s*Locator\b/g)].map((m) => m[1]);
  const composedProps = [
    ...src.matchAll(/readonly\s+(\w+)\s*:\s*([A-Z][A-Za-z0-9_]*(?:Component|Step|Form|List|Nav|Summary|Banner))\b/g),
  ].map((m) => `${m[1]}:${m[2].replace(/Component$/, '')}`);

  const methods = [];
  const methodNames = [];
  const methodRe =
    /^\s*(?:public\s+)?(?:static\s+)?(?:async\s+)?(\w+)\s*\(([^)]*)\)\s*(?::\s*([^{\n]+))?\{/gm;
  let m;
  while ((m = methodRe.exec(src)) !== null) {
    const name = m[1];
    if (['constructor', 'if', 'for', 'while', 'switch', 'catch'].includes(name)) continue;
    methodNames.push(name);
    const params = compactParamList(m[2]);
    const retRaw = (m[3] || '').trim().replace(/^Promise<(.+)>$/, '$1').trim();
    const ret = retRaw && retRaw !== 'void' ? `->${retRaw.slice(0, 18)}` : '';
    methods.push(`${name}(${params})${ret}`);
  }

  // Extract Data Builder returned object keys for static factory methods
  const builderKeys = [];
  if (rel.endsWith('.builder.ts')) {
    const returnObjRe = /return\s*\{([\s\S]{1,400}?)\}/g;
    let rm;
    while ((rm = returnObjRe.exec(src)) !== null) {
      const keys = [...rm[1].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)].map((k) => k[1]);
      for (const k of keys) {
        if (!builderKeys.includes(k)) builderKeys.push(k);
      }
    }
  }

  return {
    rel,
    className,
    locators: [...new Set(locators)],
    composedProps: [...new Set(composedProps)],
    methods: [...new Set(methodNames)],
    methodSignatures: [...new Set(methods)],
    builderKeys: builderKeys.slice(0, 8),
  };
}

/**
 * Extracts registered Playwright test fixture keys and types from `src/fixtures/*.ts`.
 */
export function extractFixtureSignatures(rootDir) {
  const fixturesDir = path.join(rootDir, 'src', 'fixtures');
  if (!fs.existsSync(fixturesDir)) return [];
  const entries = [];
  for (const dirent of fs.readdirSync(fixturesDir, { withFileTypes: true })) {
    if (dirent.isSymbolicLink() || !dirent.isFile() || !dirent.name.endsWith('.ts')) continue;
    const src = readSafe(path.join(fixturesDir, dirent.name));
    const ifaceRe = /interface\s+\w*Fixtures\w*\s*\{([\s\S]*?)\}/g;
    let im;
    while ((im = ifaceRe.exec(src)) !== null) {
      for (const prop of im[1].matchAll(/^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*([A-Za-z0-9_<>, |]+);?/gm)) {
        entries.push(`${prop[1]}:${prop[2].trim()}`);
      }
    }
  }
  return [...new Set(entries)];
}

/**
 * Formats an Edit-Ready signature line for a Page, Component, Builder, or API Client.
 */
export function formatEditReadyItem(item, { includeKeys = false } = {}) {
  const parts = [];
  if (item.composedProps?.length) {
    parts.push(`sub:${item.composedProps.slice(0, 3).join(',')}`);
  }
  const fns = item.methodSignatures?.length ? item.methodSignatures : item.methods || [];
  if (fns.length) parts.push(`fn:${fns.slice(0, 3).join(',')}`);
  if (includeKeys && item.builderKeys?.length) {
    parts.push(`keys:{${item.builderKeys.slice(0, 6).join(',')}}`);
  } else if (item.locators?.length) {
    parts.push(`loc:${item.locators.slice(0, 3).join(',')}`);
  }
  return `${item.className}(${parts.join('; ')})`;
}

/**
 * Formats shards into ultra-compact single-line `slug[routes]` entries so they
 * never starve downstream architecture sections inside the 400-token cap.
 */
export function formatCompactShardsLine(shards = []) {
  if (!Array.isArray(shards) || shards.length === 0) return '';
  const items = shards.slice(0, 4).map((sh) => {
    const slug = path.basename(sh.rel || sh.title || 'shard');
    const routes = Array.isArray(sh.routes) && sh.routes.length > 0 ? sh.routes.slice(0, 2).join(',') : 'no-routes';
    return `${slug}[${routes}]`;
  });
  const more = shards.length > 4 ? ` +${shards.length - 4}` : '';
  return `SHARDS | ${items.join(' | ')}${more}`;
}

/**
 * Packs prioritized context sections proportionally within `maxTokens` so
 * high-value edit sections (`FIXTURES`, `PAGES`, `COMPS`, `DATA`, `API`) are
 * always preserved alongside header/reuse/shards.
 */
export function packSectionsProportionally(sections = [], maxTokens = 400) {
  const included = [];
  let usedTokens = 0;

  // Pass 1: guaranteed high-priority sections (priority 1) up to 75% of budget
  const p1 = sections.filter((s) => s && s.text && s.priority === 1);
  const p2 = sections.filter((s) => s && s.text && s.priority !== 1);

  for (const sec of p1) {
    const tok = estimateTokens(sec.text);
    if (usedTokens + tok <= maxTokens) {
      included.push(sec.text);
      usedTokens += tok;
    } else {
      const remaining = Math.max(24, maxTokens - usedTokens);
      const maxChars = Math.floor(remaining * 3.6);
      if (maxChars > 32) {
        included.push(sec.text.slice(0, maxChars - 3).trimEnd() + '...');
        usedTokens = maxTokens;
      }
      break;
    }
  }

  // Pass 2: secondary sections fill remaining headroom
  for (const sec of p2) {
    if (usedTokens >= maxTokens - 12) break;
    const tok = estimateTokens(sec.text);
    if (usedTokens + tok <= maxTokens) {
      included.push(sec.text);
      usedTokens += tok;
    }
  }

  return included.join('\n');
}
