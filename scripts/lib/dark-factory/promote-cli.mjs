#!/usr/bin/env node
/**
 * Cortex Shadow Suite Promotion CLI (`npx cortex promote`).
 *
 * Usage:
 *   npx cortex promote [--dry-run|--apply] [--spec <tests/x.spec.ts>] [--json]
 *   npx cortex promote --record <tests/x.spec.ts> --pass|--fail [--required 3] [--risk p0|p1|p2] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSoakLedger, promoteReadyShadowSpecs, recordShadowRun } from './shadow-promote.mjs';

const __filename = fileURLToPath(import.meta.url);

function getFlagVal(args, flag, fallback = '') {
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1]) return args[i + 1];
    if (args[i].startsWith(`${flag}=`)) return args[i].slice(flag.length + 1);
  }
  return fallback;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`
🚀 Cortex Shadow Suite Promotion CLI (npx cortex promote)

Usage:
  npx cortex promote [--dry-run|--apply] [--spec <path>] [--json]
  npx cortex promote --record <tests/x.spec.ts> --pass|--fail [--required 3] [--risk p0|p1|p2] [--json]
  npx cortex promote --status [--json]
`);
    process.exit(0);
  }

  const rootDir = process.cwd();
  const asJson = args.includes('--json');

  try {
    if (args.includes('--status')) {
      const ledger = loadSoakLedger(rootDir);
      if (asJson) console.log(JSON.stringify(ledger, null, 2));
      else {
        const entries = Object.values(ledger.specs);
        console.log(`SHADOW | tracked:${entries.length}`);
        for (const e of entries) {
          console.log(`  - ${e.specPath}: ${e.status} (${e.consecutivePasses}/${e.requiredPasses} passes, fails:${e.failures})`);
        }
      }
      process.exit(0);
    }

    const recordSpec = getFlagVal(args, '--record', '');
    if (recordSpec) {
      const passed = args.includes('--pass') && !args.includes('--fail');
      const requiredPasses = Number(getFlagVal(args, '--required', '3'));
      const riskTier = getFlagVal(args, '--risk', 'p1');
      const entry = recordShadowRun(rootDir, { specPath: recordSpec, passed, requiredPasses, riskTier });
      if (asJson) console.log(JSON.stringify(entry, null, 2));
      else console.log(`SHADOW | ${entry.specPath} -> ${entry.status} (${entry.consecutivePasses}/${entry.requiredPasses})`);
      process.exit(0);
    }

    const apply = args.includes('--apply');
    const specPath = getFlagVal(args, '--spec', '');
    const res = promoteReadyShadowSpecs(rootDir, { dryRun: !apply, specPath });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else {
      console.log(
        `${apply ? '🚀 Promoted' : '🔎 [dry-run] Ready to promote'} ${res.promoted.length} shadow spec(s) (skipped:${res.skipped.length}).`
      );
    }
    process.exit(0);
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
}
