#!/usr/bin/env node
/**
 * Cortex Declarative Goal Spec CLI (`npx cortex goal`).
 *
 * Usage:
 *   npx cortex goal init [--file <path>] [--dry-run] [--force]
 *   npx cortex goal validate [--file <path>] [--json]
 *   npx cortex goal list [--file <path>] [--json]
 *   npx cortex goal plan [--id <goalId>] [--file <path>] [--compact] [--json]
 *   npx cortex goal sync-ontology [--file <path>] [--dry-run] [--json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GOALS_REL_PATH,
  formatGoalPlanCompact,
  initGoalsFile,
  loadGoals,
  planGoals,
  syncGoalsToOntology,
  validateGoals,
} from './goals.mjs';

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
  const cmd = args[0] && !args[0].startsWith('-') ? args[0] : 'plan';

  if (args.includes('--help') || args.includes('-h') || cmd === 'help') {
    console.log(`
🎯 Cortex Declarative Goal Spec CLI (npx cortex goal)

Usage:
  npx cortex goal init [--file <path>] [--dry-run] [--force]      Scaffold .agents/domain/goals.json from ontology
  npx cortex goal validate [--file <path>] [--json]               Validate goals & verifiable P0/P1 oracle contract
  npx cortex goal list [--file <path>] [--json]                   List configured business objectives
  npx cortex goal plan [--id <id>] [--compact] [--json]           Map goals to Spec-First Reuse execution tiers
  npx cortex goal sync-ontology [--dry-run] [--json]              Compile goal oracles into ontology invariants
`);
    process.exit(0);
  }

  const rootDir = process.cwd();
  const filePath = getFlagVal(args, '--file', GOALS_REL_PATH);
  const asJson = args.includes('--json');
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');

  try {
    if (cmd === 'init') {
      const res = initGoalsFile(rootDir, { force, dryRun, filePath });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.alreadyExists) {
        console.log(`ℹ️  ${filePath} already exists. Pass --force to overwrite or --dry-run to preview.`);
      } else if (!res.ok) {
        console.error(`❌ Failed to initialize goals:\n  - ${(res.errors || []).join('\n  - ')}`);
      } else {
        console.log(
          `${dryRun ? '🔎 [dry-run]' : '🎯 Initialized'} ${filePath} with ${res.data.goals.length} goal(s).`
        );
      }
      process.exit(res.ok ? 0 : 1);
    }

    if (cmd === 'validate') {
      const loaded = loadGoals(rootDir, { filePath });
      if (!loaded.exists) {
        const msg = `Goals file not found at ${filePath}. Run 'npx cortex goal init'.`;
        console.error(asJson ? JSON.stringify({ valid: false, errors: [msg] }) : `❌ ${msg}`);
        process.exit(1);
      }
      const res = validateGoals(loaded.data);
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.valid) {
        console.log(`✅ Validated ${filePath} (${loaded.data.goals.length} goal(s), oracle contract satisfied).`);
      } else {
        console.error(`❌ Goal validation failed:\n  - ${res.errors.join('\n  - ')}`);
      }
      process.exit(res.valid ? 0 : 1);
    }

    if (cmd === 'list') {
      const loaded = loadGoals(rootDir, { filePath });
      if (!loaded.exists) {
        console.error(`❌ Goals file not found at ${filePath}. Run 'npx cortex goal init'.`);
        process.exit(1);
      }
      if (asJson) {
        console.log(JSON.stringify(loaded.data.goals, null, 2));
      } else {
        for (const g of loaded.data.goals || []) {
          console.log(
            `[${String(g.riskTier || 'p1').toUpperCase()}] ${g.id} (${g.cadence || 'on-demand'}, oracles:${(g.oracles || []).length}) — ${g.objective}`
          );
        }
      }
      process.exit(0);
    }

    if (cmd === 'sync-ontology') {
      const res = syncGoalsToOntology(rootDir, { dryRun, filePath });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (!res.ok) {
        console.error(`❌ Sync failed:\n  - ${(res.errors || []).join('\n  - ')}`);
      } else {
        console.log(
          `${dryRun ? '🔎 [dry-run]' : '✅ Synced'} ${res.addedCount} goal oracle invariant(s) to .agents/domain/ontology.json.`
        );
      }
      process.exit(res.ok ? 0 : 1);
    }

    if (cmd === 'plan') {
      const goalId = getFlagVal(args, '--id', '');
      const res = planGoals(rootDir, { goalId, filePath });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(formatGoalPlanCompact(res));
      }
      process.exit(res.ok ? 0 : 1);
    }

    console.error(`❌ Unknown cortex goal subcommand '${cmd}'. Run 'npx cortex goal --help'.`);
    process.exit(1);
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
}
