/**
 * Multi-Failure Root-Cause Clustering & Per-Cluster Transactional Batch Heal (v0.57.0).
 *
 * Collapses N failing Playwright specs into K deduplicated root-cause clusters
 * ordered by priority:
 *   0. auth-drift (short-circuit: refresh auth before healing downstream timeouts)
 *   1. locator-drift (shared/high-fan-in components first, then leaf components)
 *   2. interaction-race / data-drift
 *   3. api-contract-drift / route-drift / aria-snapshot-drift (GATE-REQUIRED)
 *   4. app-regression / nfr-regression (deduplicated defect logging, never weakened)
 */
import crypto from 'node:crypto';
import { collectFailureRecords } from './heal-telemetry-ingest.mjs';
import { buildOracleDriftGateOptions, isOracleDriftCategory } from './heal-oracle-drift.mjs';

const CATEGORY_PRIORITY = {
  'auth-drift': 0,
  'locator-drift': 1,
  'interaction-race': 2,
  'data-drift': 2,
  'api-contract-drift': 3,
  'route-drift': 3,
  'aria-snapshot-drift': 3,
  'nfr-regression': 4,
  'app-regression': 4,
};

function priorityOf(category) {
  return Object.hasOwn(CATEGORY_PRIORITY, category) ? CATEGORY_PRIORITY[category] : 4;
}

function normalizeErrorSignature(errorText = '') {
  const firstLine = String(errorText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('at ') && !l.startsWith('Call log:'));
  return (firstLine || 'unknown-error')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, '<uuid>')
    .replace(/\b\d{2,}\b/g, '<n>')
    .slice(0, 120);
}

function computeClusterKey(diag, rec) {
  const cat = diag.rootCause?.category || 'app-regression';
  if (cat === 'auth-drift') return 'auth-drift';
  if (cat === 'locator-drift') {
    if (diag.componentMatch?.file && diag.componentMatch?.property) {
      return `locator::${diag.componentMatch.file}#${diag.componentMatch.property}`;
    }
    if (diag.failingLocator) return `locator::${diag.failingLocator}`;
  }
  if (cat === 'interaction-race' || cat === 'data-drift') {
    return `${cat}::${diag.componentMatch?.file || diag.specPath || rec.specPath || 'unknown'}`;
  }
  if (isOracleDriftCategory(cat)) {
    return `${cat}::${diag.rootCause?.oracleDiff?.signature || diag.specPath || rec.specPath || 'unknown'}`;
  }
  return `${cat}::${normalizeErrorSignature(rec.errorText)}`;
}

const DEFAULT_MAX_AFFECTED_TESTS = 3;

function computePreAnalysisKey(rec) {
  const hash = crypto.createHash('sha256');
  const statuses = Array.isArray(rec.httpStatuses)
    ? [...new Set(rec.httpStatuses.map((s) => Number(s)).filter((n) => Number.isFinite(n)))].sort((a, b) => a - b)
    : [];
  const consoleErrors = Array.isArray(rec.consoleErrors) ? rec.consoleErrors.map((c) => String(c)) : [];
  const networkEvents = Array.isArray(rec.networkEvents)
    ? rec.networkEvents.map((e) => `${e?.method || ''}:${e?.status || ''}:${e?.url || ''}`).sort()
    : [];
  hash.update(
    JSON.stringify({
      specPath: rec.specPath || '',
      errorText: String(rec.errorText || ''),
      snapshotText: String(rec.snapshotText || ''),
      snapshotUrl: String(rec.snapshotUrl || ''),
      httpStatuses: statuses,
      consoleErrors,
      networkEvents,
    })
  );
  return hash.digest('hex');
}

/**
 * Cluster normalized failure records into priority-ordered root-cause groups.
 * Deduplicates exact failure signatures (SHA-256) before invoking `analyzeRecord`,
 * cloning cached diagnoses so downstream mutations never leak across clusters.
 */
export function clusterFailureRecords(projectRoot, records, { analyzeRecord, verbose = false }) {
  const byKey = new Map();
  const analysisCache = new Map();

  for (const rec of records) {
    const cacheKey = computePreAnalysisKey(rec);
    const cached = analysisCache.get(cacheKey);
    let diag;
    if (cached) {
      diag = structuredClone(cached);
    } else {
      diag = analyzeRecord(rec);
      analysisCache.set(cacheKey, structuredClone(diag));
    }
    const key = computeClusterKey(diag, rec);
    const cat = diag.rootCause?.category || 'app-regression';
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        category: cat,
        priority: priorityOf(cat),
        gateRequired: isOracleDriftCategory(cat),
        autoHealReady: Boolean(diag.autoHealReady),
        fanIn: Number(diag.blastRadius?.fanIn || 0),
        isShared: Boolean(diag.blastRadius?.isShared),
        representative: diag,
        representativeRecord: rec,
        affectedSpecs: new Set(),
        affectedTests: [],
        httpStatusesSet: new Set(),
        failureCount: 0,
      });
    }
    const cluster = byKey.get(key);
    cluster.failureCount += 1;
    if (Array.isArray(rec.httpStatuses)) {
      for (const s of rec.httpStatuses) {
        const n = Number(s);
        if (Number.isFinite(n)) cluster.httpStatusesSet.add(n);
      }
    }
    if (rec.specPath) cluster.affectedSpecs.add(rec.specPath);
    else if (diag.specPath) cluster.affectedSpecs.add(diag.specPath);
    cluster.affectedTests.push({
      specPath: rec.specPath || diag.specPath || null,
      testTitle: rec.testTitle || null,
    });
    if (diag.autoHealReady && !cluster.autoHealReady) {
      cluster.autoHealReady = true;
      cluster.representative = diag;
      cluster.representativeRecord = rec;
    }
  }

  const sorted = [...byKey.values()].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (b.isShared !== a.isShared) return b.isShared ? 1 : -1;
    if (b.fanIn !== a.fanIn) return b.fanIn - a.fanIn;
    if (b.affectedSpecs.size !== a.affectedSpecs.size) return b.affectedSpecs.size - a.affectedSpecs.size;
    return a.key.localeCompare(b.key);
  });

  const clusters = sorted.map((c, idx) => {
    const id = `C${idx + 1}`;
    const specs = [...c.affectedSpecs].sort();
    const gateOptions = c.gateRequired
      ? buildOracleDriftGateOptions({
          rootCause: c.representative.rootCause,
          specPath: specs[0] || '',
          clusterId: id,
        })
      : [];
    const visibleAffectedTests = verbose ? c.affectedTests : c.affectedTests.slice(0, DEFAULT_MAX_AFFECTED_TESTS);
    const affectedTestsTruncated = verbose ? 0 : Math.max(0, c.affectedTests.length - visibleAffectedTests.length);
    return {
      id,
      key: c.key,
      category: c.category,
      priority: c.priority,
      gateRequired: c.gateRequired,
      autoHealReady: c.autoHealReady,
      isShared: c.isShared,
      fanIn: c.fanIn,
      failureCount: c.failureCount,
      affectedSpecs: specs,
      affectedTests: visibleAffectedTests,
      ...(affectedTestsTruncated > 0 ? { affectedTestsTruncated } : {}),
      summary: c.representative.rootCause?.summary || '',
      componentMatch: c.representative.componentMatch || null,
      failingLocator: c.representative.failingLocator || null,
      oracleDiff: c.representative.rootCause?.oracleDiff || null,
      topCandidate: c.representative.candidates?.[0] || null,
      httpStatuses: [...c.httpStatusesSet].sort((a, b) => a - b),
      gateOptions,
      representative: c.representative,
      representativeRecord: c.representativeRecord,
    };
  });

  const authShortCircuit = clusters.some((c) => c.category === 'auth-drift');
  return { clusters, authShortCircuit };
}

function buildRecordHealOptions(cluster, baseOptions) {
  const rec = cluster.representativeRecord || {};
  return {
    ...baseOptions,
    spec: cluster.affectedSpecs[0] || rec.specPath || baseOptions.spec,
    error: rec.errorText || baseOptions.error,
    snapshotText: rec.snapshotText || undefined,
    snapshotUrl: rec.snapshotUrl || baseOptions.snapshotUrl,
    consoleErrors: rec.consoleErrors || baseOptions.consoleErrors || [],
    httpStatuses: rec.httpStatuses || baseOptions.httpStatuses || [],
    networkEvents: rec.networkEvents || baseOptions.networkEvents || [],
    extraAffectedSpecs: cluster.affectedSpecs,
  };
}

/**
 * Execute clustered dry-run or per-cluster transactional batch healing.
 */
export async function runBatchDriftHeal(projectRoot, options = {}, { analyzeAndHealDrift, healDriftWithGuardrail }) {
  const records = Array.isArray(options.records)
    ? options.records
    : collectFailureRecords(projectRoot, {
        spec: options.spec,
        reportPath: options.reportPath,
      });

  if (records.length === 0) {
    return {
      mode: options.apply ? 'batch-apply' : 'batch-dry-run',
      status: 'no-failures-found',
      totalFailures: 0,
      totalClusters: 0,
      authShortCircuit: false,
      clusters: [],
      pendingGates: [],
    };
  }

  const { clusters, authShortCircuit } = clusterFailureRecords(projectRoot, records, {
    verbose: Boolean(options.verbose),
    analyzeRecord: (rec) =>
      analyzeAndHealDrift(projectRoot, {
        spec: rec.specPath,
        error: rec.errorText,
        snapshot: options.snapshot,
        snapshotText: rec.snapshotText,
        snapshotUrl: rec.snapshotUrl,
        consoleErrors: rec.consoleErrors,
        httpStatuses: rec.httpStatuses,
        networkEvents: rec.networkEvents,
        sharedThreshold: options.sharedThreshold,
        apply: false,
      }),
  });

  const targetClusters = options.cluster
    ? clusters.filter((c) => c.id.toLowerCase() === String(options.cluster).toLowerCase())
    : clusters;

  const pendingGates = targetClusters
    .filter((c) => c.gateRequired)
    .map((c) => ({
      clusterId: c.id,
      category: c.category,
      affectedSpecs: c.affectedSpecs,
      oracleDiff: c.oracleDiff,
      gateOptions: c.gateOptions,
    }));

  if (!options.apply) {
    const nextCommands = [];
    if (authShortCircuit) {
      nextCommands.push('npx playwright test --project=setup');
    } else {
      if (targetClusters.some((c) => c.autoHealReady || c.category === 'interaction-race' || c.category === 'data-drift')) {
        nextCommands.push('npx cortex heal --apply --all --verify-affected');
      }
      if (pendingGates.length > 0) {
        nextCommands.push(pendingGates[0].gateOptions[0].command);
      }
    }
    return {
      mode: 'batch-dry-run',
      status: authShortCircuit ? 'auth-refresh-required' : pendingGates.length > 0 ? 'diagnosed-with-gates' : 'diagnosed',
      totalFailures: records.length,
      totalClusters: targetClusters.length,
      authShortCircuit,
      clusters: targetClusters.map(({ representative, representativeRecord, ...pub }) => pub),
      pendingGates,
      nextCommands,
    };
  }

  // Short-circuit batch apply if auth is expired (prevents healing downstream auth-masked timeouts)
  if (authShortCircuit && !options.ignoreAuthShortCircuit && !options.cluster) {
    return {
      mode: 'batch-apply',
      status: 'auth-refresh-required',
      totalFailures: records.length,
      totalClusters: targetClusters.length,
      authShortCircuit: true,
      nextCommand: 'npx playwright test --project=setup',
      clusters: targetClusters.map(({ representative, representativeRecord, ...pub }) => pub),
      pendingGates,
    };
  }

  const outcomes = [];
  const remainingGates = [];
  let healedClusters = 0;
  let rolledBackClusters = 0;
  let defectClusters = 0;

  for (const cluster of targetClusters) {
    const healOpts = buildRecordHealOptions(cluster, options);

    if (cluster.category === 'auth-drift') {
      outcomes.push({
        clusterId: cluster.id,
        category: cluster.category,
        status: 'auth-refresh-required',
        affectedSpecs: cluster.affectedSpecs,
        nextCommand: 'npx playwright test --project=setup',
      });
      continue;
    }

    if (cluster.gateRequired) {
      if (options.acceptContractDrift) {
        const res = await healDriftWithGuardrail(projectRoot, {
          ...healOpts,
          apply: true,
          acceptContractDrift: true,
          verifyAffected: options.verifyAffected !== false,
          forceShared: true,
          verifyFn: options.verifyFn,
        });
        if (res.status === 'healed-oracle-drift' || res.status === 'healed') healedClusters += 1;
        else if (res.status === 'rolled-back-regression') rolledBackClusters += 1;
        outcomes.push({
          clusterId: cluster.id,
          category: cluster.category,
          status: res.status,
          affectedSpecs: cluster.affectedSpecs,
          appliedChanges: res.appliedChanges || [],
          rolledBack: Boolean(res.rolledBack),
          rolledBackFiles: res.rolledBackFiles || [],
          oracleDiff: cluster.oracleDiff,
        });
      } else if (options.logDefect) {
        const res = analyzeAndHealDrift(projectRoot, {
          ...healOpts,
          apply: true,
          logDefect: true,
        });
        if (res.status === 'defect-logged') defectClusters += 1;
        outcomes.push({
          clusterId: cluster.id,
          category: cluster.category,
          status: res.status,
          affectedSpecs: cluster.affectedSpecs,
          defectFile: res.defectFile || null,
        });
      } else {
        remainingGates.push({
          clusterId: cluster.id,
          category: cluster.category,
          affectedSpecs: cluster.affectedSpecs,
          oracleDiff: cluster.oracleDiff,
          gateOptions: cluster.gateOptions,
        });
        outcomes.push({
          clusterId: cluster.id,
          category: cluster.category,
          status: 'gate-required',
          affectedSpecs: cluster.affectedSpecs,
          oracleDiff: cluster.oracleDiff,
          gateOptions: cluster.gateOptions,
        });
      }
      continue;
    }

    if (cluster.category === 'app-regression' || cluster.category === 'nfr-regression') {
      const res = analyzeAndHealDrift(projectRoot, {
        ...healOpts,
        apply: true,
      });
      if (res.status === 'defect-logged') defectClusters += 1;
      outcomes.push({
        clusterId: cluster.id,
        category: cluster.category,
        status: res.status,
        affectedSpecs: cluster.affectedSpecs,
        defectFile: res.defectFile || null,
      });
      continue;
    }

    // Auto-healable locator-drift / interaction-race / data-drift: per-cluster transaction
    const res = await healDriftWithGuardrail(projectRoot, {
      ...healOpts,
      apply: true,
      verifyAffected: options.verifyAffected !== false,
      forceShared: true,
      verifyFn: options.verifyFn,
    });
    if (res.status === 'healed') healedClusters += 1;
    else if (res.status === 'rolled-back-regression') rolledBackClusters += 1;
    outcomes.push({
      clusterId: cluster.id,
      category: cluster.category,
      status: res.status,
      affectedSpecs: cluster.affectedSpecs,
      appliedChanges: res.appliedChanges || [],
      rolledBack: Boolean(res.rolledBack),
      rolledBackFiles: res.rolledBackFiles || [],
    });
  }

  const finalStatus =
    rolledBackClusters > 0 && healedClusters === 0
      ? 'rolled-back-regression'
      : remainingGates.length > 0
        ? 'partial-waiting-gate'
        : healedClusters > 0
          ? 'batch-healed'
          : defectClusters > 0
            ? 'defects-logged'
            : 'needs-human-review';

  return {
    mode: 'batch-apply',
    status: finalStatus,
    totalFailures: records.length,
    totalClusters: targetClusters.length,
    authShortCircuit: false,
    healedClusters,
    rolledBackClusters,
    defectClusters,
    pendingGates: remainingGates,
    outcomes,
    clusters: targetClusters.map(({ representative, representativeRecord, ...pub }) => pub),
  };
}

/**
 * Compact <= 400-token formatter for clustered dry-run and batch-apply results.
 */
export function formatCompactBatchHealResult(res) {
  const lines = [
    `HEAL   | mode=${res.mode} | status=${res.status} | failures=${res.totalFailures} | clusters=${res.totalClusters}` +
      (res.healedClusters !== undefined ? ` | healed=${res.healedClusters} | defects=${res.defectClusters || 0} | gates=${(res.pendingGates || []).length}` : ''),
  ];
  if (res.authShortCircuit) {
    lines.push(`AUTH   | Short-circuit: refresh expired auth first -> npx playwright test --project=setup`);
  }
  const outcomeById = new Map((res.outcomes || []).map((o) => [o.clusterId, o]));
  for (const c of (res.clusters || []).slice(0, 8)) {
    const out = outcomeById.get(c.id);
    const target = c.componentMatch
      ? `${c.componentMatch.file}#${c.componentMatch.property}`
      : c.oracleDiff
        ? `${c.oracleDiff.expected} -> ${c.oracleDiff.observed}`
        : c.failingLocator || c.affectedSpecs[0] || c.category;
    const statusTag = out ? out.status : c.gateRequired ? 'gate-required' : c.autoHealReady ? 'auto-heal-ready' : 'review';
    const topHint =
      statusTag === 'review' && c.topCandidate?.name
        ? ` [top=${String(c.topCandidate.name).slice(0, 28)}@${c.topCandidate.confidence}]`
        : '';
    const httpErr = Array.isArray(c.httpStatuses) ? c.httpStatuses.find((s) => Number(s) >= 400) : undefined;
    const httpHint = !out?.defectFile && httpErr ? ` [http=${httpErr}]` : '';
    const extra = out?.defectFile ? ` (${out.defectFile})` : out?.rolledBack ? ' [ROLLED BACK]' : `${topHint}${httpHint}`;
    lines.push(`  [${c.id}] ${c.category} | specs=${c.affectedSpecs.length} | ${statusTag} | ${String(target).slice(0, 72)}${extra}`);
  }
  if ((res.clusters || []).length > 8) {
    lines.push(`  ... +${res.clusters.length - 8} more clusters`);
  }
  if (Array.isArray(res.pendingGates) && res.pendingGates.length > 0) {
    lines.push(`GATE_OPTIONS | ${res.pendingGates[0].clusterId} (${res.pendingGates[0].category}):`);
    for (const opt of (res.pendingGates[0].gateOptions || []).slice(0, 3)) {
      lines.push(`  [${opt.index}] ${opt.label} -> ${opt.command}`);
    }
  } else if (Array.isArray(res.nextCommands) && res.nextCommands.length > 0) {
    lines.push(`NEXT   | ${res.nextCommands.join(' OR ')}`);
  }
  return lines.join('\n');
}
