/**
 * Actionable `interaction-race` & `data-drift` Remediation Engine
 * (`scripts/lib/heal-race-and-data.mjs`).
 *
 * Plugs into `scripts/heal-drift.mjs` (`analyzeAndHealDrift`) to:
 *   1. Auto-upgrade Component/Page helpers hit by `interaction-race` (pre-filled input
 *      concatenation ➔ `replaceInput()`, unsettled table read ➔ `waitForTableSettled()`)
 *      without ever touching or weakening spec `expect()` assertions.
 *   2. Replace dead-end `data-drift` advice with actionable remediation:
 *      - Detects matching ontology `seederRecipes` (`--emit-seeder`)
 *      - Patches matching Session Tapes to add `guardNonEmpty` / `sampleLive` + `@guard-reason`
 *      - Or upgrades raw `.fill()` filter calls in compiled specs when requested via `--apply`
 * Pure Node.js ESM, zero runtime dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { evaluateAssertionPreservation } from './dark-factory/autonomy-governor.mjs';

function isWithinDir(targetPath, baseDir) {
  const rel = path.relative(baseDir, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isSymbolicLink()) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (['node_modules', '.git'].includes(ent.name)) continue;
      walkTsFiles(full, out);
    } else if (ent.name.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

function resolveCandidateComponentFiles(projectRoot, specPath, explicitComponent) {
  const candidates = [];
  if (explicitComponent) {
    const abs = path.resolve(projectRoot, explicitComponent);
    if (isWithinDir(abs, projectRoot) && fs.existsSync(abs)) candidates.push(abs);
    return candidates;
  }

  const stem = specPath ? path.basename(specPath, '.spec.ts').toLowerCase() : '';
  const allSrc = [
    ...walkTsFiles(path.join(projectRoot, 'src/components')),
    ...walkTsFiles(path.join(projectRoot, 'src/pages')),
    ...walkTsFiles(path.join(projectRoot, 'src/domains')),
  ];

  if (stem) {
    const tokens = stem.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    const matched = allSrc.filter((f) => {
      const base = path.basename(f).toLowerCase();
      return tokens.some((t) => base.includes(t));
    });
    if (matched.length > 0) return matched;
  }
  return allSrc;
}

function patchFillToReplaceInput(content) {
  if (!/\.fill\s*\(/.test(content)) return null;
  let updated = content.replace(
    /await\s+([A-Za-z0-9_.$[\]()]+)\.fill\s*\(([^;\r\n]+)\)\s*;/g,
    'await replaceInput($1, $2);'
  );
  if (updated === content) return null;
  if (!/\breplaceInput\b/.test(content)) {
    const importLine = `import { replaceInput } from '@shared/ui/spa-widgets';\n`;
    updated = importLine + updated;
  }
  return updated;
}

function patchRowsReadWithTableSettle(content) {
  if (/\bwaitForTableSettled\b/.test(content)) return null;
  const rowReadRe = /(\n)([ \t]*)(return\s+await\s+|const\s+[A-Za-z0-9_]+\s*=\s*await\s+)(this\.[A-Za-z0-9_.]*(?:rows?|items?|cards?)[A-Za-z0-9_.]*)\.(?:allTextContents|count|allInnerTexts)\s*\(/i;
  if (!rowReadRe.test(content) || !/\bthis\.page\b/.test(content)) return null;
  let updated = content.replace(
    rowReadRe,
    '$1$2await waitForTableSettled(this.page, $4);$1$2$3$4.'
  );
  if (updated === content) return null;
  updated = `import { waitForTableSettled } from '@shared/ui/table-settle';\n` + updated;
  return updated;
}

function findMatchingTape(projectRoot, specPath) {
  const tapesDir = path.join(projectRoot, '.exploratory', 'tapes');
  if (!fs.existsSync(tapesDir)) return null;
  const stem = specPath ? path.basename(specPath, '.spec.ts').toLowerCase() : '';
  const files = fs.readdirSync(tapesDir).filter((f) => f.endsWith('.json'));
  if (stem) {
    const exact = files.find((f) => f.toLowerCase() === `${stem}.json`);
    if (exact) return path.join(tapesDir, exact);
    const partial = files.find((f) => f.toLowerCase().includes(stem) || stem.includes(path.basename(f, '.json').toLowerCase()));
    if (partial) return path.join(tapesDir, partial);
  }
  return files.length === 1 ? path.join(tapesDir, files[0]) : null;
}

function findMatchingSeederRecipe(projectRoot, specPath) {
  const ontPath = path.join(projectRoot, '.agents/domain/ontology.json');
  if (!fs.existsSync(ontPath)) return null;
  try {
    const ont = JSON.parse(fs.readFileSync(ontPath, 'utf8'));
    const recipes = Array.isArray(ont?.seederRecipes) ? ont.seederRecipes : [];
    if (recipes.length === 0) return null;
    const stem = specPath ? path.basename(specPath, '.spec.ts').toLowerCase() : '';
    return (
      recipes.find((r) => stem && String(r.entity || r.id || '').toLowerCase().includes(stem)) ||
      recipes[0]
    );
  } catch {
    return null;
  }
}

/**
 * Handles `interaction-race` and `data-drift` root causes inside `analyzeAndHealDrift`.
 * Returns `true` when handled (mutating `result` cleanly), or `false` to let caller continue.
 */
export function handleRaceOrDataDrift({
  projectRoot,
  rootCause,
  specPath,
  componentPath,
  apply = false,
  result,
}) {
  if (!rootCause || !result) return false;

  if (rootCause.category === 'interaction-race') {
    const candidates = resolveCandidateComponentFiles(projectRoot, specPath, componentPath);
    const wantReplace = rootCause.raceKind === 'input-concat-or-rerender';
    let targetFile = null;
    let patchedContent = null;

    for (const file of candidates) {
      let raw = '';
      try {
        raw = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const next = wantReplace ? patchFillToReplaceInput(raw) : patchRowsReadWithTableSettle(raw);
      if (next) {
        targetFile = file;
        patchedContent = next;
        break;
      }
    }

    // Fallback: if spec itself has a direct component-locator `.fill(...)` call from compiled tape
    if (!targetFile && wantReplace && specPath) {
      const absSpec = path.resolve(projectRoot, specPath);
      if (isWithinDir(absSpec, projectRoot) && fs.existsSync(absSpec)) {
        const rawSpec = fs.readFileSync(absSpec, 'utf8');
        const nextSpec = patchFillToReplaceInput(rawSpec);
        if (nextSpec) {
          targetFile = absSpec;
          patchedContent = nextSpec;
        }
      }
    }

    if (targetFile && patchedContent) {
      const relTarget = path.relative(projectRoot, targetFile).replace(/\\/g, '/');
      if (apply) {
        const beforeContent = fs.readFileSync(targetFile, 'utf8');
        const guard = evaluateAssertionPreservation(beforeContent, patchedContent);
        if (!guard.ok) {
          result.status = 'blocked-assertion-weakening';
          result.assertionViolations = guard.violations;
          result.remediation = `Blocked auto-heal on ${relTarget}: ${guard.violations.join(' ')}`;
          return true;
        }
        fs.writeFileSync(targetFile, patchedContent, 'utf8');
        result.status = 'healed-interaction-race';
        result.patchedFiles = [...(result.patchedFiles || []), relTarget];
      } else {
        result.status = 'interaction-race-planned';
      }
      result.patchKind = wantReplace ? 'replaceInput' : 'waitForTableSettled';
      result.remediation = wantReplace
        ? `Upgraded raw .fill() in ${relTarget} to replaceInput() from @shared/ui/spa-widgets (strict expect() preserved).`
        : `Injected waitForTableSettled() in ${relTarget} before reading table rows (strict expect() preserved).`;
      result.nextCommand = specPath ? `npx cortex verify --fast --specs ${specPath}` : 'npx cortex verify --fast';
      return true;
    }

    result.status = 'interaction-race-manual';
    result.remediation = rootCause.remediation;
    result.nextCommand = 'npx cortex verify --fast';
    return true;
  }

  if (rootCause.category === 'data-drift') {
    const seederRecipe = findMatchingSeederRecipe(projectRoot, specPath);
    const tapeFile = findMatchingTape(projectRoot, specPath);

    if (tapeFile && fs.existsSync(tapeFile)) {
      const relTape = path.relative(projectRoot, tapeFile).replace(/\\/g, '/');
      const scenarioId = path.basename(tapeFile, '.json');
      try {
        const tape = JSON.parse(fs.readFileSync(tapeFile, 'utf8'));
        const steps = Array.isArray(tape.semanticSteps) ? tape.semanticSteps : [];
        const hasLiveOrGuard = steps.some((s) => s.action === 'sampleLive' || s.action === 'guardNonEmpty');
        if (!hasLiveOrGuard && steps.length > 0) {
          const anchor = steps.find((s) => s.action !== 'goto' && s.action !== 'apiCall') || steps[0];
          const guardStep = {
            stepIndex: 0,
            intent: 'Guard against empty shared-environment dataset before assertions',
            businessStep: anchor.businessStep || 'Verify live dataset is populated',
            pageRoute: anchor.pageRoute || '/',
            componentCandidate: anchor.componentCandidate || 'MainSectionComponent',
            action: 'guardNonEmpty',
            guardReason: 'Shared environment dataset returned 0 rows during data-drift remediation',
            locatorContract: anchor.locatorContract || { strategy: 'getByRole', role: 'row', value: '' },
          };
          const insertAt = steps[0]?.action === 'goto' ? 1 : 0;
          const nextSteps = [...steps.slice(0, insertAt), guardStep, ...steps.slice(insertAt)].map((st, idx) => ({
            ...st,
            stepIndex: idx + 1,
          }));
          if (apply) {
            tape.semanticSteps = nextSteps;
            fs.writeFileSync(tapeFile, `${JSON.stringify(tape, null, 2)}\n`, 'utf8');
            result.status = 'healed-data-drift';
            result.patchedFiles = [...(result.patchedFiles || []), relTape];
          } else {
            result.status = 'data-drift-planned';
          }
          result.remediation = seederRecipe
            ? `Added guardNonEmpty to ${relTape} and detected ontology seederRecipe '${seederRecipe.id}'. Recompile with --emit-seeder --apply.`
            : `Added guardNonEmpty (@guard-reason) to ${relTape} so empty shared datasets skip transparently without weakening expect().`;
          result.nextCommand = seederRecipe
            ? `npx cortex compile ${scenarioId} --emit-seeder --apply && npx cortex verify --fast`
            : `npx cortex compile ${scenarioId} --apply && npx cortex verify --fast`;
          return true;
        }
      } catch {
        /* fall through to actionable guidance */
      }
    }

    result.status = 'data-reseed-required';
    result.remediation = seederRecipe
      ? `Ontology seederRecipe '${seederRecipe.id}' (${seederRecipe.method || 'POST'} ${seederRecipe.endpoint || ''}) is available. Seed isolated test data via StateSeeder or sample live values via sampleLiveValue().`
      : 'Use StateSeeder (src/seeders/) or sampleLiveValue() + @guard-reason instead of hardcoded shared dataset values.';
    result.nextCommand = seederRecipe
      ? 'npx cortex compile --emit-seeder --apply && npx cortex verify --fast'
      : 'npx cortex verify --fast';
    return true;
  }

  return false;
}
