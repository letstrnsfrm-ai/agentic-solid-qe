#!/usr/bin/env node
/**
 * Effectiveness report CLI.
 *
 * Usage:
 *   node scripts/effectiveness-report.mjs <runs.json> [--title "My study"]
 *
 * Input JSON: { "runs": [ { "tests": 101, "passed": 86, "failed": 13,
 *   "skipped": 2, "defectsFound": 1, "falseGreens": 0 }, ... ] }
 *
 * Prints a Markdown report (defect yield, false-green rate, pass rate).
 * Missing fields are reported as data gaps, never defaulted to zero.
 */
import fs from 'node:fs';
import { computeEffectiveness, formatEffectivenessReport } from './lib/effectiveness-metrics.mjs';

const USAGE = 'Usage: node scripts/effectiveness-report.mjs <runs.json> [--title "My study"]';

function parseArgs(argv) {
  let file = null;
  let title = 'Effectiveness report';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--title' || arg.startsWith('--title=')) {
      const value = arg === '--title' ? argv[i + 1] : arg.slice('--title='.length);
      if (!value) return { error: '--title requires a value' };
      title = value;
      if (arg === '--title') i += 1;
    } else if (arg.startsWith('--')) {
      return { error: `unknown flag ${arg}` };
    } else if (file === null) {
      file = arg;
    } else {
      return { error: `unexpected extra argument ${arg}` };
    }
  }
  if (!file) return { error: 'missing <runs.json>' };
  return { file, title };
}

const parsed = parseArgs(process.argv.slice(2));
if (parsed.error) {
  console.error(`${parsed.error}\n${USAGE}`);
  process.exit(2);
}
const { file, title } = parsed;

let input;
try {
  input = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (err) {
  console.error(`Cannot read runs JSON from ${file}: ${err.message}`);
  process.exit(2);
}

process.stdout.write(formatEffectivenessReport(computeEffectiveness(input), title));
