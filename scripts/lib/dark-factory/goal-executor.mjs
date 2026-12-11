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
import { runReuseAdvisor } from '../reuse-cli.mjs';
import {
  evaluateAssertionPreservation,
  evaluateAutoMergeEligibility,
  evaluateGatePolicy,
  evaluateSoakResult,
  loadAutonomyPolicy,
} from './autonomy-governor.mjs';
import { buildGoalVerdict, writeGoalVerdict } from './verdict.mjs';

export async function executeGoalWorkOrder({
  rootDir = process.cwd(),
  workOrder,
  cloudClient = null,
  verifyRunner = null,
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
  const reuse = runReuseAdvisor(rootDir, {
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

  const verifyResult = await verifyRunner({ rootDir, workOrder, reuse, policy });

  // 5. Assertion-Preservation Guard (fail closed if specs were healed without before/after diff)
  const specsHealed = Array.isArray(verifyResult.specsHealed) ? verifyResult.specsHealed : [];
  let assertionGuardPassed = true;
  if (verifyResult.beforeSpec && verifyResult.afterSpec) {
    const guard = evaluateAssertionPreservation(verifyResult.beforeSpec, verifyResult.afterSpec, {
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
        defectsFiled: [...(verifyResult.defectsFiled || []), defectRef],
        soakResult: { ok: false, passedRuns: 0, requiredRuns: policy.soakRuns },
        tokenUsed: verifyResult.tokenUsed || 0,
        autoMergeEligible: false,
        summary: guard.violations.join(' '),
      });
      if (!dryRun) writeGoalVerdict(rootDir, verdict);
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
    assertionGuardPassed = false;
  }

  // 6. Soak Burn-In, Typecheck, SOLID & Auto-Merge Governor
  const soakEval = evaluateSoakResult(verifyResult.repeatSummary || {}, policy);
  const defectsFiled = Array.isArray(verifyResult.defectsFiled) ? verifyResult.defectsFiled : [];
  const solidPassed = Boolean(verifyResult.solidPassed);
  const typecheckPassed = Boolean(verifyResult.typecheckPassed);
  const allCoreChecksGreen = solidPassed && typecheckPassed && soakEval.ok && assertionGuardPassed;
  const status =
    defectsFiled.length > 0 ? 'defect_found' : allCoreChecksGreen ? 'passed' : 'quarantined';

  const autoMerge = evaluateAutoMergeEligibility(
    {
      solidPassed,
      typecheckPassed,
      soakPassed: soakEval.ok,
      assertionGuardPassed,
      budgetExceeded: Number(verifyResult.tokenUsed || 0) > Number(policy.budgetCaps?.maxTokensPerGoal || 30000),
    },
    policy
  );

  // Never echo payload.oracles blindly; only report oracles actually verified by verifyRunner
  const verifiedOracles = Array.isArray(verifyResult.oraclesVerified) ? verifyResult.oraclesVerified : [];
  const summaryParts = [];
  if (!typecheckPassed) summaryParts.push('TypeScript check failed.');
  if (!solidPassed) summaryParts.push('SOLID audit failed.');
  if (!assertionGuardPassed) summaryParts.push('Assertion guard unverified for healed spec.');
  summaryParts.push(soakEval.reason);

  const verdict = buildGoalVerdict({
    goalId,
    runId: goalRunId,
    status,
    mode: policy.mode,
    oraclesVerified: verifiedOracles,
    specsCreated: verifyResult.specsCreated || [],
    specsHealed,
    defectsFiled,
    soakResult: {
      ok: soakEval.ok,
      passedRuns: verifyResult.repeatSummary?.passedRuns ?? 0,
      requiredRuns: policy.soakRuns,
    },
    tokenUsed: verifyResult.tokenUsed || 0,
    autoMergeEligible: status === 'passed' && autoMerge.eligible,
    prUrl: verifyResult.prUrl || null,
    summary: verifyResult.summary || summaryParts.join(' '),
  });

  if (!dryRun) writeGoalVerdict(rootDir, verdict);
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
  policyOverride = null,
  dryRun = false,
} = {}) {
  const res = await executeGoalWorkOrder({
    rootDir: cwd,
    workOrder,
    cloudClient,
    verifyRunner,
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
        summary: res.verdict?.summary || 'Human approval required to proceed under guided policy.',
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
      branchName: workOrder.branchName || undefined,
      tokenUsed,
      ...(res.ok ? {} : { error: res.verdict?.summary || `Goal verdict: ${res.verdict?.status}` }),
    });
  }
  return { outcome: status, tokenUsed, verdict: res.verdict };
}
