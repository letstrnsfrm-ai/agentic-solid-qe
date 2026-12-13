/**
 * Dark Factory Shadow Suite & Promotion Lifecycle (`npx cortex promote`).
 *
 * Newly generated dark-factory specs start tagged `@shadow` (excluded from
 * blocking `@smoke`/`@p0` CI). After N consecutive clean runs recorded in
 * `.agents/domain/soak-ledger.json`, specs auto-promote to `@regression`/`@smoke`.
 * Any intermittent failure resets the counter and quarantines the spec.
 */
import fs from 'node:fs';
import path from 'node:path';

export const SOAK_LEDGER_REL = '.agents/domain/soak-ledger.json';
const SAFE_SPEC_RE = /^tests\/[a-zA-Z0-9_./-]+\.spec\.ts$/;

function resolveSafePath(rootDir, relPath) {
  const resolvedRoot = path.resolve(rootDir);
  const abs = path.resolve(resolvedRoot, relPath);
  const rel = path.relative(resolvedRoot, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: Path '${relPath}' escapes workspace root.`);
  }
  if (fs.existsSync(abs) && fs.lstatSync(abs).isSymbolicLink()) {
    throw new Error(`Security Error: Refusing symlink at '${relPath}'.`);
  }
  return abs;
}

export function tagSpecAsShadow(specContent) {
  const src = String(specContent || '');
  if (src.includes('@shadow')) return src;
  // Prefer injecting into test.describe('... [...]') bracket tag block if present
  if (/test\.describe\(\s*(['"`])([^'"`\n]*?\[[^\]]*?)\]\1/.test(src)) {
    return src.replace(/test\.describe\(\s*(['"`])([^'"`\n]*?\[[^\]]*?)\]\1/, "test.describe($1$2 @shadow]$1");
  }
  // Otherwise append @shadow to first test.describe title
  if (/test\.describe\(\s*(['"`])([^'"`\n]+)\1/.test(src)) {
    return src.replace(/test\.describe\(\s*(['"`])([^'"`\n]+)\1/, "test.describe($1$2 [@shadow]$1");
  }
  // Fallback: first test('...')
  return src.replace(/test\(\s*(['"`])([^'"`\n]+)\1/, "test($1$2 @shadow$1");
}

export function promoteSpecTags(specContent, { targetTag = '@regression' } = {}) {
  let out = String(specContent || '')
    .replace(/\s*\[@shadow\]/g, '')
    .replace(/\s*@shadow\b/g, '');
  if (!out.includes(targetTag)) {
    if (/test\.describe\(\s*(['"`])([^'"`\n]*?\[[^\]]*?)\]\1/.test(out)) {
      out = out.replace(/test\.describe\(\s*(['"`])([^'"`\n]*?\[[^\]]*?)\]\1/, `test.describe($1$2 ${targetTag}]$1`);
    } else if (/test\.describe\(\s*(['"`])([^'"`\n]+)\1/.test(out)) {
      out = out.replace(/test\.describe\(\s*(['"`])([^'"`\n]+)\1/, `test.describe($1$2 [${targetTag}]$1`);
    } else if (/test\(\s*(['"`])([^'"`\n]+)\1/.test(out)) {
      out = out.replace(/test\(\s*(['"`])([^'"`\n]+)\1/, `test($1$2 ${targetTag}$1`);
    }
  }
  return out;
}

export function loadSoakLedger(rootDir = process.cwd()) {
  const abs = resolveSafePath(rootDir, SOAK_LEDGER_REL);
  if (!fs.existsSync(abs)) {
    return { schemaVersion: '1.0.0', specs: {} };
  }
  const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return {
    schemaVersion: '1.0.0',
    specs: parsed && typeof parsed.specs === 'object' && parsed.specs ? parsed.specs : {},
  };
}

export function saveSoakLedger(rootDir = process.cwd(), ledger) {
  const abs = resolveSafePath(rootDir, SOAK_LEDGER_REL);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
  return abs;
}

/**
 * Records soak ticks for one spec. `ticks` (array of booleans) counts each internal repeat as one
 * ledger tick, so a clean 3/3 `--repeat 3` goal run satisfies `soakRuns=3`. A failed tick resets only
 * this spec. `minDistinctRuns` (policy.shadowMinDistinctRuns, default 1) additionally requires N
 * distinct goal runs before the spec becomes `ready_to_promote`.
 */
export function recordShadowRun(
  rootDir = process.cwd(),
  { specPath, passed, ticks = null, requiredPasses = 3, riskTier = 'p1', minDistinctRuns = 1 } = {}
) {
  const normalized = String(specPath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!SAFE_SPEC_RE.test(normalized) || normalized.includes('..')) {
    throw new Error(`Invalid specPath '${specPath}'. Expected tests/<name>.spec.ts.`);
  }
  const req = Math.max(1, Math.floor(Number(requiredPasses) || 3));
  const minRuns = Math.max(1, Math.floor(Number(minDistinctRuns) || 1));
  const tickList = Array.isArray(ticks) && ticks.length > 0 ? ticks.map(Boolean) : [Boolean(passed)];
  const ledger = loadSoakLedger(rootDir);
  const prev = ledger.specs[normalized] || {
    specPath: normalized,
    riskTier,
    requiredPasses: req,
    consecutivePasses: 0,
    distinctGoalRuns: 0,
    totalRuns: 0,
    failures: 0,
    status: 'shadow',
  };

  const next = {
    ...prev,
    riskTier: riskTier || prev.riskTier || 'p1',
    requiredPasses: req,
    minDistinctRuns: minRuns,
    lastRunAt: new Date().toISOString(),
  };
  let consecutive = prev.consecutivePasses || 0;
  let distinct = prev.distinctGoalRuns || 0;
  let total = prev.totalRuns || 0;
  let failures = prev.failures || 0;
  let failedInRun = false;
  for (const ok of tickList) {
    total += 1;
    if (ok) {
      consecutive += 1;
    } else {
      consecutive = 0;
      distinct = 0;
      failures += 1;
      failedInRun = true;
    }
  }
  if (!failedInRun) distinct += 1;
  next.totalRuns = total;
  next.failures = failures;
  next.consecutivePasses = consecutive;
  next.distinctGoalRuns = distinct;
  if (failedInRun && consecutive < req) next.status = 'quarantined';
  else next.status = consecutive >= req && distinct >= minRuns ? 'ready_to_promote' : 'shadow';

  ledger.specs[normalized] = next;
  saveSoakLedger(rootDir, ledger);
  return next;
}

export function promoteReadyShadowSpecs(rootDir = process.cwd(), { dryRun = false, specPath = '' } = {}) {
  const ledger = loadSoakLedger(rootDir);
  const promoted = [];
  const skipped = [];

  for (const [key, entry] of Object.entries(ledger.specs)) {
    if (specPath && key !== specPath) continue;
    if (entry.status !== 'ready_to_promote') {
      skipped.push({ specPath: key, status: entry.status, consecutivePasses: entry.consecutivePasses });
      continue;
    }
    const abs = resolveSafePath(rootDir, key);
    if (!fs.existsSync(abs)) {
      skipped.push({ specPath: key, status: 'missing_file' });
      continue;
    }
    const targetTag = entry.riskTier === 'p0' ? '@smoke' : '@regression';
    const before = fs.readFileSync(abs, 'utf8');
    const after = promoteSpecTags(before, { targetTag });
    if (!dryRun) {
      fs.writeFileSync(abs, after, 'utf8');
      ledger.specs[key] = {
        ...entry,
        status: 'promoted',
        promotedTag: targetTag,
        promotedAt: new Date().toISOString(),
      };
    }
    promoted.push({ specPath: key, targetTag, dryRun });
  }

  if (!dryRun && promoted.length > 0) {
    saveSoakLedger(rootDir, ledger);
  }
  return { ok: true, dryRun, promoted, skipped };
}
