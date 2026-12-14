/**
 * Passive Friction Signal Ledger (`scripts/lib/evolve/friction-ledger.mjs`).
 *
 * Appends lightweight, zero-secret operational friction events to
 * `.exploratory/telemetry/friction-signals.jsonl` whenever core `cortex`
 * loops encounter retries, audit violations, heal drift, token spikes,
 * or explicit human corrections. Pure Node.js ESM, <= 500 lines.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FORBIDDEN_PROTO_KEYS, detectSecretViolation } from '../domain-learning/secret-guard.mjs';

export const FRICTION_LEDGER_REL = '.exploratory/telemetry/friction-signals.jsonl';
export const MAX_LEDGER_BYTES = 2 * 1024 * 1024;
const ROTATE_KEEP_LINES = 500;

export const VALID_SOURCES = new Set(['verify', 'heal', 'audit', 'orchestrate', 'human', 'evolve']);
export const VALID_KINDS = new Set([
  'audit-violation',
  'heal-retry',
  'locator-drift',
  'token-spike',
  'cli-error',
  'human-correction',
  'spa-timeout',
  'skill-gap',
]);
export const VALID_LAYERS = new Set(['override', 'shared-helper', 'core-skill', 'core-script']);

function resolveLedgerPath(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const full = path.resolve(resolvedRoot, FRICTION_LEDGER_REL);
  const rel = path.relative(resolvedRoot, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

/**
 * Scrubs secrets, bearer/JWT tokens, and optional proprietary URLs/emails.
 */
export function sanitizeFrictionText(raw, { redactUrls = false, maxLen = 240 } = {}) {
  let cleaned = String(raw || '')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]{2,})?/g, '[REDACTED_JWT]')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[0-9A-Z]{16}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,})\b/g, '[REDACTED_KEY]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    .replace(/[\r\n]+/g, ' ')
    .trim();

  if (redactUrls) {
    cleaned = cleaned
      .replace(/https?:\/\/[^\s'"`)\]}]+/gi, (match) => {
        if (/^https?:\/\/<app-host>(?:\/|$)/i.test(match)) return match;
        try {
          const u = new URL(match);
          const normPath = u.pathname.replace(/\/[0-9a-f-]{8,}\b/gi, '/:id').replace(/\/\d+\b/g, '/:id');
          return `https://<app-host>${normPath}`;
        } catch {
          return 'https://<app-host>';
        }
      })
      .replace(/\b(?:[a-z0-9-]+\.)+(?:internal|corp|local|prod|staging|dev)\b/gi, '<internal-host>');
  }

  if (!cleaned) return '';
  if (detectSecretViolation(cleaned)) return '[REDACTED_SENSITIVE_SIGNAL]';
  return cleaned.slice(0, maxLen);
}

/**
 * Sanitizes optional caller-supplied metadata (flat primitives only, prototype-safe, secret/URL scrubbed).
 */
export function sanitizeFrictionMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const out = {};
  let count = 0;
  for (const key of Object.getOwnPropertyNames(meta)) {
    if (count >= 8) break;
    if (FORBIDDEN_PROTO_KEYS.has(key)) continue;
    const cleanKey = String(key).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (!cleanKey) continue;
    const val = meta[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      out[cleanKey] = val;
      count += 1;
    } else if (typeof val === 'boolean') {
      out[cleanKey] = val;
      count += 1;
    } else if (typeof val === 'string') {
      const cleanVal = sanitizeFrictionText(val, { redactUrls: true, maxLen: 120 });
      if (cleanVal) {
        out[cleanKey] = cleanVal;
        count += 1;
      }
    }
  }
  return count > 0 ? out : null;
}

/**
 * Tail-rotates the JSONL ledger when it exceeds `maxBytes` so telemetry never dies silently.
 */
export function rotateLedgerIfOversized(fullPath, { maxBytes = MAX_LEDGER_BYTES, keepLines = ROTATE_KEEP_LINES } = {}) {
  if (!fs.existsSync(fullPath)) return false;
  const st = fs.lstatSync(fullPath);
  if (st.isSymbolicLink() || !st.isFile() || st.size <= maxBytes) return false;
  const tailWindow = Math.min(st.size, Math.max(64 * 1024, Math.floor(maxBytes / 2)));
  const fd = fs.openSync(fullPath, 'r');
  try {
    const buf = Buffer.allocUnsafe(tailWindow);
    fs.readSync(fd, buf, 0, tailWindow, st.size - tailWindow);
    const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean);
    // Drop first line if we sliced mid-line
    const safeLines = st.size > tailWindow && lines.length > 1 ? lines.slice(1) : lines;
    const kept = safeLines.slice(-keepLines).filter((l) => {
      try {
        const obj = JSON.parse(l);
        return Boolean(obj && typeof obj === 'object' && obj.signature);
      } catch {
        return false;
      }
    });
    fs.writeFileSync(fullPath, kept.length > 0 ? kept.join('\n') + '\n' : '', 'utf8');
    return true;
  } finally {
    fs.closeSync(fd);
  }
}

export function buildFrictionSignature({ kind = 'cli-error', skill = '', route = '', target = '', summary = '' } = {}) {
  const normalizedSummary = String(summary || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 96);
  const seed = [kind, skill, route, target, normalizedSummary].join('|');
  const hash = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 12);
  const prefix = String(kind || 'sig').replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 16) || 'sig';
  return `${prefix}-${hash}`;
}

export function inferSuggestedLayer({ kind = '', target = '', skill = '' } = {}) {
  const t = String(target || '').replace(/\\/g, '/');
  if (t.startsWith('.agents/skills/')) return 'core-skill';
  if (t.startsWith('scripts/')) return 'core-script';
  if (t.startsWith('src/shared/')) return 'shared-helper';
  if (kind === 'skill-gap' || (skill && kind === 'token-spike')) return 'core-skill';
  if (kind === 'cli-error') return 'core-script';
  if (kind === 'spa-timeout') return 'shared-helper';
  return 'override';
}

/**
 * Appends a single passive friction signal to `.exploratory/telemetry/friction-signals.jsonl`.
 * Never throws or blocks CLI execution; disabled when `CORTEX_EVOLVE_TELEMETRY=0`.
 */
export function recordFrictionSignal(
  rootDir = process.cwd(),
  {
    source = 'orchestrate',
    kind = 'cli-error',
    summary = '',
    ruleHint = '',
    skill = '',
    route = '',
    target = '',
    suggestedLayer = '',
    signature = '',
    meta = null,
  } = {}
) {
  if (process.env.CORTEX_EVOLVE_TELEMETRY === '0') return null;
  const full = resolveLedgerPath(rootDir);
  if (!full) return null;
  const cleanSummary = sanitizeFrictionText(summary, { redactUrls: true, maxLen: 240 });
  if (!cleanSummary) return null;

  const cleanSource = VALID_SOURCES.has(source) ? source : 'orchestrate';
  const cleanKind = VALID_KINDS.has(kind) ? kind : 'cli-error';
  const cleanLayer = VALID_LAYERS.has(suggestedLayer)
    ? suggestedLayer
    : inferSuggestedLayer({ kind: cleanKind, target, skill });
  const cleanSkill = String(skill || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 48);
  const cleanRoute = route && String(route).startsWith('/') ? String(route).slice(0, 96) : '';
  const cleanTarget = String(target || '').replace(/\\/g, '/').replace(/^\.\//, '').slice(0, 120);
  const cleanRuleHint = sanitizeFrictionText(ruleHint, { redactUrls: true, maxLen: 220 });
  const cleanMeta = sanitizeFrictionMeta(meta);
  const sig =
    String(signature || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 48) ||
    buildFrictionSignature({
      kind: cleanKind,
      skill: cleanSkill,
      route: cleanRoute,
      target: cleanTarget,
      summary: cleanSummary,
    });

  try {
    if (fs.existsSync(full)) {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) return null;
      if (st.size > MAX_LEDGER_BYTES) rotateLedgerIfOversized(full);
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const entry = {
      ts: new Date().toISOString(),
      source: cleanSource,
      kind: cleanKind,
      signature: sig,
      suggestedLayer: cleanLayer,
      summary: cleanSummary,
      ...(cleanRuleHint ? { ruleHint: cleanRuleHint } : {}),
      ...(cleanSkill ? { skill: cleanSkill } : {}),
      ...(cleanRoute ? { route: cleanRoute } : {}),
      ...(cleanTarget ? { target: cleanTarget } : {}),
      ...(cleanMeta ? { meta: cleanMeta } : {}),
    };
    fs.appendFileSync(full, JSON.stringify(entry) + '\n', 'utf8');
    return entry;
  } catch {
    return null;
  }
}

export function readFrictionSignals(rootDir = process.cwd(), { limit = 500 } = {}) {
  const full = resolveLedgerPath(rootDir);
  if (!full || !fs.existsSync(full)) return [];
  try {
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink() || !st.isFile()) return [];
    if (st.size > MAX_LEDGER_BYTES) rotateLedgerIfOversized(full);
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/).filter(Boolean).slice(-limit);
    const out = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed && typeof parsed === 'object' && parsed.signature && parsed.summary) {
          out.push(parsed);
        }
      } catch {
        // skip malformed line
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Clusters friction signals by deterministic signature and returns sorted groups.
 */
export function clusterFrictionSignals(signals = []) {
  const map = new Map();
  for (const s of signals) {
    if (!s || !s.signature) continue;
    let bucket = map.get(s.signature);
    if (!bucket) {
      bucket = {
        signature: s.signature,
        kind: s.kind || 'cli-error',
        suggestedLayer: s.suggestedLayer || inferSuggestedLayer(s),
        skill: s.skill || '',
        route: s.route || '',
        target: s.target || '',
        occurrences: 0,
        hasHumanCorrection: false,
        firstSeen: s.ts || '',
        lastSeen: s.ts || '',
        latestSummary: s.summary || '',
        ruleHint: s.ruleHint || '',
        sources: new Set(),
        samples: [],
      };
      map.set(s.signature, bucket);
    }
    bucket.occurrences += 1;
    if (s.source === 'human' || s.kind === 'human-correction') bucket.hasHumanCorrection = true;
    if (s.source) bucket.sources.add(s.source);
    if (s.ts && (!bucket.firstSeen || s.ts < bucket.firstSeen)) bucket.firstSeen = s.ts;
    if (s.ts && (!bucket.lastSeen || s.ts >= bucket.lastSeen)) {
      bucket.lastSeen = s.ts;
      bucket.latestSummary = s.summary || bucket.latestSummary;
      if (s.ruleHint) bucket.ruleHint = s.ruleHint;
    }
    if (!bucket.skill && s.skill) bucket.skill = s.skill;
    if (!bucket.route && s.route) bucket.route = s.route;
    if (!bucket.target && s.target) bucket.target = s.target;
    if (bucket.samples.length < 5 && s.summary) bucket.samples.push(s.summary);
  }

  return [...map.values()]
    .map((b) => ({ ...b, sources: [...b.sources] }))
    .sort((a, b) => {
      if (a.hasHumanCorrection !== b.hasHumanCorrection) return a.hasHumanCorrection ? -1 : 1;
      return b.occurrences - a.occurrences || String(b.lastSeen).localeCompare(String(a.lastSeen));
    });
}
