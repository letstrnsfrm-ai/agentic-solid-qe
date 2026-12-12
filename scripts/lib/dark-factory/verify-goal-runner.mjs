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

function extractOracleTagsFromSpecs(rootDir, specs = []) {
  const found = new Set();
  for (const sp of specs) {
    const content = readSafeSpecContent(rootDir, sp);
    for (const m of content.matchAll(/@oracle:([a-z0-9][a-z0-9-]{1,63})/gi)) {
      found.add(m[1].toLowerCase());
    }
  }
  return found;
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
      return {
        solidPassed: false,
        typecheckPassed: false,
        matchedSpecs: [],
        needsCoverage: true,
        oraclesVerified: [],
        repeatSummary: { totalRuns: 0, passedRuns: 0, failedRuns: 0, flakyCount: 0 },
        summary: 'No compiled Playwright specs matched this goal; run exploration/compile first.',
        tokenUsed: 0,
      };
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

    // Automatically track shadow soak runs for any @shadow-tagged spec executed
    const shadowRecorded = [];
    const shadowWarnings = [];
    for (const sp of matchedSpecs) {
      const content = readSafeSpecContent(rootDir, sp);
      if (content.includes('@shadow')) {
        try {
          const entry = recordShadowImpl(rootDir, {
            specPath: sp,
            passed: allClean,
            requiredPasses: requiredRuns,
            riskTier: payload.riskTier || 'p1',
          });
          shadowRecorded.push(entry);
        } catch (err) {
          const msg = `Failed to record shadow soak run for '${sp}': ${err.message}`;
          shadowWarnings.push(msg);
          console.warn(`⚠️  ${msg}`);
        }
      }
    }

    // Per-oracle attribution: if matched specs declare @oracle:<id> tags, only attribute those matched oracles
    const payloadOracles = Array.isArray(payload.oracles) ? payload.oracles : [];
    let oraclesVerified = [];
    if (allClean) {
      const annotatedOracles = extractOracleTagsFromSpecs(rootDir, matchedSpecs);
      const ids = payloadOracles.map((o) => o.id).filter(Boolean);
      oraclesVerified =
        annotatedOracles.size > 0
          ? ids.filter((id) => annotatedOracles.has(String(id).toLowerCase()))
          : ids;
    }

    return {
      solidPassed,
      typecheckPassed,
      matchedSpecs,
      needsCoverage: false,
      oraclesVerified,
      repeatSummary,
      shadowRecorded,
      ...(shadowWarnings.length > 0 ? { shadowWarnings } : {}),
      tokenUsed: Number(verifyRes?.tokenUsed || 0),
      ...(allClean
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
