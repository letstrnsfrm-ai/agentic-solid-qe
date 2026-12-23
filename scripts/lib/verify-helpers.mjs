/**
 * Modular helpers for `scripts/verify-fast.mjs` (`npx cortex verify`).
 *
 * Keeps spec sanitization, worker resolution, engine test discovery, CLI arg
 * parsing, Playwright command construction, and multi-run stability/churn
 * summarization cohesive and unit-testable.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { isCompactMode } from './cli-output.mjs';

export const NFR_GREP_PATTERN = '@a11y|@perf|@security|@nfr';

const DEFAULT_SPAWN_TIMEOUT_MS = 15 * 60 * 1000;

function resolveSpawnTimeoutMs(explicit) {
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const envRaw = Number(process.env.CORTEX_VERIFY_TIMEOUT_MS);
  if (Number.isFinite(envRaw) && envRaw > 0) return envRaw;
  return DEFAULT_SPAWN_TIMEOUT_MS;
}

export function spawnAsync(command, args, { cwd, env = process.env, inherit = false, timeoutMs } = {}) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const limit = resolveSpawnTimeoutMs(timeoutMs);
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    if (!inherit) {
      child.stdout?.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr?.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {}
      const forceTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {}
      }, 5000);
      if (forceTimer.unref) forceTimer.unref();
      resolve({
        status: 1,
        stdout,
        stderr: `${stderr}\n[verify] Timed out after ${limit}ms: ${command} ${args.join(' ')}`.trim(),
        durationMs: Math.round(performance.now() - t0),
        timedOut: true,
      });
    }, limit);
    if (timer.unref) timer.unref();
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        status: 1,
        stdout,
        stderr: stderr || err.message,
        durationMs: Math.round(performance.now() - t0),
      });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        status: code ?? 1,
        stdout,
        stderr,
        durationMs: Math.round(performance.now() - t0),
      });
    });
  });
}

const SAFE_SPEC_REL_RE = /^tests\/[a-zA-Z0-9_./-]+\.spec\.ts$/;

export function sanitizeSpecList(specs = [], rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const clean = [];
  for (const raw of specs) {
    const normalized = String(raw || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');
    if (!normalized) continue;
    if (!SAFE_SPEC_REL_RE.test(normalized) || normalized.includes('..')) {
      throw new Error(
        `Security Error: Invalid spec path '${raw}'. Must match tests/<path>.spec.ts with no traversal.`
      );
    }
    const abs = path.resolve(resolvedRoot, normalized);
    const rel = path.relative(resolvedRoot, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`Security Error: Spec path escapes workspace root: '${raw}'.`);
    }
    let cur = abs;
    while (cur !== resolvedRoot) {
      try {
        if (fs.lstatSync(cur).isSymbolicLink()) {
          throw new Error(`Security Error: Refusing symlinked spec path: '${raw}'.`);
        }
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    if (fs.existsSync(abs) && fs.existsSync(resolvedRoot)) {
      const realRoot = fs.realpathSync(resolvedRoot);
      const realAbs = fs.realpathSync(abs);
      const realRel = path.relative(realRoot, realAbs);
      if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
        throw new Error(`Security Error: Spec realpath escapes workspace root: '${raw}'.`);
      }
    }
    clean.push(normalized);
  }
  return [...new Set(clean)];
}

export function resolveExplicitWorkers(workers = null, env = process.env) {
  const raw =
    workers !== null && workers !== undefined && String(workers).trim() !== ''
      ? workers
      : env?.PW_WORKERS !== undefined && String(env.PW_WORKERS).trim() !== ''
        ? env.PW_WORKERS
        : null;
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.max(1, Math.min(32, Math.floor(n)));
}

export function discoverEngineTestFiles(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  let rootReal;
  try {
    rootReal = fs.realpathSync(resolvedRoot);
  } catch {
    return [];
  }
  const rootPrefix = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
  const isContained = (targetAbs) => {
    try {
      const targetReal = fs.realpathSync(targetAbs);
      return targetReal === rootReal || targetReal.startsWith(rootPrefix);
    } catch {
      return false;
    }
  };

  const scriptsDirAbs = path.join(resolvedRoot, 'scripts');
  try {
    const scriptsStat = fs.lstatSync(scriptsDirAbs);
    if (scriptsStat.isSymbolicLink() || !scriptsStat.isDirectory()) {
      return [];
    }
  } catch {
    return [];
  }
  if (!isContained(scriptsDirAbs)) {
    return [];
  }

  const discovered = [];

  const selfTestAbs = path.join(scriptsDirAbs, 'self-test.mjs');
  try {
    const stat = fs.lstatSync(selfTestAbs);
    if (!stat.isSymbolicLink() && stat.isFile() && isContained(selfTestAbs)) {
      discovered.push('scripts/self-test.mjs');
    }
  } catch {
    /* not present */
  }

  const testsDirAbs = path.join(scriptsDirAbs, 'tests');
  try {
    const dirStat = fs.lstatSync(testsDirAbs);
    if (!dirStat.isSymbolicLink() && dirStat.isDirectory() && isContained(testsDirAbs)) {
      const entries = fs.readdirSync(testsDirAbs, { withFileTypes: true });
      const testNames = [];
      for (const entry of entries) {
        if (!entry.name.endsWith('.test.mjs')) continue;
        if (entry.isSymbolicLink()) continue;
        if (!entry.isFile()) continue;
        if (!isContained(path.join(testsDirAbs, entry.name))) continue;
        testNames.push(entry.name);
      }
      testNames.sort((a, b) => a.localeCompare(b));
      for (const name of testNames) {
        discovered.push(`scripts/tests/${name}`);
      }
    }
  } catch {
    /* not present */
  }

  return discovered;
}

function safeFormatValue(value) {
  if (typeof value === 'symbol') return value.toString();
  try {
    return String(value ?? '');
  } catch {
    return Object.prototype.toString.call(value);
  }
}

export function parseRepeatCount(raw) {
  if (raw === undefined || raw === null || raw === '') return 1;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new Error(`Invalid --repeat value '${raw}': must be a positive integer (>= 1).`);
    }
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 1) {
      throw new Error(`Invalid --repeat value '${raw}': must be a positive integer (>= 1).`);
    }
    return n;
  }
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 1) {
      throw new Error(`Invalid --repeat value '${raw}': must be a positive integer (>= 1).`);
    }
    return raw;
  }
  throw new Error(`Invalid --repeat value '${safeFormatValue(raw)}': must be a positive integer (>= 1).`);
}

export function parseVerifyArgs(args = []) {
  const list = Array.isArray(args) ? args : [];
  const help = list.includes('--help') || list.includes('-h');
  const fast = list.includes('--fast');
  const affected = list.includes('--affected');
  const noAffected = list.includes('--no-affected');
  const skipTests = list.includes('--skip-tests');
  const withEngine = list.includes('--with-engine');
  const withNfr = list.includes('--with-nfr');
  const skipMap = list.includes('--skip-map') || fast;
  const noWriteReports = list.includes('--no-write-reports') || list.includes('--read-only');
  const jsonOut = list.includes('--json');
  const compactOut = !jsonOut && isCompactMode(list);

  const specs = [];
  let workers = null;
  let baseRef = '';
  let maxAffected = 10;
  let repeat = 1;

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (typeof a !== 'string') continue;
    if (a === '--specs' && typeof list[i + 1] === 'string' && list[i + 1]) {
      specs.push(...list[++i].split(',').filter(Boolean));
    } else if (a.startsWith('--specs=')) {
      specs.push(...a.slice('--specs='.length).split(',').filter(Boolean));
    } else if (a === '--spec' && typeof list[i + 1] === 'string' && list[i + 1]) {
      specs.push(list[++i]);
    } else if (a.startsWith('--spec=')) {
      specs.push(a.slice('--spec='.length));
    } else if (a === '--workers' && (typeof list[i + 1] === 'string' || typeof list[i + 1] === 'number') && list[i + 1]) {
      workers = Number(list[++i]);
    } else if (a.startsWith('--workers=')) {
      workers = Number(a.slice('--workers='.length));
    } else if (a === '--base' && typeof list[i + 1] === 'string' && list[i + 1]) {
      baseRef = list[++i];
    } else if (a.startsWith('--base=')) {
      baseRef = a.slice('--base='.length);
    } else if (a === '--max-affected' && (typeof list[i + 1] === 'string' || typeof list[i + 1] === 'number') && list[i + 1]) {
      maxAffected = Number(list[++i]);
    } else if (a.startsWith('--max-affected=')) {
      maxAffected = Number(a.slice('--max-affected='.length));
    } else if (a === '--repeat') {
      const next = list[i + 1];
      if (next === undefined || next === null || next === '' || (typeof next === 'string' && next.startsWith('--'))) {
        throw new Error(`Invalid --repeat value '${safeFormatValue(next)}': must be a positive integer (>= 1).`);
      }
      repeat = parseRepeatCount(next);
      i++;
    } else if (a.startsWith('--repeat=')) {
      const val = a.slice('--repeat='.length);
      if (val === '') {
        throw new Error(`Invalid --repeat value '': must be a positive integer (>= 1).`);
      }
      repeat = parseRepeatCount(val);
    } else if (a === '--soak') {
      const next = list[i + 1];
      if (next !== undefined && next !== null && typeof next === 'string' && !next.startsWith('--') && /^\d+$/.test(next)) {
        repeat = parseRepeatCount(next);
        i++;
      } else {
        repeat = 3;
      }
    } else if (a.startsWith('--soak=')) {
      const val = a.slice('--soak='.length);
      repeat = parseRepeatCount(val || '3');
    } else if (!a.startsWith('-') && /\.(spec|test)\.[mc]?[jt]s$/i.test(a)) {
      specs.push(a);
    }
  }

  return {
    help,
    fast,
    affected,
    noAffected,
    skipTests,
    withEngine,
    withNfr,
    skipMap,
    noWriteReports,
    jsonOut,
    compactOut,
    specs,
    workers,
    baseRef,
    maxAffected,
    repeat,
  };
}

export function formatVerifyUsage() {
  return `
⚡ Cortex Parallel Two-Tier Verify Gate (npx cortex verify)

Usage:
  npx cortex verify [--fast] [--specs tests/a.spec.ts,tests/b.spec.ts] [--affected] [--no-affected] [--base <git-ref>] [--max-affected <N>] [--skip-tests] [--with-engine] [--with-nfr] [--repeat <N>] [--skip-map] [--no-write-reports|--read-only] [--workers N] [--compact|--verbose|--json]

Env Preflight:
  Keys in .env.example with empty or placeholder values (e.g. KEY=, <replace_me>) are required in .env or process.env; keys with concrete defaults are optional.
`;
}

export function buildPlaywrightArgs({
  prefixArgs = [],
  specs = [],
  grep = '',
  workerArgs = [],
  captureTests = false,
  writeJsonReport = true,
} = {}) {
  const pwArgs = [...prefixArgs, 'test'];
  if (specs.length > 0) {
    pwArgs.push(...specs);
  }
  pwArgs.push('--project=chromium', ...workerArgs);
  if (grep) {
    pwArgs.push('--grep', grep);
  }
  pwArgs.push('--pass-with-no-tests');
  if (captureTests) {
    pwArgs.push(writeJsonReport === false ? '--reporter=line' : '--reporter=line,json');
  }
  return pwArgs;
}

export function summarizeRepeatRuns(runs = [], requestedRepeat = runs.length) {
  const completedRuns = runs.length;
  let passedRuns = 0;
  let failedRuns = 0;
  let churnCount = 0;

  for (let i = 0; i < runs.length; i++) {
    if (runs[i].ok) passedRuns++;
    else failedRuns++;
    if (i > 0 && Boolean(runs[i].ok) !== Boolean(runs[i - 1].ok)) {
      churnCount++;
    }
  }

  const passRate = completedRuns > 0 ? Number(((passedRuns / completedRuns) * 100).toFixed(1)) : 0;
  const flaky = passedRuns > 0 && failedRuns > 0;

  return {
    repeat: requestedRepeat,
    completedRuns,
    passedRuns,
    failedRuns,
    passRate,
    flaky,
    churnCount,
    runs: runs.map((r) => ({
      run: r.run,
      ok: Boolean(r.ok),
      durationMs: r.durationMs,
      ...(r.failedStage ? { failedStage: r.failedStage.stage || String(r.failedStage) } : {}),
    })),
  };
}

export function formatRepeatSummaryLine(repeatSummary) {
  if (!repeatSummary) return '';
  const { passedRuns, completedRuns, failedRuns, passRate, churnCount, flaky } = repeatSummary;
  if (failedRuns === 0) {
    return `repeat: ${passedRuns}/${completedRuns} passed (${passRate}% pass rate, ${churnCount} churn)`;
  }
  const flakySuffix = flaky ? ', FLAKY' : '';
  return `repeat: ${passedRuns}/${completedRuns} passed (${passRate}% pass rate, ${failedRuns} failed, churn=${churnCount}${flakySuffix})`;
}
