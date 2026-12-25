/**
 * Tri-Layer Oracle Drift Classification & Gate-Required Patching (v0.57.0).
 *
 * Handles v0.56 Tri-Layer Oracles cleanly without ever silently auto-healing
 * away a genuine product regression:
 *  - Case 9:  `api-contract-drift`  (MutationReceipt endpoint / 2xx status drift)
 *  - Case 10: `route-drift`         (`expect(page).toHaveURL` route rename)
 *  - Case 11: `aria-snapshot-drift` (`toMatchAriaSnapshot` structural/label rename)
 *
 * Safety invariant:
 *  - Any 5xx, 401/403, unexpected 4xx, or uncaught console error NEVER classifies
 *    as benign oracle drift.
 *  - Oracle drift NEVER auto-patches under plain `--apply`; it requires explicit
 *    `--accept-contract-drift` (or `--pick` from `GATE_OPTIONS`).
 */
import fs from 'node:fs';
import path from 'node:path';

export const ORACLE_DRIFT_CATEGORIES = new Set([
  'api-contract-drift',
  'route-drift',
  'aria-snapshot-drift',
]);

export function isOracleDriftCategory(category) {
  return ORACLE_DRIFT_CATEGORIES.has(String(category || ''));
}

function normalizeRoutePath(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.pathname.replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(?=\/|$)/gi, '/:id').replace(/\/\d+(?=\/|$)/g, '/:id');
  } catch {
    return String(rawUrl || '')
      .replace(/^https?:\/\/[^/]+/i, '')
      .replace(/[?#].*$/, '')
      .replace(/\/\d+(?=\/|$)/g, '/:id');
  }
}

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walkTsFiles(full, out);
    } else if (entry.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

function assertInsideRoot(projectRoot, targetPath) {
  const realRoot = fs.realpathSync(projectRoot);
  const abs = path.resolve(realRoot, targetPath);
  const rel = path.relative(realRoot, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: Refusing to modify path outside workspace (${targetPath}).`);
  }
  if (fs.existsSync(abs)) {
    const realAbs = fs.realpathSync(abs);
    const realRel = path.relative(realRoot, realAbs);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error(`Security Error: Refusing to modify symlink target outside workspace (${targetPath}).`);
    }
    return realAbs;
  }
  return abs;
}

/**
 * Classify v0.56 Tri-Layer Oracle drift when console & server HTTP are clean.
 * Returns null if the failure is a real regression, auth drift, or non-oracle failure.
 */
export function classifyOracleDrift({
  errorText = '',
  consoleErrors = [],
  httpStatuses = [],
  networkEvents = [],
  snapshotUrl = '',
  specPath = '',
  has5xx = false,
} = {}) {
  const err = String(errorText || '');
  const statuses = Array.isArray(httpStatuses) ? httpStatuses : [];
  const consoleErrs = Array.isArray(consoleErrors) ? consoleErrors : [];
  const events = Array.isArray(networkEvents) ? networkEvents : [];

  // Hard safety gate: never classify server 5xx, auth 401/403, or JS runtime errors as benign drift.
  if (has5xx || consoleErrs.length > 0) return null;
  if (statuses.some((s) => s >= 500 || s === 401 || s === 403)) return null;

  // Case 11: ARIA Snapshot drift (`toMatchAriaSnapshot`)
  if (/\btoMatchAriaSnapshot\b/i.test(err)) {
    const expectedLines = [];
    const receivedLines = [];
    for (const line of err.split(/\r?\n/)) {
      if (/^\s*-\s+-/.test(line) || /^\s*-\s+[a-z]+\b/i.test(line)) {
        const cleaned = line.replace(/^\s*-\s*/, '');
        if (!/^Expected\b/i.test(cleaned)) expectedLines.push(cleaned);
      } else if (/^\s*\+\s+-/.test(line) || /^\s*\+\s+[a-z]+\b/i.test(line)) {
        const cleaned = line.replace(/^\s*\+\s*/, '');
        if (!/^Received\b/i.test(cleaned)) receivedLines.push(cleaned);
      }
    }
    const receivedBlockMatch = err.match(/Received:\s*\n([\s\S]*?)(?:\n\s*Call log:|\n\s*at\s+|$)/i);
    const receivedYaml = receivedLines.length > 0
      ? receivedLines.join('\n').trim()
      : receivedBlockMatch
        ? receivedBlockMatch[1].replace(/^\s{2,4}/gm, '').trim()
        : '';
    const expectedYaml = expectedLines.join('\n').trim();

    return {
      category: 'aria-snapshot-drift',
      caseId: 11,
      gateRequired: true,
      neverWeakenAssertions: true,
      summary: 'ARIA structural snapshot mismatch with clean console & HTTP — gate approval required before updating oracle.',
      oracleDiff: {
        kind: 'aria-snapshot',
        expected: expectedYaml || '(previous ARIA snapshot)',
        observed: receivedYaml || '(live ARIA snapshot)',
        signature: `aria::${specPath || 'unknown'}::${expectedYaml.slice(0, 80)}`,
      },
    };
  }

  // Case 10: Route / URL drift (`expect(page).toHaveURL`)
  if (/\btoHaveURL\b/i.test(err)) {
    const expMatch = err.match(/Expected\s+(?:pattern|string):\s*(.+)/i);
    const recMatch = err.match(/Received\s+string:\s*"?([^"\r\n]+)"?/i);
    const expectedPattern = expMatch ? expMatch[1].trim() : '';
    const receivedUrl = recMatch ? recMatch[1].trim() : String(snapshotUrl || '').trim();
    // Guard: never treat redirects to login/error/404 pages as benign route drift
    if (!receivedUrl || /\/(?:login|signin|sso|error|404|500)\b/i.test(receivedUrl)) {
      return null;
    }
    const normalizedRoute = normalizeRoutePath(receivedUrl);
    return {
      category: 'route-drift',
      caseId: 10,
      gateRequired: true,
      neverWeakenAssertions: true,
      summary: `Route contract shifted to '${normalizedRoute}' with clean console & HTTP — gate approval required.`,
      oracleDiff: {
        kind: 'route',
        expected: expectedPattern || '(previous route)',
        observed: receivedUrl,
        normalizedRoute,
        signature: `route::${expectedPattern}->${normalizedRoute}`,
      },
    };
  }

  // Case 9: API / MutationReceipt contract drift
  const isMutationReceiptFailure =
    /\b(?:captureMutationReceipt|mutationReceipt|waitForResponse)\b/i.test(err) ||
    /Timed out waiting for.*(?:POST|PUT|PATCH|DELETE)\s+\/?api/i.test(err);
  if (isMutationReceiptFailure) {
    const expectedStatusMatch = err.match(/Expected:\s*(\d{3})/i);
    const receivedStatusMatch = err.match(/Received:\s*(\d{3})/i);
    const expectedStatus = expectedStatusMatch ? Number(expectedStatusMatch[1]) : null;
    const observedStatus = receivedStatusMatch ? Number(receivedStatusMatch[1]) : null;

    // Guard: if API returned 4xx/5xx when 2xx was expected, that is a real app regression!
    if (observedStatus !== null && (observedStatus >= 400 || observedStatus < 200)) {
      return null;
    }
    if (statuses.some((s) => s >= 400)) {
      return null;
    }

    const strippedErr = err.replace(/\b[^\s'"`)]+\.(?:[cm]?[jt]s)(?::\d+:\d+)?/gi, '');
    const endpointMatch = strippedErr.match(/\b(POST|PUT|PATCH|DELETE)\s+([^\s'"`)]+)/i) || strippedErr.match(/(\/api\/[^\s'"`)]+)/i);
    const expectedMethod = endpointMatch && endpointMatch[2] ? endpointMatch[1].toUpperCase() : 'POST';
    const expectedUrlPattern = endpointMatch ? (endpointMatch[2] || endpointMatch[1]) : '';

    // Look for a matching 2xx mutating network event in trace/telemetry
    const candidateEvent = events.find(
      (e) =>
        e &&
        Number(e.status) >= 200 &&
        Number(e.status) < 300 &&
        String(e.method || '').toUpperCase() === expectedMethod &&
        /\/api\//i.test(String(e.url || ''))
    );
    const observedUrl = candidateEvent ? normalizeRoutePath(candidateEvent.url) : '';
    const effectiveObservedStatus = observedStatus ?? (candidateEvent ? Number(candidateEvent.status) : null);

    // Require either a 2xx status shift or an observed 2xx endpoint shift (or explicit MutationReceipt endpoint timeout)
    if (observedStatus !== null || observedUrl || expectedUrlPattern) {
      return {
        category: 'api-contract-drift',
        caseId: 9,
        gateRequired: true,
        neverWeakenAssertions: true,
        summary: observedUrl
          ? `MutationReceipt API contract shifted (${expectedMethod} ${expectedUrlPattern || '?'} → ${observedUrl}, HTTP ${effectiveObservedStatus || '2xx'}) — gate approval required.`
          : `MutationReceipt 2xx status contract shifted (${expectedStatus || '2xx'} → ${effectiveObservedStatus || '2xx'}) — gate approval required.`,
        oracleDiff: {
          kind: 'api-contract',
          expectedMethod,
          expected: expectedUrlPattern || (expectedStatus ? `HTTP ${expectedStatus}` : '(previous API contract)'),
          observed: observedUrl || (effectiveObservedStatus ? `HTTP ${effectiveObservedStatus}` : '(live 2xx API contract)'),
          expectedStatus,
          observedStatus: effectiveObservedStatus,
          signature: `api::${expectedMethod}::${expectedUrlPattern || expectedStatus}->${observedUrl || effectiveObservedStatus}`,
        },
      };
    }
  }

  return null;
}

/**
 * Build compact GATE_OPTIONS (<= 3 options) for gated Tri-Layer Oracle drift.
 */
export function buildOracleDriftGateOptions({ rootCause, specPath = '', clusterId = '' } = {}) {
  const specFlag = specPath ? ` --spec ${specPath}` : '';
  const clusterFlag = clusterId ? ` --cluster ${clusterId}` : '';
  const kindLabel = rootCause?.category || 'oracle-drift';
  return [
    {
      index: 1,
      label: `Accept ${kindLabel} & update oracle (verified, no expect() removed)`,
      command: `npx cortex heal${specFlag}${clusterFlag} --apply --accept-contract-drift --verify-affected`,
      recommended: true,
    },
    {
      index: 2,
      label: `Treat as genuine app regression & log defect in defects/`,
      command: `npx cortex heal${specFlag}${clusterFlag} --apply --log-defect`,
    },
    {
      index: 3,
      label: `Inspect compact context pack before deciding`,
      command: `npx cortex context${specFlag}`,
    },
  ];
}

function findSpecAndBuilderFiles(projectRoot, specPath) {
  const files = [];
  if (specPath) {
    const absSpec = assertInsideRoot(projectRoot, specPath);
    if (fs.existsSync(absSpec)) files.push(absSpec);
  }
  const dataDir = path.join(projectRoot, 'src', 'data');
  for (const f of walkTsFiles(dataDir)) {
    if (f.endsWith('.builder.ts')) files.push(f);
  }
  return files;
}

/**
 * Patch an accepted Tri-Layer Oracle drift in Builder/Spec files without ever
 * removing or weakening an `expect()` call.
 */
export function applyAcceptedOracleDrift({ projectRoot, rootCause, specPath = '', result }) {
  const diff = rootCause?.oracleDiff;
  if (!diff) return false;
  const candidateFiles = findSpecAndBuilderFiles(projectRoot, specPath);
  const touched = [];

  if (rootCause.category === 'route-drift' && diff.normalizedRoute) {
    const routeSegment = diff.normalizedRoute.replace(/\/:id\b/g, '/\\d+');
    const regexLiteral = `/${routeSegment.replace(/\//g, '\\/')}/`;
    for (const file of candidateFiles) {
      const src = fs.readFileSync(file, 'utf8');
      let next = src;
      // 1. Update Builder expectedRoute() method if present
      if (/expectedRoute\s*\([^)]*\)\s*(?::\s*RegExp)?\s*\{[\s\S]*?return\s+\/(?:\\\/|[^/\r\n])+\/[a-z]*;/.test(next)) {
        next = next.replace(
          /(expectedRoute\s*\([^)]*\)\s*(?::\s*RegExp)?\s*\{[\s\S]*?return\s+)\/(?:\\\/|[^/\r\n])+\/([a-z]*;)/,
          `$1${regexLiteral}$2`
        );
      } else if (file.endsWith('.spec.ts') && diff.expected && next.includes(`toHaveURL(${diff.expected})`)) {
        next = next.replace(`toHaveURL(${diff.expected})`, `toHaveURL(${regexLiteral})`);
      } else if (file.endsWith('.spec.ts') && /toHaveURL\(\s*\/(?:\\\/|[^/\r\n])+\/[a-z]*\s*\)/.test(next)) {
        next = next.replace(/toHaveURL\(\s*\/(?:\\\/|[^/\r\n])+\/[a-z]*\s*\)/, `toHaveURL(${regexLiteral})`);
      }
      if (next !== src) {
        fs.writeFileSync(file, next, 'utf8');
        touched.push(path.relative(projectRoot, file).replace(/\\/g, '/'));
        break;
      }
    }
  } else if (rootCause.category === 'api-contract-drift') {
    for (const file of candidateFiles) {
      const src = fs.readFileSync(file, 'utf8');
      let next = src;
      if (diff.expected && diff.observed && String(diff.observed).startsWith('/')) {
        const expEsc = escapeRegExp(String(diff.expected));
        const strPattern = new RegExp(`(['"\`])${expEsc}\\1`);
        const regexPattern = /urlPattern\s*:\s*\/(?:\\\/|[^/\r\n])+\/[a-z]*/;
        if (strPattern.test(next)) {
          next = next.replace(strPattern, `$1${diff.observed}$1`);
        } else if (regexPattern.test(next)) {
          const safeRegex = `/${String(diff.observed).replace(/\/:id\b/g, '/\\d+').replace(/\//g, '\\/')}/`;
          next = next.replace(regexPattern, `urlPattern: ${safeRegex}`);
        }
      } else if (diff.expectedStatus && diff.observedStatus && diff.observedStatus >= 200 && diff.observedStatus < 300) {
        const statusRe = new RegExp(`(\\.status\\)\\.toBe\\()${diff.expectedStatus}(\\))`);
        if (statusRe.test(next)) {
          next = next.replace(statusRe, `$1${diff.observedStatus}$2`);
        }
      }
      if (next !== src) {
        fs.writeFileSync(file, next, 'utf8');
        touched.push(path.relative(projectRoot, file).replace(/\\/g, '/'));
        break;
      }
    }
  } else if (rootCause.category === 'aria-snapshot-drift' && diff.observed && !diff.observed.startsWith('(')) {
    const safeYaml = String(diff.observed).replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
    for (const file of candidateFiles) {
      const src = fs.readFileSync(file, 'utf8');
      let next = src;
      if (/expectedAriaSnapshot\s*\([^)]*\)\s*(?::\s*string)?\s*\{\s*return\s*`[\s\S]*?`;/.test(next)) {
        next = next.replace(
          /(expectedAriaSnapshot\s*\([^)]*\)\s*(?::\s*string)?\s*\{\s*return\s*`)[\s\S]*?(`;)/,
          `$1${safeYaml}$2`
        );
      } else if (file.endsWith('.spec.ts') && /toMatchAriaSnapshot\(\s*`[\s\S]*?`\s*\)/.test(next)) {
        next = next.replace(/(toMatchAriaSnapshot\(\s*`)[\s\S]*?(`\s*\))/, `$1${safeYaml}$2`);
      }
      if (next !== src) {
        fs.writeFileSync(file, next, 'utf8');
        touched.push(path.relative(projectRoot, file).replace(/\\/g, '/'));
        break;
      }
    }
  }

  if (touched.length > 0 && result) {
    result.appliedChanges.push(...touched);
    result.status = 'healed-oracle-drift';
    return true;
  }
  return false;
}
