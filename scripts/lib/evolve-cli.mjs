#!/usr/bin/env node
/**
 * Recursive Self-Improvement CLI (`npx cortex evolve`).
 *
 * Commands:
 *   status | reflect | record | apply | rollback | prune | proposals | reconcile
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capToTokens } from './cli-output.mjs';
import { appendTeamOverride } from './domain-learning/override-writer.mjs';
import {
  clusterFrictionSignals,
  readFrictionSignals,
  recordFrictionSignal,
} from './evolve/friction-ledger.mjs';
import {
  DEFAULT_TTL_DAYS,
  loadEvolveLedger,
  pruneStaleRules,
  reconcileAfterUpgrade,
  rollbackRuleById,
  saveEvolveLedger,
} from './evolve/evolve-store.mjs';
import { DEFAULT_MIN_OCCURRENCES, distillFrictionSignals } from './evolve/distiller.mjs';

function getFlag(args, flag, fallback = '') {
  const idx = args.indexOf(flag);
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : fallback;
}

function printHelp() {
  console.log(`
🧬 Cortex Recursive Self-Improvement CLI (npx cortex evolve)

Usage:
  cortex evolve status [--json]
  cortex evolve reflect [--min-occurrences <n>] [--no-auto] [--dry-run] [--json]
  cortex evolve record --kind <k> --summary "<text>" [--source <s|human>] [--rule "<hint>"] [--layer <override|shared-helper|core-skill|core-script>] [--skill <id>] [--route <r>] [--target <path>] [--json]
  cortex evolve apply <rule-id-or-prefix> [--dry-run] [--json]
  cortex evolve rollback <rule-id-or-prefix> [--reason "<text>"] [--dry-run] [--json]
  cortex evolve prune [--days <n>] [--apply] [--dry-run] [--json]
  cortex evolve proposals [--status pending|approved|retired|all] [--json]
  cortex evolve reconcile --version <v> [--files <csv>] [--dry-run] [--json]
`);
}

export async function runEvolveCli(argv = [], rootDir = process.cwd()) {
  const args = Array.isArray(argv) ? argv : [];
  const jsonOut = args.includes('--json');
  const dryRun = args.includes('--dry-run');
  const cmd = args[0] || 'status';

  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp();
    return 0;
  }

  const emit = (obj, lines) => {
    if (jsonOut) console.log(JSON.stringify(obj, null, 2));
    else console.log(capToTokens(lines.join('\n'), 400, 'use --json for full details'));
  };

  if (cmd === 'status') {
    const signals = readFrictionSignals(rootDir);
    const clusters = clusterFrictionSignals(signals);
    const { ledger } = loadEvolveLedger(rootDir);
    const staleRes = pruneStaleRules(rootDir, { apply: false });
    const applied = ledger.rules.filter((r) => r.status === 'applied');
    const pendingRules = ledger.rules.filter((r) => r.status === 'pending');
    const rolledBack = ledger.rules.filter((r) => r.status === 'rolled-back');
    const pendingProposals = ledger.proposals.filter((p) => p.status === 'pending');

    const summary = {
      signals: signals.length,
      clusters: clusters.length,
      rules: {
        applied: applied.length,
        pending: pendingRules.length,
        rolledBack: rolledBack.length,
        staleZeroHit: staleRes.staleCount,
      },
      proposals: {
        pending: pendingProposals.length,
        total: ledger.proposals.length,
      },
      lastHealth: ledger.lastHealth,
    };
    const lines = [
      `EVOLVE | signals=${summary.signals} clusters=${summary.clusters} | T1 rules: ${applied.length} applied, ${pendingRules.length} pending, ${rolledBack.length} rolled-back, ${staleRes.staleCount} stale`,
      `PROPOS | ${pendingProposals.length} pending air-gapped bundle(s) in .agents/improvements/ (total=${ledger.proposals.length})`,
      ...(pendingProposals.slice(0, 3).map((p) => `  - [T${p.tier}] ${p.id} -> ${p.targetPath} (${p.bundlePath})`)),
    ];
    emit(summary, lines);
    return 0;
  }

  if (cmd === 'record') {
    const kind = getFlag(args, '--kind', 'human-correction');
    const summary = getFlag(args, '--summary', '');
    if (!summary) {
      console.error('❌ Missing required --summary "<text>".');
      return 1;
    }
    const entry = recordFrictionSignal(rootDir, {
      source: getFlag(args, '--source', kind === 'human-correction' ? 'human' : 'orchestrate'),
      kind,
      summary,
      ruleHint: getFlag(args, '--rule', ''),
      suggestedLayer: getFlag(args, '--layer', ''),
      skill: getFlag(args, '--skill', ''),
      route: getFlag(args, '--route', ''),
      target: getFlag(args, '--target', ''),
      signature: getFlag(args, '--signature', ''),
    });
    if (!entry) {
      console.error('❌ Failed to record friction signal (check CORTEX_EVOLVE_TELEMETRY or secret guard).');
      return 1;
    }
    emit({ ok: true, entry }, [`SIGNAL | recorded ${entry.signature} [${entry.kind} -> ${entry.suggestedLayer}]`]);
    return 0;
  }

  if (cmd === 'reflect') {
    const minOcc = Math.max(1, Number(getFlag(args, '--min-occurrences', String(DEFAULT_MIN_OCCURRENCES))) || DEFAULT_MIN_OCCURRENCES);
    const autoApplyTier1 = !args.includes('--no-auto');
    const res = distillFrictionSignals(rootDir, { minOccurrences: minOcc, autoApplyTier1, dryRun });
    emit(res, [res.compactText]);
    return 0;
  }

  if (cmd === 'apply') {
    const idArg = args[1] && !args[1].startsWith('--') ? args[1] : getFlag(args, '--id', '');
    if (!idArg) {
      console.error('❌ Provide a pending rule ID: cortex evolve apply <rule-id>');
      return 1;
    }
    const loaded = loadEvolveLedger(rootDir);
    const rule = loaded.ledger.rules.find((r) => r.id === idArg || r.id.startsWith(idArg));
    if (!rule) {
      console.error(`❌ Rule '${idArg}' not found.`);
      return 1;
    }
    if (rule.status === 'applied') {
      emit({ ok: true, alreadyApplied: true, rule }, [`APPLY  | ${rule.id} is already applied.`]);
      return 0;
    }
    if (!rule.topic || !rule.targetPath?.startsWith('.agents/overrides/')) {
      console.error(`❌ Rule '${rule.id}' is not a Tier-1 local override (target=${rule.targetPath || 'unknown'}).`);
      return 1;
    }
    const fsMod = await import('node:fs');
    const pathMod = await import('node:path');
    const { assertSafeWritePath } = await import('./domain-learning/secret-guard.mjs');
    const absTarget = assertSafeWritePath(rootDir, pathMod.join(rootDir, rule.targetPath), rule.targetPath);
    const rollbackSnapshot = fsMod.existsSync(absTarget)
      ? { existed: true, previousContent: fsMod.readFileSync(absTarget, 'utf8') }
      : { existed: false, previousContent: null };
    const today = new Date().toISOString().slice(0, 10);
    const ovr = appendTeamOverride(rootDir, {
      topic: rule.topic,
      scopes: rule.scopes || ['global'],
      rule: rule.ruleText,
      owner: 'cortex-evolve',
      lastVerified: today,
      dryRun,
    });
    if (!ovr.ok) {
      console.error(`❌ ${ovr.error}`);
      return 1;
    }
    rule.status = 'applied';
    rule.appliedAt = new Date().toISOString();
    rule.lastVerified = today;
    rule.rollbackSnapshot = rollbackSnapshot;
    delete rule.rolledBackAt;
    delete rule.rollbackReason;
    saveEvolveLedger(rootDir, loaded.ledger, { dryRun });
    emit({ ok: true, rule, override: ovr }, [`APPLY  | ${rule.id} -> ${rule.targetPath}${dryRun ? ' (dry-run)' : ''}`]);
    return 0;
  }

  if (cmd === 'rollback') {
    const idArg = args[1] && !args[1].startsWith('--') ? args[1] : getFlag(args, '--id', '');
    if (!idArg) {
      console.error('❌ Provide a rule ID: cortex evolve rollback <rule-id>');
      return 1;
    }
    const reason = getFlag(args, '--reason', 'manual-rollback');
    const res = rollbackRuleById(rootDir, idArg, { reason, dryRun });
    if (!res.ok) {
      console.error(`❌ ${res.error}`);
      return 1;
    }
    emit(res, [`ROLLBK | ${res.rule.id} (${res.fileAction || 'noop'}) reason=${reason}`]);
    return 0;
  }

  if (cmd === 'prune') {
    const maxAgeDays = Math.max(1, Number(getFlag(args, '--days', String(DEFAULT_TTL_DAYS))) || DEFAULT_TTL_DAYS);
    const apply = args.includes('--apply');
    const res = pruneStaleRules(rootDir, { maxAgeDays, apply, dryRun });
    const lines = [
      `PRUNE  | stale=${res.staleCount} (zero-hit >=${maxAgeDays}d) pruned=${res.prunedIds.length}${apply ? '' : ' (preview; pass --apply to prune)'}`,
      ...res.stale.slice(0, 5).map((s) => `  - ${s.id} (${s.ageDays}d, 0 hits) -> ${s.targetPath}`),
    ];
    emit(res, lines);
    return 0;
  }

  if (cmd === 'proposals') {
    const statusFilter = getFlag(args, '--status', 'pending').toLowerCase();
    const { ledger } = loadEvolveLedger(rootDir);
    const items = ledger.proposals.filter((p) => statusFilter === 'all' || p.status === statusFilter);
    const lines = [
      `PROPOS | count=${items.length} (filter=${statusFilter})`,
      ...items.slice(0, 8).map(
        (p) => `  - [${p.status.toUpperCase()} T${p.tier}] ${p.id} (${p.occurrences}x, +${p.estimatedDeltaTokens || 0}t) -> ${p.targetPath} | ${p.bundlePath}`
      ),
    ];
    emit({ ok: true, status: statusFilter, count: items.length, proposals: items }, lines);
    return 0;
  }

  if (cmd === 'reconcile') {
    const newVersion = getFlag(args, '--version', '');
    const filesRaw = getFlag(args, '--files', '');
    const upgradedFiles = filesRaw ? filesRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const res = reconcileAfterUpgrade(rootDir, { newVersion, upgradedFiles, dryRun });
    emit(res, [
      `RECON  | version=${newVersion || 'latest'} retiredProposals=${res.retiredProposals.length} retiredRules=${res.retiredRules.length}`,
    ]);
    return 0;
  }

  console.error(`❌ Unknown evolve subcommand '${cmd}'. Run 'cortex evolve --help'.`);
  return 1;
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
})();
if (isDirectRun) {
  const code = await runEvolveCli(process.argv.slice(2), process.cwd());
  process.exit(code);
}
