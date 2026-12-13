/**
 * Whole-workspace tree guard for Dark Factory heal/explore phases:
 * byte-exact snapshot/restore of tests/ + src/, new-file unlinking, frozen data paths,
 * page-object hollowing bans, and Assertion-Preservation on changed specs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { evaluateAssertionPreservation } from './autonomy-governor.mjs';

const TREE_ROOTS = ['tests', 'src'];
const IMMUTABLE_DURING_HEAL = ['src/data/', 'src/contracts/', 'src/fixtures/'];
const READ_CALL_RE =
  /\.(?:textContent|innerText|innerHTML|inputValue|getAttribute|isVisible|isHidden|isChecked|isEnabled|isDisabled|isEditable|count|allTextContents|allInnerTexts|evaluate|evaluateAll|boundingBox|waitForResponse|waitForRequest|status|json)\s*\(/g;
const LITERAL_RETURN_RE = /\breturn\s+(?:'[^'\n]*'|"[^"\n]*"|`[^`$\n]*`|-?\d+(?:\.\d+)?|true|false|null|\[\s*\]|\{\s*\})\s*;/g;
const CATCH_RETURN_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{[^{}]*\breturn\b/g;
const SKIP_DIRS = new Set(['node_modules', '.git', 'test-results', 'playwright-report']);

function stripCommentsLite(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function countMatches(src, re) {
  return (stripCommentsLite(src).match(re) || []).length;
}

/** Snapshot every regular file under tests/ and src/ (byte-exact via Buffer). */
export function snapshotTree(rootDir, roots = TREE_ROOTS) {
  const resolvedRoot = path.resolve(rootDir);
  const snap = new Map();
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        try {
          snap.set(path.relative(resolvedRoot, full).replace(/\\/g, '/'), fs.readFileSync(full));
        } catch {
          // unreadable file: ignore
        }
      }
    }
  };
  for (const r of roots) walk(path.resolve(resolvedRoot, r));
  return snap;
}

/**
 * Restore the tree byte-identically: rewrite changed/deleted files and unlink every
 * file created since the snapshot (except paths in `keep`).
 */
export function restoreTree(rootDir, snap, { roots = TREE_ROOTS, keep = [] } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const keepSet = new Set(keep);
  const current = snapshotTree(resolvedRoot, roots);
  for (const rel of current.keys()) {
    if (!snap.has(rel) && !keepSet.has(rel)) {
      try {
        fs.unlinkSync(path.resolve(resolvedRoot, rel));
      } catch {
        // best effort
      }
    }
  }
  for (const [rel, buf] of snap.entries()) {
    const abs = path.resolve(resolvedRoot, rel);
    if (path.relative(resolvedRoot, abs).startsWith('..')) continue;
    const now = current.get(rel);
    if (now && Buffer.compare(now, buf) === 0) continue;
    try {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, buf);
    } catch {
      // best effort
    }
  }
}

/**
 * Tree-level guard. phase 'heal' freezes src/data|contracts|fixtures, forbids new specs,
 * and bans page-object hollowing (lost live read-calls, constant-literal / catch-fallback returns).
 * phase 'explore' only reports created/changed files (no violations except guarded weakening of pre-existing specs).
 */
export function guardTreeChanges(rootDir, before, { blockWeakening = true, phase = 'heal' } = {}) {
  const after = snapshotTree(rootDir);
  const violations = [];
  const createdFiles = [];
  const changedFiles = [];
  const deletedFiles = [];
  const changedSpecs = [];
  let beforeSample = '';
  let afterSample = '';
  const isSpec = (rel) => /^tests\/.*\.spec\.ts$/.test(rel);
  const frozen = (rel) => IMMUTABLE_DURING_HEAL.some((d) => rel.startsWith(d));

  for (const rel of after.keys()) if (!before.has(rel)) createdFiles.push(rel);
  for (const [rel, buf] of before.entries()) {
    if (!after.has(rel)) deletedFiles.push(rel);
    else if (Buffer.compare(after.get(rel), buf) !== 0) changedFiles.push(rel);
  }

  for (const rel of deletedFiles) violations.push(`File '${rel}' was deleted during ${phase}.`);

  if (phase === 'heal') {
    for (const rel of createdFiles) {
      if (isSpec(rel)) violations.push(`New spec '${rel}' created during heal (heal may only repair existing specs).`);
      if (frozen(rel)) violations.push(`Frozen path '${rel}' created during heal (src/data|contracts|fixtures are immutable).`);
    }
    for (const rel of changedFiles) {
      if (frozen(rel)) violations.push(`Frozen path '${rel}' modified during heal (src/data|contracts|fixtures are immutable).`);
    }
  }

  for (const rel of changedFiles) {
    const b = before.get(rel).toString('utf8');
    const a = after.get(rel).toString('utf8');
    if (rel.startsWith('tests/') && rel.endsWith('.ts')) {
      if (isSpec(rel)) {
        changedSpecs.push(rel);
        if (!beforeSample) {
          beforeSample = b;
          afterSample = a;
        }
      }
      const guard = evaluateAssertionPreservation(b, a, { blockWeakening });
      for (const v of guard.violations) violations.push(`[${rel}] ${v}`);
    } else if (rel.startsWith('src/') && rel.endsWith('.ts')) {
      if (/\bexpect\s*\(/.test(stripCommentsLite(a)) && !/\bexpect\s*\(/.test(stripCommentsLite(b))) {
        violations.push(`[${rel}] SOLID violation: expect() introduced into src/ during ${phase}.`);
      } else if (/\bexpect\s*\(/.test(a) && countMatches(a, /\bexpect\s*\(/g) > countMatches(b, /\bexpect\s*\(/g)) {
        violations.push(`[${rel}] SOLID violation: expect() introduced into src/ during ${phase}.`);
      }
      if (phase === 'heal' && !frozen(rel)) {
        if (countMatches(a, READ_CALL_RE) < countMatches(b, READ_CALL_RE)) {
          violations.push(`[${rel}] Source hollowing blocked: live read-calls (textContent/inputValue/count/...) were removed.`);
        }
        if (countMatches(a, LITERAL_RETURN_RE) > countMatches(b, LITERAL_RETURN_RE)) {
          violations.push(`[${rel}] Source hollowing blocked: constant-literal return introduced.`);
        }
        if (countMatches(a, CATCH_RETURN_RE) > countMatches(b, CATCH_RETURN_RE)) {
          violations.push(`[${rel}] Source hollowing blocked: catch-fallback return introduced.`);
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    createdFiles,
    changedFiles,
    deletedFiles,
    changedSpecs,
    filesTouched: [...createdFiles, ...changedFiles],
    beforeSample,
    afterSample,
  };
}

