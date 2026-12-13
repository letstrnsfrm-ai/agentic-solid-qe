/**
 * Dark Factory Headless Goal Executor (`goal_execution` work-order driver).
 *
 * Bridges Cortex Cloud Work Orders and the local deterministic Cortex engine:
 *   1. Loads Autonomy Policy (`guided | dim | dark`)
 *   2. Evaluates Spec-First Reuse (`runReuseAdvisor`) for the goal's route/oracles
 *   3. Runs gate policy (parks cleanly on auth-expired OR guided escalation)
 *   4. Fails closed if no real `verifyRunner` is configured (zero fabricated passes)
 *   5. Enforces fail-closed Assertion-Preservation Guard on heals, typecheck, and soak burn-in
 *   6. Writes & posts standardized Goal Run Verdict back to Cortex Cloud
 */
import fs from 'node:fs';
import path from 'node:path';
import { runReuseAdvisor } from '../reuse-cli.mjs';
import {
  evaluateAssertionPreservation,
  evaluateAutoMergeEligibility,
  evaluateGatePolicy,
  evaluateSoakResult,
  loadAutonomyPolicy,
} from './autonomy-governor.mjs';
import { buildGoalVerdict, writeGoalVerdict } from './verdict.mjs';
import { promoteReadyShadowSpecs } from './shadow-promote.mjs';
import { runClosedLoopRecovery } from './closed-loop.mjs';
import { publishGoalPr } from './pr-publisher.mjs';
import { writeAssertionGuardDefect } from './guard-defect.mjs';

export async function executeGoalWorkOrder({
  rootDir = process.cwd(),
  workOrder,
  cloudClient = null,
  verifyRunner = null,
  healRunner = null,
  agentSeatRunner = null,
  publishPr = false,
  prPublisher = publishGoalPr,
  baseBranch = '',
  policyOverride = null,
  dryRun = false,
} = {}) {
  const payload = workOrder?.payload || {};
  const goalId = String(payload.goalSlug || payload.goalId || workOrder?.id || 'goal-unknown');
  const goalRunId = String(payload.goalRunId || workOrder?.goalRunId || workOrder?.id || 'run-local');
  const { policy } = policyOverride
    ? { policy: policyOverride }
    : loadAutonomyPolicy(rootDir, { fallbackMode: 'dim' });

  // 1. Check auth-expired precondition via Gate Policy
  if (payload.authExpired) {
    const gateDecision = evaluateGatePolicy({ gateId: 'auth-expired' }, policy);
    const verdict = buildGoalVerdict({
      goalId,
      runId: goalRunId,
      status: 'blocked_auth',
      mode: policy.mode,
      summary: gateDecision.reason,
    });
    if (!dryRun) writeGoalVerdict(rootDir, verdict);
    if (cloudClient?.postVerdict) await cloudClient.postVerdict(goalRunId, verdict);
    return { ok: false, decision: gateDecision.decision, gateId: 'auth-expired', verdict };
  }

  // 2. Spec-First Reuse Planning
  const primaryRoute = (Array.isArray(payload.routes) && payload.routes[0]) || payload.routeShard || '/';
  let reuse = runReuseAdvisor(rootDir, {
    route: primaryRoute,
    entity: payload.entity || '',
    action: payload.action || '',
    squad: workOrder?.squad && workOrder.squad !== 'default' ? workOrder.squad : '',
  });

  // 3. Evaluate routine gate under Autonomy Policy
  const gateId = reuse.tier === 'SPEC_REUSE' ? 'tape-clone' : 'scenario-approval';
  const gateOptions = [{ index: 1, label: reuse.recommendedCommand || 'Execute goal', command: reuse.recommendedCommand || 'execute', recommended: true }];
  const gateDecision = evaluateGatePolicy(
    { gateId, options: gateOptions },
    policy,
    { tokenUsed: Number(workOrder?.tokenUsed || 0) }
  );

  if (gateDecision.decision === 'HARD_PAUSE' || gateDecision.decision === 'ESCALATE_HUMAN') {
    const isBudget = gateDecision.reason.includes('budget');
    const verdict = buildGoalVerdict({
      goalId,
      runId: goalRunId,
      status: isBudget ? 'budget_exceeded' : 'quarantined',
      mode: policy.mode,
      tokenUsed: Number(workOrder?.tokenUsed || 0),
      soakResult: { ok: false, passedRuns: 0, requiredRuns: policy.soakRuns },
      gateOptions,
      summary: gateDecision.reason,
    });
    if (!dryRun) writeGoalVerdict(rootDir, verdict);
    if (cloudClient?.postVerdict) await cloudClient.postVerdict(goalRunId, verdict);
    return {
      ok: false,
      decision: gateDecision.decision,
      gateId,
      gateOptions,
      verdict,
    };
  }

  // 4. Fail closed if no real verifyRunner was supplied (never fabricate a passing run)
  if (typeof verifyRunner !== 'function') {
    const summary = 'No verifyRunner configured; refusing to fabricate goal verification.';
    const verdict = buildGoalVerdict({
      goalId,
      runId: goalRunId,
      status: 'quarantined',
      mode: policy.mode,
      oraclesVerified: [],
      soakResult: { ok: false, passedRuns: 0, requiredRuns: policy.soakRuns },
      tokenUsed: Number(workOrder?.tokenUsed || 0),
      autoMergeEligible: false,
      summary,
    });
    if (!dryRun) writeGoalVerdict(rootDir, verdict);
    if (cloudClient?.postVerdict) {
      await cloudClient.postVerdict(goalRunId, {
        ...verdict,
        solidPassed: false,
        typecheckPassed: false,
        assertionGuardPassed: false,
      });
    }
    return { ok: false, decision: 'QUARANTINE_UNVERIFIED', reuseTier: reuse.tier, verdict };
  }

  const initialVerify = await verifyRunner({ rootDir, workOrder, reuse, policy });

  // 4b/4c. Closed-Loop Recovery: missing-coverage delegation & 2-pass assertion-guarded self-heal
  const recovery = await runClosedLoopRecovery({
    rootDir,
    workOrder,
    reuse,
    primaryRoute,
    policy,
    verifyRunner,
    verifyResult: initialVerify,
    healRunner,
    agentSeatRunner,
    runReuseAdvisorImpl: runReuseAdvisor,
    evaluateSoakImpl: evaluateSoakResult,
  });
  reuse = recovery.reuse;
  const verifyResult = recovery.verifyResult;
  const extraTokenUsed = recovery.extraTokenUsed;
  const closedLoopSpecsCreated = recovery.specsCreated;
  const closedLoopSpecsHealed = recovery.specsHealed;
  const closedLoopDefects = recovery.defectsFiled;
  const closedLoopBeforeSpec = recovery.beforeSpec;
  const closedLoopAfterSpec = recovery.afterSpec;
  const closedLoopGuardViolations = recovery.guardViolations;

  if (recovery.needsCoverageBlocked) {
    const verdict = buildGoalVerdict({
      goalId,
      runId: goalRunId,
      status: 'quarantined',
      mode: policy.mode,
      oraclesVerified: [],
      soakResult: { ok: false, passedRuns: 0, requiredRuns: policy.soakRuns },
      tokenUsed: Number(workOrder?.tokenUsed || 0),
      autoMergeEligible: false,
      unclaimedOracles: verifyResult.unclaimedOracles || [],
      filesTouched: recovery.filesTouched || [],
      gateOptions: [
        { index: 1, label: `Explore & compile specs for goal '${goalId}' (requires agent-seat)`, command: `npx cortex goal run --id ${goalId} --mode dim --agent-cmd "<agent>"`, recommended: true },
        { index: 2, label: 'Cancel work order', command: 'cancel' },
      ],
      summary: verifyResult.summary || 'No compiled specs matched goal; agent-seat exploration required.',
    });
    if (!dryRun) writeGoalVerdict(rootDir, verdict);
    if (cloudClient?.postVerdict) {
      await cloudClient.postVerdict(goalRunId, {
        ...verdict,
        solidPassed: false,
        typecheckPassed: false,
        assertionGuardPassed: true,
      });
    }
    return {
      ok: false,
      decision: 'NEEDS_COVERAGE',
      gateId: 'missing-coverage',
      gateOptions: [
        {
          index: 1,
          label: `Explore & compile specs for goal '${goalId}' (requires agent-seat)`,
          command: `npx cortex goal run --id ${goalId}`,
          recommended: true,
        },
        { index: 2, label: 'Cancel work order', command: 'cancel' },
      ],
      reuseTier: reuse.tier,
      verdict,
    };
  }

  // 5. Assertion-Preservation Guard (fail closed if closed-loop guard tripped OR specs healed without before/after diff)
  if (closedLoopGuardViolations.length > 0) {
    const defectRef = `defects/DEFECT-${goalId}-assertion-guard.md`;
    const verdict = buildGoalVerdict({
      goalId,
      runId: goalRunId,
      status: 'defect_found',
      mode: policy.mode,
      oraclesVerified: [],
      defectsFiled: [...new Set([...(verifyResult.defectsFiled || []), ...closedLoopDefects, defectRef])],
      soakResult: { ok: false, passedRuns: 0, requiredRuns: policy.soakRuns },
      tokenUsed: Number(verifyResult.tokenUsed || 0) + extraTokenUsed,
      autoMergeEligible: false,
      summary: closedLoopGuardViolations.join(' '),
    });
    if (!dryRun) {
      writeAssertionGuardDefect(rootDir, defectRef, goalId, closedLoopGuardViolations);
      writeGoalVerdict(rootDir, verdict);
    }
    if (cloudClient?.postVerdict) {
      await cloudClient.postVerdict(goalRunId, {
        ...verdict,
        solidPassed: Boolean(verifyResult.solidPassed),
        typecheckPassed: Boolean(verifyResult.typecheckPassed),
        assertionGuardPassed: false,
      });
    }
    return { ok: false, decision: 'QUARANTINE_DEFECT', verdict };
  }

  const specsHealed = [...new Set([...(Array.isArray(verifyResult.specsHealed) ? verifyResult.specsHealed : []), ...closedLoopSpecsHealed])];
  const beforeSpec = verifyResult.beforeSpec || closedLoopBeforeSpec;
  const afterSpec = verifyResult.afterSpec || closedLoopAfterSpec;
  let assertionGuardPassed = true;
  if (beforeSpec && afterSpec) {
    const guard = evaluateAssertionPreservation(beforeSpec, afterSpec, {
      blockWeakening: policy.assertionGuard?.blockWeakening !== false,
    });
    assertionGuardPassed = guard.ok;
    if (!guard.ok) {
      const defectRef = `defects/DEFECT-${goalId}-assertion-guard.md`;
      const verdict = buildGoalVerdict({
        goalId,
        runId: goalRunId,
        status: 'defect_found',
        mode: policy.mode,
        oraclesVerified: [],
        defectsFiled: [...new Set([...(verifyResult.defectsFiled || []), ...closedLoopDefects, defectRef])],
        soakResult: { ok: false, passedRuns: 0, requiredRuns: policy.soakRuns },
        tokenUsed: Number(verifyResult.tokenUsed || 0) + extraTokenUsed,
        autoMergeEligible: false,
        summary: guard.violations.join(' '),
      });
      if (!dryRun) {
        writeAssertionGuardDefect(rootDir, defectRef, goalId, guard.violations);
        writeGoalVerdict(rootDir, verdict);
      }
      if (cloudClient?.postVerdict) {
        await cloudClient.postVerdict(goalRunId, {
          ...verdict,
          solidPassed: Boolean(verifyResult.solidPassed),
          typecheckPassed: Boolean(verifyResult.typecheckPassed),
          assertionGuardPassed: false,
        });
      }
      return { ok: false, decision: 'QUARANTINE_DEFECT', verdict };
    }
  } else if (specsHealed.length > 0) {
    assertionGuardPassed = Boolean(recovery.treeGuardPassed);
  }

  // 6. Soak Burn-In, Typecheck, SOLID & Auto-Merge Governor
  const soakEval = evaluateSoakResult(verifyResult.repeatSummary || {}, policy);
  const defectsFiled = [...new Set([...(Array.isArray(verifyResult.defectsFiled) ? verifyResult.defectsFiled : []), ...closedLoopDefects])];
  const solidPassed = Boolean(verifyResult.solidPassed);
  const typecheckPassed = Boolean(verifyResult.typecheckPassed);
  const declaredOracleIds = (Array.isArray(payload.oracles) ? payload.oracles : [])
    .map((o) => String(typeof o === 'string' ? o : o?.id || '').trim())
    .filter(Boolean);
  const verifiedLower = new Set((Array.isArray(verifyResult.oraclesVerified) ? verifyResult.oraclesVerified : []).map((o) => String(o).toLowerCase()));
  const missingOracles = declaredOracleIds.filter((id) => !verifiedLower.has(id.toLowerCase()));
  const oraclesComplete = missingOracles.length === 0;
  const allCoreChecksGreen = solidPassed && typecheckPassed && soakEval.ok && assertionGuardPassed && oraclesComplete;
  const status =
    defectsFiled.length > 0 ? 'defect_found' : allCoreChecksGreen ? 'passed' : 'quarantined';
  const totalTokens = Number(verifyResult.tokenUsed || 0) + extraTokenUsed;

  const autoMerge = evaluateAutoMergeEligibility(
    {
      solidPassed,
      typecheckPassed,
      soakPassed: soakEval.ok,
      assertionGuardPassed,
      budgetExceeded: totalTokens > Number(policy.budgetCaps?.maxTokensPerGoal || 30000),
    },
    policy
  );

  // 7. Automatic @shadow promotion when soak threshold is met under shadow_promote / auto_merge
  const specsPromoted = [];
  if (
    status === 'passed' &&
    !dryRun &&
    (policy.mergePolicy === 'shadow_promote' || policy.mergePolicy === 'auto_merge')
  ) {
    const matched = Array.isArray(verifyResult.matchedSpecs) ? verifyResult.matchedSpecs : [];
    for (const sp of matched) {
      try {
        const promo = promoteReadyShadowSpecs(rootDir, { dryRun: false, specPath: sp });
        for (const item of promo.promoted || []) {
          specsPromoted.push(item.specPath);
        }
      } catch (err) {
        console.warn(`⚠️  Shadow promotion skipped for '${sp}': ${err.message}`);
      }
    }
  }

  // Never echo payload.oracles blindly; only report oracles actually verified by verifyRunner
  const verifiedOracles = Array.isArray(verifyResult.oraclesVerified) ? verifyResult.oraclesVerified : [];
  const specsCreated = [...new Set([...(Array.isArray(verifyResult.specsCreated) ? verifyResult.specsCreated : []), ...closedLoopSpecsCreated])];
  const summaryParts = [];
  if (!typecheckPassed) summaryParts.push('TypeScript check failed.');
  if (!solidPassed) summaryParts.push('SOLID audit failed.');
  if (!assertionGuardPassed) summaryParts.push('Assertion guard unverified for healed spec.');
  if (!oraclesComplete) summaryParts.push(`Oracle(s) not verified: ${missingOracles.join(', ')}.`);
  summaryParts.push(soakEval.reason);

  let prUrl = verifyResult.prUrl || null;
  let branchName = workOrder?.branchName || null;
  let publishResult = null;

  let verdict = buildGoalVerdict({
    goalId,
    runId: goalRunId,
    status,
    mode: policy.mode,
    oraclesVerified: verifiedOracles,
    specsCreated,
    specsHealed,
    specsPromoted,
    defectsFiled,
    soakResult: {
      ok: soakEval.ok,
      passedRuns: verifyResult.repeatSummary?.passedRuns ?? 0,
      requiredRuns: policy.soakRuns,
    },
    tokenUsed: totalTokens,
    autoMergeEligible: status === 'passed' && autoMerge.eligible,
    branchName,
    prUrl,
    summary: verifyResult.summary || summaryParts.join(' '),
  });

  // 8. Write the verdict BEFORE publishing so the PR contains it; re-write with prUrl afterwards.
  const touchedFiles = [
    ...new Set(
      [
        ...(recovery.filesTouched || []),
        ...specsCreated,
        ...specsHealed,
        ...specsPromoted,
        ...defectsFiled,
        '.agents/domain/soak-ledger.json',
      ].filter((f) => typeof f === 'string' && f)
    ),
  ];
  verdict = buildGoalVerdict({ ...verdict, filesTouched: touchedFiles });
  let verdictRel = '';
  if (!dryRun) verdictRel = writeGoalVerdict(rootDir, verdict).relPath;

  // Opt-In Git Branch & PR Publishing (--publish-pr / CORTEX_PUBLISH_PR=1)
  if (status === 'passed' && !dryRun && publishPr && typeof prPublisher === 'function') {
    publishResult = await prPublisher({
      rootDir,
      workOrder,
      verdict,
      policy,
      autoMergeEligible: verdict.autoMergeEligible,
      baseBranch,
      touchedFiles: [...touchedFiles, verdictRel].filter(Boolean),
    });
    if (publishResult?.prUrl || publishResult?.branchName) {
      prUrl = publishResult.prUrl || prUrl;
      branchName = publishResult.branchName || branchName;
      verdict = buildGoalVerdict({
        ...verdict,
        branchName,
        prUrl,
      });
      writeGoalVerdict(rootDir, verdict);
    }
  }

  if (cloudClient?.postVerdict) {
    await cloudClient.postVerdict(goalRunId, {
      ...verdict,
      solidPassed,
      typecheckPassed,
      assertionGuardPassed,
    });
  }

  return {
    ok: status === 'passed',
    decision: gateDecision.decision,
    reuseTier: reuse.tier,
    autoMerge,
    ...(publishResult ? { publishResult } : {}),
    verdict,
  };
}

/**
 * Runner-daemon adapter for `workOrder.type === 'goal_execution'`.
 * Executes the goal work order, posts its Goal Run Verdict, and transitions
 * the work order lifecycle event (`completed` | `waiting_gate` | `failed`).
 */
export async function runRunnerGoalExecution({
  workOrder,
  runnerId,
  cwd = process.cwd(),
  cloudClient,
  verifyRunner = null,
  healRunner = null,
  agentSeatRunner = null,
  publishPr = false,
  prPublisher = publishGoalPr,
  baseBranch = '',
  policyOverride = null,
  dryRun = false,
} = {}) {
  const res = await executeGoalWorkOrder({
    rootDir: cwd,
    workOrder,
    cloudClient,
    verifyRunner,
    healRunner,
    agentSeatRunner,
    publishPr,
    prPublisher,
    baseBranch,
    policyOverride,
    dryRun,
  });
  const tokenUsed = Number(res.verdict?.tokenUsed || 0);

  if (res.decision === 'HARD_PAUSE' && res.verdict?.status === 'blocked_auth') {
    if (cloudClient?.postGate) {
      await cloudClient.postGate(workOrder.id, {
        runnerId,
        gateId: 'auth-expired',
        summary: res.verdict.summary || 'Persona auth session expired; refresh via cortex auth push.',
        options: [
          { index: 1, label: 'Refresh auth session & retry', command: 'cortex auth push', recommended: true },
          { index: 2, label: 'Cancel work order', command: 'cancel' },
        ],
        branchName: workOrder.branchName || undefined,
      });
    }
    return { outcome: 'waiting_gate', gateId: 'auth-expired', verdict: res.verdict };
  }

  if (res.decision === 'ESCALATE_HUMAN') {
    const parkedGateId = res.gateId || 'human-approval';
    if (cloudClient?.postGate) {
      await cloudClient.postGate(workOrder.id, {
        runnerId,
        gateId: parkedGateId,
        summary: res.verdict?.summary || 'Human or agent-seat approval required to proceed.',
        options:
          Array.isArray(res.gateOptions) && res.gateOptions.length > 0
            ? res.gateOptions
            : [
                { index: 1, label: 'Approve & execute goal', command: 'execute', recommended: true },
                { index: 2, label: 'Cancel work order', command: 'cancel' },
              ],
        branchName: workOrder.branchName || undefined,
      });
    }
    return { outcome: 'waiting_gate', gateId: parkedGateId, verdict: res.verdict };
  }

  const status = res.ok ? 'completed' : 'failed';
  if (cloudClient?.postEvent) {
    await cloudClient.postEvent(workOrder.id, {
      runnerId,
      status,
      branchName: res.verdict?.branchName || workOrder.branchName || undefined,
      prUrl: res.verdict?.prUrl || undefined,
      tokenUsed,
      ...(res.ok ? {} : { error: res.verdict?.summary || `Goal verdict: ${res.verdict?.status}` }),
    });
  }
  return { outcome: status, tokenUsed, verdict: res.verdict };
}
