/**
 * Real Dark Factory Goal Verifier (`defaultVerifyGoalRunner`).
 *
 * Executes actual `runFastVerify` (`tsc --noEmit` + `audit:solid` + `validate-tapes`
 * + `soakRuns`× Playwright execution) against sanitized matched specs for a Goal Work Order,
 * attributes verified oracles via `@oracle:<id>` annotations when present,
 * records `@shadow` soak progress with visible warnings on failure, and fails closed
 * whenever no compiled specs match the goal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { runFastVerify, sanitizeSpecList } from '../../verify-fast.mjs';
import { recordShadowRun } from './shadow-promote.mjs';

function readSafeSpecContent(rootDir, specRel) {
  try {
    const abs = path.resolve(rootDir, specRel);
    const rel = path.relative(path.resolve(rootDir), abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return '';
    if (!fs.existsSync(abs) || fs.lstatSync(abs).isSymbolicLink()) return '';
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return '';
  }
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractOracleTagsFromSpecs(rootDir, specs = []) {
  const found = new Set();
  for (const sp of specs) {
    const content = readSafeSpecContent(rootDir, sp);
    for (const m of content.matchAll(/@oracle:([a-z0-9][a-z0-9_-]{1,63})/gi)) {
      found.add(m[1].toLowerCase());
    }
  }
  return found;
}

function declaredOracleIds(oracles = []) {
  return [
    ...new Set(
      (Array.isArray(oracles) ? oracles : [])
        .map((o) => String(typeof o === 'string' ? o : o?.id || '').trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
}

/** Oracle ids (lowercase) that are claimed by an `@oracle:<id>` tag in any spec under tests/ or in `extraSpecs`. */
export function findClaimedOracles(rootDir, oracles = [], extraSpecs = []) {
  const wanted = declaredOracleIds(oracles);
  const claimedSpecs = discoverSpecsByOracleTags(rootDir, wanted);
  const tags = extractOracleTagsFromSpecs(rootDir, [...new Set([...claimedSpecs, ...extraSpecs])]);
  const claimed = wanted.filter((id) => tags.has(id));
  return { declared: wanted, claimed, unclaimed: wanted.filter((id) => !tags.has(id)), claimedSpecs };
}

/** Credits an oracle only if every matching test executed and passed on every recorded repeat. */
export function verifyOraclesFromReports(oracleIds = [], perRunReports = []) {
  const reports = (Array.isArray(perRunReports) ? perRunReports : []).filter(Boolean);
  const verified = [];
  const skipped = [];
  const notExecuted = [];
  for (const id of oracleIds) {
    const re = new RegExp(`@oracle:${escapeRegExp(id)}(?![a-z0-9_-])`, 'i');
    let executed = reports.length > 0;
    let allPassed = reports.length > 0;
    let anySkipped = false;
    for (const rep of reports) {
      const tests = (rep.perTest || []).filter((t) => re.test(`${t.fullTitle || ''} ${t.title || ''}`));
      if (tests.length === 0) {
        executed = false;
        allPassed = false;
        continue;
      }
      for (const t of tests) {
        if (t.outcome === 'skipped') anySkipped = true;
        if (t.outcome !== 'passed') allPassed = false;
      }
    }
    if (anySkipped) skipped.push(id);
    else if (!executed) notExecuted.push(id);
    else if (allPassed) verified.push(id);
  }
  return { verified, skipped, notExecuted };
}

function discoverSpecsByOracleTags(rootDir, oracles = []) {
  const wanted = new Set(
    (Array.isArray(oracles) ? oracles : [])
      .map((o) => String(typeof o === 'string' ? o : o?.id || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (wanted.size === 0) return [];
  const testsDir = path.resolve(rootDir, 'tests');
  if (!fs.existsSync(testsDir)) return [];
  const matched = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.spec.ts')) {
        const rel = path.relative(path.resolve(rootDir), full).replace(/\\/g, '/');
        const tags = extractOracleTagsFromSpecs(rootDir, [rel]);
        for (const id of wanted) {
          if (tags.has(id)) {
            matched.push(rel);
            break;
          }
        }
      }
    }
  };
  walk(testsDir);
  return matched;
}

function extractReuseSpecPaths(reuse) {
  const fromMatched = Array.isArray(reuse?.matchedSpecs)
    ? reuse.matchedSpecs
        .map((entry) => (typeof entry === 'string' ? entry : entry?.rel))
        .filter((v) => typeof v === 'string' && v.trim().length > 0)
    : [];
  if (fromMatched.length > 0) return fromMatched;
  const best = typeof reuse?.bestSpec === 'string' ? reuse.bestSpec : reuse?.bestSpec?.rel;
  return typeof best === 'string' && best.trim().length > 0 ? [best] : [];
}

export function discoverGoalSpecs(rootDir, payload = {}, reuse = {}) {
  const explicitSpecs = Array.isArray(payload.specs) ? payload.specs.filter(Boolean) : [];
  const oracleMatchedSpecs = explicitSpecs.length === 0 ? discoverSpecsByOracleTags(rootDir, payload.oracles) : [];
  const rawMatchedSpecs = explicitSpecs.length > 0
    ? explicitSpecs
    : oracleMatchedSpecs.length > 0
      ? oracleMatchedSpecs
      : extractReuseSpecPaths(reuse);
  return sanitizeSpecList(rawMatchedSpecs, rootDir);
}

export function createRealVerifyGoalRunner({
  runVerifyImpl = runFastVerify,
  recordShadowImpl = recordShadowRun,
} = {}) {
  return async function verifyGoalRunner({ rootDir = process.cwd(), workOrder, reuse, policy } = {}) {
    const payload = workOrder?.payload || {};
    const requiredRuns = Math.max(1, Number(policy?.soakRuns || 3));

    // Validate spec paths at the boundary (blocks traversal, symlinks, non-spec paths)
    let matchedSpecs;
    try {
      matchedSpecs = discoverGoalSpecs(rootDir, payload, reuse);
    } catch (err) {
      return {
        solidPassed: false,
        typecheckPassed: false,
        matchedSpecs: [],
        needsCoverage: false,
        oraclesVerified: [],
        repeatSummary: { totalRuns: 0, passedRuns: 0, failedRuns: 0, flakyCount: 0 },
        summary: `Rejected unsafe spec path in goal work order: ${err.message}`,
        tokenUsed: 0,
      };
    }

    // Fail closed: never fabricate a pass when no compiled Playwright spec covers this goal
    if (matchedSpecs.length === 0) {
      const unclaimedOracles = declaredOracleIds(payload.oracles);
      return {
        solidPassed: false,
        typecheckPassed: false,
        matchedSpecs: [],
        needsCoverage: true,
        ...(unclaimedOracles.length > 0 ? { unclaimedOracles } : {}),
        oraclesVerified: [],
        repeatSummary: { totalRuns: 0, passedRuns: 0, failedRuns: 0, flakyCount: 0 },
        summary: 'No compiled Playwright specs matched this goal; run exploration/compile first.',
        tokenUsed: 0,
      };
    }

    // Oracle claims: every declared oracle needs an `@oracle:<id>` test. Route-reuse specs are context only.
    const oracleClaims = findClaimedOracles(rootDir, payload.oracles, Array.isArray(payload.specs) ? payload.specs : []);
    if (oracleClaims.unclaimed.length > 0) {
      return {
        solidPassed: false,
        typecheckPassed: false,
        matchedSpecs,
        needsCoverage: true,
        unclaimedOracles: oracleClaims.unclaimed,
        oraclesVerified: [],
        repeatSummary: { totalRuns: 0, passedRuns: 0, failedRuns: 0, flakyCount: 0 },
        summary: `Oracle(s) with no @oracle:<id> test: ${oracleClaims.unclaimed.join(', ')}. Route-reuse specs are context only; compile a spec tagged for each oracle.`,
        tokenUsed: 0,
      };
    }
    const hasShadow = matchedSpecs.some((sp) => readSafeSpecContent(rootDir, sp).includes('@shadow'));
    const explicitSpecsGiven = Array.isArray(payload.specs) && payload.specs.length > 0;
    let grep = '';
    if (oracleClaims.declared.length > 0 && !explicitSpecsGiven) {
      grep = `@oracle:(${oracleClaims.declared.map(escapeRegExp).join('|')})${hasShadow ? '|@shadow' : ''}`;
    }

    const deployedUrl = typeof payload.deployedUrl === 'string' && /^https?:\/\//i.test(payload.deployedUrl.trim())
      ? payload.deployedUrl.trim()
      : '';
    const verifyRes = await runVerifyImpl({
      rootDir,
      fast: true,
      specs: matchedSpecs,
      noAffected: true,
      repeat: requiredRuns,
      skipMap: true,
      ...(grep ? { grep } : {}),
      quiet: true,
      compact: true,
      ...(deployedUrl ? { extraEnv: { BASE_URL: deployedUrl } } : {}),
    });

    const typecheckPassed = verifyRes?.stages?.typecheck?.status === 0;
    const solidPassed = verifyRes?.stages?.auditSolid?.status === 0;
    const flakyCount =
      Number(verifyRes?.stability?.retryMaskedFlakyCount ?? verifyRes?.stability?.flaky ?? 0) ||
      Number(verifyRes?.repeatSummary?.flakyCount ?? 0);

    const repeatSummary = verifyRes?.repeatSummary
      ? {
          totalRuns: Number(verifyRes.repeatSummary.totalRuns ?? verifyRes.repeatSummary.runs ?? requiredRuns),
          passedRuns: Number(verifyRes.repeatSummary.passedRuns ?? 0),
          failedRuns: Number(verifyRes.repeatSummary.failedRuns ?? 0),
          flakyCount,
        }
      : {
          totalRuns: verifyRes?.stages?.playwrightTests ? 1 : 0,
          passedRuns: verifyRes?.ok ? 1 : 0,
          failedRuns: verifyRes?.ok ? 0 : 1,
          flakyCount,
        };

    const allClean =
      Boolean(verifyRes?.ok) &&
      typecheckPassed &&
      solidPassed &&
      repeatSummary.failedRuns === 0 &&
      flakyCount === 0 &&
      repeatSummary.passedRuns >= requiredRuns;

    const perRunReports = Array.isArray(verifyRes?.perRunReports) ? verifyRes.perRunReports : [];

    // Per-spec, per-repeat shadow soak ticks (a sibling spec's failure never resets another spec).
    const shadowRecorded = [];
    const shadowWarnings = [];
    const stageClean = typecheckPassed && solidPassed;
    for (const sp of matchedSpecs) {
      const content = readSafeSpecContent(rootDir, sp);
      if (!content.includes('@shadow')) continue;
      const ticks = perRunReports.map((rep) => {
        const mine = (rep.perTest || []).filter((t) => {
          const f = String(t.file || '').replace(/\\/g, '/').replace(/^\.\//, '');
          return f === sp || f === sp.replace(/^tests\//, '');
        });
        return mine.length > 0 && mine.every((t) => t.outcome === 'passed');
      });
      const tickList = stageClean && ticks.length > 0 ? ticks : [false];
      try {
        const defaultDistinct = policy?.mode === 'dark' || policy?.mergePolicy === 'auto_merge' ? 2 : 1;
        const entry = recordShadowImpl(rootDir, {
          specPath: sp,
          passed: tickList.every(Boolean),
          ticks: tickList,
          requiredPasses: requiredRuns,
          minDistinctRuns: Number(policy?.shadowMinDistinctRuns ?? defaultDistinct),
          riskTier: payload.riskTier || 'p1',
        });
        shadowRecorded.push(entry);
      } catch (err) {
        const msg = `Failed to record shadow soak run for '${sp}': ${err.message}`;
        shadowWarnings.push(msg);
        console.warn(`⚠️  ${msg}`);
      }
    }

    // Per-oracle attribution: credit only tests that actually executed and passed on every repeat.
    let oraclesVerified = [];
    let skippedOracles = [];
    let unexecutedOracles = [];
    if (allClean || perRunReports.length > 0) {
      const res = verifyOraclesFromReports(oracleClaims.declared, perRunReports);
      skippedOracles = res.skipped;
      unexecutedOracles = res.notExecuted;
      if (allClean) oraclesVerified = res.verified;
    }
    const idMap = new Map((Array.isArray(payload.oracles) ? payload.oracles : []).map((o) => [String(o?.id || '').toLowerCase(), o?.id]));
    oraclesVerified = oraclesVerified.map((id) => idMap.get(id) || id);

    return {
      solidPassed,
      typecheckPassed,
      matchedSpecs,
      needsCoverage: false,
      oraclesVerified,
      ...(skippedOracles.length > 0 ? { skippedOracles } : {}),
      ...(unexecutedOracles.length > 0 ? { unexecutedOracles } : {}),
      repeatSummary,
      shadowRecorded,
      ...(shadowWarnings.length > 0 ? { shadowWarnings } : {}),
      tokenUsed: Number(verifyRes?.tokenUsed || 0),
      ...(skippedOracles.length > 0
        ? { summary: `Oracle '${skippedOracles[0]}' was skipped at runtime${skippedOracles.length > 1 ? ` (+${skippedOracles.length - 1} more)` : ''}.` }
        : allClean
        ? {}
        : {
            summary:
              verifyRes?.failedStage?.output?.slice(0, 300) ||
              `Verification failed (tsc=${typecheckPassed}, solid=${solidPassed}, soak=${repeatSummary.passedRuns}/${requiredRuns}).`,
          }),
    };
  };
}

export const defaultVerifyGoalRunner = createRealVerifyGoalRunner();
