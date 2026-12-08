/**
 * Passive CLI Token Telemetry Ledger (`scripts/lib/token-telemetry.mjs`).
 *
 * Appends lightweight, zero-secret operational metrics to
 * `.exploratory/telemetry/token-usage.jsonl` whenever core `cortex` CLIs run,
 * and summarizes session/workspace token ROI for `cortex status`, `ci-summary.mjs`,
 * and `report-cloud.mjs`.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { estimateTokens } from './cli-output.mjs';

export const TELEMETRY_REL_PATH = '.exploratory/telemetry/token-usage.jsonl';
const MAX_LEDGER_BYTES = 2 * 1024 * 1024;

function resolveLedgerPath(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const full = path.resolve(resolvedRoot, TELEMETRY_REL_PATH);
  const rel = path.relative(resolvedRoot, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

/**
 * Appends a single CLI invocation entry to `.exploratory/telemetry/token-usage.jsonl`.
 * Never throws or blocks CLI execution; disabled when `CORTEX_TELEMETRY=0`.
 */
export function recordCliTokenUsage(
  rootDir,
  { command = 'cortex', subcommand = '', stdoutText = '', durationMs = 0, outcome = 'ok', meta = null } = {}
) {
  if (process.env.CORTEX_TELEMETRY === '0') return null;
  const full = resolveLedgerPath(rootDir);
  if (!full) return null;
  try {
    if (fs.existsSync(full)) {
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink() || st.size > MAX_LEDGER_BYTES) return null;
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const entry = {
      ts: new Date().toISOString(),
      command: String(command || 'cortex').slice(0, 48),
      ...(subcommand ? { subcommand: String(subcommand).slice(0, 48) } : {}),
      stdoutTokens: estimateTokens(stdoutText),
      durationMs: Math.max(0, Math.round(Number(durationMs) || 0)),
      outcome: String(outcome || 'ok').slice(0, 24),
      ...(meta && typeof meta === 'object' ? { meta } : {}),
    };
    fs.appendFileSync(full, JSON.stringify(entry) + '\n', 'utf8');
    return entry;
  } catch {
    return null;
  }
}

/**
 * Reads and aggregates `.exploratory/telemetry/token-usage.jsonl` into a concise
 * ROI summary (total calls, total stdout tokens, average tokens/call, per-command breakdown).
 */
export function summarizeCliTokenUsage(rootDir = process.cwd(), { limit = 500 } = {}) {
  const full = resolveLedgerPath(rootDir);
  if (!full || !fs.existsSync(full)) {
    return { calls: 0, totalStdoutTokens: 0, avgTokensPerCall: 0, byCommand: {} };
  }
  try {
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_LEDGER_BYTES) {
      return { calls: 0, totalStdoutTokens: 0, avgTokensPerCall: 0, byCommand: {} };
    }
    const rawLines = fs.readFileSync(full, 'utf8').split(/\r?\n/).filter(Boolean).slice(-limit);
    let calls = 0;
    let totalStdoutTokens = 0;
    const byCommand = {};
    for (const line of rawLines) {
      let row;
      try {
        row = JSON.parse(line);
      } catch {
        continue;
      }
      const key = row.subcommand ? `${row.command}:${row.subcommand}` : row.command || 'cortex';
      const tok = Math.max(0, Number(row.stdoutTokens) || 0);
      calls += 1;
      totalStdoutTokens += tok;
      if (!byCommand[key]) byCommand[key] = { calls: 0, stdoutTokens: 0 };
      byCommand[key].calls += 1;
      byCommand[key].stdoutTokens += tok;
    }
    return {
      calls,
      totalStdoutTokens,
      avgTokensPerCall: calls > 0 ? Math.round(totalStdoutTokens / calls) : 0,
      byCommand,
    };
  } catch {
    return { calls: 0, totalStdoutTokens: 0, avgTokensPerCall: 0, byCommand: {} };
  }
}

/**
 * Formats a compact 1-line summary for `cortex status` / `orchestrate --compact`.
 */
export function formatCompactTokenTelemetry(summary) {
  if (!summary || !summary.calls) return '';
  return `TOKENS | calls:${summary.calls} | total:${summary.totalStdoutTokens} tok | avg:${summary.avgTokensPerCall} tok/call`;
}

/**
 * Renders a concise GFM section for `ci-summary.mjs` when CLI token telemetry exists.
 */
export function renderTokenTelemetryMarkdown(summary) {
  if (!summary || !summary.calls) return '';
  const top = Object.entries(summary.byCommand || {})
    .sort((a, b) => b[1].stdoutTokens - a[1].stdoutTokens)
    .slice(0, 5)
    .map(([cmd, v]) => `\`${cmd}\` (${v.calls}x, ~${v.stdoutTokens} tok)`)
    .join(', ');
  return [
    `### ⚡ CLI Token Efficiency Telemetry`,
    `- **Recorded Calls:** ${summary.calls} | **Total CLI Output:** ~${summary.totalStdoutTokens} tok | **Avg:** ~${summary.avgTokensPerCall} tok/call`,
    ...(top ? [`- **Top Commands:** ${top}`] : []),
    '',
  ].join('\n');
}
