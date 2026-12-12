/**
 * Dark Factory Opt-In Git & PR Publisher (`--publish-pr` / `CORTEX_PUBLISH_PR=1`).
 *
 * Workspace-only by default. When explicitly opted in and a Goal Run passes with
 * created, healed, or promoted specs:
 *   1. Checks out a sanitized `df/<goalId>-<runId>` branch (or `workOrder.branchName`)
 *   2. Commits workspace changes
 *   3. Pushes to `origin` and opens a PR via `gh pr create` with the Goal Verdict Markdown
 *   4. Enables auto-merge (`gh pr merge --auto --squash`) ONLY when
 *      `autoMergeEligible === true && policy.mergePolicy === 'auto_merge'`
 */
import { spawnSync } from 'node:child_process';
import { formatVerdictMarkdown } from './verdict.mjs';

const SAFE_BRANCH_RE = /^[a-zA-Z0-9._/-]{2,120}$/;

function defaultExec(cmd, args, { cwd }) {
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    shell: false,
  });
  return {
    status: typeof res.status === 'number' ? res.status : 1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || ''),
    error: res.error ? res.error.message : '',
  };
}

export function sanitizeBranchName(raw, fallback = 'df/goal-update') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._/-]+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/^[-/.]+|[-/.]+$/g, '')
    .slice(0, 100);
  return SAFE_BRANCH_RE.test(cleaned) ? cleaned : fallback;
}

export async function publishGoalPr({
  rootDir = process.cwd(),
  workOrder = {},
  verdict,
  policy = {},
  autoMergeEligible = false,
  baseBranch = '',
  execImpl = defaultExec,
} = {}) {
  if (!verdict || verdict.status !== 'passed') {
    return { ok: false, skipped: true, reason: 'Refusing to publish PR for non-passing verdict.' };
  }

  // 1. Verify git repo & working tree changes
  const inside = execImpl('git', ['rev-parse', '--is-inside-work-tree'], { cwd: rootDir });
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') {
    return { ok: false, skipped: true, reason: 'Workspace is not a git repository.' };
  }

  const statusRes = execImpl('git', ['status', '--porcelain'], { cwd: rootDir });
  if (statusRes.status !== 0 || !statusRes.stdout.trim()) {
    return { ok: true, skipped: true, reason: 'No workspace changes to publish.' };
  }

  const remoteRes = execImpl('git', ['remote', 'get-url', 'origin'], { cwd: rootDir });
  if (remoteRes.status !== 0 || !remoteRes.stdout.trim()) {
    return { ok: false, skipped: true, reason: 'No git origin remote configured; keeping changes local.' };
  }

  // 2. Checkout goal branch & commit
  const branchName = sanitizeBranchName(
    workOrder?.branchName || `df/${verdict.goalId}-${verdict.runId}`,
    `df/${verdict.goalId}`
  );
  const checkout = execImpl('git', ['checkout', '-B', branchName], { cwd: rootDir });
  if (checkout.status !== 0) {
    return { ok: false, skipped: false, branchName, reason: `git checkout failed: ${(checkout.stderr || checkout.stdout).trim()}` };
  }

  const add = execImpl('git', ['add', '-A'], { cwd: rootDir });
  if (add.status !== 0) {
    return { ok: false, skipped: false, branchName, reason: `git add failed: ${(add.stderr || add.stdout).trim()}` };
  }

  const commitTitle = `feat(dark-factory): ${verdict.goalId} (${verdict.oraclesVerified.length} oracles verified)`;
  const commit = execImpl('git', ['commit', '-m', commitTitle], { cwd: rootDir });
  if (commit.status !== 0) {
    return { ok: false, skipped: false, branchName, reason: `git commit failed: ${(commit.stderr || commit.stdout).trim()}` };
  }

  // 3. Push branch
  const push = execImpl('git', ['push', '-u', 'origin', branchName], { cwd: rootDir });
  if (push.status !== 0) {
    return { ok: false, skipped: false, branchName, reason: `git push failed: ${(push.stderr || push.stdout).trim()}` };
  }

  // 4. Create PR via gh CLI
  const prArgs = [
    'pr',
    'create',
    '--title',
    commitTitle,
    '--body',
    formatVerdictMarkdown(verdict),
    '--head',
    branchName,
  ];
  if (baseBranch) {
    prArgs.push('--base', sanitizeBranchName(baseBranch, 'main'));
  }
  const prCreate = execImpl('gh', prArgs, { cwd: rootDir });
  if (prCreate.status !== 0) {
    return {
      ok: false,
      skipped: false,
      branchName,
      reason: `gh pr create failed: ${(prCreate.stderr || prCreate.stdout || prCreate.error).trim()}`,
    };
  }

  const urlMatch = prCreate.stdout.match(/https?:\/\/\S+/);
  const prUrl = urlMatch ? urlMatch[0].trim() : null;

  // 5. Conditional Auto-Merge (ONLY when explicitly eligible & policy === 'auto_merge')
  let autoMergeEnabled = false;
  if (prUrl && autoMergeEligible === true && policy?.mergePolicy === 'auto_merge') {
    const mergeRes = execImpl('gh', ['pr', 'merge', '--auto', '--squash', prUrl], { cwd: rootDir });
    autoMergeEnabled = mergeRes.status === 0;
  }

  return {
    ok: true,
    skipped: false,
    branchName,
    prUrl,
    autoMergeEnabled,
  };
}
