/**
 * Fast `.env` preflight validation and compact verification failure formatters
 * (`scripts/lib/verify-preflight.mjs`).
 *
 * Addresses:
 *   - #144: Surface failing static stage + concise root cause in `--loop --compact`
 *           and preserve full `audit:solid` violation lists in `--verify --fast`.
 *   - #146: Fail fast (<100ms) before spawning Playwright when required keys from
 *           `.env.example` are missing in both `.env` and `process.env`.
 */
import fs from 'node:fs';
import path from 'node:path';

const PLACEHOLDER_VALUE_RE = /^(?:<[^>]+>|your[_-].+|change[_-]?me|replace[_-]?me|todo|xxx+)$/i;

/**
 * Parses uncommented `KEY=VALUE` lines from a `.env` or `.env.example` string.
 * Returns a Map of key -> trimmed unquoted value string.
 */
export function parseDotEnvEntries(rawText) {
  const entries = new Map();
  const lines = String(rawText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Z_][A-Z0-9_]*$/i.test(key)) continue;
    let val = withoutExport.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1).trim();
    } else {
      const hashIdx = val.indexOf(' #');
      if (hashIdx >= 0) val = val.slice(0, hashIdx).trim();
    }
    entries.set(key, val);
  }
  return entries;
}

/**
 * Fast (<100ms) `.env` preflight check before spawning Playwright.
 * Compares required keys in `.env.example` (keys with empty or placeholder values)
 * against `.env` (if present) and `env` (`process.env`).
 */
export function checkEnvPreflight(rootDir = process.cwd(), { env = process.env } = {}) {
  if (env?.CORTEX_SKIP_ENV_CHECK === '1' || env?.CORTEX_SKIP_ENV_CHECK === 'true') {
    return { ok: true, skipped: true, missingKeys: [], envFileExists: false, message: '' };
  }
  const examplePath = path.join(rootDir, '.env.example');
  if (!fs.existsSync(examplePath)) {
    return { ok: true, skipped: true, missingKeys: [], envFileExists: false, message: '' };
  }

  let exampleEntries;
  try {
    exampleEntries = parseDotEnvEntries(fs.readFileSync(examplePath, 'utf8'));
  } catch {
    return { ok: true, skipped: true, missingKeys: [], envFileExists: false, message: '' };
  }

  const requiredKeys = [];
  for (const [key, val] of exampleEntries.entries()) {
    if (val === '' || PLACEHOLDER_VALUE_RE.test(val)) {
      requiredKeys.push(key);
    }
  }
  if (requiredKeys.length === 0) {
    return { ok: true, skipped: false, missingKeys: [], envFileExists: false, message: '' };
  }

  const envPath = path.join(rootDir, '.env');
  const envFileExists = fs.existsSync(envPath);
  const dotEnvEntries = new Map();
  if (envFileExists) {
    try {
      for (const [k, v] of parseDotEnvEntries(fs.readFileSync(envPath, 'utf8')).entries()) {
        dotEnvEntries.set(k, v);
      }
    } catch {
      /* ignore unreadable .env */
    }
  }

  const missingKeys = [];
  for (const key of requiredKeys) {
    const fromProcess = typeof env?.[key] === 'string' ? env[key].trim() : '';
    const fromDotEnv = dotEnvEntries.get(key) || '';
    const resolved = fromProcess || fromDotEnv;
    if (!resolved || PLACEHOLDER_VALUE_RE.test(resolved)) {
      missingKeys.push(key);
    }
  }

  if (missingKeys.length === 0) {
    return { ok: true, skipped: false, missingKeys: [], envFileExists, message: '' };
  }

  const remediation = envFileExists
    ? `Set ${missingKeys.join(', ')} in .env or export them in your shell / CI secrets.`
    : `Copy .env.example to .env (\`cp .env.example .env\`) and set ${missingKeys.join(', ')}, or export them in your shell / CI secrets.`;
  const message =
    `❌ Env preflight failed: missing required environment variable(s) declared in .env.example: ${missingKeys.join(', ')}\n` +
    `   Remediation: ${remediation}`;

  return {
    ok: false,
    skipped: false,
    missingKeys,
    envFileExists,
    remediation,
    message,
  };
}

/**
 * Formats static stage failure output without truncating `audit:solid` violation lists
 * in normal mode, while providing a clear count + pointer in compact mode (#144).
 */
export function extractStaticStageOutput(stageName, combinedText, { compact = false } = {}) {
  const combined = String(combinedText || '').trim();
  if (!combined) return '';
  const errIdx = combined.indexOf('❌');
  const relevant = errIdx >= 0 ? combined.slice(errIdx) : combined;

  if (stageName === 'auditSolid') {
    if (!compact) return relevant;
    const lines = relevant.split(/\r?\n/);
    const maxLines = 25;
    if (lines.length <= maxLines) return relevant;
    const omitted = lines.length - maxLines;
    return [
      ...lines.slice(0, maxLines),
      `... (+${omitted} more line(s) omitted; run 'npm run audit:solid' for the full violation list)`,
    ].join('\n');
  }

  return errIdx >= 0 ? combined.slice(errIdx, errIdx + 2000) : combined.slice(-2000);
}

/**
 * Extracts concise root-cause lines for `--loop --compact` when `finalVerify` fails (#144).
 */
export function formatFinalVerifyFailureCompact(finalVerify, { maxErrorLines = 3 } = {}) {
  if (!finalVerify || finalVerify.ok) return '';
  const stage = finalVerify.failedStage?.stage || 'unknown';
  const raw = String(finalVerify.failedStage?.output || '').trim();
  const allLines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const prioritized = allLines.filter(
    (l) => l.includes('❌') || /error TS\d+|\[[A-Z][^\]]+\]|Missing required|Remediation:/i.test(l)
  );
  const chosen = (prioritized.length > 0 ? prioritized : allLines)
    .slice(0, maxErrorLines)
    .map((l) => (l.length > 180 ? `${l.slice(0, 177)}...` : l));

  const lines = [`VERIFY | stage:${stage} | status:fail`];
  for (const errLine of chosen) {
    lines.push(`ERR    | ${errLine}`);
  }
  return lines.join('\n');
}
