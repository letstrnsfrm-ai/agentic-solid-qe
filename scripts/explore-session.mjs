#!/usr/bin/env node
/**
 * High-Speed Exploration Orchestrator & Live Session Tape Recorder (`npx cortex explore`).
 *
 * Bridges Point-A prerequisite reuse (`--from-spec` + `--until-step`, `--from-seed`, or
 * `<1s` `--checkpoint` restore) -> automatic free-port CDP attach -> batched `agent-browser`
 * actions with auto-semantic-locator resolution, compact `-i` snapshot deltas, secret/PII
 * redaction, multi-actor portal switching, and 1-command `finish --compile` into SOLID specs.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { assertSafeTargetHttpUrl } from './report-cloud.mjs';
import { isSafeRegexPattern } from './dotnet-enterprise-analyzer.mjs';
import { buildAgentBrowserEnv, buildAgentBrowserNetworkFlags } from './lib/explore-proxy.mjs';
import { captureCheckpointStorageState } from './lib/explore-checkpoint.mjs';
import { getExploreStartReuseHint } from './lib/spec-reuse-index.mjs';
import { assertExploreActionSafe, assertExploreStartSafe } from './lib/domain-learning/safety-policy.mjs';
import { SPA_EXPLORE_ACTIONS, SPA_VALUE_ACTIONS, autoDistillExploreOntology, coalesceCompositeSpaSteps, normalizeExploreAction, remapStepIndices, synthesizeMeaningfulExpectedStates } from './lib/explore-spa-coalesce.mjs';
import { resolveEntityBuilder } from './lib/builder-resolver.mjs';
import { isReadOnlyRpcEndpoint } from './lib/oracle-synthesizer.mjs';
import { formatSafeBrowserArgs } from './lib/audit-safety-helpers.mjs';
import { redactSecretsInText } from './lib/domain-learning/secret-guard.mjs';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = process.cwd();

const EXPLORATORY_DIR = path.join(ROOT, '.exploratory');
const CHECKPOINTS_DIR = path.join(EXPLORATORY_DIR, 'checkpoints');
const TAPES_DIR = path.join(EXPLORATORY_DIR, 'tapes');
const LIVE_SESSION_FILE = path.join(EXPLORATORY_DIR, 'live-session.json');
const RELEASE_SENTINEL_FILE = path.join(EXPLORATORY_DIR, 'live-session.release');
const LIVE_STATE_FILE = path.join(EXPLORATORY_DIR, 'live-explore-state.json');
const LIVE_DRAFT_TAPE_FILE = path.join(EXPLORATORY_DIR, 'live-draft-tape.json');

const SAFE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const SENSITIVE_FIELD_RE = /(pass(word|code)?|secret|token|api[-_]?key|ssn|social|cvv|cvc|card|\bpin\b|_pin|pin_|\botp\b|_otp|otp_|mfa|auth)/i;
const SENSITIVE_VALUE_RE =
  /^(?:(?:sk|pk|rk)_(?:live|test|[A-Za-z0-9])[A-Za-z0-9_-]{4,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|glpat-[A-Za-z0-9_-]{8,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16}|Bearer\s+\S+|eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*)?|[0-9]{3}-[0-9]{2}-[0-9]{4}|(?:\d[ -]?){13,19})$/;
const FORBIDDEN_IDENTIFIERS = new Set([
  '__proto__',
  'prototype',
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
  'eval',
  'arguments',
  'default',
  'class',
  'function',
  'return',
  'import',
  'export',
]);
const ALLOWED_EXPLORE_CLI_ACTIONS = new Set([
  'goto',
  'fill',
  'type',
  'click',
  'select',
  'check',
  'uncheck',
  'press',
  'hover',
  'wait',
]);

// ─── Pure Exported Helpers (Unit-Testable) ──────────────────────────────────

export function validateSafeId(val, label = 'id') {
  if (typeof val !== 'string' || !SAFE_ID_RE.test(val)) {
    throw new Error(`Invalid ${label} '${val}'. Must match ^[a-z0-9][a-z0-9-]*$.`);
  }
  return val;
}

export function assertValidCdpPort(rawPort, label = 'CDP port') {
  const str = String(rawPort ?? '').trim();
  if (!/^[1-9]\d{3,4}$/.test(str)) {
    throw new Error(`Security Error: Invalid ${label} '${rawPort}'. Expected loopback TCP port 1024..65535.`);
  }
  const n = Number(str);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) {
    throw new Error(`Security Error: Invalid ${label} '${rawPort}'. Expected loopback TCP port 1024..65535.`);
  }
  return n;
}

export function assertSafeExploreUrl(rawUrl, label = 'URL', env = process.env) {
  return assertSafeTargetHttpUrl(rawUrl, { label, env });
}

export function assertNoSymlinkEscape(rootDir, targetPath, label = 'path') {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path traversal detected for ${label}: '${targetPath}'.`);
  }
  let cur = resolvedTarget;
  while (cur !== resolvedRoot) {
    try {
      if (fs.lstatSync(cur).isSymbolicLink()) {
        throw new Error(`Security Error: Refusing symlinked path for ${label}: '${path.relative(resolvedRoot, cur)}'.`);
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (fs.existsSync(resolvedRoot)) {
    const realRoot = fs.realpathSync(resolvedRoot);
    let existing = resolvedTarget;
    while (!fs.existsSync(existing) && existing !== resolvedRoot) {
      const parent = path.dirname(existing);
      if (parent === existing) break;
      existing = parent;
    }
    const realExisting = fs.realpathSync(existing);
    const realRel = path.relative(realRoot, realExisting);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error(`Security Error: Realpath escapes workspace root for ${label}.`);
    }
  }
  return resolvedTarget;
}

export function resolveConfinedPath(rootDir, relPath, allowedPrefix, label = 'path') {
  if (typeof relPath !== 'string' || !relPath.trim() || path.isAbsolute(relPath) || relPath.includes('..')) {
    throw new Error(`Unsafe ${label} '${relPath}'. Must be a relative path under ${allowedPrefix}.`);
  }
  const normalized = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!normalized.startsWith(allowedPrefix)) {
    throw new Error(`Unsafe ${label} '${relPath}'. Must stay confined under '${allowedPrefix}'.`);
  }
  const base = path.resolve(rootDir, allowedPrefix);
  const resolved = path.resolve(rootDir, normalized);
  const rel = path.relative(base, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path traversal detected for ${label}: '${relPath}'.`);
  }
  assertNoSymlinkEscape(rootDir, resolved, label);
  return { absPath: resolved, relPath: normalized };
}

/**
 * Validates a --from-seed path against the documented seeder locations and
 * returns the normalized relative path plus the confinement prefix it must
 * stay under. The prefix is derived from the NORMALIZED path: a Windows-style
 * `src\seeders\foo.seeder.mjs` passes the allowlist regex (which runs on the
 * normalized form), but `startsWith('src/')` on the raw value is false, so
 * deriving the prefix from the raw value confined it to 'scripts/' and
 * resolveConfinedPath rejected it.
 */
export function resolveFromSeedTarget(fromSeed) {
  const seedRel = String(fromSeed).replace(/\\/g, '/');
  const isGeneratedSeeder = /^src\/seeders\/[A-Za-z0-9_.-]+\.seeder\.(?:mjs|js|ts)$/.test(seedRel);
  const isSeedScript = /^scripts\/seed-[A-Za-z0-9_.-]+\.m?js$/.test(seedRel);
  if (!isGeneratedSeeder && !isSeedScript) {
    throw new Error(
      `Security Error: --from-seed must point to a seeder under src/seeders/*.seeder.(mjs|js|ts) or a seed script under scripts/seed-*.mjs (got '${fromSeed}').`
    );
  }
  return { seedRel, allowed: seedRel.startsWith('src/') ? 'src/' : 'scripts/' };
}

export function findFreePort(host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, host, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 9222;
      server.close(() => resolve(port));
    });
  });
}

export function parseSnapshotRefs(snapshotText = '') {
  const refMap = new Map();
  const roleTotalCounts = new Map();
  const roleNamedEntries = new Map();
  const extractHint = (line) => {
    const hm = line.match(/\bhint=["']([^"']+)["']/i);
    return hm ? hm[1].trim() : undefined;
  };
  for (const rawLine of String(snapshotText).split('\n')) {
    const line = rawLine.trim().slice(0, 600);
    if (!line) continue;
    // Format 1: `- button "Sign In" [ref=e5]` or `- checkbox [ref=e5, checked=false]` or `- combobox [expanded=false, ref=e5]`
    let m = line.match(/^-\s+([a-zA-Z0-9_-]+)(?:\s+"([^"]*)")?[^\r\n]{0,400}?\[[^\]]*\bref=(e\d+)[^\]]*\]/);
    if (m) {
      const role = m[1].toLowerCase();
      const name = m[2] || '';
      const hint = extractHint(line);
      const roleIdx = roleTotalCounts.get(role) || 0;
      roleTotalCounts.set(role, roleIdx + 1);
      const nth = !name ? roleIdx : undefined;
      const refKey = `@${m[3]}`;
      refMap.set(refKey, { role, name, ...(nth !== undefined ? { nth } : {}), ...(hint ? { hint } : {}), rawLine: line });
      if (name) {
        const k = `${role}::${name.toLowerCase()}`;
        if (!roleNamedEntries.has(k)) roleNamedEntries.set(k, []);
        roleNamedEntries.get(k).push(refKey);
      }
      continue;
    }
    // Format 2: `@e5 [button] "Sign In"` or `@e5 button "Sign In"`
    m = line.match(/^@(e\d+)\s+\[?([a-zA-Z0-9_-]+)\]?(?:\s+"([^"]*)")?/);
    if (m) {
      const role = m[2].toLowerCase();
      const name = m[3] || '';
      const hint = extractHint(line);
      const roleIdx = roleTotalCounts.get(role) || 0;
      roleTotalCounts.set(role, roleIdx + 1);
      const nth = !name ? roleIdx : undefined;
      const refKey = `@${m[1]}`;
      refMap.set(refKey, { role, name, ...(nth !== undefined ? { nth } : {}), ...(hint ? { hint } : {}), rawLine: line });
      if (name) {
        const k = `${role}::${name.toLowerCase()}`;
        if (!roleNamedEntries.has(k)) roleNamedEntries.set(k, []);
        roleNamedEntries.get(k).push(refKey);
      }
    }
  }
  for (const refs of roleNamedEntries.values()) {
    if (refs.length > 1) {
      refs.forEach((refKey, idx) => {
        const entry = refMap.get(refKey);
        if (entry) {
          entry.duplicate = true;
          if (entry.nth === undefined) entry.nth = idx;
        }
      });
    }
  }
  return refMap;
}

export function computeSnapshotDelta(prevText = '', nextText = '') {
  const prevLines = new Set(
    String(prevText)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  );
  const nextLinesArr = String(nextText)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const nextSet = new Set(nextLinesArr);
  const added = nextLinesArr.filter((l) => !prevLines.has(l));
  const removedCount = [...prevLines].filter((l) => !nextSet.has(l)).length;
  return {
    totalInteractive: nextLinesArr.length,
    addedCount: added.length,
    removedCount,
    deltaLines: added.slice(0, 40),
  };
}

export function resolveSemanticLocator(refOrSelector, refMap) {
  if (typeof refOrSelector === 'string' && refOrSelector.startsWith('@e')) {
    const meta = refMap?.get(refOrSelector);
    if (meta) {
      if (meta.hint && /^testid:/i.test(meta.hint)) {
        return { strategy: 'getByTestId', value: meta.hint.replace(/^testid:/i, '').trim() };
      }
      if (meta.role && meta.name) {
        return {
          strategy: 'getByRole',
          role: meta.role,
          value: meta.name,
          ...(meta.hint ? { hint: meta.hint } : {}),
          ...(meta.duplicate && Number.isInteger(meta.nth) ? { nth: meta.nth } : {}),
        };
      }
      if (meta.name) {
        return { strategy: 'getByLabel', value: meta.name, ...(meta.hint ? { hint: meta.hint } : {}) };
      }
      if (meta.role) {
        return {
          strategy: 'getByRole',
          role: meta.role,
          value: '',
          ...(Number.isInteger(meta.nth) ? { nth: meta.nth } : {}),
          ...(meta.hint ? { hint: meta.hint } : {}),
        };
      }
    }
  }
  const sel = String(refOrSelector || '');
  const testIdMatch = sel.match(/\[data-test(?:id)?=["']([^"']+)["']\]/);
  if (testIdMatch) {
    return { strategy: 'getByTestId', value: testIdMatch[1] };
  }
  return { strategy: 'getByText', value: sel || 'unknown' };
}

const NON_SECRET_NUMERIC_FIELD_RE =
  /\b(age|year|value|mileage|excess|count|quantity|qty|amount|price|days|months|seats|doors|engine|cc)\b/i;
const STRICT_SECRET_NAME_RE =
  /(pass(word|code)?|secret|token|api[-_]?key|ssn|social|cvv|cvc|card|\bpin\b|_pin|pin_|\botp\b|_otp|otp_)/i;

export function isSensitiveInput(fieldMeta = {}, value = '') {
  if (typeof value === 'string' && SENSITIVE_VALUE_RE.test(value.trim())) return true;
  const role = String(fieldMeta.role || '').toLowerCase();
  const name = String(fieldMeta.name || '');
  if ((role === 'spinbutton' || NON_SECRET_NUMERIC_FIELD_RE.test(name)) && !STRICT_SECRET_NAME_RE.test(name)) {
    return false;
  }
  const fieldName = `${name} ${role} ${fieldMeta.rawLine || ''}`;
  if (SENSITIVE_FIELD_RE.test(fieldName)) return true;
  return false;
}

export function redactInputToBuilderRef(fieldMeta = {}, value = '', scenarioId = 'explore', rootDir = '') {
  const pascal = String(scenarioId)
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');
  const builderClass = `${pascal || 'Explore'}DataBuilder`;
  const rawName = String(fieldMeta.name || 'field')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  let prop = 'inputValue';
  if (/pass(word|code)?/.test(rawName)) prop = 'password';
  else if (/email/.test(rawName)) prop = 'email';
  else if (/user(name)?|login/.test(rawName)) prop = 'username';
  else if (/token|secret|key/.test(rawName)) prop = 'apiToken';
  else if (/ssn|social/.test(rawName)) prop = 'taxId';
  else if (/card|cvv|cvc/.test(rawName)) prop = 'paymentToken';
  else if (/phone|mobile/.test(rawName)) prop = 'phoneNumber';
  else if (rawName) {
    const parts = rawName.split(' ').filter(Boolean);
    prop = parts[0] + parts.slice(1).map((p) => p[0].toUpperCase() + p.slice(1)).join('');
  }
  if (/^\d/.test(prop) || FORBIDDEN_IDENTIFIERS.has(prop)) {
    prop = `field${prop[0].toUpperCase()}${prop.slice(1)}`;
  }
  const redacted = isSensitiveInput(fieldMeta, value);
  const existingBuilder = rootDir ? resolveEntityBuilder(rootDir, { propName: prop, scenarioId }) : null;
  if (existingBuilder) return { dataBuilderRef: existingBuilder.ref, redacted };
  const safeBuilderClass = /^\d/.test(builderClass) ? `Scenario${builderClass}` : builderClass;
  return { dataBuilderRef: `${safeBuilderClass}.standard().${prop}`, redacted };
}

export function interpolateVariables(template, variables = {}) {
  if (typeof template !== 'string') return '';
  return template.replace(/\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}/g, (_, key) =>
    Object.prototype.hasOwnProperty.call(variables, key) ? String(variables[key]) : `{{${key}}}`
  );
}

export function parseNetworkContracts(networkOutput = '', existing = []) {
  const seen = new Set(existing.map((c) => `${c.method} ${c.urlPattern}`));
  const added = [];
  for (const line of String(networkOutput).split('\n')) {
    const m = line.match(/\b(GET|POST|PUT|PATCH|DELETE)\s+(https?:\/\/[^\s]+|\/api\/[^\s]+|\/[^\s]+)/i);
    if (!m) continue;
    const method = m[1].toUpperCase();
    let urlPath = m[2];
    try {
      if (/^https?:\/\//i.test(urlPath)) {
        urlPath = new URL(urlPath).pathname;
      } else {
        urlPath = urlPath.split(/[?#]/)[0];
      }
    } catch {
      urlPath = urlPath.split(/[?#]/)[0];
    }
    // Skip static assets
    if (/\.(js|css|png|jpg|jpeg|svg|ico|woff2?|map|webmanifest)(\?|$)/i.test(urlPath)) continue;
    const afterUrl = line.slice((m.index || 0) + m[0].length);
    const statusMatches = [...afterUrl.matchAll(/\b([2-5]\d{2})\b/g)];
    const expectedStatus = statusMatches.length > 0 ? Number(statusMatches[statusMatches.length - 1][1]) : 200;
    const key = `${method} ${urlPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push({
      method,
      urlPattern: urlPath,
      expectedStatus,
    });
  }
  return added;
}

export function createDraftTape({
  scenarioId = 'explore-draft',
  title = 'Exploratory Session Draft',
  baseUrl = process.env.BASE_URL || 'http://localhost:3000',
  actor = 'primary',
  resumesFrom = null,
  storageStatePath = null,
} = {}) {
  const safeId = validateSafeId(scenarioId, 'scenarioId');
  const rawBuilderStem = safeId.split('-').map((p) => p[0].toUpperCase() + p.slice(1)).join('');
  const builderClass = `${/^\d/.test(rawBuilderStem) ? `Scenario${rawBuilderStem}` : rawBuilderStem}DataBuilder`;
  const defaultBuilderRef = `${builderClass}.standard()`;
  return {
    schemaVersion: '1.0.0',
    scenarioId: safeId,
    title,
    charter: 'happy-path-baseline',
    baseUrl,
    recordedAt: new Date().toISOString(),
    tags: ['@p0', '@smoke'],
    persona: {
      role: actor,
      dataBuilderRef: defaultBuilderRef,
      ...(storageStatePath ? { storageStatePath } : {}),
    },
    actors: [
      {
        actorId: actor,
        role: actor,
        dataBuilderRef: defaultBuilderRef,
        portalBaseUrl: baseUrl,
        ...(storageStatePath ? { storageStatePath } : {}),
      },
    ],
    preconditions: ['Seeded prerequisite state ready via cortex explore'],
    ...(resumesFrom ? { resumesFrom } : {}),
    capturedVariables: [],
    semanticSteps: [],
    networkContracts: [],
    expectedStates: [],
  };
}

function deriveComponentCandidateFromScopeOrRoute(scope, pageRoute, domainGraph) {
  const GENERIC_SCOPES = new Set(['main', 'body', 'document', 'root', 'page', 'app']);
  const cleanScope = String(scope || '').trim();
  if (cleanScope && !GENERIC_SCOPES.has(cleanScope.toLowerCase())) {
    const pascal = cleanScope
      .split(/[^a-zA-Z0-9]+/)
      .filter((p) => /^[a-zA-Z]/.test(p))
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join('');
    if (pascal) return pascal.endsWith('Component') ? pascal : `${pascal}Component`;
  }
  const existingComp = resolveComponentFromDomainGraph(pageRoute || '/', domainGraph);
  if (existingComp) return existingComp;
  const cleanedRoute = String(pageRoute || 'main')
    .replace(/[?#].*$/, '')
    .replace(/\.(?:html?|aspx?|jsp|php)$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const lastSegment = cleanedRoute.split('/').filter(Boolean).slice(-1)[0] || 'main';
  const routePascal = lastSegment
    .split(/[^a-zA-Z0-9]+/)
    .filter((p) => /^[a-zA-Z]/.test(p))
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');
  return `${routePascal || 'Main'}SectionComponent`;
}

export function appendRecordedAction(
  draftTape,
  { action, refOrSelector, value, refMap, pageRoute, businessStep, actor, domainGraph, scope = '' }
) {
  const allowedActions = new Set(['goto', 'fill', 'click', 'selectOption', 'check', 'uncheck', 'press', 'hover', ...SPA_EXPLORE_ACTIONS]);
  const normalizedAction = normalizeExploreAction(action);
  if (!allowedActions.has(normalizedAction)) return null;

  const stepIndex = draftTape.semanticSteps.length + 1;
  const fieldMeta = typeof refOrSelector === 'string' ? refMap?.get(refOrSelector) : undefined;
  const locatorContract =
    normalizedAction === 'goto'
      ? { strategy: 'url', value: String(refOrSelector || '/') }
      : resolveSemanticLocator(refOrSelector, refMap);

  let dataBuilderRef;
  let redacted = false;
  if (normalizedAction === 'fill' || normalizedAction === 'selectOption' || SPA_VALUE_ACTIONS.has(normalizedAction)) {
    const res = redactInputToBuilderRef(fieldMeta, value, draftTape.scenarioId);
    dataBuilderRef = res.dataBuilderRef;
    redacted = res.redacted;
  }

  const sanitizedRouteLabel = String(pageRoute || 'current')
    .replace(/\b(?:click|fill|press|hover|locator|selector|xpath|css|dom|getbyrole|getbylabel|getbytestid|getbyplaceholder|getbytext|input\s+field|button|checkbox|dropdown)\b/gi, 'feature')
    .replace(/\/+/g, '/');
  const stepLabel = businessStep || `Complete ${sanitizedRouteLabel} workflow interaction`;
  const stepObj = {
    stepIndex,
    intent: `${normalizedAction} ${locatorContract.value || locatorContract.role || pageRoute || 'control'}`,
    businessStep: stepLabel,
    pageRoute: pageRoute || '/',
    componentCandidate: deriveComponentCandidateFromScopeOrRoute(scope, pageRoute, domainGraph),
    action: normalizedAction,
    ...(normalizedAction === 'press' ? { key: String(value || 'Enter').trim() || 'Enter' } : {}),
    locatorContract,
    ...(dataBuilderRef ? { inputDataRef: dataBuilderRef, dataBuilderRef } : {}),
    ...(!redacted && value !== undefined ? { __builderSampleValue: String(value) } : {}),
    ...(actor ? { actor } : {}),
  };

  if (draftTape.__recordedBuilderValues && dataBuilderRef && !redacted && value !== undefined) {
    draftTape.__recordedBuilderValues[dataBuilderRef] = String(value);
  }
  draftTape.semanticSteps.push(stepObj);
  return { stepObj, redacted };
}

export function switchDraftActor(draftTape, { actorId, role, portalBaseUrl, storageStatePath }) {
  const safeActor = validateSafeId(actorId, 'actorId');
  if (!Array.isArray(draftTape.actors)) draftTape.actors = [];
  if (!draftTape.actors.some((a) => a.actorId === safeActor)) {
    const rawStem = String(draftTape.scenarioId || 'explore-draft')
      .split('-')
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join('');
    const builderClass = `${/^\d/.test(rawStem) ? `Scenario${rawStem}` : rawStem}DataBuilder`;
    let actorMethod =
      safeActor
        .split(/[^a-zA-Z0-9]+/)
        .filter(Boolean)
        .map((p, idx) => (idx === 0 ? p.toLowerCase() : p[0].toUpperCase() + p.slice(1)))
        .join('') || 'standard';
    if (/^\d/.test(actorMethod)) actorMethod = `actor${actorMethod}`;
    const resolvedPortalUrl = portalBaseUrl || draftTape.baseUrl;
    draftTape.actors.push({
      actorId: safeActor,
      role: role || safeActor,
      dataBuilderRef: `${builderClass}.${actorMethod}()`,
      ...(resolvedPortalUrl ? { portalBaseUrl: resolvedPortalUrl } : {}),
      ...(storageStatePath ? { storageStatePath } : {}),
    });
  }
  return safeActor;
}

export function finalizeDraftTape(draftTape, scenarioId) {
  const safeId = validateSafeId(scenarioId || draftTape.scenarioId, 'scenarioId');
  const cleanedSteps = (Array.isArray(draftTape.semanticSteps) ? draftTape.semanticSteps : [])
    .filter((st) => st && st.action !== 'wait')
    .map((st, idx) => {
      const copy = { ...st, stepIndex: idx + 1 };
      if (copy.dataBuilderRef && !copy.inputDataRef) {
        copy.inputDataRef = copy.dataBuilderRef;
      }
      delete copy.dataBuilderRef;
      delete copy.__builderSampleValue;
      return copy;
    });
  let baseUrl = draftTape.baseUrl || 'http://localhost:3000';
  let startRoute = '/';
  try {
    const parsedUrl = new URL(baseUrl);
    if (parsedUrl.pathname && parsedUrl.pathname !== '/') {
      startRoute = parsedUrl.pathname;
      baseUrl = parsedUrl.origin;
    }
  } catch {
    /* keep raw baseUrl */
  }
  const shiftedGoto = cleanedSteps.length > 0 && cleanedSteps[0].action !== 'goto' && Boolean(startRoute && startRoute !== '/');
  if (shiftedGoto) {
    const firstStep = cleanedSteps[0];
    cleanedSteps.unshift({
      stepIndex: 1,
      intent: `Navigate to ${startRoute}`,
      businessStep: firstStep.businessStep || `Navigate to ${startRoute}`,
      pageRoute: startRoute,
      componentCandidate: firstStep.componentCandidate || 'MainSectionComponent',
      action: 'goto',
      locatorContract: { strategy: 'url', value: startRoute },
      ...(firstStep.actor ? { actor: firstStep.actor } : {}),
    });
    cleanedSteps.forEach((st, i) => { st.stepIndex = i + 1; });
  }
  const { steps: coalescedSteps, indexMap: coalesceMap } = coalesceCompositeSpaSteps(cleanedSteps, safeId);
  const shiftArr = (arr, key) => remapStepIndices(Array.isArray(arr) ? arr : [], key, coalesceMap).map((x) => (shiftedGoto && typeof x?.[key] === 'number' ? { ...x, [key]: x[key] + 1 } : x));
  const capturedVariables = shiftArr(draftTape.capturedVariables, 'capturedAtStep');
  const finalized = {
    ...draftTape,
    scenarioId: safeId,
    baseUrl,
    recordedAt: new Date().toISOString(),
    semanticSteps: coalescedSteps,
    expectedStates: shiftArr(draftTape.expectedStates, 'afterStepIndex'),
    ...(capturedVariables.length > 0 ? { capturedVariables } : {}),
    networkContracts: Array.isArray(draftTape.networkContracts) ? draftTape.networkContracts : [],
  };
  delete finalized.__recordedBuilderValues;
  if (finalized.semanticSteps.length === 0) {
    finalized.semanticSteps.push({
      stepIndex: 1,
      intent: 'Navigate to target application route',
      businessStep: 'Navigate to target application route',
      pageRoute: startRoute,
      componentCandidate: 'MainSectionComponent',
      action: 'goto',
      locatorContract: { strategy: 'url', value: startRoute },
    });
  }
  if (finalized.expectedStates.length === 0) {
    finalized.expectedStates = synthesizeMeaningfulExpectedStates(finalized);
  }
  if (Array.isArray(finalized.capturedVariables) && finalized.capturedVariables.length === 0) {
    delete finalized.capturedVariables;
  }
  if (Array.isArray(finalized.actors) && finalized.actors.length <= 1) {
    delete finalized.actors;
  }
  return finalized;
}

// ─── Phase 2: Speed, Token Compression, Domain Reuse & Seeder Promotion ─────

export function resolveLocalBin(binName, rootDir = ROOT) {
  if (process.platform === 'win32') {
    const winJsEntries = {
      playwright: [
        path.join(rootDir, 'node_modules', '@playwright', 'test', 'cli.js'),
        path.join(rootDir, 'node_modules', 'playwright', 'cli.js'),
      ],
      tsc: [path.join(rootDir, 'node_modules', 'typescript', 'bin', 'tsc')],
      'agent-browser': [path.join(rootDir, 'node_modules', 'agent-browser', 'bin', 'agent-browser.js')],
    };
    for (const candidate of winJsEntries[binName] || []) {
      if (fs.existsSync(candidate)) {
        return { command: process.execPath, prefixArgs: [candidate] };
      }
    }
  }
  const ext = process.platform === 'win32' ? '.cmd' : '';
  const localPath = path.join(rootDir, 'node_modules', '.bin', `${binName}${ext}`);
  if (fs.existsSync(localPath)) {
    return { command: localPath, prefixArgs: [] };
  }
  if (process.platform === 'win32') {
    const npxCliCandidates = [
      process.env.npm_execpath ? path.join(path.dirname(process.env.npm_execpath), 'npx-cli.js') : '',
      path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js'),
    ].filter(Boolean);
    for (const npxJs of npxCliCandidates) {
      if (fs.existsSync(npxJs)) {
        return { command: process.execPath, prefixArgs: [npxJs, '--no-install', binName] };
      }
    }
  }
  return { command: 'npx', prefixArgs: ['--no-install', binName] };
}

export function pruneSnapshotLines(
  lines = [],
  { prevChromeLines = new Set(), scope = '', maxRepeatedRows = 2, maxLines = 30 } = {}
) {
  const rawArr = Array.isArray(lines)
    ? lines.map((l) => String(l).trim()).filter(Boolean)
    : String(lines || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

  // 1. Optional landmark scope filter (e.g. --scope main | dialog | form)
  let scoped = rawArr;
  if (scope) {
    const scopeRe = new RegExp(`\\b${scope.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const idx = rawArr.findIndex((l) => scopeRe.test(l));
    if (idx !== -1) {
      scoped = rawArr.slice(idx);
    }
  }

  // 2. Drop persistent boilerplate chrome lines seen across previous routes
  const withoutChrome = prevChromeLines.size > 0 ? scoped.filter((l) => !prevChromeLines.has(l)) : scoped;

  // 3. Collapse consecutive repeated sibling rows/items/options (e.g. 50-row tables)
  const collapsed = [];
  let prevRoleKey = '';
  let repeatCount = 0;
  let suppressedCount = 0;
  const flushSuppressed = () => {
    if (suppressedCount > 0) {
      collapsed.push(`... (+${suppressedCount} similar ${prevRoleKey || 'item'} entries)`);
      suppressedCount = 0;
    }
  };

  for (const line of withoutChrome) {
    const m = line.match(/^(?:-\s+|@e\d+\s+\[?)([a-zA-Z0-9_-]+)/);
    const roleKey = m ? m[1].toLowerCase() : '';
    const isRepeatable = ['listitem', 'row', 'option', 'gridcell', 'cell', 'link', 'treeitem'].includes(roleKey);
    if (isRepeatable && roleKey === prevRoleKey) {
      repeatCount++;
      if (repeatCount > maxRepeatedRows) {
        suppressedCount++;
        continue;
      }
    } else {
      flushSuppressed();
      prevRoleKey = roleKey;
      repeatCount = 1;
    }
    collapsed.push(line);
  }
  flushSuppressed();

  const truncated = collapsed.length > maxLines;
  const finalLines = truncated ? [...collapsed.slice(0, maxLines), `... (+${collapsed.length - maxLines} more)`] : collapsed;
  return {
    lines: finalLines,
    originalCount: rawArr.length,
    prunedCount: rawArr.length - finalLines.length,
  };
}

export function formatCompactOutput(payload = {}) {
  const parts = [];
  if (payload.status) parts.push(`STATUS: ${payload.status}`);
  if (payload.url) parts.push(`URL: ${payload.url}`);
  if (payload.actor) parts.push(`ACTOR: ${payload.actor}`);
  if (payload.cdpPort) parts.push(`CDP: ${payload.cdpPort}`);
  if (typeof payload.recordedSteps === 'number') parts.push(`STEPS: +${payload.recordedSteps}`);
  if (payload.redactedInputs) parts.push(`REDACTED: ${payload.redactedInputs}`);
  if (payload.snapshotDelta) {
    parts.push(`REFS: +${payload.snapshotDelta.addedCount}/${payload.snapshotDelta.totalInteractive}`);
  } else if (typeof payload.interactiveRefs === 'number') {
    parts.push(`REFS: ${payload.interactiveRefs}`);
  }

  const out = [parts.join(' | ')];
  const refLines = payload.snapshotDelta?.deltaLines || payload.snapshot || [];
  if (refLines.length > 0) {
    const terseRefs = refLines.map((l) => {
      const bounded = String(l).slice(0, 600);
      const m = bounded.match(/^-\s+([a-zA-Z0-9_-]+)(?:\s+"([^"]*)")?[^\r\n]{0,400}?\[[^\]]*\bref=(e\d+)[^\]]*\]/);
      if (m) return `@${m[3]}[${m[1]}${m[2] ? ` "${m[2]}"` : ''}]`;
      return l;
    });
    out.push(terseRefs.join(' | '));
  }
  if (Array.isArray(payload.assertions) && payload.assertions.length > 0) {
    out.push(
      `ASSERT: ${payload.assertions.map((a) => `${a.assertionType}(${a.target})=${a.passed ? 'OK' : 'WARN'}`).join(', ')}`
    );
  }
  if (Array.isArray(payload.newNetworkContracts) && payload.newNetworkContracts.length > 0) {
    out.push(
      `API: ${payload.newNetworkContracts.map((c) => `${c.method} ${c.urlPattern} (${c.expectedStatus})`).join(', ')}`
    );
  }
  if (Array.isArray(payload.errors) && payload.errors.length > 0) {
    out.push(`ERR(${payload.errors.length}): ${payload.errors.slice(0, 3).join(' ; ')}`);
  }
  if (payload.tape) {
    out.push(`TAPE: ${payload.tape}${payload.compiled ? ' [compiled]' : ''}${payload.verified ? ' [verified]' : ''}`);
  }
  if (payload.seederFile) {
    out.push(`SEEDER: ${payload.seederFile}`);
  }
  if (payload.seederTip) {
    out.push(`TIP: ${payload.seederTip}`);
  }
  return out.join('\n');
}

export function resolveComponentFromDomainGraph(pageRoute = '/', domainGraph = null) {
  if (!domainGraph || !Array.isArray(domainGraph.shards)) return null;
  const normRoute = String(pageRoute || '/').replace(/\/+$/, '') || '/';
  for (const shard of domainGraph.shards) {
    const routes = Array.isArray(shard.routes) ? shard.routes : [];
    const matches = routes.some((r) => {
      const nr = String(r).replace(/\/+$/, '') || '/';
      return nr === normRoute || (nr !== '/' && normRoute.startsWith(nr));
    });
    if (matches && Array.isArray(shard.publishedCapabilities)) {
      const comp = shard.publishedCapabilities.find((c) => /Component$/.test(c));
      if (comp) return comp;
    }
  }
  return null;
}

export function appendRecordedAssertion(
  draftTape,
  { refOrSelector, assertionType = 'toBeVisible', expectedValue = 'true', refMap, pageRoute, businessStep, actor, domainGraph, scope = '' }
) {
  const allowedAssertions = new Set([
    'toBeVisible', 'toBeHidden', 'toBeEnabled', 'toBeDisabled', 'toBeChecked',
    'toHaveText', 'toContainText', 'toHaveCount', 'toHaveURL', 'toHaveValue',
    'toHaveStatus', 'toMatchObject', 'toMatchAriaSnapshot', 'toHaveScreenshot',
    'toPassAxeAudit', 'toMeetPerformanceBudget', 'toMeetSecurityHygiene',
  ]);
  const safeAssertion = allowedAssertions.has(assertionType) ? assertionType : 'toBeVisible';
  const loc = resolveSemanticLocator(refOrSelector, refMap);
  const compName =
    (scope ? deriveComponentCandidateFromScopeOrRoute(scope, pageRoute, domainGraph) : null) ||
    resolveComponentFromDomainGraph(pageRoute, domainGraph) ||
    draftTape.semanticSteps[draftTape.semanticSteps.length - 1]?.componentCandidate ||
    deriveComponentCandidateFromScopeOrRoute('', pageRoute, domainGraph);
  const isEphemeralRef = /^@?e\d+$/i.test(String(loc.value || ''));
  const baseProp = isEphemeralRef
    ? 'root'
    : String(loc.value || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(' ')
        .filter(Boolean)
        .map((p, idx) => (idx === 0 ? p : p[0].toUpperCase() + p.slice(1)))
        .join('');
  let targetProperty = baseProp || 'root';
  if (!isEphemeralRef && loc.strategy === 'getByRole' && loc.role) {
    const rolePascal = loc.role
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join('');
    if (!baseProp && Number.isInteger(loc.nth)) {
      targetProperty = `${loc.role.toLowerCase()}${loc.nth + 1}`;
    } else if (baseProp && rolePascal && !baseProp.toLowerCase().endsWith(rolePascal.toLowerCase())) {
      targetProperty = `${baseProp}${rolePascal}`;
    }
  }

  const rawExpected = String(expectedValue ?? 'true');
  const isSafeRef =
    rawExpected === 'true' ||
    rawExpected === 'false' ||
    /^capturedVariable:[A-Za-z_][A-Za-z0-9_]*$/.test(rawExpected) ||
    /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*(\(\))?)+$/.test(rawExpected);
  let expectedValueRef = rawExpected;
  if (!isSafeRef) {
    const pascal = String(draftTape?.scenarioId || 'explore')
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join('');
    const builderClass = `${pascal || 'Explore'}DataBuilder`;
    const propName =
      targetProperty && targetProperty !== 'root'
        ? `expected${targetProperty[0].toUpperCase()}${targetProperty.slice(1)}Text`
        : `expectedText${(draftTape?.expectedStates?.length || 0) + 1}`;
    expectedValueRef = `${builderClass}.standard().${propName}`;
  }

  const expectedObj = {
    description: `Verify ${isEphemeralRef ? compName : loc.value || targetProperty} satisfies ${safeAssertion}`,
    businessStep: businessStep || `Verify ${pageRoute || 'workflow'} state`,
    targetComponent: compName,
    targetProperty,
    assertionType: safeAssertion,
    expectedValueRef,
    afterStepIndex: draftTape.semanticSteps.length,
    ...(!isEphemeralRef ? { locatorContract: loc } : {}),
    ...(actor ? { actor } : {}),
  };
  draftTape.expectedStates.push(expectedObj);
  return expectedObj;
}

export function detectMutatingApiContracts(networkContracts = []) {
  return (Array.isArray(networkContracts) ? networkContracts : []).filter((c) => {
    const method = String(c?.method || '').toUpperCase();
    if (!['POST', 'PUT', 'PATCH'].includes(method)) return false;
    if (method === 'POST' && isReadOnlyRpcEndpoint(c?.urlPattern)) return false;
    return true;
  });
}

export function buildSeederCodeFromTape(tape, mutatingContracts = []) {
  const scenarioId = validateSafeId(tape?.scenarioId || 'seeded-state', 'scenarioId');
  const pascal = scenarioId
    .split('-')
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('');
  const className = pascal.endsWith('Seeder') ? pascal : `${pascal}Seeder`;
  const primary = mutatingContracts[0] || { method: 'POST', urlPattern: '/api/v1/seed', expectedStatus: 201 };
  const method = String(primary.method || 'POST').toLowerCase();
  if (!new Set(['post', 'put', 'patch']).has(method)) {
    throw new Error(`Security Error: Disallowed seeder HTTP method '${primary.method}'. Expected POST, PUT, or PATCH.`);
  }
  const rawPattern = String(primary.urlPattern || '/api/v1/seed').trim();
  if (!rawPattern || /[\r\n\x00-\x1f\x7f]/.test(rawPattern) || (!rawPattern.startsWith('/') && !/^https?:\/\//i.test(rawPattern))) {
    throw new Error(`Security Error: Unsafe seeder urlPattern '${primary.urlPattern}'.`);
  }
  const varNames = (Array.isArray(tape?.capturedVariables) ? tape.capturedVariables : [])
    .map((v) => v?.name)
    .filter((n) => typeof n === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(n) && !FORBIDDEN_IDENTIFIERS.has(n));

  const extractLines =
    varNames.length > 0
      ? varNames.map((v) => `      ${v}: String(body[${JSON.stringify(v)}] ?? body.id ?? crypto.randomUUID()),`).join('\n')
      : '      id: String(body.id ?? crypto.randomUUID()),';

  return {
    className,
    relPath: `src/seeders/${scenarioId}.seeder.ts`,
    codeContent: `import crypto from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import type { StateSeederContract } from '@contracts/state-seeder.contract';

/**
 * Auto-Promoted API State Seeder (SRP <= 150 lines, zero expect(), LSP: StateSeederContract).
 * Promoted from mutating API contract observed during exploration of '${scenarioId}'.
 */
export class ${className} implements StateSeederContract<Record<string, unknown>, Record<string, string>> {
  constructor(
    private readonly request: APIRequestContext,
    private readonly baseUrl: string
  ) {}

  async seed(payload: Record<string, unknown> = {}): Promise<Record<string, string>> {
    const base = new URL(this.baseUrl);
    const endpoint = new URL(${JSON.stringify(rawPattern)}, base);
    if (endpoint.origin !== base.origin) {
      throw new Error('Security Error: Seeder endpoint origin must match baseUrl origin.');
    }
    const res = await this.request.${method}(endpoint.toString(), {
      data: payload,
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {
${extractLines}
    };
  }

  async teardown(handle: Record<string, string>): Promise<void> {
    void handle;
  }
}
`,
  };
}

// ─── Private CLI I/O & Agent-Browser Process Helpers ────────────────────────

function writePrivateJson(filePath, data) {
  assertNoSymlinkEscape(ROOT, filePath, 'explore state file');
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(dir, 0o700); } catch {}
  const tmpFile = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2) + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try { fs.chmodSync(tmpFile, 0o600); } catch { /* non-POSIX */ }
    fs.renameSync(tmpFile, filePath);
  } finally {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
  }
}

function readJsonOrNull(filePath) {
  assertNoSymlinkEscape(ROOT, filePath, 'JSON state file');
  if (!fs.existsSync(filePath)) return null;
  const st = fs.lstatSync(filePath);
  if (st.isSymbolicLink() || st.size > 2 * 1024 * 1024) {
    throw new Error(`Security Error: Refusing to read oversized or symlinked state file '${filePath}'.`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function runAgentBrowser(session, args, { allowFail = false, timeoutMs = 45_000 } = {}) {
  const safeSession = validateSafeId(session, 'session');
  const { command, prefixArgs } = resolveLocalBin('agent-browser');
  const fullArgs = [...prefixArgs, ...buildAgentBrowserNetworkFlags(), '--session', safeSession, ...args];
  const isIdempotent = args.includes('open') || args[0] === 'snapshot';
  const maxAttempts = isIdempotent ? 2 : 1;
  let res;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    res = spawnSync(command, fullArgs, { cwd: ROOT, env: buildAgentBrowserEnv(), encoding: 'utf8', timeout: timeoutMs, shell: false });
    if (res.status === 0) break;
    const errText = `${res.stderr || ''} ${res.stdout || ''} ${res.error?.message || ''}`;
    const isTransient = /os error 11|Resource temporarily unavailable|EAGAIN|ETIMEDOUT/i.test(errText);
    if (attempt < maxAttempts && isTransient) continue;
    break;
  }
  if (res.status !== 0 && !allowFail) {
    throw new Error(`agent-browser failed (${formatSafeBrowserArgs(args)}): ${redactSecretsInText((res.stderr || res.stdout || res.error?.message || '').trim())}`);
  }
  return (res.stdout || '').trim();
}

export function runAgentBrowserAsync(session, args, { allowFail = false, timeoutMs = 45_000 } = {}) {
  const safeSession = validateSafeId(session, 'session');
  const { command, prefixArgs } = resolveLocalBin('agent-browser');
  const fullArgs = [...prefixArgs, ...buildAgentBrowserNetworkFlags(), '--session', safeSession, ...args];
  return new Promise((resolve, reject) => {
    const child = spawn(command, fullArgs, { cwd: ROOT, env: buildAgentBrowserEnv(), stdio: ['ignore', 'pipe', 'pipe'], shell: false });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = timeoutMs > 0 ? setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill('SIGKILL'); } catch {}
      allowFail ? resolve('') : reject(new Error(`agent-browser timed out (${formatSafeBrowserArgs(args)}) after ${timeoutMs}ms`));
    }, timeoutMs) : null;
    child.stdout?.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr?.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('error', (err) => { if (timer) clearTimeout(timer); if (!settled) { settled = true; allowFail ? resolve('') : reject(err); } });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (settled) return;
      settled = true;
      code !== 0 && !allowFail ? reject(new Error(`agent-browser failed (${formatSafeBrowserArgs(args)}): ${redactSecretsInText((stderr || stdout || '').trim())}`)) : resolve(stdout.trim());
    });
  });
}

async function collectSinglePassCdpTelemetry(cdpPort) {
  if (!cdpPort) return null;
  let validPort;
  try {
    validPort = assertValidCdpPort(cdpPort, 'state.cdpPort');
  } catch {
    return null;
  }
  try {
    const pw = await import('@playwright/test');
    const browser = await pw.chromium.connectOverCDP(`http://127.0.0.1:${validPort}`);
    try {
      const ctx = browser.contexts()[0];
      const page = ctx?.pages()[0];
      if (!ctx || !page) return null;
      const url = page.url();
      const cookies = await ctx.cookies();
      let storage = { localStorage: {}, sessionStorage: {} };
      try {
        storage = await page.evaluate(() => {
          const read = (s) => {
            const o = {};
            for (let i = 0; i < s.length; i++) {
              const k = s.key(i);
              if (k !== null) o[k] = s.getItem(k) ?? '';
            }
            return o;
          };
          return { localStorage: read(window.localStorage), sessionStorage: read(window.sessionStorage) };
        });
      } catch {
        /* cross-origin or blank */
      }
      return { url, cookies, ...storage };
    } finally {
      await browser.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

function emitOutput(payload, { json = false } = {}) {
  console.log(json ? JSON.stringify(payload, null, 2) : formatCompactOutput(payload));
}

async function waitForLiveHandshake(timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    assertNoSymlinkEscape(ROOT, LIVE_SESSION_FILE, 'live-session.json');
    if (fs.existsSync(LIVE_SESSION_FILE)) {
      try {
        const st = fs.lstatSync(LIVE_SESSION_FILE);
        if (st.isSymbolicLink() || st.size > 1024 * 1024) {
          throw new Error('Security Error: Unsafe live-session.json.');
        }
        const data = JSON.parse(fs.readFileSync(LIVE_SESSION_FILE, 'utf8'));
        if (data && data.cdpPort && data.readyAt) {
          data.cdpPort = assertValidCdpPort(data.cdpPort, 'handshake cdpPort');
          return data;
        }
      } catch (err) {
        if (String(err?.message || '').startsWith('Security Error:')) throw err;
        /* still writing */
      }
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for Point-A spec CDP handshake (${LIVE_SESSION_FILE}).`);
}

function getFlagValue(args, flag, fallback = undefined) {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

function printHelp(subCmd = '') {
  if (subCmd === 'finish') {
    console.log(`Usage: cortex explore finish [options]

Finalize & validate Session Tape, release browser, optionally compile, verify single spec, or promote API seeder.

Options:
  --scenario <id>       Scenario ID for .exploratory/tapes/<id>.json
  --title "<title>"     Human-readable scenario title
  --charter <charter>   Valid values: happy-path-baseline, boundary-analysis, state-interruption,
                        chaos-network-500, multi-persona-auth, api-contract, cross-portal-handoff,
                        accessibility, visual-regression, performance-budget, security-hygiene
  --tags "@p0,@smoke"   Comma-separated Playwright execution tags
  --assert-url <route>  Append a toHaveURL expectedState before finalizing
  --assert-text "<txt>" Append a toContainText expectedState before finalizing
  --compile             Compile Session Tape to SOLID TypeScript immediately
  --verify              Run verify:fast on the compiled spec
  --emit-seeder         Promote mutating API contracts to a StateSeederContract
  --keep-browser        Keep browser daemon running after finish
  --json                Emit structured JSON output
`);
    return;
  }
  console.log(`Usage: cortex explore <subcommand> [options]

Subcommands:
  start       Reach Point A and attach agent-browser (headless by default; compact DSL output, --json opt-in):
                --from-spec <tests/foo.spec.ts> [--grep "<title>"] [--until-step "<step>"] [--headed]
                --from-seed <src/seeders/*.seeder.mjs|scripts/seed-*.mjs> --url <url> [--auth <.auth/p.json>]
                --checkpoint <name> | --url <url> [--scope main] [--scenario <id>] [--actor <id>] [--json]
  act         Execute 1 action or inline assert, record to draft tape, return pruned -i delta:
                cortex explore act <click|fill|select|check|press|goto|assert> [args...] [--step "<business>"] [--scope main] [--json]
  batch       Execute JSON array of actions/assertions in 1 round-trip with pruned -i delta + errors:
                cortex explore batch '[["fill","@e2","val"],["click","@e5"],["assert","@e9","toBeVisible"]]' [--step "<business>"] [--scope main] [--json]
  refresh     Re-hydrate the active refMap from a fresh live snapshot after async XHR/modal transitions
  actor       Switch portal/actor mid-session carrying capturedVariables:
                cortex explore actor <actorId> [--url <portal-url>] [--auth <.auth/p.json>] [--json]
  capture     Capture a runtime variable (e.g. quoteId) for cross-portal reuse:
                cortex explore capture <varName> [--var <varName>] --from <url|text|value|eval> --expr "<regex|@eN|js>"
  checkpoint  Save or list reusable <1s browser checkpoints (.exploratory/checkpoints/):
                cortex explore checkpoint save <name> | list
  finish      Finalize & validate Session Tape, release browser, optionally compile, verify single spec, or promote API seeder:
                cortex explore finish [--scenario <id>] [--title "..."] [--charter <c>] [--tags "@p0,@smoke"] [--assert-url <route>] [--assert-text "..."] [--compile] [--verify] [--emit-seeder] [--keep-browser] [--json]
  status      Show active exploration session, actor, capturedVariables, and recorded step count [--json]
`);
}

// ─── CLI Command Implementations ────────────────────────────────────────────

async function cmdStart(args) {
  const session = validateSafeId(getFlagValue(args, '--session', 'explore'), 'session');
  const scenarioId = validateSafeId(getFlagValue(args, '--scenario', 'explore-draft'), 'scenario');
  const actorId = validateSafeId(getFlagValue(args, '--actor', 'primary'), 'actor');
  const fromSpec = getFlagValue(args, '--from-spec');
  const grepTitle = getFlagValue(args, '--grep');
  const untilStep = getFlagValue(args, '--until-step');
  const fromSeed = getFlagValue(args, '--from-seed');
  const checkpointName = getFlagValue(args, '--checkpoint');
  const rawUrl = getFlagValue(args, '--url', process.env.BASE_URL || '');
  const authPath = getFlagValue(args, '--auth') || getFlagValue(args, '--state');
  const scope = getFlagValue(args, '--scope', '');
  const safetyMode = getFlagValue(args, '--safety-mode', '');
  const headed = args.includes('--headed');
  const jsonOut = args.includes('--json');

  let cdpPort = null;
  let currentUrl = rawUrl;
  let variables = {};
  let resumesFrom = null;
  let checkpointPath = null;
  let specPid = null;
  if (currentUrl && !fromSpec && !checkpointName && !fromSeed) assertExploreStartSafe(ROOT, { url: currentUrl, safetyMode });
  const resolvedAuth = authPath ? resolveConfinedPath(ROOT, authPath, '.auth/', '--auth') : null;
  if (resolvedAuth && fs.existsSync(resolvedAuth.absPath) && !fromSpec && !checkpointName) {
    runAgentBrowser(session, ['state', 'load', resolvedAuth.absPath], { allowFail: true });
  }

  if (fromSpec) {
    const safeSpec = resolveConfinedPath(ROOT, fromSpec, 'tests/', '--from-spec');
    cdpPort = await findFreePort();
    assertNoSymlinkEscape(ROOT, LIVE_SESSION_FILE, 'live-session.json');
    assertNoSymlinkEscape(ROOT, RELEASE_SENTINEL_FILE, 'live-session.release');
    if (fs.existsSync(LIVE_SESSION_FILE)) fs.unlinkSync(LIVE_SESSION_FILE);
    if (fs.existsSync(RELEASE_SENTINEL_FILE)) fs.unlinkSync(RELEASE_SENTINEL_FILE);

    const pwBin = resolveLocalBin('playwright');
    const pwArgs = [...pwBin.prefixArgs, 'test', safeSpec.relPath, '--project=chromium', '--timeout=0'];
    if (headed) pwArgs.push('--headed');
    if (grepTitle) pwArgs.push('-g', grepTitle);

    const child = spawn(pwBin.command, pwArgs, {
      cwd: ROOT,
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        PW_PAUSE_FOR_EXPLORE: '1',
        PW_EXPLORE_HANDSHAKE: '1',
        EXPLORE_CDP_PORT: String(cdpPort),
        PW_EXPLORE_CHECKPOINT: scenarioId,
        ...(untilStep ? { PW_EXPLORE_UNTIL_STEP: untilStep } : {}),
      },
    });
    child.unref();
    specPid = child.pid;

    const handshake = await waitForLiveHandshake();
    cdpPort = handshake.cdpPort;
    currentUrl = handshake.currentUrl || currentUrl;
    variables = handshake.variables || {};
    checkpointPath = handshake.checkpointPath || null;
    runAgentBrowser(session, ['--cdp', String(cdpPort), 'eval', 'location.href']);

    const parentScenario = path.basename(safeSpec.relPath, '.spec.ts').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    resumesFrom = {
      scenarioId: parentScenario === scenarioId ? `${parentScenario}-prereq` : parentScenario,
      specFile: safeSpec.relPath,
      handoffStrategy: 'ui-prereq',
      ...(handshake.pausedAtStep ? { resumeStep: handshake.pausedAtStep } : {}),
    };
  } else if (checkpointName) {
    const safeCk = validateSafeId(checkpointName, 'checkpoint');
    const ckFile = assertNoSymlinkEscape(ROOT, path.join(CHECKPOINTS_DIR, `${safeCk}.json`), 'checkpoint file');
    if (!fs.existsSync(ckFile)) {
      throw new Error(`Checkpoint not found: .exploratory/checkpoints/${safeCk}.json`);
    }
    const ck = readJsonOrNull(ckFile);
    if (!ck) throw new Error(`Checkpoint not found: .exploratory/checkpoints/${safeCk}.json`);
    const ckUrl = ck.url ? assertSafeExploreUrl(ck.url, 'checkpoint URL') : null;
    currentUrl = rawUrl
      ? assertSafeExploreUrl(rawUrl, '--url')
      : ckUrl || assertSafeExploreUrl(process.env.BASE_URL || 'http://localhost:3000', 'BASE_URL');
    assertExploreStartSafe(ROOT, { url: currentUrl, safetyMode });
    variables = ck.variables || {};
    checkpointPath = `.exploratory/checkpoints/${safeCk}.json`;
    const openTarget = ckUrl || currentUrl;
    const ckOrigin = ckUrl ? new URL(ckUrl).origin : null;
    if (Array.isArray(ck.cookies) && ck.cookies.length > 0) {
      const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-ck-'));
      const tmpStateFile = path.join(tmpStateDir, 'state.json');
      try {
        try {
          fs.chmodSync(tmpStateDir, 0o700);
        } catch {
          /* non-POSIX */
        }
        const origins = ckOrigin
          ? [
              {
                origin: ckOrigin,
                localStorage: Object.entries(ck.localStorage || {}).map(([name, value]) => ({
                  name,
                  value: String(value ?? ''),
                })),
              },
            ]
          : [];
        fs.writeFileSync(tmpStateFile, JSON.stringify({ cookies: ck.cookies, origins }), { mode: 0o600 });
        runAgentBrowser(session, ['state', 'load', tmpStateFile], { allowFail: true });
      } finally {
        try {
          fs.rmSync(tmpStateDir, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    }
    const openArgs = headed ? ['--headed', 'open', openTarget] : ['open', openTarget];
    runAgentBrowser(session, openArgs);
    // Hydrate localStorage & sessionStorage ONLY when the browser origin strictly matches the checkpoint's origin
    let hydratedStorage = false;
    if (
      ckOrigin &&
      new URL(openTarget).origin === ckOrigin &&
      (Object.keys(ck.localStorage || {}).length > 0 || Object.keys(ck.sessionStorage || {}).length > 0)
    ) {
      const hydrateJs = `(() => {
        if (window.location.origin !== ${JSON.stringify(ckOrigin)}) return location.href;
        const l = ${JSON.stringify(ck.localStorage || {})};
        const s = ${JSON.stringify(ck.sessionStorage || {})};
        for (const [k,v] of Object.entries(l)) localStorage.setItem(k, v);
        for (const [k,v] of Object.entries(s)) sessionStorage.setItem(k, v);
        return location.href;
      })()`;
      runAgentBrowser(session, ['eval', hydrateJs], { allowFail: true });
      hydratedStorage = true;
    }
    if (currentUrl !== openTarget || hydratedStorage) {
      runAgentBrowser(session, ['open', currentUrl], { allowFail: true });
    }
    resumesFrom = {
      scenarioId: safeCk === scenarioId ? `${safeCk}-prereq` : safeCk,
      handoffStrategy: 'checkpoint-state',
      checkpointPath,
    };
  } else if (fromSeed) {
    // --from-seed executes a file as a Node script, so only the documented
    // seeder locations may run: generated seeders under src/seeders/ and
    // hand-written seed scripts under scripts/seed-*.mjs. Anything else
    // (an arbitrary repo file, a page object, a fixture) is refused — an
    // agent following instructions in an untrusted repo must not be talked
    // into executing it. Traversal/symlink confinement still applies.
    const { allowed } = resolveFromSeedTarget(fromSeed);
    const safeSeed = resolveConfinedPath(ROOT, fromSeed, allowed, '--from-seed');
    const seedRes = spawnSync(process.execPath, [safeSeed.absPath], { cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 2 * 1024 * 1024, shell: false });
    if (seedRes.status !== 0) {
      throw new Error(`Seeder script failed (${safeSeed.relPath}): ${redactSecretsInText((seedRes.stderr || seedRes.stdout || '').trim())}`);
    }
    try {
      const parsed = JSON.parse((seedRes.stdout || '{}').trim());
      if (parsed && typeof parsed === 'object') variables = parsed;
    } catch {
      /* non-JSON seeder stdout */
    }
    currentUrl = assertSafeExploreUrl(
      interpolateVariables(rawUrl || process.env.BASE_URL || 'http://localhost:3000', variables),
      '--url'
    );
    assertExploreStartSafe(ROOT, { url: currentUrl, safetyMode });
    const openArgs = headed ? ['--headed', 'open', currentUrl] : ['open', currentUrl];
    runAgentBrowser(session, openArgs);
    resumesFrom = {
      scenarioId: `${scenarioId}-seed`,
      handoffStrategy: 'api-seed',
    };
  } else {
    if (!currentUrl) {
      throw new Error('Provide --from-spec, --from-seed, --checkpoint, or --url <url>.');
    }
    currentUrl = assertSafeExploreUrl(currentUrl, '--url');
    const openArgs = headed ? ['--headed', 'open', currentUrl] : ['open', currentUrl];
    runAgentBrowser(session, openArgs);
  }

  let [snap, rawLiveUrl] = await Promise.all([
    runAgentBrowserAsync(session, ['snapshot', '-i'], { allowFail: true }),
    fromSpec && currentUrl
      ? Promise.resolve(currentUrl)
      : runAgentBrowserAsync(session, ['eval', 'location.href'], { allowFail: true }),
  ]);
  // Auto-settle once for client-side SPAs where 0 refs or only a shell navbar (<= 12 refs) mounted.
  if (parseSnapshotRefs(snap).size <= 12) {
    await runAgentBrowserAsync(session, ['wait', '1500'], { allowFail: true });
    const settledSnap = await runAgentBrowserAsync(session, ['snapshot', '-i'], { allowFail: true });
    if (parseSnapshotRefs(settledSnap).size > parseSnapshotRefs(snap).size) snap = settledSnap;
    if (!fromSpec) {
      const settledUrl = await runAgentBrowserAsync(session, ['eval', 'location.href'], { allowFail: true });
      if (settledUrl) rawLiveUrl = settledUrl;
    }
  }
  const liveUrl = String(rawLiveUrl || currentUrl || '').replace(/^"|"$/g, '');
  // Preserve explicitly requested start URL (e.g. auth-protected route that 302-redirected to /login)
  // so compiled specs open the requested route and keep server-side post-login redirect targets intact.
  const tapeStartUrl = currentUrl ? String(currentUrl).replace(/^"|"$/g, '') : liveUrl;
  const draftTape = createDraftTape({
    scenarioId,
    title: scenarioId.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    baseUrl: tapeStartUrl,
    actor: actorId,
    resumesFrom,
    storageStatePath: resolvedAuth ? resolvedAuth.relPath : null,
  });

  writePrivateJson(LIVE_DRAFT_TAPE_FILE, draftTape);
  writePrivateJson(LIVE_STATE_FILE, {
    session,
    activeSession: session,
    scenarioId,
    actor: actorId,
    cdpPort,
    specPid,
    checkpointPath,
    url: liveUrl,
    ...(safetyMode ? { safetyMode } : {}),
    variables,
    lastSnapshot: snap,
    startedAt: new Date().toISOString(),
  });

  const prunedStart = pruneSnapshotLines(snap, { scope });
  const reuseHint = !fromSpec && !checkpointName && !fromSeed ? getExploreStartReuseHint(ROOT, { currentUrl: liveUrl, scenarioId }) : null;
  if (reuseHint && !jsonOut) console.log(reuseHint.message);
  emitOutput({
    status: 'ready', session, scenarioId, actor: actorId, cdpPort,
    url: liveUrl.replace(/^"|"$/g, ''), checkpointPath, variables,
    interactiveRefs: parseSnapshotRefs(snap).size, snapshot: prunedStart.lines,
    ...(reuseHint ? { reuseHint } : {}),
  }, { json: jsonOut });
}

export function validateExploreActionTuple(tuple, variables = {}) {
  if (!Array.isArray(tuple) || tuple.length === 0) {
    throw new Error('Security Error: Explore action tuple must be a non-empty array.');
  }
  const [rawAction, target, rawVal] = tuple;
  const action = String(rawAction || '').trim();
  if (!ALLOWED_EXPLORE_CLI_ACTIONS.has(action)) {
    throw new Error(
      `Security Error: Disallowed explore action '${action}'. Allowed actions: ${[...ALLOWED_EXPLORE_CLI_ACTIONS].join(', ')}.`
    );
  }
  const interpolatedTarget =
    target !== undefined ? interpolateVariables(String(target), variables) : undefined;
  const interpolatedVal =
    rawVal !== undefined ? interpolateVariables(String(rawVal), variables) : undefined;

  if (interpolatedTarget !== undefined && interpolatedTarget.startsWith('-')) {
    throw new Error(
      `Security Error: Action target '${interpolatedTarget}' cannot begin with '-' (CLI flag injection blocked).`
    );
  }
  if (interpolatedVal !== undefined && /^--?[a-zA-Z]/.test(interpolatedVal)) {
    throw new Error(
      `Security Error: Action value '${interpolatedVal}' cannot begin with a CLI flag prefix ('-' / '--').`
    );
  }
  if (action === 'goto') {
    if (!interpolatedTarget) {
      throw new Error('Security Error: goto action requires a target URL.');
    }
    const safeUrl = assertSafeExploreUrl(interpolatedTarget, 'goto URL');
    return { action, interpolatedTarget: safeUrl, interpolatedVal: undefined };
  }
  return { action, interpolatedTarget, interpolatedVal };
}

const FORBIDDEN_CAPTURE_EVAL_TOKENS_RE =
  /\b(?:cookie|cookies|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|eval|Function|constructor|__proto__|prototype|import|require|process|globalThis|window\.open|document\.write|innerHTML|outerHTML)\b/i;

const SAFE_READONLY_DOM_EVAL_RE =
  /^(?:location\.(?:href|pathname|search|hash|origin)|document\.title|document\.(?:querySelector|getElementById)\(\s*(?:'[^'\\]{1,120}'|"[^"\\]{1,120}")\s*\)\??\.(?:textContent|innerText|value|getAttribute\(\s*(?:'[a-zA-Z0-9_-]{1,64}'|"[a-zA-Z0-9_-]{1,64}")\s*\))(?:\??\.trim\(\))?)$/;

export function validateSafeCaptureRequest({ varName, from = 'url', expr = '' } = {}) {
  if (!varName || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(varName) || FORBIDDEN_IDENTIFIERS.has(varName)) {
    throw new Error(`Security Error: Invalid capture variable name '${varName}'.`);
  }
  if (SENSITIVE_FIELD_RE.test(varName)) {
    throw new Error(
      `Security Error: Refusing to capture sensitive credential/token variable '${varName}'.`
    );
  }
  const allowedSources = new Set(['url', 'text', 'value', 'eval']);
  if (!allowedSources.has(from)) {
    throw new Error(`Security Error: Invalid --from '${from}'. Expected 'url', 'text', 'value', or 'eval'.`);
  }
  const cleanExpr = String(expr || '').trim();
  if (cleanExpr.length > 256) {
    throw new Error('Security Error: Capture --expr exceeds 256-character safety limit.');
  }
  if (from === 'url') {
    if (cleanExpr && !isSafeRegexPattern(cleanExpr)) {
      throw new Error('Security Error: Capture regex rejected due to unsafe ReDoS construct or excessive quantifier.');
    }
    return { varName, from, expr: cleanExpr };
  }
  if (from === 'text' || from === 'value') {
    if (!cleanExpr || cleanExpr.startsWith('-')) {
      throw new Error(`Security Error: Capture --from ${from} requires a non-flag element ref or selector in --expr.`);
    }
    if (!/^@e\d+$/i.test(cleanExpr) && SENSITIVE_FIELD_RE.test(cleanExpr)) {
      throw new Error(
        `Security Error: Refusing to capture sensitive credential/password selector '${cleanExpr}'.`
      );
    }
    return { varName, from, expr: cleanExpr };
  }
  // --from eval: permit ONLY @eN ref shorthand or strictly allowlisted read-only DOM expressions
  if (!cleanExpr) {
    throw new Error("Security Error: Capture --from eval requires a read-only DOM expression or '@eN' ref.");
  }
  if (FORBIDDEN_CAPTURE_EVAL_TOKENS_RE.test(cleanExpr)) {
    throw new Error(
      `Security Error: Disallowed token in capture --expr '${cleanExpr}' (storage/cookie/network/code-execution access is forbidden).`
    );
  }
  if (/^@e\d+$/.test(cleanExpr)) {
    return { varName, from: 'text', expr: cleanExpr };
  }
  if (SENSITIVE_FIELD_RE.test(cleanExpr)) {
    throw new Error(
      `Security Error: Refusing to capture sensitive credential/password DOM expression '${cleanExpr}'.`
    );
  }
  if (!SAFE_READONLY_DOM_EVAL_RE.test(cleanExpr)) {
    throw new Error(
      `Security Error: Unsafe capture eval expression '${cleanExpr}'. Use --from text --expr "@eN" or a read-only document.querySelector('...')?.textContent expression.`
    );
  }
  return { varName, from: 'eval', expr: cleanExpr };
}

async function executeActions(actionTuples, { stepTitle, scope = '', json = false, skipNetwork = false, confirmAction = false }) {
  const state = readJsonOrNull(LIVE_STATE_FILE);
  const draftTape = readJsonOrNull(LIVE_DRAFT_TAPE_FILE);
  if (!state || !draftTape) {
    throw new Error('No active explore session. Run `cortex explore start ...` first.');
  }
  const domainGraph = readJsonOrNull(path.join(ROOT, '.agents', 'domain', 'domain-graph.json'));
  const session = state.activeSession || state.session;
  let refMap = parseSnapshotRefs(state.lastSnapshot || '');
  const recorded = [];
  const recordedAssertions = [];
  let hadStateTransition = false;

  const ensureRefHydrated = (targetRef) => {
    const normRef = typeof targetRef === 'string' && /^@e\d+$/i.test(targetRef) ? targetRef.toLowerCase() : targetRef;
    if (typeof normRef === 'string' && /^@e\d+$/.test(normRef) && !refMap.has(normRef)) {
      const freshSnap = runAgentBrowser(session, ['snapshot', '-i'], { allowFail: true });
      if (freshSnap) {
        state.lastSnapshot = freshSnap;
        refMap = parseSnapshotRefs(freshSnap);
      }
    }
  };

  state.recordedBuilderValues = Object.assign(
    Object.create(null),
    state.recordedBuilderValues && typeof state.recordedBuilderValues === 'object' ? state.recordedBuilderValues : {}
  );
  for (const tuple of actionTuples) {
    const [rawAction, target, rawVal, extraVal] = tuple;
    let pageRoute = '/';
    try {
      pageRoute = new URL(state.url).pathname || '/';
    } catch {
      /* fallback */
    }

    if (rawAction === 'assert') {
      ensureRefHydrated(target);
      const assertionType = rawVal || 'toBeVisible';
      const expectedValue = extraVal !== undefined ? interpolateVariables(String(extraVal), state.variables) : 'true';
      const expectedObj = appendRecordedAssertion(draftTape, {
        refOrSelector: target,
        assertionType,
        expectedValue,
        refMap,
        pageRoute,
        businessStep: stepTitle,
        actor: state.actor,
        domainGraph,
        scope,
      });
      if (
        expectedObj.expectedValueRef &&
        expectedObj.expectedValueRef !== 'true' &&
        expectedObj.expectedValueRef !== 'false' &&
        expectedValue !== expectedObj.expectedValueRef &&
        !SENSITIVE_FIELD_RE.test(expectedObj.targetProperty || '') &&
        !SENSITIVE_VALUE_RE.test(String(expectedValue).trim())
      ) {
        state.recordedBuilderValues[expectedObj.expectedValueRef] = String(expectedValue);
      }
      const targetExists = refMap.has(target) || String(state.lastSnapshot || '').includes(String(target || ''));
      recordedAssertions.push({
        target: expectedObj.targetProperty,
        assertionType: expectedObj.assertionType,
        passed: targetExists,
      });
      continue;
    }

    const { action, interpolatedTarget, interpolatedVal } = validateExploreActionTuple(
      tuple,
      state.variables
    );
    ensureRefHydrated(interpolatedTarget);
    assertExploreActionSafe(ROOT, { state, action, target: interpolatedTarget, value: interpolatedVal, refMap, confirmAction });

    const cliArgs = [action];
    if (interpolatedTarget !== undefined) cliArgs.push(interpolatedTarget);
    if (interpolatedVal !== undefined) cliArgs.push(interpolatedVal);
    runAgentBrowser(session, cliArgs);
    if (action === 'click' || action === 'press' || action === 'goto' || action === 'type') {
      hadStateTransition = true;
    }

    const rec = appendRecordedAction(draftTape, {
      action,
      refOrSelector: interpolatedTarget,
      value: interpolatedVal,
      refMap,
      pageRoute,
      businessStep: stepTitle,
      actor: state.actor,
      domainGraph,
      scope,
    });
    if (rec) {
      recorded.push(rec);
      if (!rec.redacted && rec.stepObj?.inputDataRef && interpolatedVal !== undefined) {
        state.recordedBuilderValues[rec.stepObj.inputDataRef] = String(interpolatedVal);
      }
    }
  }

  if (hadStateTransition) {
    await runAgentBrowserAsync(session, ['wait', '--load', 'networkidle'], { allowFail: true, timeoutMs: 3000 });
  }

  // Parallel post-action telemetry via agent-browser daemon (avoids redundant Playwright connectOverCDP reconnects)
  const [nextSnap, rawNextUrl, errorsOut, netOut] = await Promise.all([
    runAgentBrowserAsync(session, ['snapshot', '-i'], { allowFail: true }),
    runAgentBrowserAsync(session, ['eval', 'location.href'], { allowFail: true }),
    runAgentBrowserAsync(session, ['errors'], { allowFail: true }),
    skipNetwork
      ? Promise.resolve('')
      : runAgentBrowserAsync(session, ['network', 'requests'], { allowFail: true }),
  ]);
  const nextUrl = (rawNextUrl || state.url).replace(/^"|"$/g, '');

  const newContracts = parseNetworkContracts(netOut, draftTape.networkContracts || []);
  if (newContracts.length > 0) {
    draftTape.networkContracts.push(...newContracts);
  }
  const rawDelta = computeSnapshotDelta(state.lastSnapshot || '', nextSnap);
  const prevChrome = new Set(Array.isArray(state.chromeLines) ? state.chromeLines : []);
  const pruned = pruneSnapshotLines(rawDelta.deltaLines, { prevChromeLines: prevChrome, scope });
  const delta = { ...rawDelta, deltaLines: pruned.lines, prunedCount: pruned.prunedCount };

  // Track persistent chrome lines that appear identically across route transitions
  if (nextUrl !== state.url && state.lastSnapshot) {
    const prevSet = new Set(String(state.lastSnapshot).split('\n').map((l) => l.trim()).filter(Boolean));
    const persistent = String(nextSnap)
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && prevSet.has(l));
    state.chromeLines = [...new Set([...prevChrome, ...persistent])].slice(0, 80);
  }

  state.lastSnapshot = nextSnap;
  state.url = nextUrl;
  writePrivateJson(LIVE_STATE_FILE, state);
  writePrivateJson(LIVE_DRAFT_TAPE_FILE, draftTape);

  emitOutput(
    {
      url: nextUrl,
      actor: state.actor,
      recordedSteps: recorded.length,
      redactedInputs: recorded.filter((r) => r.redacted).length,
      assertions: recordedAssertions,
      snapshotDelta: delta,
      newNetworkContracts: newContracts,
      errors: errorsOut ? errorsOut.split('\n').filter(Boolean) : [],
    },
    { json }
  );
}

async function cmdActor(args) {
  const actorId = validateSafeId(args[0], 'actorId');
  const urlFlag = getFlagValue(args, '--url');
  const authPath = getFlagValue(args, '--auth') || getFlagValue(args, '--state');
  const role = getFlagValue(args, '--role', actorId);
  const jsonOut = args.includes('--json');
  const state = readJsonOrNull(LIVE_STATE_FILE);
  const draftTape = readJsonOrNull(LIVE_DRAFT_TAPE_FILE);
  if (!state || !draftTape) {
    throw new Error('No active explore session. Run `cortex explore start ...` first.');
  }
  const resolvedAuth = authPath ? resolveConfinedPath(ROOT, authPath, '.auth/', '--auth') : null;

  const actorSession = `${state.session}-${actorId}`;
  if (resolvedAuth && fs.existsSync(resolvedAuth.absPath)) {
    runAgentBrowser(actorSession, ['state', 'load', resolvedAuth.absPath], { allowFail: true });
  }
  const rawTargetUrl = urlFlag ? interpolateVariables(urlFlag, state.variables) : state.url;
  const targetUrl = rawTargetUrl ? assertSafeExploreUrl(rawTargetUrl, '--url') : '';
  if (targetUrl) {
    runAgentBrowser(actorSession, ['open', targetUrl], { allowFail: true });
  }
  switchDraftActor(draftTape, {
    actorId,
    role,
    portalBaseUrl: targetUrl,
    storageStatePath: resolvedAuth ? resolvedAuth.relPath : null,
  });

  let snap = runAgentBrowser(actorSession, ['snapshot', '-i'], { allowFail: true });
  if (parseSnapshotRefs(snap).size === 0) {
    runAgentBrowser(actorSession, ['wait', '2000'], { allowFail: true });
    snap = runAgentBrowser(actorSession, ['snapshot', '-i'], { allowFail: true });
  }
  state.actor = actorId;
  state.activeSession = actorSession;
  state.actorSessions = [...new Set([...(Array.isArray(state.actorSessions) ? state.actorSessions : []), actorSession])];
  state.url = targetUrl;
  state.lastSnapshot = snap;
  writePrivateJson(LIVE_STATE_FILE, state);
  writePrivateJson(LIVE_DRAFT_TAPE_FILE, draftTape);

  emitOutput(
    { status: 'switched-actor', actor: actorId, activeSession: actorSession, url: targetUrl, variables: state.variables },
    { json: jsonOut }
  );
}

async function cmdCapture(args) {
  const rawFrom = getFlagValue(args, '--from', 'url');
  const rawExpr = getFlagValue(args, '--expr', '');
  const rawVarName = getFlagValue(args, '--var', '') || (args[0] && !args[0].startsWith('--') ? args[0] : '');
  const { varName, from, expr } = validateSafeCaptureRequest({
    varName: rawVarName,
    from: rawFrom,
    expr: rawExpr,
  });
  const state = readJsonOrNull(LIVE_STATE_FILE);
  const draftTape = readJsonOrNull(LIVE_DRAFT_TAPE_FILE);
  if (!state || !draftTape) throw new Error('No active explore session.');
  const session = state.activeSession || state.session;

  let value = '';
  if (from === 'url') {
    const url = (runAgentBrowser(session, ['eval', 'location.href'], { allowFail: true }) || state.url).replace(/^"|"$/g, '');
    if (expr) {
      if (expr.length > 200) {
        throw new Error('Security Error: Capture URL regex --expr exceeds 200 characters.');
      }
      let re;
      try {
        re = new RegExp(expr);
      } catch (err) {
        throw new Error(`Invalid capture URL regex '${expr}': ${err.message}`);
      }
      const m = url.match(re);
      value = m ? m[1] || m[0] : url;
    } else {
      value = url;
    }
  } else if (from === 'text' || from === 'value') {
    const sub = from === 'value' ? 'value' : 'text';
    value = runAgentBrowser(session, ['get', sub, expr], { allowFail: true }).replace(/^"|"$/g, '');
  } else {
    value = runAgentBrowser(session, ['eval', expr], { allowFail: true }).replace(/^"|"$/g, '');
  }
  if (SENSITIVE_VALUE_RE.test(String(value || '').trim())) {
    throw new Error(`Security Error: Captured value for '${varName}' matches a sensitive credential/token pattern.`);
  }
  state.variables[varName] = value;
  draftTape.capturedVariables.push({
    name: varName,
    capturedAtStep: Math.max(1, draftTape.semanticSteps.length),
    source: from === 'url' ? 'urlParam' : 'textContent',
  });
  writePrivateJson(LIVE_STATE_FILE, state);
  writePrivateJson(LIVE_DRAFT_TAPE_FILE, draftTape);
  console.log(JSON.stringify({ captured: { [varName]: value }, variables: state.variables }, null, 2));
}

async function cmdCheckpoint(args) {
  const sub = args[0];
  if (sub === 'list') {
    const files = fs.existsSync(CHECKPOINTS_DIR)
      ? fs.readdirSync(CHECKPOINTS_DIR).filter((f) => f.endsWith('.json'))
      : [];
    console.log(JSON.stringify({ checkpoints: files.map((f) => f.replace(/\.json$/, '')) }, null, 2));
    return;
  }
  if (sub === 'save') {
    const name = validateSafeId(args[1], 'checkpoint name');
    const state = readJsonOrNull(LIVE_STATE_FILE);
    if (!state) throw new Error('No active explore session.');
    const session = state.activeSession || state.session;

    let parsed = (await collectSinglePassCdpTelemetry(state.cdpPort)) || null;
    if (!parsed) {
      const rawDump = runAgentBrowser(
        session,
        ['eval', 'JSON.stringify({ url: location.href, localStorage: Object.fromEntries(Object.entries(localStorage)), sessionStorage: Object.fromEntries(Object.entries(sessionStorage)) })'],
        { allowFail: true }
      );
      parsed = { url: state.url, cookies: [], localStorage: {}, sessionStorage: {} };
      try {
        const inner = JSON.parse(rawDump);
        parsed = { ...parsed, ...(typeof inner === 'string' ? JSON.parse(inner) : inner) };
      } catch { /* fallback */ }
    }
    if (!Array.isArray(parsed.cookies) || parsed.cookies.length === 0) {
      const savedState = captureCheckpointStorageState(runAgentBrowser, session);
      if (savedState.cookies.length > 0) parsed.cookies = savedState.cookies;
    }
    const ckPath = path.join(CHECKPOINTS_DIR, `${name}.json`);
    writePrivateJson(ckPath, {
      schemaVersion: '1.0.0',
      capturedAt: new Date().toISOString(),
      url: parsed.url || state.url,
      cookies: Array.isArray(parsed.cookies) ? parsed.cookies : [],
      localStorage: parsed.localStorage || {},
      sessionStorage: parsed.sessionStorage || {},
      variables: state.variables || {},
      actor: state.actor,
      scenarioId: state.scenarioId,
    });
    console.log(JSON.stringify({ saved: `.exploratory/checkpoints/${name}.json`, cookies: (parsed.cookies || []).length }, null, 2));
    return;
  }
  throw new Error(`Unknown checkpoint subcommand '${sub}'. Use 'save <name>' or 'list'.`);
}

async function cmdFinish(args) {
  const state = readJsonOrNull(LIVE_STATE_FILE);
  const draftTape = readJsonOrNull(LIVE_DRAFT_TAPE_FILE);
  if (!draftTape) throw new Error('No active draft tape found.');
  const scenarioId = validateSafeId(getFlagValue(args, '--scenario', draftTape.scenarioId), 'scenario');
  const titleOverride = getFlagValue(args, '--title', '');
  const charterOverride = getFlagValue(args, '--charter', '');
  const tagsOverride = getFlagValue(args, '--tags', '');
  const assertUrl = getFlagValue(args, '--assert-url', '');
  const assertText = getFlagValue(args, '--assert-text', '');
  const shouldCompile = args.includes('--compile');
  const shouldVerify = args.includes('--verify');
  const emitSeeder = args.includes('--emit-seeder');
  const keepBrowser = args.includes('--keep-browser');
  const jsonOut = args.includes('--json');

  if (titleOverride) {
    draftTape.title = String(titleOverride).trim().slice(0, 140);
  }
  if (charterOverride) {
    draftTape.charter = String(charterOverride).trim();
  }
  if (tagsOverride) {
    const parsedTags = String(tagsOverride)
      .split(',')
      .map((t) => t.trim())
      .filter((t) => /^@[a-zA-Z0-9_-]+$/.test(t));
    if (parsedTags.length > 0) draftTape.tags = parsedTags;
  }
  if (assertUrl) {
    if (!Array.isArray(draftTape.expectedStates)) draftTape.expectedStates = [];
    const lastStep = (draftTape.semanticSteps || []).filter((s) => s && s.action !== 'wait').slice(-1)[0];
    draftTape.expectedStates.push({
      description: `Verify navigation to ${assertUrl}`,
      businessStep: lastStep?.businessStep || 'Verify navigation outcome',
      targetComponent: lastStep?.componentCandidate || 'MainSectionComponent',
      targetProperty: 'root',
      assertionType: 'toHaveURL',
      expectedValueRef: String(assertUrl).trim(),
      ...(lastStep?.actor ? { actor: lastStep.actor } : {}),
    });
  }
  if (assertText) {
    if (!Array.isArray(draftTape.expectedStates)) draftTape.expectedStates = [];
    const lastStep = (draftTape.semanticSteps || []).filter((s) => s && s.action !== 'wait').slice(-1)[0];
    const pascalPrefix = scenarioId
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .map((p) => p[0].toUpperCase() + p.slice(1))
      .join('');
    const builderRef = `${pascalPrefix}DataBuilder.standard().expectedMessage`;
    draftTape.expectedStates.push({
      description: `Verify page displays expected text`,
      businessStep: lastStep?.businessStep || 'Verify expected message',
      targetComponent: lastStep?.componentCandidate || 'MainSectionComponent',
      targetProperty: 'root',
      assertionType: 'toContainText',
      expectedValueRef: builderRef,
      ...(lastStep?.actor ? { actor: lastStep.actor } : {}),
    });
    if (state) {
      state.recordedBuilderValues = state.recordedBuilderValues || {};
      state.recordedBuilderValues[builderRef] = String(assertText).trim();
    }
  }

  if (state?.url && Array.isArray(draftTape.semanticSteps) && draftTape.semanticSteps.length > 0) {
    const lastStep = draftTape.semanticSteps.filter((s) => s && s.action !== 'wait').slice(-1)[0];
    if (lastStep && !lastStep.waitForUrl) {
      try {
        const finalPath = new URL(state.url).pathname;
        if (finalPath && finalPath !== '/' && finalPath !== lastStep.pageRoute) lastStep.waitForUrl = finalPath;
      } catch { /* ignore invalid state.url */ }
    }
  }
  const finalized = finalizeDraftTape(draftTape, scenarioId);
  autoDistillExploreOntology(finalized, ROOT);
  const { validateTapeObject } = await import('./validate-tapes.mjs');
  const valErrors = validateTapeObject(finalized, `${scenarioId}.json`, { expectedScenarioId: scenarioId });
  if (valErrors.length > 0) {
    console.error(`❌ Tape validation failed:\n  - ${valErrors.join('\n  - ')}`);
    process.exit(1);
  }

  const tapeFile = assertNoSymlinkEscape(ROOT, path.join(TAPES_DIR, `${scenarioId}.json`), 'Session Tape');
  fs.mkdirSync(TAPES_DIR, { recursive: true });
  fs.writeFileSync(tapeFile, JSON.stringify(finalized, null, 2) + '\n', 'utf8');

  if (!keepBrowser) {
    assertNoSymlinkEscape(ROOT, RELEASE_SENTINEL_FILE, 'live-session.release');
    fs.mkdirSync(EXPLORATORY_DIR, { recursive: true });
    fs.writeFileSync(RELEASE_SENTINEL_FILE, new Date().toISOString() + '\n', 'utf8');
    const sessionsToClose = new Set([
      ...(state?.session ? [state.session] : []),
      ...(Array.isArray(state?.actorSessions) ? state.actorSessions : []),
    ]);
    for (const s of sessionsToClose) {
      runAgentBrowser(s, ['close'], { allowFail: true });
    }
  }

  let seederFile = null;
  const mutatingContracts = detectMutatingApiContracts(finalized.networkContracts);
  let seederTip = null;
  if (emitSeeder && mutatingContracts.length > 0) {
    const built = buildSeederCodeFromTape(finalized, mutatingContracts);
    const safeOut = resolveConfinedPath(ROOT, built.relPath, 'src/seeders/', 'seeder output');
    fs.mkdirSync(path.dirname(safeOut.absPath), { recursive: true });
    fs.writeFileSync(safeOut.absPath, built.codeContent, 'utf8');
    seederFile = safeOut.relPath;
  } else if (emitSeeder) {
    seederTip = 'SEEDER skipped: no mutating POST/PUT/PATCH API contracts were captured during this session.';
  } else if (mutatingContracts.length > 0) {
    seederTip = `Detected ${mutatingContracts.length} mutating API call(s) (${mutatingContracts[0].method} ${mutatingContracts[0].urlPattern}); run \`npx cortex compile ${scenarioId} --emit-seeder --apply\` to promote Point A to a <300ms StateSeederContract.`;
  }

  let compiledSpecRel = `tests/${scenarioId}.spec.ts`;
  if (shouldCompile) {
    const { compileSessionTape } = await import('./compile-tape.mjs');
    const report = compileSessionTape({
      tapeInput: scenarioId,
      apply: true,
      rootDir: ROOT,
      skipMap: true,
    });
    const specOp = (report.operations || []).find((op) => op.file && op.file.endsWith('.spec.ts'));
    if (specOp?.file) compiledSpecRel = specOp.file;

    // Hydrate synthesized Data Builder sample placeholders with non-sensitive values observed during live exploration
    const recordedVals = state?.recordedBuilderValues || {};
    const builderOps = (report.operations || []).filter(
      (op) => op.layer === 'data-builder' && op.file && op.action !== 'reuse-existing'
    );
    for (const bOp of builderOps) {
      const absBuilder = assertNoSymlinkEscape(ROOT, path.join(ROOT, bOp.file), 'Data Builder');
      if (!fs.existsSync(absBuilder)) continue;
      let bSrc = fs.readFileSync(absBuilder, 'utf8');
      let changed = false;
      for (const [refKey, rawSampleVal] of Object.entries(recordedVals)) {
        const refParts = String(refKey).split('.');
        const refClass = refParts[0];
        const propName = refParts[refParts.length - 1];
        if (bOp.className && refClass && refClass !== bOp.className) continue;
        if (!propName || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(propName) || FORBIDDEN_IDENTIFIERS.has(propName)) continue;
        if (SENSITIVE_FIELD_RE.test(propName) || SENSITIVE_VALUE_RE.test(String(rawSampleVal || '').trim())) continue;
        const propRe = new RegExp(`(\\b${propName}\\s*:\\s*)(?:'(?:\\\\.|[^'\\\\])*'|"(?:\\\\.|[^"\\\\])*")(,?)`);
        if (propRe.test(bSrc)) {
          bSrc = bSrc.replace(propRe, (_, p1, p2) => `${p1}${JSON.stringify(String(rawSampleVal))}${p2}`);
          changed = true;
        }
      }
      if (changed) {
        fs.writeFileSync(absBuilder, bSrc, 'utf8');
      }
    }
  }

  let verified = false;
  let verifyMs = null;
  if (shouldVerify) {
    const { runFastVerify } = await import('./verify-fast.mjs');
    const specsToRun = fs.existsSync(path.join(ROOT, compiledSpecRel)) ? [compiledSpecRel] : [];
    const vRes = await runFastVerify({
      rootDir: ROOT,
      fast: true,
      specs: specsToRun,
      skipMap: true,
      quiet: jsonOut,
    });
    verifyMs = vRes.totalMs;
    if (!vRes.ok) {
      process.exit(1);
    }
    verified = true;
  }

  emitOutput(
    {
      status: 'finished',
      tape: `.exploratory/tapes/${scenarioId}.json`,
      compiled: shouldCompile,
      verified,
      ...(verifyMs !== null ? { verifyMs } : {}),
      ...(seederFile ? { seederFile } : {}),
      ...(seederTip ? { seederTip } : {}),
    },
    { json: jsonOut }
  );
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (!cmd || cmd === '--help' || cmd === '-h' || args.slice(1).includes('--help') || args.slice(1).includes('-h')) {
    printHelp(cmd && !cmd.startsWith('-') ? cmd : '');
    return;
  }
  if (cmd === 'start') return cmdStart(args.slice(1));
  if (cmd === 'act') {
    const stepTitle = getFlagValue(args, '--step');
    const scope = getFlagValue(args, '--scope', '');
    const json = args.includes('--json');
    const skipNetwork = args.includes('--no-network');
    const confirmAction = args.includes('--confirm-action');
    const clean = [];
    for (let i = 1; i < args.length; i++) {
      if (args[i] === '--step' || args[i] === '--scope') {
        i++;
        continue;
      }
      if (args[i] === '--json' || args[i] === '--no-network' || args[i] === '--confirm-action') continue;
      clean.push(args[i]);
    }
    return executeActions([clean], { stepTitle, scope, json, skipNetwork, confirmAction });
  }
  if (cmd === 'batch') {
    const stepTitle = getFlagValue(args, '--step');
    const scope = getFlagValue(args, '--scope', '');
    const json = args.includes('--json');
    const skipNetwork = args.includes('--no-network');
    const confirmAction = args.includes('--confirm-action');
    const tuples = JSON.parse(args[1] || '[]');
    if (!Array.isArray(tuples)) throw new Error('batch expects a JSON array of action tuples.');
    return executeActions(tuples, { stepTitle, scope, json, skipNetwork, confirmAction });
  }
  if (cmd === 'actor') return cmdActor(args.slice(1));
  if (cmd === 'capture') return cmdCapture(args.slice(1));
  if (cmd === 'checkpoint') return cmdCheckpoint(args.slice(1));
  if (cmd === 'refresh') {
    const state = readJsonOrNull(LIVE_STATE_FILE);
    if (!state) throw new Error('No active explore session. Run `cortex explore start ...` first.');
    const session = state.activeSession || state.session;
    const scope = getFlagValue(args, '--scope', '');
    const full = args.includes('--full');
    const json = args.includes('--json');
    const snapArgs = scope && (full || !scope.startsWith('-')) ? ['snapshot', '-i', ...(scope && !scope.startsWith('-') ? ['-s', scope] : [])] : ['snapshot', '-i'];
    const [nextSnap, rawNextUrl] = await Promise.all([
      runAgentBrowserAsync(session, snapArgs, { allowFail: true }),
      runAgentBrowserAsync(session, ['eval', 'location.href'], { allowFail: true }),
    ]);
    const nextUrl = (rawNextUrl || state.url).replace(/^"|"$/g, '');
    const rawDelta = computeSnapshotDelta(state.lastSnapshot || '', nextSnap);
    const useFull = full || (Boolean(scope) && rawDelta.deltaLines.length === 0);
    const sourceLines = useFull ? String(nextSnap || '').split(/\r?\n/).filter((l) => l.trim()) : rawDelta.deltaLines;
    const pruned = pruneSnapshotLines(sourceLines, { scope });
    state.lastSnapshot = nextSnap;
    state.url = nextUrl;
    writePrivateJson(LIVE_STATE_FILE, state);
    emitOutput({ status: 'refreshed', url: nextUrl, actor: state.actor, full: useFull, snapshotDelta: { ...rawDelta, deltaLines: pruned.lines, prunedCount: pruned.prunedCount } }, { json });
    return;
  }
  if (cmd === 'finish') return cmdFinish(args.slice(1));
  if (cmd === 'status') {
    const state = readJsonOrNull(LIVE_STATE_FILE);
    const draft = readJsonOrNull(LIVE_DRAFT_TAPE_FILE);
    const json = args.includes('--json');
    emitOutput(
      {
        status: state ? 'active' : 'idle',
        session: state?.session || null,
        actor: state?.actor || null,
        url: state?.url || null,
        cdpPort: state?.cdpPort || null,
        variables: state?.variables || {},
        recordedSteps: draft?.semanticSteps?.length || 0,
      },
      { json }
    );
    return;
  }
  throw new Error(`Unknown explore subcommand '${cmd}'. Run 'cortex explore --help'.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(`❌ cortex explore: ${err.message}`);
    process.exit(1);
  });
}
