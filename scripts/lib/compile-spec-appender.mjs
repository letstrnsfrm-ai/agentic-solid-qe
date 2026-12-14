/**
 * Additive Spec Merger (`scripts/lib/compile-spec-appender.mjs`).
 *
 * Supports `compile-tape --into-spec <tests/feature.spec.ts>` so cloned variants
 * and new module scenarios append a cohesive `test(...)` block directly into an
 * existing spec file with zero LLM file reads:
 *   1. Deduplicates and merges missing `@data/*` / `@contracts/*` imports
 *   2. Appends the new `test('...', async ({ ... }) => { ... })` block inside the
 *      existing `test.describe(...)` block (or at EOF if no describe wrapper exists)
 *   3. Enforces `audit:solid`'s 10-test-per-spec ceiling by automatically rolling
 *      over to `<stem>-part2.spec.ts` (or `-part3`, etc.) when the target spec
 *      already has >= 10 tests.
 *
 * Pure Node.js ESM, zero runtime dependencies, <= 500 lines.
 */
import fs from 'node:fs';
import path from 'node:path';

export const MAX_TESTS_PER_SPEC = 10;

export function countTestsInSpec(source = '') {
  return (String(source || '').match(/\btest(?:\.(?:skip|fixme|only|fail))?\s*\(\s*['"`]/g) || []).length;
}

/**
 * Resolves the target spec path for `--into-spec`, rolling over to `-partN.spec.ts`
 * if the requested file already holds `MAX_TESTS_PER_SPEC` tests.
 */
export function resolveTargetSpecWithRollover(rootDir, intoSpecRel) {
  const norm = String(intoSpecRel || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!/^tests\/[a-zA-Z0-9_./-]+\.spec\.ts$/.test(norm) || norm.includes('..')) {
    throw new Error(`Security Error: Invalid --into-spec path '${intoSpecRel}'. Must match tests/<path>.spec.ts.`);
  }
  const abs = path.resolve(rootDir, norm);
  const relCheck = path.relative(path.resolve(rootDir), abs);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new Error(`Security Error: --into-spec path escapes workspace root: '${intoSpecRel}'.`);
  }

  if (!fs.existsSync(abs)) {
    return { relPath: norm, absPath: abs, exists: false, rolledOver: false };
  }

  const existingContent = fs.readFileSync(abs, 'utf8');
  if (countTestsInSpec(existingContent) < MAX_TESTS_PER_SPEC) {
    return { relPath: norm, absPath: abs, exists: true, rolledOver: false };
  }

  // Roll over to <stem>-part2.spec.ts, <stem>-part3.spec.ts, ...
  const baseStem = norm.replace(/(?:-part\d+)?\.spec\.ts$/, '');
  for (let part = 2; part <= 20; part++) {
    const candidateRel = `${baseStem}-part${part}.spec.ts`;
    const candidateAbs = path.resolve(rootDir, candidateRel);
    if (!fs.existsSync(candidateAbs)) {
      return { relPath: candidateRel, absPath: candidateAbs, exists: false, rolledOver: true };
    }
    const content = fs.readFileSync(candidateAbs, 'utf8');
    if (countTestsInSpec(content) < MAX_TESTS_PER_SPEC) {
      return { relPath: candidateRel, absPath: candidateAbs, exists: true, rolledOver: true };
    }
  }
  return { relPath: `${baseStem}-part21.spec.ts`, absPath: path.resolve(rootDir, `${baseStem}-part21.spec.ts`), exists: false, rolledOver: true };
}

/**
 * Extracts `import { ... } from '...'` lines and the inner `test(...)` block
 * from a freshly compiled standalone spec string, then merges them cleanly into
 * `existingSpecSource`.
 */
export function mergeCompiledTestIntoSpec(existingSpecSource, newStandaloneSpecSource, scenarioId) {
  const existing = String(existingSpecSource || '');
  const incoming = String(newStandaloneSpecSource || '');

  // Idempotency: if scenarioId is already present in target spec, do not duplicate
  if (scenarioId && existing.includes(scenarioId)) {
    return { content: existing, appended: false, reason: 'scenario-already-present' };
  }

  // 1. Collect incoming import lines that are not already present
  const existingImports = new Set(
    (existing.match(/^import\s+.+?;$/gm) || []).map((l) => l.trim())
  );
  const incomingImports = (incoming.match(/^import\s+.+?;$/gm) || [])
    .map((l) => l.trim())
    .filter((l) => !existingImports.has(l) && !l.includes(`from '@fixtures/`));

  // 2. Extract the parameterized `for (const scenario of ...)` loop or `test(...)` block from incoming spec
  const loopStart = incoming.search(/^\s*for\s*\(\s*const\s+scenario\s+of\b/m);
  const testStart = incoming.search(/^\s*test\s*\(/m);
  const blockStart = loopStart !== -1 && (testStart === -1 || loopStart < testStart) ? loopStart : testStart;
  if (blockStart === -1) {
    return { content: existing, appended: false, reason: 'no-test-block-found' };
  }
  let testBlock = incoming.slice(blockStart).trim();
  // Strip trailing `});` belonging to outer `test.describe(...)` if present
  if (/\btest\.describe\s*\(/.test(incoming.slice(0, blockStart)) && /\n\}\);\s*$/.test(testBlock)) {
    testBlock = testBlock.replace(/\n\}\);\s*$/, '').trimEnd();
  }

  // 3. Insert missing imports right after the last existing import line
  let merged = existing;
  if (incomingImports.length > 0) {
    const allImportMatches = [...merged.matchAll(/^import\s+.+?;$/gm)];
    if (allImportMatches.length > 0) {
      const last = allImportMatches[allImportMatches.length - 1];
      const insertAt = last.index + last[0].length;
      merged = `${merged.slice(0, insertAt)}\n${incomingImports.join('\n')}${merged.slice(insertAt)}`;
    } else {
      merged = `${incomingImports.join('\n')}\n${merged}`;
    }
  }

  // 4. Insert the test block right before the closing `});` of the last `test.describe(...)`
  const hasDescribe = /\btest\.describe\s*\(/.test(merged);
  const indentedBlock = hasDescribe
    ? testBlock
        .split('\n')
        .map((line) => (line.trim() ? (line.startsWith('  ') ? line : `  ${line}`) : ''))
        .join('\n')
    : testBlock;

  const traceComment = scenarioId ? `${hasDescribe ? '  ' : ''}// Appended from Session Tape: ${scenarioId}\n` : '';
  if (hasDescribe) {
    const closeIdx = merged.lastIndexOf('});');
    if (closeIdx !== -1) {
      merged = `${merged.slice(0, closeIdx).trimEnd()}\n\n${traceComment}${indentedBlock}\n});\n`;
      return { content: merged, appended: true, reason: 'merged-into-describe' };
    }
  }

  merged = `${merged.trimEnd()}\n\n${traceComment}${testBlock}\n`;
  return { content: merged, appended: true, reason: 'appended-eof' };
}
