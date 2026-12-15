#!/usr/bin/env node
/**
 * Lightweight Playwright Custom Reporter that records per-scenario execution health
 * and `test.step()` audit steps into gitignored `reports/.coverage-state.json`,
 * then automatically refreshes `reports/system-map.html` after local test runs
 * and CI `playwright merge-reports`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSystemMap, recordPlaywrightRunState } from './build-system-map.mjs';
import { normalizeNfrAnnotations, normalizeRuntimeAnomalies } from './lib/nfr-map-panel.mjs';
import { writeFailureTelemetry } from './lib/heal-telemetry-ingest.mjs';

const MAX_ATTACHMENT_BYTES = 1024 * 1024;
const NFR_ANNOTATION_TYPE_RE = /a11y|accessibility|perf|performance|security|visual|layout|responsive|resilience|chaos|nfr/i;
const PLAYWRIGHT_BUILTIN_ANNOTATIONS = new Set(['skip', 'fixme', 'fail', 'slow']);

function isWithinDir(baseDir, targetPath) {
  const rel = path.relative(baseDir, targetPath);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isSafeAttachmentPath(resolved, rootDir) {
  const resolvedRoot = rootDir ? path.resolve(rootDir) : null;
  const resolvedTmp = path.resolve(os.tmpdir());
  let allowedBase = null;
  if (resolvedRoot && isWithinDir(resolvedRoot, resolved)) {
    allowedBase = resolvedRoot;
  } else if (isWithinDir(resolvedTmp, resolved)) {
    allowedBase = resolvedTmp;
  } else {
    return false;
  }
  let cur = resolved;
  while (cur !== allowedBase) {
    const st = fs.lstatSync(cur);
    if (st.isSymbolicLink()) return false;
    if (cur === resolved && (!st.isFile() || st.size > MAX_ATTACHMENT_BYTES)) return false;
    const parent = path.dirname(cur);
    if (parent === cur) return false;
    cur = parent;
  }
  const realBase = fs.realpathSync(allowedBase);
  const realTarget = fs.realpathSync(resolved);
  return isWithinDir(realBase, realTarget);
}

function readAttachmentJson(att, rootDir) {
  let rawText = null;
  if (att?.body !== undefined && att?.body !== null) {
    rawText = Buffer.isBuffer(att.body) ? att.body.toString('utf8') : String(att.body);
  } else if (typeof att?.path === 'string' && att.path.trim()) {
    const resolved = path.resolve(att.path);
    if (!isSafeAttachmentPath(resolved, rootDir)) return null;
    rawText = fs.readFileSync(resolved, 'utf8');
  }
  if (!rawText || rawText.length > MAX_ATTACHMENT_BYTES) return null;
  return JSON.parse(rawText);
}

function extractRuntimeAnomalies(result, specFile, testTitle, rootDir) {
  const attachments = Array.isArray(result?.attachments) ? result.attachments : [];
  const collected = [];
  for (const att of attachments) {
    if (!att || att.name !== 'runtime-anomalies.json') continue;
    try {
      const parsed = readAttachmentJson(att, rootDir);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.anomalies) ? parsed.anomalies : [];
      for (const item of list) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        collected.push({ ...item, specFile, testTitle });
      }
    } catch {
      /* ignore malformed attachment */
    }
  }
  return normalizeRuntimeAnomalies(collected);
}

function extractNfrAnnotations(test, result, specFile, testTitle) {
  const combined = [
    ...(Array.isArray(test?.annotations) ? test.annotations : []),
    ...(Array.isArray(result?.annotations) ? result.annotations : []),
  ];
  const seen = new Set();
  const collected = [];
  for (const ann of combined) {
    if (!ann || typeof ann !== 'object') continue;
    const type = String(ann.type || '').trim();
    if (!type || PLAYWRIGHT_BUILTIN_ANNOTATIONS.has(type.toLowerCase())) continue;
    if (!NFR_ANNOTATION_TYPE_RE.test(type)) continue;
    const description = String(ann.description ?? '').trim();
    const dedupKey = `${type}\0${description}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    collected.push({ specFile, testTitle, type, description });
  }
  return normalizeNfrAnnotations(collected);
}

export default class SystemMapReporter {
  constructor(options = {}) {
    this.explicitRootDir = Boolean(options.rootDir);
    this.rootDir = options.rootDir ? path.resolve(options.rootDir) : process.cwd();
    this.resultsByKey = new Map();
    this.failuresByKey = new Map();
    this.startedAt = Date.now();
  }

  onBegin(config) {
    this.startedAt = Date.now();
    if (!this.explicitRootDir && config?.rootDir) {
      // config.rootDir is typically `<repo>/tests`; resolve workspace root cleanly
      const candidate = path.resolve(config.rootDir);
      this.rootDir = path.basename(candidate) === 'tests' ? path.dirname(candidate) : process.cwd();
    }
  }

  onTestEnd(test, result) {
    try {
      const fileAbs = test?.location?.file;
      if (!fileAbs) return;
      const relFile = path.relative(this.rootDir, fileAbs).replace(/\\/g, '/');
      if (!relFile.endsWith('.spec.ts') || relFile.startsWith('..')) return;

      const outcome = typeof test.outcome === 'function' ? test.outcome() : '';
      let status = 'failed';
      if (result.status === 'skipped' || outcome === 'skipped') {
        status = 'skipped';
      } else if (result.status === 'passed' || outcome === 'expected' || outcome === 'flaky') {
        status = 'passed';
      }

      const steps = Array.isArray(result.steps)
        ? result.steps
            .filter((s) => !s.category || s.category === 'test.step')
            .map((s) => String(s.title || '').trim())
            .filter(Boolean)
        : [];

      const runtimeAnomalies = extractRuntimeAnomalies(result, relFile, test.title, this.rootDir);
      const nfrAnnotations = extractNfrAnnotations(test, result, relFile, test.title);

      const key = `${relFile}::${test.title}`;
      this.resultsByKey.set(key, {
        specFile: relFile,
        title: test.title,
        status,
        durationMs: Number(result.duration || 0),
        steps,
        runtimeAnomalies,
        nfrAnnotations,
      });

      if (status === 'failed') {
        const rawErrors =
          Array.isArray(result.errors) && result.errors.length > 0
            ? result.errors
            : result.error
              ? [result.error]
              : [];
        const errorText = rawErrors
          .map((e) => e?.stack || e?.message || '')
          .filter(Boolean)
          .join('\n');
        const attachments = Array.isArray(result.attachments) ? result.attachments : [];
        const ecAtt = attachments.find(
          (a) => a && (a.name === 'error-context' || String(a.path || '').endsWith('error-context.md'))
        );
        const traceAtt = attachments.find(
          (a) => a && (a.name === 'trace' || String(a.path || '').endsWith('.zip'))
        );
        const consoleErrors = [];
        const httpStatuses = [];
        const networkEvents = [];
        for (const anom of runtimeAnomalies) {
          const kind = String(anom?.kind || anom?.type || '').toLowerCase();
          if (kind.includes('console') || kind.includes('pageerror') || kind.includes('js')) {
            if (anom.message || anom.detail) consoleErrors.push(String(anom.message || anom.detail));
          }
          const st = Number(anom?.status || anom?.statusCode);
          if (Number.isFinite(st) && st >= 100 && st < 600) {
            httpStatuses.push(st);
            networkEvents.push({
              method: String(anom.method || 'GET').toUpperCase(),
              url: String(anom.url || anom.endpoint || ''),
              status: st,
            });
          }
        }
        this.failuresByKey.set(key, {
          specPath: relFile,
          testTitle: test.title,
          status: result.status || 'failed',
          retry: Number(result.retry || 0),
          durationMs: Number(result.duration || 0),
          errorText,
          consoleErrors,
          httpStatuses,
          networkEvents,
          errorContextPath: ecAtt?.path || null,
          tracePath: traceAtt?.path || null,
        });
      } else {
        this.failuresByKey.delete(key);
      }
    } catch {
      /* never fail test suite due to reporting */
    }
  }

  onEnd(result) {
    if (
      process.env.PW_BLOB_REPORT === '1' ||
      process.env.ASQE_SKIP_SYSTEM_MAP === '1' ||
      process.env.CORTEX_NO_WRITE_REPORTS === '1'
    ) {
      return;
    }
    try {
      const testResults = [...this.resultsByKey.values()];
      if (testResults.length > 0) {
        recordPlaywrightRunState(this.rootDir, {
          status: result?.status || 'passed',
          durationMs: Number(result?.duration || Date.now() - this.startedAt),
          completedAt: new Date().toISOString(),
          testResults,
        });
        writeFailureTelemetry(this.rootDir, {
          runStatus: result?.status || (this.failuresByKey.size > 0 ? 'failed' : 'passed'),
          failures: [...this.failuresByKey.values()],
        });
      }
      buildSystemMap({ rootDir: this.rootDir, quiet: true });
    } catch {
      /* non-fatal */
    }
  }

  printsToStdio() {
    return false;
  }
}
