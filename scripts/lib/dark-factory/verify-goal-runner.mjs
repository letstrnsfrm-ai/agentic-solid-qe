/**
 * Real Dark Factory Goal Verifier (`defaultVerifyGoalRunner`).
 *
 * Executes actual `runFastVerify` (`tsc --noEmit` + `audit:solid` + `validate-tapes`
 * + `soakRuns`× Playwright execution) against the specs matched for a Goal Work Order,
 * records `@shadow` soak progress automatically, and fails closed whenever no
 * compiled specs match the goal.
 */
import fs from 'node:fs';
import path from 'node:path';
import { runFastVerify } from '../../verify-fast.mjs';
import { recordShadowRun } from './shadow-promote.mjs';

function isShadowSpec(rootDir, specRel) {
  try {
    const abs = path.resolve(rootDir, specRel);
    const rel = path.relative(path.resolve(rootDir), abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
    if (!fs.existsSync(abs) || fs.lstatSync(abs).isSymbolicLink()) return false;
    return fs.readFileSync(abs, 'utf8').includes('@shadow');
  } catch {
    return false;
  }
}

export function createRealVerifyGoalRunner({
  runVerifyImpl = runFastVerify,
  recordShadowImpl = recordShadowRun,
} = {}) {
  return async function verifyGoalRunner({ rootDir = process.cwd(), workOrder, reuse, policy } = {}) {
    const payload = workOrder?.payload || {};
    const explicitSpecs = Array.isArray(payload.specs) ? payload.specs.filter(Boolean) : [];
    const matchedSpecs = explicitSpecs.length > 0
      ? explicitSpecs
      : Array.isArray(reuse?.matchedSpecs)
        ? reuse.matchedSpecs.filter(Boolean)
        : [];

    const requiredRuns = Math.max(1, Number(policy?.soakRuns || 3));

    // Fail closed: never fabricate a pass when no compiled Playwright spec covers this goal
    if (matchedSpecs.length === 0) {
      return {
        solidPassed: false,
        typecheckPassed: false,
        oraclesVerified: [],
        repeatSummary: { totalRuns: 0, passedRuns: 0, failedRuns: 0, flakyCount: 0 },
        summary: 'No compiled Playwright specs matched this goal; run exploration/compile first.',
        tokenUsed: 0,
      };
    }

    const verifyRes = await runVerifyImpl({
      rootDir,
      fast: true,
      specs: matchedSpecs,
      noAffected: true,
      repeat: requiredRuns,
      skipMap: true,
      quiet: true,
      compact: true,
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
    for (const sp of matchedSpecs) {
      if (isShadowSpec(rootDir, sp)) {
        try {
          const entry = recordShadowImpl(rootDir, {
            specPath: sp,
            passed: allClean,
            requiredPasses: requiredRuns,
            riskTier: payload.riskTier || 'p1',
          });
          shadowRecorded.push(entry);
        } catch {
          /* non-fatal ledger error */
        }
      }
    }

    const payloadOracles = Array.isArray(payload.oracles) ? payload.oracles : [];
    const oraclesVerified = allClean ? payloadOracles.map((o) => o.id).filter(Boolean) : [];

    return {
      solidPassed,
      typecheckPassed,
      oraclesVerified,
      repeatSummary,
      shadowRecorded,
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
