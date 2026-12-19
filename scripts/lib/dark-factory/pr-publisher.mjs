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
import { detectSecretViolation } from '../domain-learning/secret-guard.mjs';
import { formatVerdictMarkdown } from './verdict.mjs';

const SAFE_BRANCH_RE = /^[a-zA-Z0-9._/-]{2,120}$/;
const SAFE_DOMAIN_FILES = new Set([
  '.agents/domain/soak-ledger.json',
  '.agents/domain/domain-graph.json',
  '.agents/domain/ontology.json',
  '.agents/domain/goals.json',
]);

export function isSafeDarkFactoryPath(rawPath) {
  const p = String(rawPath || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!p || p.includes('..') || p.startsWith('/')) return false;
  if (p.startsWith('.env') || p.startsWith('.auth/') || p.includes('/.env') || p.includes('/.auth/')) return false;
  if (SAFE_DOMAIN_FILES.has(p)) return true;
  if (/^\.agents\/domain\/verdicts\/[a-z0-9-]+\.json$/.test(p)) return true;
  return (
    p.startsWith('tests/') ||
    p.startsWith('src/') ||
    p.startsWith('.exploratory/tapes/') ||
    p.startsWith('defects/')
  );
}

function extractPorcelainPaths(stdout) {
  const paths = [];
  for (const line of String(stdout || '').split('\n')) {
    if (!line.trim()) continue;
    // Porcelain format: "XY path" or "R  old -> new"
    const raw = line.slice(3).trim();
    const target = raw.includes(' -> ') ? raw.split(' -> ').pop().trim() : raw;
    const unquoted = target.replace(/^"(.*)"$/, '$1');
    if (unquoted) paths.push(unquoted);
  }
  return paths;
}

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
  touchedFiles = null,
  execImpl = defaultExec,
} = {}) {
  if (!verdict || verdict.status !== 'passed') {
    return { ok: false, skipped: true, reason: 'Refusing to publish PR for non-passing verdict.' };
  }

  // 1. Verify git repo & filter to safe Dark Factory paths (never sweep .env, .auth, or unrelated dirty work)
  const inside = execImpl('git', ['rev-parse', '--is-inside-work-tree'], { cwd: rootDir });
  if (inside.status !== 0 || inside.stdout.trim() !== 'true') {
    return { ok: false, skipped: true, reason: 'Workspace is not a git repository.' };
  }

  const statusRes = execImpl('git', ['status', '--porcelain', '-uall'], { cwd: rootDir });
  if (statusRes.status !== 0) {
    return { ok: false, skipped: true, reason: 'Failed to inspect git status.' };
  }
  const dirtyPaths = extractPorcelainPaths(statusRes.stdout);
  // Stage ONLY files this goal run touched (touchedFiles ∩ dirtyPaths); never sweep other dirty work.
  const allow = new Set((Array.isArray(touchedFiles) ? touchedFiles : []).map((f) => String(f).replace(/\\/g, '/').replace(/^\.\//, '')));
  const safePaths = dirtyPaths.filter((p) => allow.has(p) && isSafeDarkFactoryPath(p));
  if (safePaths.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason: dirtyPaths.length > 0
        ? 'Dirty files are not part of this goal run (touchedFiles); refusing to sweep unrelated files into PR.'
        : 'No workspace changes to publish.',
    };
  }

  const remoteRes = execImpl('git', ['remote', 'get-url', 'origin'], { cwd: rootDir });
  if (remoteRes.status !== 0 || !remoteRes.stdout.trim()) {
    return { ok: false, skipped: true, reason: 'No git origin remote configured; keeping changes local.' };
  }

  // 2. Checkout goal branch & stage ONLY explicit safe paths
  const branchName = sanitizeBranchName(
    workOrder?.branchName || `df/${verdict.goalId}-${verdict.runId}`,
    `df/${verdict.goalId}`
  );
  const checkout = execImpl('git', ['checkout', '-B', branchName], { cwd: rootDir });
  if (checkout.status !== 0) {
    return { ok: false, skipped: false, branchName, reason: `git checkout failed: ${(checkout.stderr || checkout.stdout).trim()}` };
  }

  const add = execImpl('git', ['add', '--', ...safePaths], { cwd: rootDir });
  if (add.status !== 0) {
    return { ok: false, skipped: false, branchName, reason: `git add failed: ${(add.stderr || add.stdout).trim()}` };
  }

  const commitTitle = `feat(dark-factory): ${verdict.goalId} (${verdict.oraclesVerified.length} oracles verified)`;
  const staged = execImpl('git', ['diff', '--cached', '--name-only'], { cwd: rootDir });
  const prBody = formatVerdictMarkdown(verdict);
  const bodySecretHit = detectSecretViolation(prBody);
  if (bodySecretHit) {
    return {
      ok: false,
      skipped: false,
      branchName,
      reason: `Security Error: Refusing to publish PR because verdict body contains potential ${bodySecretHit}.`,
    };
  }
  if (staged.status !== 0 || staged.stdout.trim()) {
    const stagedDiff = execImpl('git', ['diff', '--cached'], { cwd: rootDir });
    const diffSecretHit = stagedDiff.status === 0 ? detectSecretViolation(stagedDiff.stdout) : null;
    if (diffSecretHit) {
      execImpl('git', ['reset', 'HEAD', '--', ...safePaths], { cwd: rootDir });
      return {
        ok: false,
        skipped: false,
        branchName,
        reason: `Security Error: Refusing to commit/push because staged diff contains potential ${diffSecretHit}.`,
      };
    }
    const commit = execImpl('git', ['commit', '-m', commitTitle], { cwd: rootDir });
    if (commit.status !== 0 && !/nothing to commit/i.test(`${commit.stdout}\n${commit.stderr}`)) {
      return { ok: false, skipped: false, branchName, reason: `git commit failed: ${(commit.stderr || commit.stdout).trim()}` };
    }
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
    prBody,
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
