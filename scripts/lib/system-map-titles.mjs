/**
 * Parameterized template-literal test title resolution & humanization
 * (`scripts/lib/system-map-titles.mjs`).
 *
 * Addresses #151: Prevents raw `${...}` template syntax from leaking into
 * stakeholder-facing `reports/system-map.html` views by:
 *   1. Statically resolving simple `for (const item of items)` loops over
 *      in-file array/object literals into concrete scenario titles.
 *   2. Cleanly humanizing any unresolvable `${expr}` placeholders.
 */

const TEMPLATE_EXPR_RE = /\$\{([^}]+)\}/g;

/**
 * Replaces any raw `${...}` expressions with clean human-readable labels so
 * template syntax never leaks into stakeholder-facing titles or steps.
 */
export function humanizeTemplateTitle(rawTitle) {
  const text = String(rawTitle || '');
  if (!text.includes('${')) return text;
  return text
    .replace(TEMPLATE_EXPR_RE, (_, expr) => {
      const cleaned = String(expr || '')
        .trim()
        .replace(/^['"`]|['"`]$/g, '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\?\.|\./g, ' ')
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/[^a-zA-Z0-9 ]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) return '[Parameterized]';
      return `[${cleaned}]`;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSimpleArrayLiteral(arrayBody) {
  const items = [];
  const trimmed = String(arrayBody || '').trim();
  if (!trimmed) return items;

  // Match object literals `{ ... }` at top level
  if (trimmed.startsWith('{')) {
    const objRe = /\{([^{}]*)\}/g;
    let m;
    while ((m = objRe.exec(trimmed)) !== null) {
      const obj = Object.create(null);
      const propRe = /([A-Za-z_$][\w$]*)\s*:\s*(?:(['"`])((?:\\.|(?!\2)[^\\\r\n])*)\2|(-?\d+(?:\.\d+)?))/g;
      let pm;
      while ((pm = propRe.exec(m[1])) !== null) {
        obj[pm[1]] = pm[3] !== undefined ? pm[3] : pm[4];
      }
      if (Object.keys(obj).length > 0) items.push(obj);
    }
    return items;
  }

  // Match primitive string/number elements
  const primRe = /(['"`])((?:\\.|(?!\1)[^\\\r\n])*)\1|(-?\d+(?:\.\d+)?)/g;
  let pm;
  while ((pm = primRe.exec(trimmed)) !== null) {
    items.push(pm[2] !== undefined ? pm[2] : pm[3]);
  }
  return items;
}

function findStaticArrayValues(content, arrayName, beforeIndex) {
  const safeName = String(arrayName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declRe = new RegExp(`(?:const|let|var)\\s+${safeName}(?:\\s*:[^=]+)?\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*(?:as\\s+const)?\\s*;?`, 'g');
  let best = null;
  let m;
  while ((m = declRe.exec(content)) !== null) {
    if (m.index >= beforeIndex) break;
    best = m[1];
  }
  return best ? parseSimpleArrayLiteral(best) : [];
}

/**
 * Given a raw `test(\`...\`)` title and its position in the spec file, returns
 * an array of resolved titles (1..N concrete titles if inside a static `for..of`
 * loop, or a single humanized title if unresolvable).
 */
export function resolveParameterizedTitles(rawTitle, content, matchIndex) {
  const title = String(rawTitle || '');
  if (!title.includes('${')) return [title];

  const lookback = String(content || '').slice(Math.max(0, matchIndex - 600), matchIndex);
  const forMatches = [...lookback.matchAll(/for\s*\(\s*(?:const|let)\s+([A-Za-z_$][\w$]*)\s+of\s+(?:([A-Za-z_$][\w$]*)|\[([\s\S]*?)\])\s*\)/g)];
  const lastFor = forMatches.length > 0 ? forMatches[forMatches.length - 1] : null;

  if (lastFor) {
    const loopVar = lastFor[1];
    const items = lastFor[2]
      ? findStaticArrayValues(content, lastFor[2], matchIndex)
      : parseSimpleArrayLiteral(lastFor[3]);

    if (items.length > 0 && items.length <= 25) {
      const resolved = [];
      let allResolved = true;
      for (const item of items) {
        const substituted = title.replace(TEMPLATE_EXPR_RE, (full, expr) => {
          const e = String(expr || '').trim();
          if (e === loopVar && (typeof item === 'string' || typeof item === 'number')) {
            return String(item);
          }
          if (e.startsWith(`${loopVar}.`) && item && typeof item === 'object') {
            const prop = e.slice(loopVar.length + 1).trim();
            if (Object.hasOwn(item, prop)) return String(item[prop]);
          }
          allResolved = false;
          return full;
        });
        resolved.push(humanizeTemplateTitle(substituted));
      }
      if (allResolved && resolved.length > 0) return resolved;
    }
  }

  return [humanizeTemplateTitle(title)];
}
