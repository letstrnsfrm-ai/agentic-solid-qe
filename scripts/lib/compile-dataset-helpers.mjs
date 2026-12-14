/**
 * Data-Driven Matrix Compiler Helpers (`scripts/lib/compile-dataset-helpers.mjs`).
 *
 * Compiles Session Tape `datasets` into typed Data Builder `static datasets()` matrices
 * and parameterized Playwright `for (const scenario of Builder.datasets()) { test(...); }` loops
 * while keeping `scripts/compile-tape.mjs` under the script-size ratchet.
 *
 * Supports dual binding:
 *   1. Explicit `dataset:<field>` in `inputDataRef` / `expectedValueRef`
 *   2. Automatic fallback matching when a Builder ref's trailing property matches a dataset key
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */

const DATASET_REF_RE = /^dataset:([a-zA-Z_][a-zA-Z0-9_]*)$/;
const ENV_PLACEHOLDER_RE = /^<ENV:([A-Z_][A-Z0-9_]*)>$/;
const SAFE_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const FORBIDDEN_KEYS = new Set([
  '__proto__',
  'prototype',
  'constructor',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

function toPascalStem(raw, fallback = 'Scenario') {
  const stem = String(raw || fallback)
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');
  if (!stem) return fallback;
  return /^\d/.test(stem) ? `Scenario${stem}` : stem;
}

function escapeTemplateLiteralText(raw) {
  return String(raw ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${');
}

function serializeDatasetValue(val, tsType) {
  if (val === undefined || val === null) {
    if (tsType === 'number') return '0';
    if (tsType === 'boolean') return 'false';
    return "''";
  }
  if (typeof val === 'string') {
    const envMatch = val.match(ENV_PLACEHOLDER_RE);
    if (envMatch) {
      return `process.env.${envMatch[1]} || ''`;
    }
    return JSON.stringify(val);
  }
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  return JSON.stringify(String(val));
}

function inferFieldTsType(datasets, fieldName) {
  const types = new Set();
  for (const ds of datasets) {
    const v = ds?.values?.[fieldName];
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && ENV_PLACEHOLDER_RE.test(v)) {
      types.add('string');
    } else if (typeof v === 'number') {
      types.add('number');
    } else if (typeof v === 'boolean') {
      types.add('boolean');
    } else {
      types.add('string');
    }
  }
  if (types.size === 0) return 'string';
  if (types.size === 1) return [...types][0];
  return [...types].sort().join(' | ');
}

/**
 * Extracts normalized dataset metadata and chooses the target Data Builder class.
 * Returns `null` when the tape has no `datasets` rows.
 */
export function extractDatasetContext(tape, scenarioId, parseBuilderRefFn) {
  if (!Array.isArray(tape?.datasets) || tape.datasets.length === 0) return null;

  const datasets = tape.datasets
    .filter((d) => d && typeof d === 'object' && typeof d.name === 'string' && d.values && typeof d.values === 'object')
    .map((d) => ({
      name: d.name.trim(),
      tags: Array.isArray(d.tags) ? d.tags.filter((t) => typeof t === 'string' && t.startsWith('@')) : [],
      values: d.values,
    }));
  if (datasets.length === 0) return null;

  const fieldOrder = [];
  const fieldSet = new Set();
  for (const ds of datasets) {
    for (const key of Object.getOwnPropertyNames(ds.values)) {
      if (FORBIDDEN_KEYS.has(key) || !SAFE_IDENT_RE.test(key)) continue;
      if (!fieldSet.has(key)) {
        fieldSet.add(key);
        fieldOrder.push(key);
      }
    }
  }

  const fields = fieldOrder.map((name) => ({
    name,
    tsType: inferFieldTsType(datasets, name),
  }));
  const fieldTypeMap = new Map(fields.map((f) => [f.name, f.tsType]));

  // Choose primary Data Builder: prefer a Builder referenced by a step/assertion whose trailing property matches a dataset key
  let builderClass = null;
  if (typeof parseBuilderRefFn === 'function') {
    const candidateRefs = [
      ...(Array.isArray(tape.semanticSteps) ? tape.semanticSteps.map((s) => s?.inputDataRef) : []),
      ...(Array.isArray(tape.expectedStates) ? tape.expectedStates.map((e) => e?.expectedValueRef) : []),
    ];
    for (const ref of candidateRefs) {
      if (typeof ref !== 'string' || ref.startsWith('dataset:') || ref.startsWith('capturedVariable:')) continue;
      try {
        const parsed = parseBuilderRefFn(ref);
        const leaf = parsed?.propChain?.[parsed.propChain.length - 1];
        if (parsed?.builderClass && leaf && fieldSet.has(leaf)) {
          builderClass = parsed.builderClass;
          break;
        }
      } catch {
        // ignore unparseable refs
      }
    }
  }
  if (!builderClass) {
    builderClass = `${toPascalStem(scenarioId, 'Scenario')}DataBuilder`;
  }

  const stem = builderClass.replace(/(?:Data)?Builder$/, '') || toPascalStem(scenarioId, 'Scenario');
  const rowInterfaceName = `${stem}DatasetRow`;
  const entryInterfaceName = `${stem}DatasetEntry`;

  return {
    datasets,
    fields,
    fieldSet,
    fieldTypeMap,
    builderClass,
    rowInterfaceName,
    entryInterfaceName,
  };
}

/**
 * Ensures the dataset's target Data Builder class is registered in `builderRequirements`
 * even when all steps use `dataset:<field>` with zero explicit `Builder.method()` refs.
 */
export function ensureDatasetBuilderInRequirements(datasetCtx, builderRequirements) {
  if (!datasetCtx || !builderRequirements) return;
  if (!builderRequirements.has(datasetCtx.builderClass)) {
    builderRequirements.set(datasetCtx.builderClass, new Map());
  }
}

/**
 * Renders the TypeScript interfaces and `static datasets()` method body for a Data Builder.
 */
export function renderDatasetBuilderMembers(datasetCtx) {
  const { fields, datasets, rowInterfaceName, entryInterfaceName } = datasetCtx;
  const ifaceFields =
    fields.length > 0
      ? fields.map((f) => `  ${f.name}: ${f.tsType};`).join('\n')
      : '  [key: string]: string | number | boolean;';

  const interfacesCode = `export interface ${rowInterfaceName} {\n${ifaceFields}\n}\n\nexport interface ${entryInterfaceName} {\n  name: string;\n  tags?: string[];\n  data: ${rowInterfaceName};\n}\n`;

  const rowBlocks = datasets.map((ds) => {
    const dataLines = fields.map((f) => {
      const lit = serializeDatasetValue(ds.values[f.name], f.tsType);
      return `          ${f.name}: ${lit},`;
    });
    const tagsLine = ds.tags.length > 0 ? `\n        tags: ${JSON.stringify(ds.tags)},` : '';
    return `      {\n        name: ${JSON.stringify(ds.name)},${tagsLine}\n        data: {\n${dataLines.join('\n')}\n        },\n      },`;
  });

  const methodCode = `  static datasets(): ${entryInterfaceName}[] {\n    return [\n${rowBlocks.join('\n')}\n    ];\n  }`;

  return { interfacesCode, methodCode };
}

/**
 * Replaces an existing `static datasets(...) { ... }` method block using brace matching.
 */
function replaceStaticDatasetsMethod(source, newMethodCode) {
  const match = source.match(/^[ \t]*static\s+datasets\s*\([^)]*\)[^{]*\{/m);
  if (!match) return null;
  const startIdx = match.index;
  const braceStart = source.indexOf('{', startIdx);
  let depth = 0;
  let i = braceStart;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
    i += 1;
  }
  if (depth !== 0) return null;
  return `${source.slice(0, startIdx)}${newMethodCode}${source.slice(i + 1)}`;
}

/**
 * Injects or updates `DatasetRow`/`DatasetEntry` interfaces and `static datasets()`
 * in a newly generated or existing Data Builder source string.
 */
export function applyDatasetsToBuilderCode(codeContent, builderClass, datasetCtx) {
  if (!datasetCtx || datasetCtx.builderClass !== builderClass) {
    return { codeContent, changed: false };
  }
  const { interfacesCode, methodCode } = renderDatasetBuilderMembers(datasetCtx);
  let updated = String(codeContent || '');

  // Ensure interfaces exist before `export class`
  if (!new RegExp(`\\binterface\\s+${datasetCtx.rowInterfaceName}\\b`).test(updated)) {
    const classIdx = updated.search(new RegExp(`export\\s+class\\s+${builderClass}\\b`));
    if (classIdx !== -1) {
      updated = `${updated.slice(0, classIdx)}${interfacesCode}\n${updated.slice(classIdx)}`;
    } else {
      updated = `${interfacesCode}\n${updated}`;
    }
  }

  // Replace existing `static datasets()` or append before closing brace
  const replaced = replaceStaticDatasetsMethod(updated, methodCode);
  if (replaced !== null) {
    updated = replaced;
  } else {
    const closeIdx = updated.lastIndexOf('}');
    if (closeIdx !== -1) {
      const before = updated.slice(0, closeIdx).trimEnd();
      const sep = before.endsWith('{') ? '\n' : '\n\n';
      updated = `${before}${sep}${methodCode}\n}\n`;
    }
  }

  return { codeContent: updated, changed: updated !== codeContent };
}

/**
 * Dual-binding resolver for dataset expressions:
 *   1. Explicit `dataset:<field>` -> `scenario.data.<field>`
 *   2. Automatic Builder trailing-field match -> `scenario.data.<field>`
 * When `coerceToString` is true and the inferred field type is non-string, wraps in `String(...)`.
 */
export function resolveDatasetExpression(rawRef, parsedRef, datasetCtx, { coerceToString = false } = {}) {
  if (!datasetCtx || typeof rawRef !== 'string') return null;

  let field = null;
  const explicitMatch = rawRef.match(DATASET_REF_RE);
  if (explicitMatch) {
    field = explicitMatch[1];
  } else if (parsedRef && !parsedRef.isCapturedVar && Array.isArray(parsedRef.propChain) && parsedRef.propChain.length > 0) {
    const leaf = parsedRef.propChain[parsedRef.propChain.length - 1];
    if (datasetCtx.fieldSet.has(leaf)) {
      field = leaf;
    }
  }

  if (!field || FORBIDDEN_KEYS.has(field) || !SAFE_IDENT_RE.test(field)) return null;
  const expr = `scenario.data.${field}`;
  const tsType = datasetCtx.fieldTypeMap.get(field) || 'string';
  if (coerceToString && tsType !== 'string') {
    return `String(${expr})`;
  }
  return expr;
}

/**
 * Renders either a parameterized `for (const scenario of Builder.datasets()) { test(...); }` loop
 * or the standard single `test(...)` block inside `test.describe(...)`.
 */
export function renderCompiledTestSuiteBody({
  tape,
  tagsSuffix,
  storageStatePreamble,
  finalFixtures,
  specBody,
  datasetCtx,
}) {
  if (!datasetCtx) {
    return `${storageStatePreamble}  test(${JSON.stringify(`${tape.title} ${tagsSuffix}`)}, async ({ ${finalFixtures.join(', ')} }) => {\n${specBody}\n  });`;
  }
  const escapedTitle = escapeTemplateLiteralText(tape.title);
  const escapedTags = escapeTemplateLiteralText(tagsSuffix);
  const indentedBody = specBody
    .split('\n')
    .map((line) => (line.trim() ? `  ${line}` : ''))
    .join('\n');

  return `${storageStatePreamble}  for (const scenario of ${datasetCtx.builderClass}.datasets()) {
    const rowTags = scenario.tags?.length ? \` \${scenario.tags.join(' ')}\` : '';
    test(\`${escapedTitle} — \${scenario.name} ${escapedTags}\${rowTags}\`, async ({ ${finalFixtures.join(', ')} }) => {
${indentedBody}
    });
  }`;
}
