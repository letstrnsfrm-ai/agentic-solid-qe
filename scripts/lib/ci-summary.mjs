#!/usr/bin/env node
/**
 * PR Teammate Markdown Summary CLI (`cortex ci-summary`).
 * Combines `analyzeCoverage()` (functional + NFR coverage matrix, ontology gaps,
 * open defects) with `reports/.coverage-state.json` (runtime anomalies & NFR annotations)
 * to emit a concise GFM summary for PRs and `$GITHUB_STEP_SUMMARY`.
 * Pure Node.js ESM, zero runtime dependencies.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeCoverage } from '../analyze-coverage.mjs';
import { readRuntimeCoverageState } from './coverage-matrix.mjs';
import { renderTestDepthMarkdown } from './test-depth-planner.mjs';
import { parsePlaywrightJsonResults } from './verify-flake-telemetry.mjs';
import { normalizeNfrAnnotations, normalizeRuntimeAnomalies } from './nfr-map-panel.mjs';
import { summarizeCliTokenUsage, renderTokenTelemetryMarkdown } from './token-telemetry.mjs';

const PROTECTED_TOP_LEVEL = new Set(['.git', 'node_modules', 'scripts', 'src', 'package.json', 'tsconfig.json']);
const STATUS_ICONS = {
  'verified-passing': '✅',
  failing: '❌',
  skipped: '⏭️',
  unverified: '🟡',
  uncovered: '⬜',
};

function escMdCell(value, maxLen = 140) {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLen)
    .replace(/\|/g, '&#124;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isSymlinkPath(p) {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

function assertSafeOutPath(rootDir, outArg) {
  const resolvedRoot = path.resolve(rootDir);
  if (!outArg || typeof outArg !== 'string') {
    throw new Error('Missing value for --out <path>.');
  }
  const resolvedOut = path.resolve(resolvedRoot, outArg);
  const rel = path.relative(resolvedRoot, resolvedOut);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security Error: Refusing to write --out outside workspace: ${outArg}`);
  }
  const topSegment = rel.split(/[\\/]/)[0];
  if (PROTECTED_TOP_LEVEL.has(topSegment)) {
    throw new Error(`Security Error: Refusing to write --out into protected path: ${rel}`);
  }
  let cur = resolvedOut;
  let nearestExisting = null;
  while (cur !== resolvedRoot) {
    if (isSymlinkPath(cur)) {
      throw new Error(`Security Error: Refusing to follow symbolic link at --out: ${cur}`);
    }
    if (!nearestExisting && fs.existsSync(cur)) {
      nearestExisting = cur;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (nearestExisting) {
    const realRoot = fs.realpathSync(resolvedRoot);
    const realAncestor = fs.realpathSync(nearestExisting);
    const realRel = path.relative(realRoot, realAncestor);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error(`Security Error: Refusing to write --out outside workspace: ${outArg}`);
    }
  }
  return resolvedOut;
}

function appendToStepSummary(markdown, rootDir = process.cwd()) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath || !summaryPath.trim()) return false;
  const resolved = path.resolve(summaryPath.trim());
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTmp = path.resolve(os.tmpdir());
  const isInside = (base, target) => {
    const rel = path.relative(base, target);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  let stopBoundary = null;
  if (isInside(resolvedRoot, resolved)) stopBoundary = resolvedRoot;
  else if (isInside(resolvedTmp, resolved)) stopBoundary = resolvedTmp;

  const osTopSymlinks = new Set(['/tmp', '/var', '/etc']);
  let cur = resolved;
  let nearestExisting = null;
  while (cur !== stopBoundary) {
    if (!(stopBoundary === null && osTopSymlinks.has(cur)) && isSymlinkPath(cur)) {
      throw new Error(`Security Error: Refusing to write GITHUB_STEP_SUMMARY through symbolic link: ${cur}`);
    }
    if (!nearestExisting && fs.existsSync(cur)) {
      nearestExisting = cur;
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (stopBoundary && nearestExisting) {
    const realBase = fs.realpathSync(stopBoundary);
    const realAncestor = fs.realpathSync(nearestExisting);
    const realRel = path.relative(realBase, realAncestor);
    if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
      throw new Error(`Security Error: Refusing to write GITHUB_STEP_SUMMARY outside ${stopBoundary}: ${resolved}`);
    }
  }
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.appendFileSync(resolved, `${markdown.trimEnd()}\n\n`, 'utf8');
  return true;
}

/**
 * Builds the structured CI Teammate Summary object.
 */
export function buildCiSummary(rootDir = process.cwd(), { squad = null } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const report = analyzeCoverage(resolvedRoot, { squad, full: true, writeGraph: false });
  const runtimeState = readRuntimeCoverageState(resolvedRoot) || {};
  const runtimeAnomalies = normalizeRuntimeAnomalies(runtimeState.runtimeAnomalies);
  const nfrAnnotations = normalizeNfrAnnotations(runtimeState.nfrAnnotations);

  const specs = Array.isArray(report.automatedSpecs) ? report.automatedSpecs : [];
  const openDefects = Array.isArray(report.openDefects) ? report.openDefects : [];
  const uncoveredShards = Array.isArray(report.uncoveredShards) ? report.uncoveredShards : [];
  const uncompiledTapes = Array.isArray(report.uncompiledTapes) ? report.uncompiledTapes : [];
  const matrix = report.coverageMatrix || { dimensions: [], rows: [], summary: {} };

  return {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    squad: squad || null,
    maturityStage: report.coverageMaturityStage || { stage: 0, name: 'Unknown', nextMilestone: '' },
    targetApp: report.targetApp || null,
    counts: {
      specs: specs.length,
      nfrSpecs: Number(report.nfrCoverage?.totalNfrSpecs || 0),
      uncoveredShards: uncoveredShards.length,
      uncompiledTapes: uncompiledTapes.length,
      openDefects: openDefects.length,
      runtimeAnomalies: runtimeAnomalies.length,
      nfrAnnotations: nfrAnnotations.length,
    },
    nfrCoverage: report.nfrCoverage || null,
    testDepth: report.testDepth || null,
    stability: parsePlaywrightJsonResults(path.join(resolvedRoot, 'playwright-report', 'results.json')),
    tokenTelemetry: summarizeCliTokenUsage(resolvedRoot),
    coverageMatrix: matrix,
    ontologyCoverage: report.ontologyCoverage || null,
    lastRun: runtimeState.lastRun || null,
    runtimeAnomalies,
    nfrAnnotations,
    openDefects,
    recommendedNextAction: String(report.recommendedNextAction || ''),
  };
}

/**
 * Renders the CI Teammate Summary as concise GitHub-Flavored Markdown.
 */
export function renderCiSummaryMarkdown(summary) {
  const lines = [];
  const stage = summary.maturityStage || { stage: 0, name: 'Unknown' };
  const c = summary.counts || {};
  const dims = Array.isArray(summary.coverageMatrix?.dimensions) && summary.coverageMatrix.dimensions.length
    ? summary.coverageMatrix.dimensions
    : ['functional', 'a11y', 'perf', 'security', 'visual', 'layout', 'resilience'];
  const byDim = summary.coverageMatrix?.summary?.byDimension || {};
  const rows = Array.isArray(summary.coverageMatrix?.rows) ? summary.coverageMatrix.rows : [];

  lines.push('## 🤖 Agentic-SOLID-QE — PR Teammate Summary');
  lines.push('');
  lines.push(
    `**Maturity:** Stage ${Number(stage.stage) || 0} (${escMdCell(stage.name, 80)}) · ` +
    `**Specs:** ${Number(c.specs) || 0} (${Number(c.nfrSpecs) || 0} NFR) · ` +
    `**Open Defects:** ${Number(c.openDefects) || 0} · ` +
    `**Runtime Anomalies:** ${Number(c.runtimeAnomalies) || 0} · ` +
    `**NFR Warnings:** ${Number(c.nfrAnnotations) || 0}`
  );
  if (summary.squad) lines.push(`**Squad Scope:** \`${escMdCell(summary.squad, 60)}\``);
  lines.push('');

  lines.push('### Coverage Matrix (Functional & Non-Functional)');
  lines.push('');
  lines.push('| Dimension | Covered | Verified Passing | Failing | Unverified |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const dim of dims) {
    const d = byDim[dim] || { covered: 0, total: 0, verifiedPassing: 0, failing: 0, unverified: 0 };
    lines.push(
      `| \`${escMdCell(dim, 32)}\` | ${Number(d.covered) || 0}/${Number(d.total) || 0} | ${Number(d.verifiedPassing) || 0} | ${Number(d.failing) || 0} | ${Number(d.unverified) || 0} |`
    );
  }
  lines.push('');

  if (summary.testDepth) lines.push(...renderTestDepthMarkdown(summary.testDepth));

  if (rows.length > 0) {
    const maxRows = 20;
    lines.push('### Per-Shard / Entity Matrix');
    lines.push('');
    lines.push(`| Target | ${dims.map((d) => escMdCell(d, 20)).join(' | ')} |`);
    lines.push(`|---|${dims.map(() => ':---:').join('|')}|`);
    for (const row of rows.slice(0, maxRows)) {
      const cells = dims.map((d) => STATUS_ICONS[row.cells?.[d]?.status] || '⬜');
      lines.push(`| ${escMdCell(row.label || row.id, 80)} | ${cells.join(' | ')} |`);
    }
    if (rows.length > maxRows) {
      lines.push('');
      lines.push(`_...and ${rows.length - maxRows} additional row(s) omitted._`);
    }
    lines.push('');
    lines.push('_Legend: ✅ verified passing · ❌ failing · 🟡 unverified · ⏭️ skipped · ⬜ uncovered_');
    lines.push('');
  }

  if (summary.ontologyCoverage?.summary) {
    const os = summary.ontologyCoverage.summary;
    const gaps = Array.isArray(summary.ontologyCoverage.topGaps) ? summary.ontologyCoverage.topGaps : [];
    lines.push('### Ontology Coverage & Gaps');
    lines.push('');
    lines.push(
      `- **Entities:** ${Number(os.coveredEntities) || 0}/${Number(os.entities) || 0} · ` +
      `**Transitions:** ${Number(os.coveredTransitions) || 0}/${Number(os.transitions) || 0} · ` +
      `**Invariants:** ${Number(os.coveredInvariants) || 0}/${Number(os.invariants) || 0}`
    );
    for (const g of gaps.slice(0, 8)) {
      lines.push(`- [${escMdCell(g.priority || 'gap', 16)}] **${escMdCell(g.entity || g.target, 60)}** — ${escMdCell(g.summary || g.kind, 140)}`);
    }
    lines.push('');
  }

  const anoms = Array.isArray(summary.runtimeAnomalies) ? summary.runtimeAnomalies : [];
  const anns = Array.isArray(summary.nfrAnnotations) ? summary.nfrAnnotations : [];
  lines.push('### Runtime Anomalies & NFR Signals');
  lines.push('');
  if (anoms.length === 0 && anns.length === 0) {
    lines.push('- Clean: zero runtime anomalies or NFR warnings recorded in `reports/.coverage-state.json`.');
  } else {
    if (anoms.length > 0) {
      lines.push('| Kind | Spec | Test | Status | Message |');
      lines.push('|---|---|---|---:|---|');
      for (const a of anoms.slice(0, 10)) {
        lines.push(
          `| \`${escMdCell(a.kind, 32)}\` | \`${escMdCell(a.specFile, 64)}\` | ${escMdCell(a.testTitle, 64)} | ${a.status != null ? Number(a.status) : '—'} | ${escMdCell(a.message, 120)} |`
        );
      }
      if (anoms.length > 10) lines.push(`\n_...and ${anoms.length - 10} more runtime anomaly(ies)._`);
    }
    if (anns.length > 0) {
      lines.push('');
      for (const ann of anns.slice(0, 10)) {
        lines.push(`- \`${escMdCell(ann.type, 40)}\` (\`${escMdCell(ann.specFile, 64)}\`): ${escMdCell(ann.description, 140)}`);
      }
      if (anns.length > 10) lines.push(`- _...and ${anns.length - 10} more NFR annotation(s)._`);
    }
  }
  if (summary.stability) {
    const st = summary.stability;
    lines.push(
      `- **Stability:** ${st.passed}/${st.totalTests} passed · ${st.flaky} retry-flaky · ${st.guardedSkips} \`@guard-reason\` skip(s) (${st.guardSkipRatioPct}%)`
    );
    if (st.guardSkipAlert) {
      lines.push(
        `> ⚠️ **High Runtime Guard-Skip Ratio (${st.guardSkipRatioPct}% > 25%):** Shared environment data is mostly empty; re-seed fixtures via \`StateSeeder\`.`
      );
    }
  }
  lines.push('');

  const defects = Array.isArray(summary.openDefects) ? summary.openDefects : [];
  lines.push('### Open Defects');
  lines.push('');
  if (defects.length === 0) {
    lines.push('- None');
  } else {
    for (const d of defects.slice(0, 10)) lines.push(`- \`${escMdCell(d, 100)}\``);
    if (defects.length > 10) lines.push(`- _...and ${defects.length - 10} more defect(s)._`);
  }
  lines.push('');

  if (summary.tokenTelemetry?.calls > 0) {
    lines.push(renderTokenTelemetryMarkdown(summary.tokenTelemetry));
  }

  if (summary.recommendedNextAction) {
    lines.push('### Recommended Next Action');
    lines.push('');
    lines.push(`> ${escMdCell(summary.recommendedNextAction, 260)}`);
    lines.push('');
  }

  return lines.join('\n');
}

function parseCliArgs(argv) {
  const opts = { help: false, root: process.cwd(), squad: null, json: false, out: null, stepSummary: false };
  const requireVal = (flag, val) => {
    if (!val || val.startsWith('-')) throw new Error(`Missing or invalid value for ${flag}.`);
    return val;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--step-summary') opts.stepSummary = true;
    else if (a === '--root') opts.root = requireVal('--root', argv[++i]);
    else if (a.startsWith('--root=')) opts.root = requireVal('--root', a.slice('--root='.length));
    else if (a === '--squad') opts.squad = requireVal('--squad', argv[++i]);
    else if (a.startsWith('--squad=')) opts.squad = requireVal('--squad', a.slice('--squad='.length));
    else if (a === '--out') opts.out = requireVal('--out', argv[++i]);
    else if (a.startsWith('--out=')) opts.out = requireVal('--out', a.slice('--out='.length));
  }
  if (opts.squad && !/^[a-z0-9-]+$/.test(opts.squad)) {
    throw new Error(`Invalid --squad value "${opts.squad}". Use lowercase letters, digits, and hyphens only.`);
  }
  return opts;
}

function printHelp() {
  console.log(`
Usage: npx cortex ci-summary [options]

Generate a concise PR Teammate Markdown summary (functional + NFR coverage matrix,
ontology gaps, runtime anomalies, NFR annotations, and open defects).

Options:
  --root <dir>      Target workspace root directory (default: cwd)
  --squad <id>      Filter coverage summary to a specific federated squad
  --json            Output structured JSON instead of Markdown
  --out <path>      Write output safely inside the workspace (e.g. reports/ci-summary.md)
  --step-summary    Append Markdown summary to $GITHUB_STEP_SUMMARY when set
  -h, --help        Show this help message
`.trim());
}

const isMain = (() => {
  try {
    return process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
    const summary = buildCiSummary(opts.root, { squad: opts.squad });
    const markdown = renderCiSummaryMarkdown(summary);
    const output = opts.json ? `${JSON.stringify(summary, null, 2)}\n` : markdown;

    if (opts.out) {
      const safeOut = assertSafeOutPath(opts.root, opts.out);
      fs.mkdirSync(path.dirname(safeOut), { recursive: true });
      fs.writeFileSync(safeOut, output, 'utf8');
    }
    if (opts.stepSummary) {
      appendToStepSummary(markdown, opts.root);
    }
    process.stdout.write(output.endsWith('\n') ? output : `${output}\n`);
  } catch (err) {
    console.error(`❌ ci-summary failed: ${err.message}`);
    process.exit(1);
  }
}
