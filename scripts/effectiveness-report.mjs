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

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const titleIdx = args.indexOf('--title');
const title = titleIdx >= 0 ? args[titleIdx + 1] : 'Effectiveness report';

if (!file) {
  console.error('Usage: node scripts/effectiveness-report.mjs <runs.json> [--title "My study"]');
  process.exit(2);
}

let input;
try {
  input = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (err) {
  console.error(`Cannot read runs JSON from ${file}: ${err.message}`);
  process.exit(2);
}

process.stdout.write(formatEffectivenessReport(computeEffectiveness(input), title));
