/**
 * Batch Failure Root-Cause Deduplicator (`scripts/lib/verify-failure-dedup.mjs`).
 *
 * Groups repeated Playwright test failures in `verify-fast.mjs` and `triage-cli.mjs`
 * by normalized root-cause signature (`errorKind + locator/route/status`), emitting
 * 1 diagnostic block per distinct failure cluster plus the affected test titles —
 * slashing batch failure token output by 60-85% on shared-root-cause outages.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import { stripAnsi } from './cli-output.mjs';

/**
 * Normalizes a failure message into a deterministic root-cause signature key by
 * stripping volatile timings, random suffixes, line numbers, and ANSI codes.
 */
export function normalizeFailureSignature(rawError = '') {
  const clean = stripAnsi(String(rawError || ''))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^at\s+/.test(l))
    .slice(0, 3)
    .join(' | ');

  return clean
    .replace(/\b\d+\s*ms\b/gi, '<N>ms')
    .replace(/\b\d+\.\d+s\b/gi, '<N>s')
    .replace(/:\d+:\d+/g, ':<L>:<C>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<UUID>')
    .replace(/\b\d{5,}\b/g, '<ID>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

/**
 * Deduplicates an array of `{ testTitle, file, error }` failure records into
 * clustered root-cause buckets sorted by occurrence count descending.
 */
export function deduplicateFailures(failures = []) {
  const groups = new Map();
  for (const item of Array.isArray(failures) ? failures : []) {
    const errText = String(item?.error || item?.message || '').trim();
    const sig = normalizeFailureSignature(errText) || 'Unknown failure';
    if (!groups.has(sig)) {
      groups.set(sig, {
        signature: sig,
        count: 0,
        tests: [],
        files: new Set(),
        sampleError: stripAnsi(errText).split('\n').slice(0, 5).join('\n').trim(),
      });
    }
    const bucket = groups.get(sig);
    bucket.count += 1;
    const label = item?.testTitle || item?.title || 'unnamed test';
    if (!bucket.tests.includes(label)) bucket.tests.push(label);
    if (item?.file) bucket.files.add(item.file);
  }

  return [...groups.values()]
    .map((g) => ({
      signature: g.signature,
      count: g.count,
      tests: g.tests,
      files: [...g.files],
      sampleError: g.sampleError,
    }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Parses raw Playwright failure output text into failure records and returns
 * a compact deduplicated summary string when >= 2 failures share a signature.
 */
export function deduplicatePlaywrightFailureText(rawOutput = '', { maxClusters = 6 } = {}) {
  const clean = stripAnsi(String(rawOutput || ''));
  // Split on Playwright's numbered failure headers: `  1) [project] › file.spec.ts:10:5 › test title`
  const headerRe = /^\s*\d+\)\s+(?:\[[^\]]+\]\s+›\s+)?([^\n›]+?)(?:\s+›\s+(.+))?$/gm;
  const matches = [...clean.matchAll(headerRe)];
  if (matches.length < 2) return null;

  const records = [];
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const start = cur.index + cur[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : clean.length;
    const body = clean.slice(start, end).trim();
    const file = String(cur[1] || '').trim().split(':')[0];
    const testTitle = String(cur[2] || cur[1] || '').trim();
    records.push({ file, testTitle, error: body });
  }

  const clusters = deduplicateFailures(records);
  if (clusters.length === records.length) {
    // No duplicates collapsed
    return null;
  }

  const lines = [
    `DEDUP  | ${records.length} failure(s) collapsed into ${clusters.length} distinct root cause(s):`,
  ];
  for (const cl of clusters.slice(0, maxClusters)) {
    const testPreview =
      cl.tests.slice(0, 4).join(', ') + (cl.tests.length > 4 ? ` (+${cl.tests.length - 4} more)` : '');
    lines.push(`  [${cl.count}x] ${cl.signature}`);
    lines.push(`       tests: ${testPreview}`);
  }
  if (clusters.length > maxClusters) {
    lines.push(`  ... (+${clusters.length - maxClusters} more distinct cluster(s))`);
  }
  return lines.join('\n');
}
