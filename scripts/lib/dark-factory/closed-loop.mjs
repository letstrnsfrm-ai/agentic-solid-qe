/**
 * Dark Factory Closed-Loop Helpers:
 *   - Spec snapshot/restore & multi-spec Assertion-Preservation Guard
 *   - Deterministic `heal-drift` adapter for Goal Work Orders
 *   - Bounded Agent-Seat runner (`--agent-cmd` / `runAgentSeat`) for missing coverage & non-bug drift fallback
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { healDriftWithGuardrail } from '../../heal-drift.mjs';
import { evaluateAssertionPreservation } from './autonomy-governor.mjs';
import { isDefectLoggableCategory } from '../triage-classifiers.mjs';
import { guardTreeChanges, restoreTree, snapshotTree } from './tree-guard.mjs';
import { captureHealEvolveHook } from '../evolve/distiller.mjs';

export { guardTreeChanges, restoreTree, snapshotTree };

export function parseAgentCommandLine(cmd) {
  const tokens = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < cmd.length) cur += cmd[++i];
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (quote) throw new Error(`Unterminated ${quote} quote in --agent-cmd.`);
  if (cur) tokens.push(cur);
  return tokens;
}

export function listWorkspaceFiles(rootDir, subdir, suffix) {
  const resolvedRoot = path.resolve(rootDir);
  const baseDir = path.resolve(resolvedRoot, subdir);
  if (!fs.existsSync(baseDir)) return [];
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(suffix)) {
        found.push(path.relative(resolvedRoot, full).replace(/\\/g, '/'));
      }
    }
  };
  walk(baseDir);
  return found;
}

export function snapshotSpecFiles(rootDir, specPaths = []) {
  const snapshots = new Map();
  const resolvedRoot = path.resolve(rootDir);
  for (const sp of specPaths) {
    if (typeof sp !== 'string' || !sp.trim()) continue;
    const abs = path.resolve(resolvedRoot, sp);
    const rel = path.relative(resolvedRoot, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    try {
      if (fs.existsSync(abs) && !fs.lstatSync(abs).isSymbolicLink()) {
        snapshots.set(sp, fs.readFileSync(abs, 'utf8'));
      }
    } catch {
      // ignore unreadable spec
    }
  }
  return snapshots;
}

export function restoreSpecFiles(rootDir, snapshots) {
  const resolvedRoot = path.resolve(rootDir);
  for (const [sp, content] of snapshots.entries()) {
    const abs = path.resolve(resolvedRoot, sp);
    const rel = path.relative(resolvedRoot, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    try {
      fs.writeFileSync(abs, content, 'utf8');
    } catch {
      // best effort revert
    }
  }
}

export function diffAndGuardSpecSnapshots(
  rootDir,
  beforeSnapshots,
  { blockWeakening = true, beforeSrcSnapshots = null } = {}
) {
  const resolvedRoot = path.resolve(rootDir);
  const changedSpecs = [];
  const violations = [];
  let beforeSample = '';
  let afterSample = '';

  for (const [sp, before] of beforeSnapshots.entries()) {
    const abs = path.resolve(resolvedRoot, sp);
    const rel = path.relative(resolvedRoot, abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
    if (!fs.existsSync(abs) || fs.lstatSync(abs).isSymbolicLink()) {
      violations.push(`Spec '${sp}' was deleted or replaced by a symlink during heal.`);
      continue;
    }
    const after = fs.readFileSync(abs, 'utf8');
    if (after !== before) {
      changedSpecs.push(sp);
      if (!beforeSample) {
        beforeSample = before;
        afterSample = after;
      }
      const guard = evaluateAssertionPreservation(before, after, { blockWeakening });
      if (!guard.ok) {
        for (const v of guard.violations) violations.push(`[${sp}] ${v}`);
      }
    }
  }

  if (beforeSrcSnapshots instanceof Map) {
    for (const [sp, before] of beforeSrcSnapshots.entries()) {
      const abs = path.resolve(resolvedRoot, sp);
      const rel = path.relative(resolvedRoot, abs);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      if (!fs.existsSync(abs) || fs.lstatSync(abs).isSymbolicLink()) {
        violations.push(`Source file '${sp}' was deleted or replaced by a symlink during heal.`);
        continue;
      }
      const after = fs.readFileSync(abs, 'utf8');
      if (after !== before && /\bexpect\s*\(/.test(after)) {
        violations.push(`[${sp}] SOLID violation: expect() introduced into src/ during heal.`);
      }
    }
  }

  return {
    ok: violations.length === 0,
    changedSpecs,
    violations,
    beforeSample,
    afterSample,
  };
}

export function buildGoalAgentPrompt({ phase = 'explore', workOrder = {}, matchedSpecs = [], verifyResult = {}, policy = {} } = {}) {
  const payload = workOrder?.payload || {};
  const goalId = String(payload.goalSlug || payload.goalId || workOrder?.id || 'goal-unknown');
  const oracles = Array.isArray(payload.oracles) ? payload.oracles : [];
  const routes = Array.isArray(payload.routes) ? payload.routes : [];
  const lines = [
    `Read AGENTS.md and invoke /agentic-solid-qe (Dark Factory ${phase} phase).`,
    `Goal ID: ${goalId}`,
    payload.objective ? `Objective: ${payload.objective}` : '',
    routes.length > 0 ? `Target Routes: ${routes.join(', ')}` : '',
    payload.deployedUrl ? `Target URL (BASE_URL): ${payload.deployedUrl}` : '',
    oracles.length > 0
      ? `Required Oracles (tag specs with @oracle:<id>): ${oracles.map((o) => `${o.id} (${o.type || 'ui'}: ${o.expected || o.expect || o.description || ''})`).join('; ')}`
      : '',
    `Autonomy Mode: ${policy.mode || 'dim'} | Required Soak Runs: ${policy.soakRuns || 3}`,
  ].filter(Boolean);

  if (phase === 'explore') {
    if (Array.isArray(verifyResult?.unclaimedOracles) && verifyResult.unclaimedOracles.length > 0) {
      lines.push(`Unclaimed Oracles (must add @oracle:<id> tests): ${verifyResult.unclaimedOracles.join(', ')}`);
    }
    if (Array.isArray(matchedSpecs) && matchedSpecs.length > 0) {
      lines.push(`Reference Specs (context only; extend or add new @shadow spec): ${matchedSpecs.join(', ')}`);
    }
    lines.push(
      'Task: Explore the target route(s), compile SOLID TypeScript Components/Pages/Builders/Spec(s), tag new spec(s) with @shadow and matching @oracle:<id> tags, and ensure `npx cortex verify --fast` passes cleanly.'
    );
  } else if (phase === 'heal') {
    lines.push(
      `Failing Spec(s): ${matchedSpecs.join(', ') || '(unknown)'}`,
      verifyResult?.summary ? `Failure Summary: ${String(verifyResult.summary).slice(0, 400)}` : '',
      'Task: Fix ONLY UI locator/timing drift in Page Objects/Components or spec steps. NEVER delete, skip, or weaken assertions (strict Assertion-Preservation Guard is enforced). If this is a genuine product bug, do not weaken assertions—file a defect in defects/ instead.'
    );
  }
  return lines.filter(Boolean).join('\n');
}

export function createAgentSeatRunner({ agentCmd = '', runAgentSeat = null, executorMode = 'agent-seat', timeoutMs = 0 } = {}) {
  if (typeof runAgentSeat === 'function') {
    return async ({ phase, prompt, workOrder, rootDir, policy, matchedSpecs, verifyResult }) => {
      const res = await runAgentSeat({ phase, prompt, workOrder, cwd: rootDir, rootDir, executorMode, policy, matchedSpecs, verifyResult });
      return {
        ok: res?.ok !== false,
        tokenUsed: Number(res?.tokenUsed || 0),
        error: res?.error || '',
        output: res?.output || '',
      };
    };
  }
  if (!agentCmd || !String(agentCmd).trim()) return null;

  return async ({ prompt, rootDir, policy = {} }) => {
    const parts = parseAgentCommandLine(String(agentCmd).trim());
    if (parts.length === 0) {
      return { ok: false, tokenUsed: 0, error: 'Empty --agent-cmd.' };
    }
    const resolvedTimeout =
      timeoutMs > 0 ? timeoutMs : Math.min(Number(policy?.budgetCaps?.maxWallClockMinutes || 15), 30) * 60_000;
    const res = spawnSync(parts[0], [...parts.slice(1), prompt], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: 'pipe',
      shell: false,
      timeout: resolvedTimeout,
    });
    if (res.error?.code === 'ETIMEDOUT') {
      return {
        ok: false,
        tokenUsed: 0,
        error: `Agent command timed out after ${Math.round(resolvedTimeout / 1000)}s.`,
        output: res.stdout || '',
      };
    }
    if (res.status !== 0) {
      return {
        ok: false,
        tokenUsed: 0,
        error: `Agent command exited with code ${res.status}: ${(res.stderr || res.stdout || '').slice(0, 600)}`,
        output: res.stdout || '',
      };
    }
    return { ok: true, tokenUsed: 0, output: res.stdout || '' };
  };
}

export function normalizeHealResult(res) {
  const rc = res?.rootCause;
  const category = String((rc && typeof rc === 'object' ? rc.category : rc) || res?.category || '').toLowerCase();
  const summary =
    (rc && typeof rc === 'object' ? rc.summary : '') || res?.summary || res?.reason || res?.message || '';
  const appliedChanges = Array.isArray(res?.appliedChanges) ? res.appliedChanges : [];
  const wasHealed =
    (res?.status === 'healed' || appliedChanges.length > 0) && !res?.rolledBack && res?.status !== 'rolled-back';
  return {
    category,
    summary: String(summary || ''),
    defectPath: res?.defectFile || res?.defectPath || '',
    appliedChanges,
    wasHealed,
    status: res?.status || '',
  };
}

export function createDefaultGoalHealRunner({ healImpl = healDriftWithGuardrail } = {}) {
  return async function defaultGoalHealRunner({ rootDir, workOrder = {}, matchedSpecs = [], verifyResult = {} } = {}) {
    const healedSpecs = [];
    const defectsFiled = [];
    let isAppBug = false;
    let summary = '';
    const rawUrl = workOrder?.payload?.deployedUrl;
    const extraEnv =
      typeof rawUrl === 'string' && /^https?:\/\//i.test(rawUrl.trim())
        ? { BASE_URL: rawUrl.trim() }
        : undefined;

    for (const specPath of matchedSpecs) {
      try {
        const raw = await healImpl(rootDir, {
          spec: specPath,
          fallbackError: verifyResult?.summary || '',
          apply: true,
          verifyAffected: true,
          logDefect: false,
          ...(extraEnv ? { extraEnv } : {}),
        });
        captureHealEvolveHook(rootDir, raw);
        const res = normalizeHealResult(raw);
        if (res.defectPath) defectsFiled.push(res.defectPath);
        if (isDefectLoggableCategory(res.category)) {
          isAppBug = true;
          summary = res.summary || `Product regression (${res.category}) detected while triaging ${specPath}.`;
        } else if (res.wasHealed) {
          healedSpecs.push(specPath);
        } else if (res.summary) {
          summary = res.summary;
        } else if (res.status) {
          summary = `heal-drift status '${res.status}' for ${specPath}.`;
        }
      } catch (err) {
        summary = `Deterministic heal-drift error for ${specPath}: ${err.message}`;
      }
    }

    return {
      healed: healedSpecs.length > 0 && !isAppBug,
      healedSpecs,
      classification: isAppBug ? 'APP_BUG' : healedSpecs.length > 0 ? 'LOCATOR_DRIFT' : 'UNHEALED',
      defectsFiled,
      summary,
    };
  };
}

export async function runClosedLoopRecovery({
  rootDir,
  workOrder,
  reuse,
  primaryRoute,
  policy,
  verifyRunner,
  verifyResult,
  healRunner,
  agentSeatRunner,
  runReuseAdvisorImpl,
  evaluateSoakImpl,
}) {
  const payload = workOrder?.payload || {};
  const goalId = String(payload.goalSlug || payload.goalId || workOrder?.id || 'goal-unknown');
  let currentVerify = verifyResult;
  let currentReuse = reuse;
  let extraTokenUsed = 0;
  const specsCreated = [];
  const filesTouched = [];
  const specsHealed = [];
  const defectsFiled = [];
  let beforeSpec = '';
  let afterSpec = '';
  let treeGuardPassed = false;
  const guardViolations = [];

  // 1. Missing coverage delegation (FRESH_EXPLORE / RESUME_EXPLORE)
  if (currentVerify?.needsCoverage === true) {
    if (typeof agentSeatRunner === 'function' && policy.mode !== 'guided') {
      const preExistingSpecs = new Set(listWorkspaceFiles(rootDir, 'tests', '.spec.ts'));
      const exploreSnap = snapshotTree(rootDir);
      const explorePrompt = buildGoalAgentPrompt({
        phase: 'explore',
        workOrder,
        matchedSpecs: currentVerify?.matchedSpecs || [],
        verifyResult: currentVerify,
        policy,
      });
      const agentRes = await agentSeatRunner({
        phase: 'explore',
        prompt: explorePrompt,
        workOrder,
        rootDir,
        policy,
      });
      extraTokenUsed += Number(agentRes?.tokenUsed || 0);
      {
        const touched = guardTreeChanges(rootDir, exploreSnap, { phase: 'explore' });
        filesTouched.push(...touched.filesTouched);
        for (const f of touched.createdFiles) {
          if (/^tests\/.*\.spec\.ts$/.test(f) && !preExistingSpecs.has(f)) specsCreated.push(f);
        }
      }
      if (agentRes?.ok !== false) {
        currentReuse = runReuseAdvisorImpl(rootDir, {
          route: primaryRoute,
          entity: payload.entity || '',
          action: payload.action || '',
          squad: workOrder?.squad && workOrder.squad !== 'default' ? workOrder.squad : '',
        });
        currentVerify = await verifyRunner({ rootDir, workOrder, reuse: currentReuse, policy });
        if (Array.isArray(currentVerify?.matchedSpecs) && currentVerify.matchedSpecs.length > 0) {
          const newlyCreated = currentVerify.matchedSpecs.filter((s) => !preExistingSpecs.has(s));
          for (const f of newlyCreated) if (!specsCreated.includes(f)) specsCreated.push(f);
        }
      } else {
        currentVerify = {
          ...currentVerify,
          summary: agentRes.error || 'Agent-seat exploration failed for missing coverage goal.',
        };
      }
    } else {
      return {
        needsCoverageBlocked: true,
        verifyResult: currentVerify,
        reuse: currentReuse,
        extraTokenUsed,
        specsCreated,
        filesTouched: [...new Set(filesTouched)],
        specsHealed,
        defectsFiled,
        beforeSpec,
        afterSpec,
        guardViolations,
      };
    }
  }

  // 2. Failure triage & self-healing (Deterministic heal-drift -> Bounded 1-pass agent-seat fallback)
  const initialSoak = evaluateSoakImpl(currentVerify?.repeatSummary || {}, policy);
  const canAttemptHeal =
    !currentVerify?.needsCoverage &&
    Boolean(currentVerify?.typecheckPassed) &&
    Boolean(currentVerify?.solidPassed) &&
    !initialSoak.ok &&
    !(currentVerify?.beforeSpec && currentVerify?.afterSpec) &&
    (typeof healRunner === 'function' || typeof agentSeatRunner === 'function');

  if (canAttemptHeal && policy.mode !== 'guided') {
    const targetSpecs = Array.isArray(currentVerify?.matchedSpecs) ? currentVerify.matchedSpecs : [];
    const blockWeakening = policy.assertionGuard?.blockWeakening !== false;
    let resolvedByHeal = false;
    let classifiedAppBug = false;

    if (typeof healRunner === 'function' && targetSpecs.length > 0) {
      const treeSnap = snapshotTree(rootDir);
      const healRes = await healRunner({ rootDir, workOrder, matchedSpecs: targetSpecs, verifyResult: currentVerify, policy });
      if (Array.isArray(healRes?.defectsFiled) && healRes.defectsFiled.length > 0) {
        defectsFiled.push(...healRes.defectsFiled);
      }
      if (String(healRes?.classification || '').toUpperCase() === 'APP_BUG') {
        classifiedAppBug = true;
        if (defectsFiled.length === 0) defectsFiled.push(`defects/DEFECT-${goalId}-app-bug.md`);
      } else if (healRes?.healed) {
        const diffCheck = guardTreeChanges(rootDir, treeSnap, { blockWeakening, phase: 'heal' });
        if (!diffCheck.ok) {
          restoreTree(rootDir, treeSnap);
          guardViolations.push(...diffCheck.violations);
        } else {
          filesTouched.push(...diffCheck.filesTouched);
          treeGuardPassed = true;
          if (diffCheck.changedSpecs.length > 0) {
            specsHealed.push(...diffCheck.changedSpecs);
            beforeSpec = diffCheck.beforeSample;
            afterSpec = diffCheck.afterSample;
          } else if (Array.isArray(healRes.healedSpecs) && healRes.healedSpecs.length > 0) {
            specsHealed.push(...healRes.healedSpecs);
          }
          currentVerify = await verifyRunner({ rootDir, workOrder, reuse: currentReuse, policy });
          const postSoak = evaluateSoakImpl(currentVerify?.repeatSummary || {}, policy);
          resolvedByHeal = Boolean(currentVerify?.solidPassed && currentVerify?.typecheckPassed && postSoak.ok);
        }
      }
    }

    if (
      !resolvedByHeal &&
      !classifiedAppBug &&
      guardViolations.length === 0 &&
      typeof agentSeatRunner === 'function' &&
      targetSpecs.length > 0
    ) {
      const treeSnap2 = snapshotTree(rootDir);
      const preDefects = new Set(listWorkspaceFiles(rootDir, 'defects', '.md'));
      const healPrompt = buildGoalAgentPrompt({ phase: 'heal', workOrder, matchedSpecs: targetSpecs, verifyResult: currentVerify, policy });
      const agentRes = await agentSeatRunner({ phase: 'heal', prompt: healPrompt, workOrder, matchedSpecs: targetSpecs, verifyResult: currentVerify, rootDir, policy });
      extraTokenUsed += Number(agentRes?.tokenUsed || 0);
      const diffCheck = guardTreeChanges(rootDir, treeSnap2, { blockWeakening, phase: 'heal' });
      if (!diffCheck.ok) {
        restoreTree(rootDir, treeSnap2);
        guardViolations.push(...diffCheck.violations);
      } else if (agentRes?.ok !== false) {
        for (const df of listWorkspaceFiles(rootDir, 'defects', '.md')) {
          if (!preDefects.has(df) && /\/DEFECT-[^/]+\.md$/i.test(df)) defectsFiled.push(df);
        }
        filesTouched.push(...diffCheck.filesTouched);
        treeGuardPassed = true;
        if (diffCheck.changedSpecs.length > 0) {
          specsHealed.push(...diffCheck.changedSpecs);
          beforeSpec = beforeSpec || diffCheck.beforeSample;
          afterSpec = diffCheck.afterSample;
        }
        currentVerify = await verifyRunner({ rootDir, workOrder, reuse: currentReuse, policy });
      }
    }
  }

  return {
    needsCoverageBlocked: false,
    verifyResult: currentVerify,
    reuse: currentReuse,
    extraTokenUsed,
    specsCreated,
    filesTouched: [...new Set(filesTouched)],
    specsHealed,
    defectsFiled,
    beforeSpec,
    afterSpec,
    treeGuardPassed,
    guardViolations,
  };
}
