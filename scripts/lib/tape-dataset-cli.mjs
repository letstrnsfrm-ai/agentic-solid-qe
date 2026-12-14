/**
 * Cortex Session Tape Dataset CLI (`scripts/lib/tape-dataset-cli.mjs`).
 *
 * Implements `npx cortex tape dataset list|add|remove` with `--set k=v`, `--tags`,
 * `--from-csv <file>`, and `--from-json <file>`, validating every mutation against
 * `validateTapeObject` before persisting to `.exploratory/tapes/<scenarioId>.json`.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { validateTapeObject } from '../validate-tapes.mjs';

const SAFE_SCENARIO_ID_RE = /^[a-z0-9][a-z0-9-]{1,80}$/;
const MAX_IMPORT_BYTES = 1024 * 1024; // 1 MB cap

function assertSafeScenarioId(id) {
  const clean = String(id || '').replace(/\.json$/i, '').trim();
  if (!SAFE_SCENARIO_ID_RE.test(clean)) {
    throw new Error(
      `Invalid scenarioId '${id}'. Must match ${SAFE_SCENARIO_ID_RE} (lowercase kebab-case, no path separators).`
    );
  }
  return clean;
}

function assertSafeWorkspaceFile(rootDir, targetPath, label = 'path') {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: Path traversal detected for ${label}: '${targetPath}'.`);
  }
  let cur = resolvedTarget;
  while (cur !== resolvedRoot) {
    try {
      if (fs.lstatSync(cur).isSymbolicLink()) {
        throw new Error(`Security Error: Refusing symlinked path for ${label}: '${path.relative(resolvedRoot, cur)}'.`);
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return resolvedTarget;
}

function findTapePath(rootDir, scenarioId) {
  const safeId = assertSafeScenarioId(scenarioId);
  const direct = assertSafeWorkspaceFile(rootDir, path.join('.exploratory/tapes', `${safeId}.json`), 'tape');
  if (fs.existsSync(direct)) return { absPath: direct, relPath: `.exploratory/tapes/${safeId}.json` };
  throw new Error(`Session Tape not found: '.exploratory/tapes/${safeId}.json'.`);
}

function coercePrimitiveValue(raw, { preserveString = false } = {}) {
  const s = String(raw ?? '');
  if (preserveString) return s;
  const trimmed = s.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  // Parse finite numbers unless leading zero (e.g. zip codes "01234", IDs "007")
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

function parseTagsFlag(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (t.startsWith('@') ? t : `@${t}`));
}

/**
 * RFC-4180-compatible CSV parser returning dataset rows `{ name, tags?, values }`.
 */
export function parseCsvToDatasetRows(csvText) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const src = String(csvText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
  }
  if (rows.length < 2) {
    throw new Error('CSV dataset file must contain a header row and at least one data row.');
  }
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cols, idx) => {
    let name = `Row ${idx + 1}`;
    let tags = [];
    const values = {};
    headers.forEach((h, cIdx) => {
      if (!h) return;
      const rawVal = cols[cIdx] ?? '';
      if (h === 'name') {
        if (rawVal.trim()) name = rawVal.trim();
      } else if (h === 'tags') {
        tags = parseTagsFlag(rawVal);
      } else {
        values[h] = coercePrimitiveValue(rawVal);
      }
    });
    return { name, ...(tags.length > 0 ? { tags } : {}), values };
  });
}

/**
 * Parses JSON dataset import: supports `[{ name, tags?, values }]` or flat `[{ name, ...fields }]`.
 */
export function parseJsonToDatasetRows(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(String(jsonText || ''));
  } catch (err) {
    throw new Error(`Invalid JSON dataset file: ${err.message}`);
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('JSON dataset file must be a non-empty array of dataset rows.');
  }
  return parsed.map((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`JSON dataset row #${idx + 1} must be an object.`);
    }
    if (item.values && typeof item.values === 'object' && !Array.isArray(item.values)) {
      const tags = Array.isArray(item.tags) ? item.tags.map((t) => (String(t).startsWith('@') ? String(t) : `@${t}`)) : [];
      return {
        name: String(item.name || `Row ${idx + 1}`).trim(),
        ...(tags.length > 0 ? { tags } : {}),
        values: item.values,
      };
    }
    const { name, tags: rawTags, ...rest } = item;
    const tags = Array.isArray(rawTags)
      ? rawTags.map((t) => (String(t).startsWith('@') ? String(t) : `@${t}`))
      : typeof rawTags === 'string'
        ? parseTagsFlag(rawTags)
        : [];
    return {
      name: String(name || `Row ${idx + 1}`).trim(),
      ...(tags.length > 0 ? { tags } : {}),
      values: rest,
    };
  });
}

export function listTapeDatasets(rootDir, scenarioId) {
  const { absPath, relPath } = findTapePath(rootDir, scenarioId);
  const tape = JSON.parse(fs.readFileSync(absPath, 'utf8'));
  return { relFile: relPath, datasets: Array.isArray(tape.datasets) ? tape.datasets : [] };
}

export function addTapeDatasets(rootDir, scenarioId, { rows = [], dryRun = false } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('At least one dataset row is required.');
  }
  const { absPath, relPath } = findTapePath(rootDir, scenarioId);
  const tape = JSON.parse(fs.readFileSync(absPath, 'utf8'));
  const existing = Array.isArray(tape.datasets) ? [...tape.datasets] : [];
  let added = 0;
  let updated = 0;

  for (const row of rows) {
    const cleanRow = {
      name: String(row.name || '').trim(),
      ...(Array.isArray(row.tags) && row.tags.length > 0 ? { tags: row.tags } : {}),
      values: row.values || {},
    };
    const idx = existing.findIndex((d) => String(d?.name || '').trim() === cleanRow.name);
    if (idx !== -1) {
      existing[idx] = cleanRow;
      updated += 1;
    } else {
      existing.push(cleanRow);
      added += 1;
    }
  }
  tape.datasets = existing;

  const errors = validateTapeObject(tape, relPath, { rootDir });
  if (errors.length > 0) {
    throw new Error(`Dataset validation failed:\n  - ${errors.join('\n  - ')}`);
  }
  if (!dryRun) {
    fs.writeFileSync(absPath, `${JSON.stringify(tape, null, 2)}\n`, 'utf8');
  }
  return { relFile: relPath, tape, added, updated };
}

export function removeTapeDataset(rootDir, scenarioId, { name, dryRun = false } = {}) {
  const targetName = String(name || '').trim();
  if (!targetName) throw new Error('Missing required --name "<rowName>" for dataset remove.');
  const { absPath, relPath } = findTapePath(rootDir, scenarioId);
  const tape = JSON.parse(fs.readFileSync(absPath, 'utf8'));
  const existing = Array.isArray(tape.datasets) ? tape.datasets : [];
  const next = existing.filter((d) => String(d?.name || '').trim() !== targetName);
  if (next.length === existing.length) {
    throw new Error(`Dataset row '${targetName}' not found in '${relPath}'.`);
  }
  if (next.length > 0) {
    tape.datasets = next;
  } else {
    delete tape.datasets;
  }
  const errors = validateTapeObject(tape, relPath, { rootDir });
  if (errors.length > 0) {
    throw new Error(`Dataset validation failed after removal:\n  - ${errors.join('\n  - ')}`);
  }
  if (!dryRun) {
    fs.writeFileSync(absPath, `${JSON.stringify(tape, null, 2)}\n`, 'utf8');
  }
  return { relFile: relPath, tape, removed: targetName };
}

function readImportFileSafe(rootDir, fileArg) {
  const abs = assertSafeWorkspaceFile(rootDir, fileArg, 'dataset import file');
  if (!fs.existsSync(abs)) throw new Error(`Dataset import file not found: '${fileArg}'.`);
  const stat = fs.statSync(abs);
  if (stat.size > MAX_IMPORT_BYTES) {
    throw new Error(`Dataset import file exceeds 1 MB limit: '${fileArg}'.`);
  }
  return fs.readFileSync(abs, 'utf8');
}

function requireFlagVal(args, idx, flag) {
  if (idx >= args.length || args[idx] === undefined) {
    throw new Error(`Flag '${flag}' requires a value.`);
  }
  return args[idx];
}

export function runTapeDatasetSubcommand(args, rootDir = process.cwd()) {
  const action = args[0];
  const rest = args.slice(1);
  const jsonOnly = rest.includes('--json');
  const dryRun = rest.includes('--dry-run');

  if (!action || action === '--help' || action === '-h') {
    console.log(
      [
        'Usage: npx cortex tape dataset <list|add|remove> <scenarioId> [options]',
        '  list   <scenarioId> [--json]',
        '  add    <scenarioId> --name "<row>" --set k=v [--set k2=v2] [--tags "@p0,@negative"] [--from-csv <f>|--from-json <f>] [--dry-run]',
        '  remove <scenarioId> --name "<row>" [--dry-run]',
      ].join('\n')
    );
    return;
  }

  if (action === 'list') {
    const id = rest.find((a) => !a.startsWith('--'));
    if (!id) throw new Error('Usage: npx cortex tape dataset list <scenarioId> [--json]');
    const res = listTapeDatasets(rootDir, id);
    if (jsonOnly) {
      console.log(JSON.stringify(res));
    } else if (res.datasets.length === 0) {
      console.log(`DATASETS (0) | ${res.relFile} — no dataset rows.`);
    } else {
      console.log(`DATASETS (${res.datasets.length}) | ${res.relFile}`);
      for (const ds of res.datasets) {
        const tagStr = Array.isArray(ds.tags) && ds.tags.length > 0 ? ` [${ds.tags.join(' ')}]` : '';
        console.log(`  - ${ds.name}${tagStr}: ${JSON.stringify(ds.values)}`);
      }
    }
    return;
  }

  if (action === 'add') {
    let id = '';
    let name = '';
    let tags = [];
    const values = {};
    let fromCsv = '';
    let fromJson = '';
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--json' || a === '--dry-run') continue;
      if (a === '--name') name = requireFlagVal(rest, ++i, a);
      else if (a === '--tags') tags = parseTagsFlag(requireFlagVal(rest, ++i, a));
      else if (a === '--set' || a === '--set-str') {
        const pair = requireFlagVal(rest, ++i, a);
        const eqIdx = pair.indexOf('=');
        if (eqIdx <= 0) throw new Error(`Expected key=value for ${a}, got '${pair}'.`);
        const k = pair.slice(0, eqIdx).trim();
        const v = pair.slice(eqIdx + 1);
        values[k] = coercePrimitiveValue(v, { preserveString: a === '--set-str' });
      } else if (a === '--from-csv') fromCsv = requireFlagVal(rest, ++i, a);
      else if (a === '--from-json') fromJson = requireFlagVal(rest, ++i, a);
      else if (a.startsWith('--')) throw new Error(`Unknown flag '${a}' for 'tape dataset add'.`);
      else if (!id) id = a;
    }
    if (!id) throw new Error('Usage: npx cortex tape dataset add <scenarioId> --name "<row>" --set k=v');
    let rows = [];
    if (fromCsv) {
      rows = parseCsvToDatasetRows(readImportFileSafe(rootDir, fromCsv));
    } else if (fromJson) {
      rows = parseJsonToDatasetRows(readImportFileSafe(rootDir, fromJson));
    } else {
      if (!name) throw new Error('Provide --name "<rowName>" (or --from-csv / --from-json).');
      rows = [{ name, ...(tags.length > 0 ? { tags } : {}), values }];
    }
    const res = addTapeDatasets(rootDir, id, { rows, dryRun });
    if (jsonOnly) {
      console.log(JSON.stringify({ action: dryRun ? 'dry-run' : 'updated', file: res.relFile, added: res.added, updated: res.updated, total: res.tape.datasets.length }));
    } else {
      console.log(`${dryRun ? 'DRY-RUN' : 'UPDATED'} | ${res.relFile} | +${res.added} added, ~${res.updated} updated (${res.tape.datasets.length} total rows)`);
    }
    return;
  }

  if (action === 'remove') {
    let id = '';
    let name = '';
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--json' || a === '--dry-run') continue;
      if (a === '--name') name = requireFlagVal(rest, ++i, a);
      else if (a.startsWith('--')) throw new Error(`Unknown flag '${a}' for 'tape dataset remove'.`);
      else if (!id) id = a;
    }
    if (!id || !name) throw new Error('Usage: npx cortex tape dataset remove <scenarioId> --name "<rowName>"');
    const res = removeTapeDataset(rootDir, id, { name, dryRun });
    if (jsonOnly) {
      console.log(JSON.stringify({ action: dryRun ? 'dry-run' : 'removed', file: res.relFile, removed: res.removed, remaining: (res.tape.datasets || []).length }));
    } else {
      console.log(`${dryRun ? 'DRY-RUN' : 'REMOVED'} | ${res.relFile} | removed '${res.removed}' (${(res.tape.datasets || []).length} remaining)`);
    }
    return;
  }

  throw new Error(`Unknown dataset subcommand '${action}'. Expected list, add, or remove.`);
}
