/**
 * Automatic Failure Signal Ingestion for `cortex heal` (v0.57.0).
 *
 * Primary source: lightweight `reports/.failure-telemetry.json` written by
 * `SystemMapReporter` on every Playwright run (works with `retries: 0`).
 *
 * Native fallbacks (for CI artifacts & brownfield repos):
 *  - `test-results/<run>/error-context.md`
 *  - Playwright JSON reports (`test-results/results.json`, `reports/results.json`, or `--report`)
 *  - Playwright `trace.zip` (zero-dependency ZIP + zlib extraction of HTTP statuses & console errors)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const FAILURE_TELEMETRY_REL = 'reports/.failure-telemetry.json';
const MAX_FAILURES = 200;
const MAX_ERROR_CHARS = 4000;
const MAX_ZIP_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 64;

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function normalizeRel(rootDir, targetPath) {
  if (!targetPath) return '';
  const abs = path.isAbsolute(targetPath) ? targetPath : path.resolve(rootDir, targetPath);
  const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
  return rel.startsWith('..') ? String(targetPath).replace(/\\/g, '/') : rel;
}

function stripAnsi(raw) {
  return String(raw || '').replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '');
}

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walkFiles(full, predicate, out);
    } else if (predicate(full, entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Minimal zero-dependency ZIP reader for Playwright `trace.zip`.
 * Parses the End-Of-Central-Directory (EOCD) and Central Directory headers,
 * inflating only `*.network` and `*.trace` text entries up to MAX_ZIP_ENTRY_BYTES.
 */
function readZipTextEntries(zipPath, namePredicate) {
  const entries = [];
  let buf;
  try {
    const st = fs.statSync(zipPath);
    if (!st.isFile() || st.size > 32 * 1024 * 1024) return entries;
    buf = fs.readFileSync(zipPath);
  } catch {
    return entries;
  }
  // Locate EOCD signature 0x06054b50 from end of buffer
  const minPos = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return entries;

  const totalEntries = Math.min(buf.readUInt16LE(eocdOffset + 10), MAX_ZIP_ENTRIES);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buf.readUInt16LE(cursor + 10);
    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localOffset = buf.readUInt32LE(cursor + 42);
    const name = buf.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!namePredicate(name)) continue;
    if (uncompSize > MAX_ZIP_ENTRY_BYTES || compSize > MAX_ZIP_ENTRY_BYTES) continue;
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;

    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > buf.length) continue;

    const slice = buf.subarray(dataStart, dataStart + compSize);
    try {
      const raw = method === 0 ? slice : method === 8 ? zlib.inflateRawSync(slice, { maxOutputLength: MAX_ZIP_ENTRY_BYTES }) : null;
      if (raw) entries.push({ name, text: raw.toString('utf8') });
    } catch {
      /* ignore corrupt or unsupported entry */
    }
  }
  return entries;
}

/**
 * Extract HTTP statuses, network events, and console/page errors from a Playwright `trace.zip`.
 */
export function extractSignalsFromTraceZip(traceZipPath) {
  const httpStatuses = new Set();
  const networkEvents = [];
  const consoleErrors = [];
  let lastUrl = '';

  if (!traceZipPath || !fs.existsSync(traceZipPath)) {
    return { httpStatuses: [], networkEvents: [], consoleErrors: [], snapshotUrl: '' };
  }

  const entries = readZipTextEntries(traceZipPath, (n) => /\.(?:network|trace)$/i.test(n));
  for (const { name, text } of entries) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line.startsWith('{')) continue;
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue;
      }
      if (name.endsWith('.network') && ev.type === 'resource-snapshot' && ev.snapshot) {
        const req = ev.snapshot.request || {};
        const res = ev.snapshot.response || {};
        const status = Number(res.status);
        const url = String(req.url || '');
        const method = String(req.method || 'GET').toUpperCase();
        if (Number.isFinite(status) && status > 0) {
          httpStatuses.add(status);
          if (networkEvents.length < 100) {
            networkEvents.push({ method, url, status });
          }
        }
      } else if (name.endsWith('.trace')) {
        if (ev.type === 'console' && String(ev.messageType || ev.level || '').toLowerCase() === 'error') {
          const msg = String(ev.text || ev.message || '').trim();
          if (msg && consoleErrors.length < 50) consoleErrors.push(msg.slice(0, 300));
        } else if (ev.type === 'event' && ev.method === 'pageError') {
          const msg = String(ev.params?.error?.error?.message || ev.params?.error?.message || 'pageError').trim();
          if (msg && consoleErrors.length < 50) consoleErrors.push(msg.slice(0, 300));
        } else if (ev.type === 'frame-snapshot' && ev.snapshot?.frameUrl) {
          lastUrl = String(ev.snapshot.frameUrl);
        }
      }
    }
  }

  return {
    httpStatuses: [...httpStatuses].sort((a, b) => a - b),
    networkEvents,
    consoleErrors: [...new Set(consoleErrors)],
    snapshotUrl: lastUrl,
  };
}

function isSynthetic4xxConsoleNoise(msg) {
  return /^Failed to load resource:\s*the server responded with a status of 4\d{2}\b/i.test(String(msg || '').trim());
}

/**
 * Write normalized failure telemetry from `SystemMapReporter` to `reports/.failure-telemetry.json`.
 */
export function writeFailureTelemetry(rootDir, payload = {}) {
  try {
    const failures = (Array.isArray(payload.failures) ? payload.failures : [])
      .slice(0, MAX_FAILURES)
      .map((f) => ({
        specPath: normalizeRel(rootDir, f.specPath || ''),
        testTitle: String(f.testTitle || '').slice(0, 240),
        status: String(f.status || 'failed'),
        retry: Number(f.retry || 0),
        durationMs: Number(f.durationMs || 0),
        errorText: stripAnsi(f.errorText || '').slice(0, MAX_ERROR_CHARS),
        snapshotUrl: String(f.snapshotUrl || '').slice(0, 500),
        consoleErrors: [...new Set((Array.isArray(f.consoleErrors) ? f.consoleErrors : []).map((s) => String(s).slice(0, 300)).filter((s) => s && !isSynthetic4xxConsoleNoise(s)))].slice(0, 30),
        httpStatuses: [...new Set((Array.isArray(f.httpStatuses) ? f.httpStatuses : []).map(Number).filter((n) => Number.isFinite(n) && n >= 100 && n < 600))].sort((a, b) => a - b),
        networkEvents: (Array.isArray(f.networkEvents) ? f.networkEvents : []).slice(0, 50),
        errorContextPath: f.errorContextPath ? normalizeRel(rootDir, f.errorContextPath) : null,
        tracePath: f.tracePath ? normalizeRel(rootDir, f.tracePath) : null,
      }));
    const outPath = path.join(rootDir, FAILURE_TELEMETRY_REL);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          schemaVersion: '1.0.0',
          generatedAt: payload.generatedAt || new Date().toISOString(),
          runStatus: String(payload.runStatus || (failures.length > 0 ? 'failed' : 'passed')),
          totalFailed: failures.length,
          failures,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    return outPath;
  } catch {
    return null;
  }
}

export function readFailureTelemetry(rootDir) {
  const data = readJsonSafe(path.join(rootDir, FAILURE_TELEMETRY_REL));
  if (!data || !Array.isArray(data.failures)) return null;
  return data;
}

/**
 * Parse a Playwright JSON reporter file (`--reporter=json`) into normalized failure records.
 */
export function parsePlaywrightJsonReport(projectRoot, reportPath) {
  const data = readJsonSafe(reportPath);
  if (!data || !Array.isArray(data.suites)) return [];
  const records = [];

  const visitSuite = (suite, parentFile = '') => {
    const suiteFile = suite.file || parentFile || '';
    for (const spec of suite.specs || []) {
      const specFile = normalizeRel(projectRoot, spec.file || suiteFile);
      for (const test of spec.tests || []) {
        const results = Array.isArray(test.results) ? test.results : [];
        const last = results[results.length - 1];
        if (!last || last.status === 'passed' || last.status === 'skipped') continue;
        const errors = Array.isArray(last.errors) && last.errors.length > 0 ? last.errors : last.error ? [last.error] : [];
        const errorText = stripAnsi(errors.map((e) => e.stack || e.message || '').filter(Boolean).join('\n')).slice(0, MAX_ERROR_CHARS);
        const attachments = Array.isArray(last.attachments) ? last.attachments : [];
        const ecAtt = attachments.find((a) => a && (a.name === 'error-context' || String(a.path || '').endsWith('error-context.md')));
        const traceAtt = attachments.find((a) => a && (a.name === 'trace' || String(a.path || '').endsWith('.zip')));
        records.push({
          source: 'playwright-json',
          specPath: specFile,
          testTitle: String(spec.title || test.title || ''),
          status: String(last.status || 'failed'),
          retry: Number(last.retry || 0),
          errorText,
          snapshotUrl: '',
          consoleErrors: [],
          httpStatuses: [],
          networkEvents: [],
          errorContextPath: ecAtt?.path ? normalizeRel(projectRoot, ecAtt.path) : null,
          tracePath: traceAtt?.path ? normalizeRel(projectRoot, traceAtt.path) : null,
        });
      }
    }
    for (const child of suite.suites || []) {
      visitSuite(child, suiteFile);
    }
  };

  for (const s of data.suites) visitSuite(s);
  return records;
}

function parseErrorContextMarkdown(projectRoot, filePath) {
  const raw = readTextSafe(filePath);
  if (!raw) return null;
  const specMatch = raw.match(/(?:tests|e2e)[/\\][^\s:)]+\.spec\.ts/i);
  const urlMatch = raw.match(/(?:Page URL|URL)\s*:\s*(https?:\/\/[^\s\r\n]+)/i);
  const snapMatch = raw.match(/# Page snapshot[\s\S]*?```yaml\r?\n([\s\S]*?)```/i);
  const titleMatch = raw.match(/^\s*-\s*Name:\s*(.+)$/m);
  const dir = path.dirname(filePath);
  const traceCandidate = path.join(dir, 'trace.zip');
  let mtimeMs = 0;
  try {
    mtimeMs = fs.statSync(filePath).mtimeMs;
  } catch {
    /* ignore */
  }
  return {
    source: 'error-context',
    specPath: specMatch ? specMatch[0].replace(/\\/g, '/') : '',
    testTitle: titleMatch ? titleMatch[1].trim() : path.basename(dir),
    status: 'failed',
    retry: 0,
    errorText: stripAnsi(raw).slice(0, MAX_ERROR_CHARS),
    snapshotText: snapMatch ? snapMatch[1] : '',
    snapshotUrl: urlMatch ? urlMatch[1].trim() : '',
    consoleErrors: [],
    httpStatuses: [],
    networkEvents: [],
    errorContextPath: normalizeRel(projectRoot, filePath),
    tracePath: fs.existsSync(traceCandidate) ? normalizeRel(projectRoot, traceCandidate) : null,
    mtimeMs,
  };
}

function enrichRecordFromAttachments(projectRoot, rec) {
  const enriched = { ...rec };
  if (enriched.errorContextPath && !enriched.snapshotText) {
    const ecFull = path.resolve(projectRoot, enriched.errorContextPath);
    const ecRaw = readTextSafe(ecFull);
    if (ecRaw) {
      const snapMatch = ecRaw.match(/# Page snapshot[\s\S]*?```yaml\r?\n([\s\S]*?)```/i);
      if (snapMatch) enriched.snapshotText = snapMatch[1];
      if (!enriched.snapshotUrl) {
        const urlMatch = ecRaw.match(/(?:Page URL|URL)\s*:\s*(https?:\/\/[^\s\r\n]+)/i);
        if (urlMatch) enriched.snapshotUrl = urlMatch[1].trim();
      }
      if (!enriched.errorText) enriched.errorText = stripAnsi(ecRaw).slice(0, MAX_ERROR_CHARS);
    }
  }
  if (enriched.tracePath) {
    const traceFull = path.resolve(projectRoot, enriched.tracePath);
    const traceSignals = extractSignalsFromTraceZip(traceFull);
    enriched.httpStatuses = [...new Set([...(enriched.httpStatuses || []), ...traceSignals.httpStatuses])].sort((a, b) => a - b);
    enriched.consoleErrors = [...new Set([...(enriched.consoleErrors || []), ...traceSignals.consoleErrors])].filter((s) => s && !isSynthetic4xxConsoleNoise(s));
    if ((!enriched.networkEvents || enriched.networkEvents.length === 0) && traceSignals.networkEvents.length > 0) {
      enriched.networkEvents = traceSignals.networkEvents;
    }
    if (!enriched.snapshotUrl && traceSignals.snapshotUrl) {
      enriched.snapshotUrl = traceSignals.snapshotUrl;
    }
  }
  enriched.consoleErrors = (enriched.consoleErrors || []).filter((s) => s && !isSynthetic4xxConsoleNoise(s));
  return enriched;
}

/**
 * Collect all normalized failure records from telemetry, Playwright JSON reports,
 * `error-context.md`, and `trace.zip` artifacts.
 */
export function collectFailureRecords(projectRoot, options = {}) {
  const records = [];
  const seen = new Set();
  const pushUnique = (rec) => {
    if (!rec) return;
    const key = `${rec.specPath || ''}::${rec.testTitle || ''}::${rec.errorContextPath || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    records.push(enrichRecordFromAttachments(projectRoot, rec));
  };

  // 1. Explicit Playwright JSON report path
  if (options.reportPath) {
    const abs = path.isAbsolute(options.reportPath) ? options.reportPath : path.resolve(projectRoot, options.reportPath);
    for (const r of parsePlaywrightJsonReport(projectRoot, abs)) pushUnique(r);
  }

  // 2. Primary SystemMapReporter failure telemetry
  if (records.length === 0) {
    const telemetry = readFailureTelemetry(projectRoot);
    if (telemetry && telemetry.failures.length > 0) {
      for (const f of telemetry.failures) pushUnique({ source: 'failure-telemetry', ...f });
    }
  }

  // 3. Fallback: Playwright JSON report in standard locations
  if (records.length === 0) {
    for (const rel of ['test-results/results.json', 'reports/results.json']) {
      const abs = path.join(projectRoot, rel);
      if (fs.existsSync(abs)) {
        for (const r of parsePlaywrightJsonReport(projectRoot, abs)) pushUnique(r);
      }
    }
  }

  // 4. Fallback: test-results/**/error-context.md
  if (records.length === 0) {
    const ecFiles = walkFiles(path.join(projectRoot, 'test-results'), (_, name) => name === 'error-context.md');
    const parsed = ecFiles.map((f) => parseErrorContextMarkdown(projectRoot, f)).filter(Boolean);
    parsed.sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0));
    for (const r of parsed) pushUnique(r);
  }

  if (options.spec) {
    const norm = String(options.spec).replace(/\\/g, '/').toLowerCase();
    const base = path.basename(norm, '.spec.ts');
    return records.filter((r) => {
      const s = String(r.specPath || '').replace(/\\/g, '/').toLowerCase();
      const ec = String(r.errorContextPath || '').replace(/\\/g, '/').toLowerCase();
      return (s && (s.includes(norm) || norm.includes(s))) || ec.includes(base);
    });
  }
  return records;
}
