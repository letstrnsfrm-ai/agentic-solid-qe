/**
 * Entity-Bound Data Builder Resolver (`scripts/lib/builder-resolver.mjs`).
 *
 * Prevents per-tape `<ScenarioId>DataBuilder` proliferation during `cortex explore`
 * and `cortex tape clone` by scanning existing `src/data/*.builder.ts` (and
 * `src/domains/<squad>/data/*.builder.ts`) plus `.agents/domain/ontology.json`
 * entities, returning an existing entity builder class & method whenever a
 * route, entity, or field name matches.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';

function walkBuilders(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  try {
    if (fs.lstatSync(dir).isSymbolicLink()) return out;
  } catch {
    return out;
  }
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isSymbolicLink()) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (['node_modules', '.git', 'dist'].includes(ent.name)) continue;
      walkBuilders(full, out);
    } else if (ent.isFile() && ent.name.endsWith('.builder.ts')) {
      out.push(full);
    }
  }
  return out.sort();
}

/**
 * Indexes all existing Data Builder classes, static methods, and returned property keys.
 */
export function indexExistingBuilders(rootDir = process.cwd()) {
  const files = [
    ...walkBuilders(path.join(rootDir, 'src', 'data')),
    ...walkBuilders(path.join(rootDir, 'src', 'domains')),
  ];
  const catalog = [];
  for (const full of files) {
    let src = '';
    try {
      src = fs.readFileSync(full, 'utf8');
    } catch {
      continue;
    }
    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
    const clsMatch = src.match(/export\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (!clsMatch) continue;
    const className = clsMatch[1];
    const methods = [
      ...src.matchAll(/^\s*(?:public\s+)?static\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm),
    ].map((m) => m[1]);
    const keys = [...new Set([...src.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm)].map((m) => m[1]))];
    const stem = className.replace(/(?:Data)?Builder$/, '').toLowerCase();
    catalog.push({
      rel,
      className,
      stem,
      methods: [...new Set(methods)],
      defaultMethod: methods.includes('standard') ? 'standard' : methods[0] || 'standard',
      keys,
    });
  }
  return catalog;
}

/**
 * Resolves the best existing entity Data Builder for a field/route/scenario,
 * returning `{ className, method, property, reused: true }` or `null` if no
 * existing builder matches.
 */
export function resolveEntityBuilder(
  rootDir,
  { propName = '', pageRoute = '', scenarioId = '', entityName = '' } = {}
) {
  const catalog = indexExistingBuilders(rootDir);
  if (catalog.length === 0) return null;

  const propLower = String(propName || '').toLowerCase();
  const scopeTokens = `${pageRoute} ${scenarioId} ${entityName}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  let best = null;
  let bestScore = 0;

  for (const item of catalog) {
    let score = 0;
    // Direct property match inside builder
    if (propLower && item.keys.some((k) => k.toLowerCase() === propLower)) {
      score += 20;
    }
    // Entity or route stem match
    if (entityName && item.stem === String(entityName).toLowerCase()) {
      score += 25;
    }
    for (const tok of scopeTokens) {
      if (item.stem && (item.stem.includes(tok) || tok.includes(item.stem))) {
        score += 10;
      }
    }
    // Common credential properties -> UserBuilder
    if (['username', 'password', 'email'].includes(propLower) && /user|auth|login|account/.test(item.stem)) {
      score += 18;
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best || bestScore < 10) return null;

  const matchedKey =
    best.keys.find((k) => k.toLowerCase() === propLower) || propName || 'inputValue';
  return {
    className: best.className,
    method: best.defaultMethod,
    property: matchedKey,
    rel: best.rel,
    reused: true,
    ref: `${best.className}.${best.defaultMethod}().${matchedKey}`,
  };
}
