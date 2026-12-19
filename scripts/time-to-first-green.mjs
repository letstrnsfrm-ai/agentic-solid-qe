#!/usr/bin/env node
/**
 * Time-to-first-green measurement.
 *
 * Adoption bottleneck: how long from `init` to a first passing, meaningful
 * test? Record markers as you go, then report:
 *
 *   node scripts/time-to-first-green.mjs --mark initStart
 *   npx cortex init            # (whatever your init command is)
 *   node scripts/time-to-first-green.mjs --mark initDone
 *   node scripts/time-to-first-green.mjs --mark firstTestStart
 *   npm run verify:fast        # first green run
 *   node scripts/time-to-first-green.mjs --mark firstGreen
 *   node scripts/time-to-first-green.mjs --report
 *
 * Markers are epoch-ms timestamps in a small JSON file (default
 * .exploratory/time-to-first-green.json, override with --file <path>).
 * This script runs no other commands and touches no network.
 */
import fs from 'node:fs';
import path from 'node:path';
import { summarizeTimeToFirstGreen } from './lib/effectiveness-metrics.mjs';

const EVENTS = ['initStart', 'initDone', 'firstTestStart', 'firstGreen'];
const USAGE = 'Usage: --mark <initStart|initDone|firstTestStart|firstGreen> | --report [--file <path>]';

function parseArgs(argv) {
  const parsed = { file: '.exploratory/time-to-first-green.json', mark: null, report: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' || arg.startsWith('--file=')) {
      const value = arg === '--file' ? argv[i + 1] : arg.slice('--file='.length);
      if (!value) return { error: '--file requires a path value' };
      parsed.file = value;
      if (arg === '--file') i += 1;
    } else if (arg === '--mark' || arg.startsWith('--mark=')) {
      const value = arg === '--mark' ? argv[i + 1] : arg.slice('--mark='.length);
      if (!value) return { error: '--mark requires an event value' };
      parsed.mark = value;
      if (arg === '--mark') i += 1;
    } else if (arg === '--report') {
      parsed.report = true;
    } else {
      return { error: `unknown argument ${arg}` };
    }
  }
  return parsed;
}

const args = parseArgs(process.argv.slice(2));
if (args.error) {
  console.error(`${args.error}\n${USAGE}`);
  process.exit(2);
}
const { file } = args;

function readEvents() {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

if (args.mark !== null) {
  const event = args.mark;
  if (!EVENTS.includes(event)) {
    console.error(`Unknown event "${event}". Expected one of: ${EVENTS.join(', ')}`);
    process.exit(2);
  }
  const events = readEvents();
  events[event] = Date.now();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(events, null, 2) + '\n', 'utf8');
  console.log(`Recorded ${event} in ${file}`);
} else if (args.report) {
  const summary = summarizeTimeToFirstGreen(readEvents());
  const fmt = (ms) => (ms === null ? 'n/a (not recorded)' : `${(ms / 1000).toFixed(1)}s`);
  console.log(`Init:              ${fmt(summary.initMs)}`);
  console.log(`First test run:    ${fmt(summary.firstTestMs)}`);
  console.log(`Time to first green: ${fmt(summary.totalMs)}`);
  for (const warning of summary.warnings) console.log(`- ${warning}`);
} else {
  console.error(USAGE);
  process.exit(2);
}
