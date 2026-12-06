#!/usr/bin/env node
/**
 * Unified Domain-Learning CLI (`npx cortex learn`).
 * Commands: status, hypotheses (list|add|interview|resolve), safety (show|init|set|check), override (add|list).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOntology } from './ontology/core.mjs';
import { summarizeOntologyEpistemics } from './ontology/epistemic.mjs';
import {
  addHypothesis,
  buildInterviewQueue,
  loadHypotheses,
  resolveHypothesis,
} from './domain-learning/hypotheses-store.mjs';
import {
  createDefaultSafetyPolicy,
  evaluateExploreActionSafety,
  evaluateNetworkRequestSafety,
  loadSafetyPolicy,
  saveSafetyPolicy,
  updateSafetyPolicy,
} from './domain-learning/safety-policy.mjs';
import { appendTeamOverride, listTeamOverrides } from './domain-learning/override-writer.mjs';
import { readSafeWorkspaceJson } from './domain-learning/secret-guard.mjs';
import { appendWatchNote, startWatchSession } from './domain-learning/watch-session.mjs';
import { ingestDomainSources } from './domain-learning/graybox-ingest.mjs';
import { ingestRuntimeAnomalies, recordDomainContradiction } from './domain-learning/feedback-loop.mjs';

function getFlag(args, flag, fallback = '') {
  const idx = args.indexOf(flag);
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1];
  const eq = args.find((a) => a.startsWith(`${flag}=`));
  return eq ? eq.slice(flag.length + 1) : fallback;
}

function getFlags(args, flag) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag && args[i + 1]) out.push(args[++i]);
    else if (args[i].startsWith(`${flag}=`)) out.push(args[i].slice(flag.length + 1));
  }
  return out;
}

function parsePatchArg(rootDir, raw) {
  if (!raw) return undefined;
  const trimmed = String(raw).trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  const res = readSafeWorkspaceJson(rootDir, trimmed);
  if (!res.exists || res.parseError) {
    throw new Error(res.parseError || `Patch file '${trimmed}' not found.`);
  }
  return res.data;
}

function printHelp() {
  console.log(`
🧠 Cortex Domain Learning CLI (npx cortex learn)

Usage:
  cortex learn status [--json]
  cortex learn watch --url <url> [--auth <.auth/p.json>] [--persona <p>] [--safety-mode <m>] [--enforce-safety] [--scenario <id>] [--emit-tape] [--apply-ontology] [--apply-hypotheses] [--dry-run] [--json]
  cortex learn note "<text>" [--kind rule|protect|quirk|safety] [--entity <E>] [--route <R>] [--json]
  cortex learn ingest [--openapi <file>] [--docs <file|dir>] [--har <file>] [--trace <file>] [--scenario <id>] [--emit-tape] [--apply-ontology] [--apply-hypotheses] [--dry-run] [--json]
  cortex learn feedback [--from-anomalies <file>] [--dispute "<claim>" --entity <E> --route <R> --invariant <id> --expected "<e>" --actual "<a>"] [--dry-run] [--json]
  cortex learn hypotheses list [--status open|disputed|all] [--entity <E>] [--route <R>] [--json]
  cortex learn hypotheses add --kind <k> --claim "<text>" --question "<text>" [--id <id>] [--priority p0|p1|p2] [--entity <E>] [--route <R>] [--source <show-me|probe|openapi|docs|source-scan|triage|heal|human>] [--evidence "<e>"] [--patch '<json>'] [--dry-run] [--json]
  cortex learn hypotheses interview [--limit <n>] [--entity <E>] [--route <R>] [--json]
  cortex learn hypotheses resolve <id-or-prefix> --decision confirm|reject|override|defect|dispute|defer [--note "<text>"] [--by "<who>"] [--topic <slug>] [--scope <scopes>] [--no-apply] [--dry-run] [--json]
  cortex learn safety show [--json]
  cortex learn safety init [--mode observe-only|sandbox-mutate|full-e2e] [--prefix <p>] [--force] [--dry-run] [--json]
  cortex learn safety set [--mode <m>] [--route <r> --route-mode <m>] [--deny-route <r>] [--allow-route <r>] [--protect <id>] [--prefix <p>] [--dry-run] [--json]
  cortex learn safety check [--action <act>] [--target "<label>"] [--value "<v>"] [--route <r>] [--method <M>] [--url <url>] [--mode <m>] [--confirm-action] [--json]
  cortex learn override add --topic <slug> --scope <scopes> --rule "<text>" [--title "<t>"] [--owner "<o>"] [--dry-run] [--json]
  cortex learn override list [--route <r>] [--squad <s>] [--skill <k>] [--json]
`);
}

export async function runLearnCli(argv = [], rootDir = process.cwd()) {
  const args = Array.isArray(argv) ? argv : [];
  const jsonOut = args.includes('--json');
  const dryRun = args.includes('--dry-run');
  const cmd = args[0] || 'status';

  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    printHelp();
    return 0;
  }

  const emit = (obj, textLines) => {
    if (jsonOut) console.log(JSON.stringify(obj, null, 2));
    else for (const l of textLines) console.log(l);
  };

  if (cmd === 'status') {
    const ontRes = loadOntology(rootDir);
    const epi = ontRes.exists && ontRes.ontology ? summarizeOntologyEpistemics(ontRes.ontology) : null;
    const hypRes = loadHypotheses(rootDir);
    const queue = buildInterviewQueue(rootDir, { limit: 3 });
    const safetyRes = loadSafetyPolicy(rootDir);
    const overrides = listTeamOverrides(rootDir);
    const summary = {
      ontology: epi,
      hypotheses: {
        exists: hypRes.exists,
        open: queue.totalOpen,
        disputed: queue.totalDisputed,
        topIds: queue.items.map((i) => i.id),
      },
      safety: safetyRes.exists && safetyRes.policy
        ? { exists: true, mode: safetyRes.policy.mode, prefix: safetyRes.policy.syntheticDataPrefix || null }
        : { exists: false, mode: 'unconfigured' },
      overridesCount: overrides.length,
    };
    const lines = [
      `LEARN  | safety=${summary.safety.mode} | hypotheses=${queue.totalOpen} open, ${queue.totalDisputed} disputed | overrides=${overrides.length}`,
      epi
        ? `ONTOL  | confirmed=${epi.confirmed} observed=${epi.observed} hypothesis=${epi.hypothesis} disputed=${epi.disputed} legacy=${epi.legacyUnmarked} | envContract=${epi.hasEnvironmentContract}`
        : 'ONTOL  | none (run npx cortex ontology --seed or --apply)',
    ];
    emit(summary, lines);
    return 0;
  }

  if (cmd === 'hypotheses') {
    const sub = args[1] || 'list';
    if (sub === 'list') {
      const loaded = loadHypotheses(rootDir);
      if (loaded.parseError) throw new Error(loaded.parseError);
      const statusFilter = getFlag(args, '--status', '');
      const entityFilter = getFlag(args, '--entity', '').toLowerCase();
      const routeFilter = getFlag(args, '--route', '').toLowerCase();
      const all = loaded.doc?.hypotheses || [];
      const items = all.filter((h) => {
        if (statusFilter && statusFilter !== 'all' && h.status !== statusFilter) return false;
        if (entityFilter && String(h.entity || '').toLowerCase() !== entityFilter) return false;
        if (routeFilter && !String(h.route || '').toLowerCase().includes(routeFilter)) return false;
        return true;
      });
      emit(
        { exists: loaded.exists, count: items.length, hypotheses: items },
        items.length === 0
          ? ['HYPOTH | No matching hypotheses.']
          : items.map((h) => `${h.id} | [${h.status}/${h.priority}/${h.kind}] ${h.claim}`)
      );
      return 0;
    }
    if (sub === 'add') {
      const patchRaw = getFlag(args, '--patch', '');
      const res = addHypothesis(
        rootDir,
        {
          id: getFlag(args, '--id', '') || undefined,
          kind: getFlag(args, '--kind', 'invariant'),
          priority: getFlag(args, '--priority', 'p1'),
          claim: getFlag(args, '--claim', ''),
          question: getFlag(args, '--question', ''),
          source: getFlag(args, '--source', 'probe'),
          entity: getFlag(args, '--entity', '') || undefined,
          action: getFlag(args, '--action', '') || undefined,
          route: getFlag(args, '--route', '') || undefined,
          evidence: getFlags(args, '--evidence'),
          proposedPatch: parsePatchArg(rootDir, patchRaw),
        },
        { dryRun }
      );
      if (!res.ok) {
        emit(res, (res.errors || ['Failed to add hypothesis']).map((e) => `❌ ${e}`));
        return 1;
      }
      const addLines = [
        `${dryRun ? '🔎 [dry-run]' : '✅ Saved'} hypothesis '${res.hypothesis.id}' (${res.hypothesis.status}/${res.hypothesis.priority})`,
      ];
      if (res.sourceCoerced) {
        addLines.push(
          `ℹ️  Mapped free-text --source '${res.sourceCoerced.from}' -> '${res.sourceCoerced.to}' (preserved in evidence).`
        );
      }
      emit(res, addLines);
      return 0;
    }
    if (sub === 'interview') {
      const limit = Number(getFlag(args, '--limit', '5')) || 5;
      const queue = buildInterviewQueue(rootDir, {
        limit,
        entity: getFlag(args, '--entity', ''),
        route: getFlag(args, '--route', ''),
        includeDeferred: args.includes('--include-deferred'),
      });
      emit(queue, [queue.compactText]);
      return 0;
    }
    if (sub === 'resolve') {
      const id = args[2] && !args[2].startsWith('--') ? args[2] : getFlag(args, '--id', '');
      if (!id) throw new Error('Missing hypothesis ID: cortex learn hypotheses resolve <id-or-prefix> --decision <...>');
      const res = resolveHypothesis(rootDir, {
        id,
        decision: getFlag(args, '--decision', ''),
        note: getFlag(args, '--note', ''),
        by: getFlag(args, '--by', 'engineer'),
        topic: getFlag(args, '--topic', ''),
        scope: getFlag(args, '--scope', ''),
        apply: !args.includes('--no-apply'),
        dryRun,
      });
      if (!res.ok) {
        emit(res, (res.errors || ['Failed to resolve hypothesis']).map((e) => `❌ ${e}`));
        return 1;
      }
      const effectStr = res.appliedEffect ? ` -> ${res.appliedEffect.target} (${res.appliedEffect.path})` : '';
      emit(res, [`${dryRun ? '🔎 [dry-run]' : '✅ Resolved'} '${res.hypothesis.id}' as ${res.hypothesis.resolution}${effectStr}`]);
      return 0;
    }
    throw new Error(`Unknown hypotheses subcommand '${sub}'.`);
  }

  if (cmd === 'safety') {
    const sub = args[1] || 'show';
    if (sub === 'show') {
      const res = loadSafetyPolicy(rootDir);
      if (res.parseError) throw new Error(res.parseError);
      if (!res.exists) {
        emit({ exists: false }, ['SAFETY | No .agents/domain/safety-policy.json configured. Run `npx cortex learn safety init`.']);
        return 0;
      }
      const p = res.policy;
      emit(p, [
        `SAFETY | mode=${p.mode} | prefix=${p.syntheticDataPrefix || 'none'} | overrides=${(p.routeOverrides || []).length} | deniedRoutes=${(p.deniedRoutes || []).length} | protected=${(p.protectedRecords || []).length}`,
      ]);
      return 0;
    }
    if (sub === 'init') {
      const existing = loadSafetyPolicy(rootDir);
      if (existing.exists && !args.includes('--force') && !dryRun) {
        emit({ exists: true, path: existing.path, skipped: true }, [`ℹ️  ${existing.path} already exists. Pass --force to overwrite.`]);
        return 0;
      }
      const policy = createDefaultSafetyPolicy({
        mode: getFlag(args, '--mode', 'observe-only'),
        syntheticDataPrefix: getFlag(args, '--prefix', 'qe-syn-'),
      });
      const res = saveSafetyPolicy(rootDir, policy, { dryRun });
      if (!res.ok) {
        emit(res, (res.errors || []).map((e) => `❌ ${e}`));
        return 1;
      }
      emit(res, [`${dryRun ? '🔎 [dry-run]' : '✅ Initialized'} ${res.path} (mode=${policy.mode}, prefix=${policy.syntheticDataPrefix})`]);
      return 0;
    }
    if (sub === 'set') {
      const route = getFlag(args, '--route', '');
      const routeMode = getFlag(args, '--route-mode', '');
      const patch = {};
      const rootMode = getFlag(args, '--mode', '');
      if (route) {
        const effectiveRouteMode = routeMode || rootMode;
        if (!effectiveRouteMode) {
          throw new Error('--route requires --mode or --route-mode <observe-only|sandbox-mutate|full-e2e>.');
        }
        patch.routeOverrides = [{ route, mode: effectiveRouteMode }];
        if (routeMode && rootMode) patch.mode = rootMode;
      } else if (rootMode) {
        patch.mode = rootMode;
      }
      const denyRoutes = getFlags(args, '--deny-route');
      const allowRoutes = getFlags(args, '--allow-route');
      const protectIds = getFlags(args, '--protect');
      const prefix = getFlag(args, '--prefix', '');
      if (denyRoutes.length) patch.deniedRoutes = denyRoutes;
      if (allowRoutes.length) patch.allowedMutateRoutes = allowRoutes;
      if (protectIds.length) patch.protectedRecords = protectIds;
      if (prefix) patch.syntheticDataPrefix = prefix;
      const res = updateSafetyPolicy(rootDir, patch, { dryRun });
      if (!res.ok) {
        emit(res, (res.errors || []).map((e) => `❌ ${e}`));
        return 1;
      }
      emit(res, [`${dryRun ? '🔎 [dry-run]' : '✅ Updated'} ${res.path} (mode=${res.policy.mode})`]);
      return 0;
    }
    if (sub === 'check') {
      const loaded = loadSafetyPolicy(rootDir);
      if (loaded.parseError) throw new Error(loaded.parseError);
      const method = getFlag(args, '--method', '');
      const url = getFlag(args, '--url', '');
      const route = getFlag(args, '--route', '/');
      const cliMode = getFlag(args, '--mode', '');
      const allowDestructive = args.includes('--confirm-action');
      const decision = method || url
        ? evaluateNetworkRequestSafety(loaded.policy, { method: method || 'GET', url: url || route, pageRoute: route, cliMode, allowDestructive })
        : evaluateExploreActionSafety(loaded.policy, {
            action: getFlag(args, '--action', 'click'),
            target: getFlag(args, '--target', ''),
            value: getFlag(args, '--value', ''),
            pageRoute: route,
            cliMode,
            allowDestructive,
          });
      emit(decision, [`${decision.allowed ? 'ALLOW' : 'BLOCK'} | mode=${decision.mode} | rule=${decision.rule} | ${decision.reason}${decision.suggestion ? ` | next=${decision.suggestion}` : ''}`]);
      return decision.allowed ? 0 : 1;
    }
    throw new Error(`Unknown safety subcommand '${sub}'.`);
  }

  if (cmd === 'override') {
    const sub = args[1] || 'list';
    if (sub === 'add') {
      const res = appendTeamOverride(rootDir, {
        topic: getFlag(args, '--topic', ''),
        title: getFlag(args, '--title', ''),
        scopes: getFlag(args, '--scope', 'global'),
        rule: getFlag(args, '--rule', ''),
        owner: getFlag(args, '--owner', ''),
        dryRun,
      });
      if (!res.ok) {
        emit(res, [`❌ ${res.error}`]);
        return 1;
      }
      emit(res, [`${dryRun ? '🔎 [dry-run]' : '✅ Saved'} ${res.path} (~${res.tokens} tok)`]);
      return 0;
    }
    if (sub === 'list') {
      const items = listTeamOverrides(rootDir, {
        route: getFlag(args, '--route', ''),
        squad: getFlag(args, '--squad', ''),
        skill: getFlag(args, '--skill', ''),
      });
      emit({ count: items.length, overrides: items }, items.length === 0 ? ['OVERRIDES | None matched.'] : items.map((o) => `${o.rel} [${o.scopes.join(', ')}]: ${o.title}`));
      return 0;
    }
    throw new Error(`Unknown override subcommand '${sub}'.`);
  }

  if (cmd === 'watch') {
    const res = await startWatchSession(rootDir, {
      url: getFlag(args, '--url', process.env.BASE_URL || ''),
      authPath: getFlag(args, '--auth', ''),
      persona: getFlag(args, '--persona', 'standard'),
      safetyMode: getFlag(args, '--safety-mode', ''),
      enforceSafety: args.includes('--enforce-safety'),
      scenarioId: getFlag(args, '--scenario', 'show-me-flow'),
      emitTape: args.includes('--emit-tape'),
      applyOntology: args.includes('--apply-ontology'),
      applyHypotheses: args.includes('--apply-hypotheses'),
      outPath: getFlag(args, '--out', ''),
      dryRun,
    });
    emit(res, [res.digestText]);
    return 0;
  }

  if (cmd === 'note') {
    const positionalText = args.slice(1).find((a) => !a.startsWith('--')) || '';
    const text = getFlag(args, '--text', positionalText);
    const res = appendWatchNote(rootDir, {
      text,
      kind: getFlag(args, '--kind', 'rule'),
      entity: getFlag(args, '--entity', ''),
      route: getFlag(args, '--route', ''),
    });
    emit(res, [`📝 Recorded watch note (${res.note.kind}, total pending=${res.totalPendingNotes})`]);
    return 0;
  }

  if (cmd === 'ingest') {
    const res = ingestDomainSources(rootDir, {
      openapiPaths: getFlags(args, '--openapi'),
      docPaths: getFlags(args, '--docs'),
      harPaths: getFlags(args, '--har'),
      tracePaths: getFlags(args, '--trace'),
      scenarioId: getFlag(args, '--scenario', ''),
      emitTape: args.includes('--emit-tape'),
      applyOntology: args.includes('--apply-ontology'),
      applyHypotheses: args.includes('--apply-hypotheses'),
      dryRun,
    });
    if (!res.ok) {
      emit(res, (res.errors || ['Ingest failed']).map((e) => `❌ ${e}`));
      return 1;
    }
    emit(res, [res.digestText]);
    return 0;
  }

  if (cmd === 'feedback') {
    const anomPath = getFlag(args, '--from-anomalies', '');
    if (anomPath) {
      const loaded = readSafeWorkspaceJson(rootDir, anomPath);
      if (!loaded.exists || loaded.parseError) throw new Error(loaded.parseError || `Anomalies file not found: '${anomPath}'.`);
      const res = ingestRuntimeAnomalies(rootDir, loaded.data, { record: !dryRun, dryRun });
      emit(res, [res.compactText]);
      return 0;
    }
    const dispute = getFlag(args, '--dispute', '');
    if (!dispute) throw new Error('Provide --from-anomalies <file> or --dispute "<claim>".');
    const res = recordDomainContradiction(rootDir, {
      source: 'triage',
      category: getFlag(args, '--kind', 'app-regression'),
      specPath: getFlag(args, '--spec', ''),
      route: getFlag(args, '--route', ''),
      entity: getFlag(args, '--entity', ''),
      invariantId: getFlag(args, '--invariant', ''),
      expected: getFlag(args, '--expected', dispute),
      actual: getFlag(args, '--actual', ''),
      evidence: getFlags(args, '--evidence'),
      dryRun,
    });
    if (!res.ok) {
      emit(res, (res.errors || ['Failed to record feedback']).map((e) => `❌ ${e}`));
      return 1;
    }
    emit(res, [res.compactText]);
    return 0;
  }

  throw new Error(`Unknown learn subcommand '${cmd}'. Run 'npx cortex learn --help'.`);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  Promise.resolve(runLearnCli(process.argv.slice(2), process.cwd()))
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`❌ cortex learn: ${err.message}`);
      process.exit(1);
    });
}
