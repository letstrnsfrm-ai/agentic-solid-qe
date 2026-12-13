/**
 * Structured Multi-Agent CLI Parsing, Diff Scoping, and Output Formatting
 * for `scripts/audit-solid.mjs` (`scripts/lib/audit-cli-format.mjs`).
 *
 * Supports:
 *   - `--squad <name>`
 *   - `--json` (machine-readable `{ ok, summary, violations, warnings, suppressedCount }`)
 *   - `--changed` (scope findings to git-modified / untracked files vs HEAD)
 *   - `--files a.ts,b.ts` (scope findings to explicit repo-relative paths)
 *   - `--compact` (group by `[Rule Name]` so truncation never hides distinct rules)
 *
 * Pure Node.js ESM, zero runtime dependencies.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Parses CLI flags passed to `scripts/audit-solid.mjs`.
 */
export function parseAuditCliArgs(argv) {
  let filterSquad = null;
  let json = false;
  let compact = false;
  let changedOnly = false;
  const explicitFiles = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--squad' && argv[i + 1]) {
      filterSquad = argv[++i].trim().toLowerCase();
    } else if (arg.startsWith('--squad=')) {
      filterSquad = arg.slice('--squad='.length).trim().toLowerCase();
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--compact') {
      compact = true;
    } else if (arg === '--changed') {
      changedOnly = true;
    } else if (arg === '--files' && argv[i + 1]) {
      for (const f of argv[++i].split(',')) {
        const clean = f.trim().replace(/\\/g, '/').replace(/^\.\//, '');
        if (clean) explicitFiles.push(clean);
      }
    } else if (arg.startsWith('--files=')) {
      for (const f of arg.slice('--files='.length).split(',')) {
        const clean = f.trim().replace(/\\/g, '/').replace(/^\.\//, '');
        if (clean) explicitFiles.push(clean);
      }
    }
  }

  return { filterSquad, json, compact, changedOnly, explicitFiles };
}

/**
 * Returns a `Set<string>` of repo-relative paths modified vs `HEAD` or untracked.
 * Returns an empty Set when not inside a git repo or when git is unavailable.
 */
export function getGitChangedFiles(rootDir) {
  const changed = new Set();
  if (!fs.existsSync(path.join(rootDir, '.git'))) return changed;

  const queries = [
    ['diff', '--name-only', 'HEAD'],
    ['diff', '--name-only', '--cached'],
    ['ls-files', '--others', '--exclude-standard'],
  ];
  for (const gitArgs of queries) {
    try {
      const res = spawnSync('git', gitArgs, { cwd: rootDir, encoding: 'utf8', timeout: 5000 });
      if (res.status === 0 && res.stdout) {
        for (const line of res.stdout.split(/\r?\n/)) {
          const clean = line.trim().replace(/\\/g, '/');
          if (clean) changed.add(clean);
        }
      }
    } catch {
      /* ignore git errors */
    }
  }
  return changed;
}

/**
 * Parses a finding string `[Rule Name] path:line ... | Fix: ...` into a structured object.
 */
export function parseFindingRecord(rawMessage, severity = 'violation') {
  const text = String(rawMessage || '').trim();
  const ruleMatch = text.match(/^\[([^\]]+)\]\s*(.*)$/);
  const rule = ruleMatch ? ruleMatch[1].trim() : 'General';
  const body = ruleMatch ? ruleMatch[2].trim() : text;

  const fixSplit = body.split(/\s*\|\s*Fix:\s*/i);
  const message = fixSplit[0].trim();
  const fix = fixSplit.length > 1 ? fixSplit.slice(1).join(' | Fix: ').trim() : null;

  const locMatch = message.match(/(?:^|\s)((?:src|tests|\.agents|\.github|\.exploratory|defects|scripts|playwright\.config\.ts|package\.json|AGENTS\.md|CHANGELOG\.json|README\.md)[^\s:;,)'"]*)(?::(\d+))?/);
  const file = locMatch ? locMatch[1] : null;
  const line = locMatch && locMatch[2] ? Number(locMatch[2]) : null;

  return { rule, severity, file, line, message, ...(fix ? { fix } : {}) };
}

/**
 * Filters a list of finding strings to only those referencing files in `targetFilesSet`.
 */
export function filterFindingsByFiles(findings, targetFilesSet) {
  if (!targetFilesSet || targetFilesSet.size === 0) return findings;
  return findings.filter((msg) => {
    const rec = parseFindingRecord(msg);
    if (!rec.file) return false;
    return targetFilesSet.has(rec.file);
  });
}

/**
 * Groups findings by `[Rule Name]` for compact multi-agent output so truncation
 * never hides distinct rule categories.
 */
export function formatCompactGroupedFindings(findings, { maxPerRule = 3 } = {}) {
  const byRule = new Map();
  for (const f of findings) {
    const rec = parseFindingRecord(f);
    const list = byRule.get(rec.rule) || [];
    list.push(f);
    byRule.set(rec.rule, list);
  }
  const lines = [];
  for (const [rule, items] of byRule.entries()) {
    lines.push(`  [${rule}] (${items.length} finding${items.length === 1 ? '' : 's'}):`);
    const shown = items.slice(0, maxPerRule);
    for (const item of shown) {
      lines.push(`    - ${item.replace(/^\[[^\]]+\]\s*/, '')}`);
    }
    if (items.length > maxPerRule) {
      lines.push(`    - (+${items.length - maxPerRule} more [${rule}] finding(s); run 'npm run audit:solid' for full list)`);
    }
  }
  return lines.join('\n');
}

/**
 * Emits final audit output (JSON, compact grouped, or standard human-readable)
 * and exits with code 1 when violations exist.
 */
export function emitAuditResult({
  violations,
  warnings,
  suppressed,
  summaryText,
  cliOpts,
}) {
  if (cliOpts.json) {
    const payload = {
      ok: violations.length === 0,
      summary: summaryText,
      counts: {
        violations: violations.length,
        warnings: warnings.length,
        suppressed: suppressed.length,
      },
      violations: violations.map((v) => parseFindingRecord(v, 'violation')),
      warnings: warnings.map((w) => parseFindingRecord(w, 'warning')),
    };
    console.log(JSON.stringify(payload, null, 2));
    if (violations.length > 0) process.exit(1);
    return;
  }

  if (suppressed.length > 0) {
    console.log(
      `\nℹ️  Suppressed ${suppressed.length} reviewed finding(s) via inline/.audit-solid.json directives.`
    );
  }
  if (warnings.length > 0) {
    console.warn('\n⚠️  SOLID & Scale Hygiene Warnings:\n');
    if (cliOpts.compact) {
      console.warn(formatCompactGroupedFindings(warnings, { maxPerRule: 2 }));
    } else {
      for (const w of warnings) console.warn(`  - ${w}`);
    }
  }
  if (violations.length > 0) {
    console.error('\n❌ SOLID Architecture Audit Failed:\n');
    if (cliOpts.compact) {
      console.error(formatCompactGroupedFindings(violations, { maxPerRule: 3 }));
    } else {
      for (const v of violations) console.error(`  - ${v}`);
    }
    process.exit(1);
  }
  console.log(summaryText);
}
