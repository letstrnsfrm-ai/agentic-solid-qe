#!/usr/bin/env node
/**
 * First-class Failure Triage & Defect Discovery CLI (`npx cortex triage`).
 *
 * Bridges the mental-model gap where consumers treat `heal` as selector-only:
 *   1. `--scaffold-defect "<title>"` writes a structured `defects/DEFECT-<date>-<slug>.md`
 *      for functional bugs, UI/API mismatches, validation regressions, or NFR anomalies,
 *      and prints the traceability link for `test.fail()` (recommended live probe) / `test.skip()` / `test.fixme()`.
 *   2. Default mode runs dry-run live triage via `scripts/heal-drift.mjs` to separate
 *      App/NFR Bugs (-> defects/) from Data/Auth Drift from Locator Drift.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ingestRuntimeAnomalies, recordDomainContradiction } from './domain-learning/feedback-loop.mjs';
import { readSafeWorkspaceJson } from './domain-learning/secret-guard.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPTS_DIR = path.resolve(__dirname, '..');

const VALID_KINDS = new Set(['functional', 'nfr', 'ui-api-mismatch', 'validation', 'security', 'performance', 'a11y']);

export function slugifyDefectTitle(title) {
  const slug = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'anomaly';
}

export function parseTriageArgs(argv) {
  const opts = {
    help: false,
    scaffoldDefect: '',
    dispute: '',
    fromAnomalies: '',
    entity: '',
    route: '',
    invariant: '',
    kind: 'functional',
    spec: '',
    expected: '',
    actual: '',
    evidence: '',
    outDir: 'defects',
    json: false,
    passthrough: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--json') {
      opts.json = true;
      opts.passthrough.push(arg);
    } else if (arg === '--scaffold-defect' && argv[i + 1]) {
      opts.scaffoldDefect = argv[++i];
    } else if (arg === '--dispute' && argv[i + 1]) {
      opts.dispute = argv[++i];
    } else if (arg === '--from-anomalies' && argv[i + 1]) {
      opts.fromAnomalies = argv[++i];
    } else if (arg === '--entity' && argv[i + 1]) {
      opts.entity = argv[++i];
    } else if (arg === '--route' && argv[i + 1]) {
      opts.route = argv[++i];
    } else if (arg === '--invariant' && argv[i + 1]) {
      opts.invariant = argv[++i];
    } else if (arg === '--kind' && argv[i + 1]) {
      opts.kind = argv[++i].toLowerCase();
    } else if (arg === '--spec' && argv[i + 1]) {
      opts.spec = argv[++i];
    } else if (arg === '--expected' && argv[i + 1]) {
      opts.expected = argv[++i];
    } else if (arg === '--actual' && argv[i + 1]) {
      opts.actual = argv[++i];
    } else if (arg === '--evidence' && argv[i + 1]) {
      opts.evidence = argv[++i];
    } else if (arg === '--out-dir' && argv[i + 1]) {
      opts.outDir = argv[++i];
    } else {
      opts.passthrough.push(arg);
    }
  }
  return opts;
}

export function scaffoldDefectReport({
  rootDir = process.cwd(),
  title,
  kind = 'functional',
  spec = '',
  expected = '',
  actual = '',
  evidence = '',
  outDir = 'defects',
  dateStamp,
}) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    throw new Error('Missing defect title. Pass `--scaffold-defect "<concise defect title>"`.');
  }

  const normalizedKind = VALID_KINDS.has(kind) ? kind : 'functional';
  const resolvedRoot = path.resolve(rootDir);
  const targetDir = path.resolve(resolvedRoot, outDir);
  if (targetDir !== resolvedRoot && !targetDir.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`Security Error: Refusing to write defect outside project root ('${outDir}').`);
  }

  const stamp = dateStamp || new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const slug = slugifyDefectTitle(cleanTitle);
  const fileName = `DEFECT-${stamp}-${slug}.md`;
  const absPath = path.join(targetDir, fileName);
  const relPath = path.relative(resolvedRoot, absPath).replace(/\\/g, '/');

  fs.mkdirSync(targetDir, { recursive: true });

  const body = `# ${fileName.replace(/\.md$/, '')}: ${cleanTitle}

- **Category:** \`${normalizedKind}\`
- **Status:** Open (Triaged via \`npx cortex triage\`)
- **Detected:** ${new Date().toISOString().slice(0, 10)}
- **Affected Spec:** ${spec ? `\`${spec}\`` : '_TBD (link failing or skipped spec)_'}

## Summary
${cleanTitle}

## Expected Behavior
${expected || '_Describe expected functional, API, validation, or NFR oracle behavior._'}

## Actual Behavior
${actual || '_Describe observed UI/API/runtime behavior (include exact counts, messages, or HTTP status)._'}

## Evidence & Triage Notes
${evidence || '_Attach annotated screenshot (`defects/evidence.png`), `runtime-anomalies.json`, or live probe output._'}

## Spec Traceability Link
Add this comment directly above any linked \`test.fail()\` (recommended live defect probe — stays active and turns red once the bug is fixed), \`test.skip()\`, or \`test.fixme()\`:
\`\`\`ts
// See ${relPath}
test.fail(); // Preferred over test.skip()/test.fixme() so CI alerts when the defect is resolved
\`\`\`
`;

  fs.writeFileSync(absPath, body, 'utf8');
  return { absPath, relPath, fileName };
}

function printHelp() {
  console.log(`Usage: npx cortex triage [options]

Live Failure Triage & Defect Discovery (App/NFR Bug -> defects/ vs. Data/Auth Drift vs. Locator Drift)

Options:
  --scaffold-defect "<title>"   Create a structured defects/DEFECT-<date>-<slug>.md report
  --dispute "<claim>"           Record a Day-2 domain contradiction into .agents/domain/hypotheses.json
  --from-anomalies <path>       Ingest runtime-anomalies.json into domain hypotheses
  --record-contradiction        Persist heal-drift semantic mismatch into hypotheses.json
  --entity <Entity>             Target ontology entity for --dispute
  --route </path>               Target route for --dispute
  --invariant <inv-id>          Target invariant ID for --dispute
  --kind <category>             functional | ui-api-mismatch | validation | nfr | security | performance | a11y
  --spec <path>                 Affected spec path (e.g. tests/recruitment/recruitment.spec.ts)
  --expected "<text>"           Expected behavior / oracle
  --actual "<text>"             Observed actual behavior
  --evidence "<note>"           Probe output, screenshot path, or runtime-anomalies.json note
  -h, --help                    Show this help message

Without flags above, runs dry-run failure triage via scripts/heal-drift.mjs.`);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const opts = parseTriageArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (opts.dispute) {
    const res = recordDomainContradiction(process.cwd(), {
      source: 'triage',
      category: opts.kind === 'functional' ? 'app-regression' : opts.kind,
      specPath: opts.spec,
      route: opts.route,
      entity: opts.entity,
      invariantId: opts.invariant,
      expected: opts.expected || opts.dispute,
      actual: opts.actual,
      evidence: opts.evidence ? [opts.evidence] : [],
    });
    if (!res.ok) {
      console.error((res.errors || ['Failed to record contradiction']).join('\n'));
      process.exit(1);
    }
    console.log(opts.json ? JSON.stringify(res, null, 2) : res.compactText);
    process.exit(0);
  }

  if (opts.fromAnomalies) {
    const loaded = readSafeWorkspaceJson(process.cwd(), opts.fromAnomalies);
    if (!loaded.exists || loaded.parseError) {
      console.error(`❌ ${loaded.parseError || `Anomalies file not found: '${opts.fromAnomalies}'.`}`);
      process.exit(1);
    }
    const res = ingestRuntimeAnomalies(process.cwd(), loaded.data, { record: true });
    console.log(opts.json ? JSON.stringify(res, null, 2) : res.compactText);
    process.exit(0);
  }

  if (opts.scaffoldDefect) {
    const created = scaffoldDefectReport({
      rootDir: process.cwd(),
      title: opts.scaffoldDefect,
      kind: opts.kind,
      spec: opts.spec,
      expected: opts.expected,
      actual: opts.actual,
      evidence: opts.evidence,
      outDir: opts.outDir,
    });
    console.log(`🐞 Created defect report: ${created.relPath}`);
    console.log(`🔗 Link in test.fail() / test.skip() / test.fixme() spec: // See ${created.relPath}`);
    process.exit(0);
  }

  console.log('🔎 Running live failure triage (App/NFR Bug -> defects/ vs. Data/Auth Drift vs. Locator Drift)...');
  const healScript = path.join(SCRIPTS_DIR, 'heal-drift.mjs');
  const res = spawnSync(process.execPath, [healScript, ...opts.passthrough], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
  process.exit(res.status ?? 1);
}
