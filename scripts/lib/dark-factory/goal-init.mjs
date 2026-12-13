/**
 * `npx cortex goal init` scaffolding helpers: autonomy-policy.json, ontology seed,
 * and publisher prerequisite checks (git, origin, gh auth).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { AUTONOMY_POLICY_REL_PATH, defaultPolicyForMode, VALID_AUTONOMY_MODES } from './autonomy-governor.mjs';
import { seedOntologyFile } from '../ontology/infer.mjs';

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8', stdio: 'pipe', shell: false });
  return { status: typeof res.status === 'number' ? res.status : 1, stdout: String(res.stdout || '') };
}

export function checkPublisherPrerequisites(rootDir, execImpl = run) {
  const inside = execImpl('git', ['rev-parse', '--is-inside-work-tree'], rootDir);
  const isGit = inside.status === 0 && inside.stdout.trim() === 'true';
  const origin = isGit ? execImpl('git', ['remote', 'get-url', 'origin'], rootDir) : { status: 1, stdout: '' };
  const gh = execImpl('gh', ['auth', 'status'], rootDir);
  const checks = {
    git: isGit,
    origin: origin.status === 0 && Boolean(origin.stdout.trim()),
    ghAuth: gh.status === 0,
  };
  const missing = [];
  if (!checks.git) missing.push('git repository');
  if (!checks.origin) missing.push("git remote 'origin'");
  if (!checks.ghAuth) missing.push('gh auth (run `gh auth login`)');
  return { ...checks, ok: missing.length === 0, missing };
}

export function scaffoldDarkFactory(rootDir, { mode = 'guided', dryRun = false, execImpl } = {}) {
  const safeMode = VALID_AUTONOMY_MODES.has(mode) ? mode : 'guided';
  const out = { policyWritten: false, policyPath: AUTONOMY_POLICY_REL_PATH, ontologySeeded: false, prerequisites: null };
  const policyAbs = path.resolve(rootDir, AUTONOMY_POLICY_REL_PATH);
  if (!fs.existsSync(policyAbs) && !dryRun) {
    fs.mkdirSync(path.dirname(policyAbs), { recursive: true });
    fs.writeFileSync(policyAbs, `${JSON.stringify(defaultPolicyForMode(safeMode), null, 2)}\n`, 'utf8');
    out.policyWritten = true;
  }
  if (!dryRun) {
    try {
      const seeded = seedOntologyFile(rootDir, {});
      out.ontologySeeded = Boolean(seeded.written);
    } catch {
      /* ontology seeding is best-effort */
    }
  }
  out.prerequisites = checkPublisherPrerequisites(rootDir, execImpl);
  return out;
}
