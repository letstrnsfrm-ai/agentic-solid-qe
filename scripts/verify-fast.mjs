#!/usr/bin/env node
/**
 * Parallel Two-Tier Verification Gate (`npx cortex verify` / `npm run verify:fast` / `npm run verify`).
 *
 * Eliminates sequential `npm run` wrapper overhead by executing all static guardrails
 * concurrently (`tsc --noEmit` with incremental `.tsbuildinfo`, in-process `buildDomainGraph`,
 * `audit-solid.mjs`, and `validate-tapes.mjs`) before running either:
 *   - Fast inner-loop tier (`--fast [--specs a.spec.ts,b.spec.ts]`): static checks + only affected specs
 *   - Full final gate (default): static checks + optional `--with-engine` + full `@smoke|@p0` suite
 */
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { buildDomainGraph } from './build-domain-graph.mjs';
import { resolveLocalBin } from './explore-session.mjs';
import { analyzeImpact } from './impact-graph.mjs';
import {
  capLines,
  summarizeNodeTestRun,
  summarizePlaywrightRun,
} from './lib/cli-output.mjs';
import { captureVerifyEvolveHook } from './lib/evolve/distiller.mjs';
import {
  NFR_GREP_PATTERN,
  buildPlaywrightArgs,
  discoverEngineTestFiles,
  formatRepeatSummaryLine,
  formatVerifyUsage,
  parseRepeatCount,
  parseVerifyArgs,
  resolveExplicitWorkers,
  sanitizeSpecList,
  spawnAsync,
  summarizeRepeatRuns,
} from './lib/verify-helpers.mjs';
import { deduplicatePlaywrightFailureText } from './lib/verify-failure-dedup.mjs';
import { checkEnvPreflight, extractStaticStageOutput } from './lib/verify-preflight.mjs';
import { recordCliTokenUsage } from './lib/token-telemetry.mjs';
import {
  formatStabilitySummaryLine,
  parsePlaywrightJsonResults,
  summarizePerTestRepeatStability,
} from './lib/verify-flake-telemetry.mjs';

export { sanitizeSpecList, resolveExplicitWorkers };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runFastVerify({
  rootDir = process.cwd(),
  fast = false,
  specs = [],
  affected = false,
  noAffected = false,
  baseRef = '',
  maxAffected = 10,
  changedFiles = null,
  skipTests = false,
  withEngine = false,
  withNfr = false,
  repeat = 1,
  skipMap = fast,
  noWriteReports = false,
  workers = null,
  quiet = false,
  compact = false,
  extraEnv = null,
  grep = '',
} = {}) {
  const tStart = performance.now();
  const baseEnv = extraEnv && typeof extraEnv === 'object' ? { ...process.env, ...extraEnv } : process.env;
  const resultsJsonPath = path.join(rootDir, 'playwright-report', 'results.json');
  const pwEnv = noWriteReports
    ? { ...baseEnv, ASQE_SKIP_SYSTEM_MAP: '1', CORTEX_NO_WRITE_REPORTS: '1' }
    : { ...baseEnv, PLAYWRIGHT_JSON_OUTPUT_NAME: resultsJsonPath };
  const repeatCount = parseRepeatCount(repeat);
  const safeSpecs = sanitizeSpecList(specs, rootDir);
  const explicitWorkers = resolveExplicitWorkers(workers);
  const workerArgs = explicitWorkers !== null ? [`--workers=${explicitWorkers}`] : [];
  const safeMaxAffected = Math.max(1, Number.isFinite(Number(maxAffected)) ? Math.floor(Number(maxAffected)) : 10);
  const captureTests = quiet || compact;

  const stages = {};
  const warnings = [];

  // Resolve fixture-aware git-diff blast radius (unless explicitly disabled via --no-affected)
  let impact = null;
  if (!noAffected) {
    try {
      impact = analyzeImpact(rootDir, {
        files: changedFiles,
        baseRef,
        maxFastSpecs: safeMaxAffected,
      });
    } catch {
      /* non-fatal if git/graph unavailable */
    }
  }

  // Merge explicit --specs with git-diff affected specs (capped by safeMaxAffected)
  const effectiveSpecs = [...safeSpecs];
  if (impact && (affected || (fast && safeSpecs.length > 0))) {
    for (const sp of impact.recommendedFastSpecs) {
      if (!effectiveSpecs.includes(sp)) effectiveSpecs.push(sp);
    }
    if (impact.exceedsFastCap && impact.deferredSpecs.length > 0) {
      const warnMsg =
        `HIGH BLAST RADIUS: ${impact.affectedSpecs.length} specs affected (cap=${safeMaxAffected}). ` +
        `Running ${effectiveSpecs.length} prioritized spec(s); ${impact.deferredSpecs.length} deferred. ` +
        `Run 'npx cortex verify --affected --max-affected ${impact.affectedSpecs.length}' or CI to verify all.`;
      warnings.push(warnMsg);
      if (!quiet) console.warn(`⚠️  ${warnMsg}`);
    }
  }

  // 1. Run all static gates concurrently (tsc + in-process domainGraph + audit:solid + validate:tapes)
  const tscPromise = (async () => {
    if (!fs.existsSync(path.join(rootDir, 'tsconfig.json'))) {
      return { name: 'typecheck', status: 0, skipped: true, durationMs: 0, stdout: '', stderr: '' };
    }
    const tscBin = resolveLocalBin('tsc', rootDir);
    const res = await spawnAsync(tscBin.command, [...tscBin.prefixArgs, '--noEmit'], { cwd: rootDir });
    return { name: 'typecheck', ...res };
  })();

  const domainGraphPromise = Promise.resolve().then(() => {
    const t0 = performance.now();
    try {
      const graph = buildDomainGraph({ rootDir, writeToDisk: !noWriteReports, skipMap: skipMap || noWriteReports });
      return {
        name: 'domainGraph',
        status: 0,
        durationMs: Math.round(performance.now() - t0),
        stdout: `Compiled ${graph.summary.totalShards} shard(s), ${Object.keys(graph.routeIndex).length} route(s).`,
        stderr: '',
      };
    } catch (err) {
      return {
        name: 'domainGraph',
        status: 1,
        durationMs: Math.round(performance.now() - t0),
        stdout: '',
        stderr: String(err.message || err),
      };
    }
  });

  const auditPromise = (async () => {
    const auditScript = path.join(__dirname, 'audit-solid.mjs');
    const auditArgs = compact ? [auditScript, '--compact'] : [auditScript];
    const res = await spawnAsync(process.execPath, auditArgs, { cwd: rootDir });
    return { name: 'auditSolid', ...res };
  })();

  const validateTapesPromise = (async () => {
    const validateScript = path.join(__dirname, 'validate-tapes.mjs');
    const res = await spawnAsync(process.execPath, [validateScript], { cwd: rootDir });
    return { name: 'validateTapes', ...res };
  })();

  const staticResults = await Promise.all([
    tscPromise,
    domainGraphPromise,
    auditPromise,
    validateTapesPromise,
  ]);

  let failedStage = null;
  for (const r of staticResults) {
    stages[r.name] = {
      status: r.status,
      durationMs: r.durationMs,
      ...(r.skipped ? { skipped: true } : {}),
    };
    if (r.status !== 0 && !failedStage) {
      const combined = [r.stderr, r.stdout].filter(Boolean).join('\n').trim();
      const output = extractStaticStageOutput(r.name, combined, { compact });
      failedStage = { stage: r.name, status: r.status, output };
    }
  }

  if (failedStage) {
    if (!quiet) {
      const msg = compact && failedStage.stage !== 'auditSolid' ? capLines(failedStage.output, { maxLines: 25 }) : failedStage.output;
      console.error(`❌ verify failed at static stage '${failedStage.stage}':\n${msg}`);
    }
    return {
      ok: false,
      mode: fast ? 'fast' : 'full',
      failedStage,
      stages,
      impact,
      warnings,
      totalMs: Math.round(performance.now() - tStart),
    };
  }

  // 2. Test Execution Tier (explicit --with-engine runs self-test.mjs + scripts/tests/*.test.mjs; Playwright runs unless --skip-tests)
  const engineTestFiles = withEngine ? discoverEngineTestFiles(rootDir) : [];
  if (engineTestFiles.length > 0) {
    const engEnv = { ...process.env };
    delete engEnv.NODE_TEST_CONTEXT;
    const engRes = await spawnAsync(process.execPath, ['--test', ...engineTestFiles], {
      cwd: rootDir,
      env: engEnv,
      inherit: !captureTests,
    });
    const engSummary = captureTests ? summarizeNodeTestRun(engRes.stdout, engRes.stderr) : null;
    stages.selfTest = {
      status: engRes.status,
      durationMs: engRes.durationMs,
      files: engineTestFiles,
      ...(engSummary ? { summary: engSummary.summaryLine } : {}),
    };
    stages.engineTests = stages.selfTest;
    if (engRes.status !== 0) {
      const failureExcerpt = engSummary?.failingTests?.length
        ? engSummary.failingTests.join('\n')
        : capLines(engRes.stderr || engRes.stdout || '', { maxLines: 25 });
      if (!quiet && compact) {
        console.error(`❌ verify failed at 'selfTest' (${engSummary?.summaryLine || `exit ${engRes.status}`}):\n${failureExcerpt}`);
      }
      return {
        ok: false,
        mode: fast ? 'fast' : 'full',
        failedStage: {
          stage: 'selfTest',
          status: engRes.status,
          output: failureExcerpt.slice(0, 2000),
        },
        stages,
        impact,
        warnings,
        totalMs: Math.round(performance.now() - tStart),
      };
    }
  }

  const shouldRunMainPlaywright = !fast || effectiveSpecs.length > 0;
  const shouldRunAnyPlaywright = !skipTests && (shouldRunMainPlaywright || withNfr);

  const runPlaywrightPass = async (isFirstIter = true) => {
    const passStart = performance.now();
    const pwBin = resolveLocalBin('playwright', rootDir);

    if (shouldRunMainPlaywright) {
      const pwArgs = buildPlaywrightArgs({
        prefixArgs: pwBin.prefixArgs,
        specs: effectiveSpecs,
        grep: effectiveSpecs.length === 0 ? '@smoke|@p0' : String(grep || ''),
        workerArgs,
        captureTests,
        writeJsonReport: !noWriteReports,
      });
      if (!noWriteReports && captureTests) {
        fs.mkdirSync(path.dirname(resultsJsonPath), { recursive: true });
      }
      const pwRes = await spawnAsync(pwBin.command, pwArgs, {
        cwd: rootDir,
        env: pwEnv,
        inherit: !captureTests,
      });
      const pwSummary = captureTests ? summarizePlaywrightRun(pwRes.stdout, pwRes.stderr) : null;
      stages.playwrightTests = {
        status: pwRes.status,
        durationMs: pwRes.durationMs,
        specs: effectiveSpecs.length > 0 ? effectiveSpecs : ['@smoke|@p0'],
        ...(pwSummary ? { summary: pwSummary.summaryLine } : {}),
      };
      if (pwRes.status !== 0) {
        const deduped = deduplicatePlaywrightFailureText(`${pwRes.stdout || ''}\n${pwRes.stderr || ''}`);
        const blocks = deduped
          || (pwSummary?.failureBlocks?.length ? pwSummary.failureBlocks.join('\n') : capLines(pwRes.stderr || pwRes.stdout || '', { maxLines: 25 }));
        const ctxHint = pwSummary?.errorContextPaths?.length
          ? `\nArtifacts: ${pwSummary.errorContextPaths.join(', ')}`
          : '';
        const failureExcerpt = `${blocks}${ctxHint}`;
        if (!quiet && compact) {
          console.error(`❌ verify failed at 'playwrightTests' (${pwSummary?.summaryLine || `exit ${pwRes.status}`}):\n${failureExcerpt}`);
        }
        return {
          ok: false,
          durationMs: Math.round(performance.now() - passStart),
          failedStage: {
            stage: 'playwrightTests',
            status: pwRes.status,
            output: failureExcerpt.slice(0, 2000),
          },
        };
      }

      // In full verify mode without explicit --specs, also run git-diff affected @regression specs
      if (!fast && effectiveSpecs.length === 0 && impact && impact.affectedRegressionSpecs.length > 0) {
        const regSpecs = impact.affectedRegressionSpecs.slice(0, safeMaxAffected);
        if (isFirstIter && impact.affectedRegressionSpecs.length > safeMaxAffected) {
          const warnMsg =
            `HIGH BLAST RADIUS: ${impact.affectedRegressionSpecs.length} affected @regression specs exceed cap (${safeMaxAffected}); running first ${regSpecs.length}.`;
          warnings.push(warnMsg);
          if (!quiet) console.warn(`⚠️  ${warnMsg}`);
        }
        const regArgs = buildPlaywrightArgs({
          prefixArgs: pwBin.prefixArgs,
          specs: regSpecs,
          workerArgs,
          captureTests,
        });
        const regRes = await spawnAsync(pwBin.command, regArgs, { cwd: rootDir, env: pwEnv, inherit: !captureTests });
        const regSummary = captureTests ? summarizePlaywrightRun(regRes.stdout, regRes.stderr) : null;
        stages.affectedRegressionTests = {
          status: regRes.status,
          durationMs: regRes.durationMs,
          specs: regSpecs,
          ...(regSummary ? { summary: regSummary.summaryLine } : {}),
        };
        if (regRes.status !== 0) {
          const blocks = regSummary?.failureBlocks?.length
            ? regSummary.failureBlocks.join('\n')
            : capLines(regRes.stderr || regRes.stdout || '', { maxLines: 25 });
          if (!quiet && compact) {
            console.error(`❌ verify failed at 'affectedRegressionTests' (${regSummary?.summaryLine || `exit ${regRes.status}`}):\n${blocks}`);
          }
          return {
            ok: false,
            durationMs: Math.round(performance.now() - passStart),
            failedStage: {
              stage: 'affectedRegressionTests',
              status: regRes.status,
              output: blocks.slice(0, 2000),
            },
          };
        }
      }
    }

    if (withNfr) {
      const nfrArgs = buildPlaywrightArgs({
        prefixArgs: pwBin.prefixArgs,
        grep: NFR_GREP_PATTERN,
        workerArgs,
        captureTests,
      });
      const nfrRes = await spawnAsync(pwBin.command, nfrArgs, { cwd: rootDir, env: pwEnv, inherit: !captureTests });
      const nfrSummary = captureTests ? summarizePlaywrightRun(nfrRes.stdout, nfrRes.stderr) : null;
      stages.nfrTests = {
        status: nfrRes.status,
        durationMs: nfrRes.durationMs,
        grep: NFR_GREP_PATTERN,
        ...(nfrSummary ? { summary: nfrSummary.summaryLine } : {}),
      };
      if (nfrRes.status !== 0) {
        const blocks = nfrSummary?.failureBlocks?.length
          ? nfrSummary.failureBlocks.join('\n')
          : capLines(nfrRes.stderr || nfrRes.stdout || '', { maxLines: 25 });
        if (!quiet && compact) {
          console.error(`❌ verify failed at 'nfrTests' (${nfrSummary?.summaryLine || `exit ${nfrRes.status}`}):\n${blocks}`);
        }
        return {
          ok: false,
          durationMs: Math.round(performance.now() - passStart),
          failedStage: {
            stage: 'nfrTests',
            status: nfrRes.status,
            output: blocks.slice(0, 2000),
          },
        };
      }
    }

    return { ok: true, durationMs: Math.round(performance.now() - passStart), failedStage: null };
  };

  let repeatSummary = null;
  let stability = null;
  const perRunReports = [];
  const collectRunStability = () => parsePlaywrightJsonResults(resultsJsonPath);
  const recordStabilityAlerts = (st) => {
    if (!st) return;
    if (st.guardSkipAlert) {
      const msg = `HIGH RUNTIME GUARD-SKIP RATIO: ${st.guardedSkips}/${st.totalTests} (${st.guardSkipRatioPct}%) skipped via @guard-reason (>25% threshold). Re-seed environment data.`;
      warnings.push(msg);
      if (!quiet) console.warn(`⚠️  ${msg}`);
    }
    const flakyCount = st.retryMaskedFlakyCount ?? st.flaky ?? 0;
    if (flakyCount > 0) {
      const msg = `RETRY-MASKED FLAKY TESTS: ${flakyCount} test(s) failed first attempt and passed on retry. Run 'npx cortex heal --apply' or stabilize SPA waits.`;
      warnings.push(msg);
      if (!quiet) console.warn(`⚠️  ${msg}`);
    }
  };

  if (shouldRunAnyPlaywright) {
    const tEnv = performance.now();
    const envCheck = checkEnvPreflight(rootDir, { env: pwEnv });
    stages.envPreflight = { status: envCheck.ok ? 0 : 1, durationMs: Math.round(performance.now() - tEnv), ...(envCheck.skipped ? { skipped: true } : {}) };
    if (!envCheck.ok) {
      if (!quiet) console.error(envCheck.message);
      return { ok: false, mode: fast ? 'fast' : 'full', failedStage: { stage: 'envPreflight', status: 1, output: envCheck.message }, stages, impact, warnings, totalMs: Math.round(performance.now() - tStart) };
    }
    if (repeatCount === 1) {
      const passRes = await runPlaywrightPass(true);
      stability = collectRunStability();
      if (stability) perRunReports.push(stability);
      recordStabilityAlerts(stability);
      if (!passRes.ok) {
        return {
          ok: false,
          mode: fast ? 'fast' : 'full',
          failedStage: passRes.failedStage,
          stages,
          impact,
          warnings,
          ...(stability ? { stability } : {}),
          perRunReports,
          totalMs: Math.round(performance.now() - tStart),
        };
      }
    } else {
      const iterRuns = [];
      const runReports = [];
      let firstFailedStage = null;
      for (let iter = 1; iter <= repeatCount; iter++) {
        const passRes = await runPlaywrightPass(iter === 1);
        const rep = collectRunStability();
        if (rep) {
          runReports.push(rep);
          perRunReports.push(rep);
        }
        iterRuns.push({
          run: iter,
          ok: passRes.ok,
          durationMs: passRes.durationMs,
          failedStage: passRes.failedStage,
        });
        if (!passRes.ok && !firstFailedStage) {
          firstFailedStage = passRes.failedStage;
        }
      }
      repeatSummary = summarizeRepeatRuns(iterRuns, repeatCount);
      stability = summarizePerTestRepeatStability(runReports);
      recordStabilityAlerts(stability);
      if (repeatSummary.failedRuns > 0) {
        if (!quiet) {
          console.error(`❌ verify stability check failed (${formatRepeatSummaryLine(repeatSummary)})`);
          if (stability) console.error(`   ${formatStabilitySummaryLine(stability)}`);
        }
        return {
          ok: false,
          mode: fast ? 'fast' : 'full',
          failedStage: firstFailedStage,
          stages,
          impact,
          warnings,
          repeatSummary,
          ...(stability ? { stability } : {}),
          perRunReports,
          totalMs: Math.round(performance.now() - tStart),
        };
      }
    }
  } else if (repeatCount > 1) {
    repeatSummary = summarizeRepeatRuns([], repeatCount);
    warnings.push(`--repeat ${repeatCount} requested, but no Playwright test pass was scheduled.`);
  }

  return {
    ok: true,
    mode: fast ? 'fast' : 'full',
    stages,
    impact,
    warnings,
    ...(repeatSummary ? { repeatSummary } : {}),
    ...(stability ? { stability } : {}),
    perRunReports,
    totalMs: Math.round(performance.now() - tStart),
  };
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isMain) {
  const args = process.argv.slice(2);
  let parsed;
  try {
    parsed = parseVerifyArgs(args);
  } catch (err) {
    console.error(`❌ verify error: ${err.message}`);
    process.exit(1);
  }
  if (parsed.help) {
    console.log(formatVerifyUsage());
    process.exit(0);
  }

  runFastVerify({
    rootDir: process.cwd(),
    fast: parsed.fast,
    specs: parsed.specs,
    affected: parsed.affected,
    noAffected: parsed.noAffected,
    baseRef: parsed.baseRef,
    maxAffected: parsed.maxAffected,
    skipTests: parsed.skipTests,
    withEngine: parsed.withEngine,
    withNfr: parsed.withNfr,
    repeat: parsed.repeat,
    skipMap: parsed.skipMap,
    noWriteReports: parsed.noWriteReports,
    workers: parsed.workers,
    quiet: parsed.jsonOut,
    compact: parsed.compactOut,
  })
    .then((res) => {
      let printed = '';
      if (parsed.jsonOut) {
        printed = JSON.stringify(res, null, 2);
        console.log(printed);
      } else if (res.ok) {
        const parts = Object.entries(res.stages)
          .map(([k, v]) => `${k}:${v.summary ? `${v.summary} ` : ''}${v.durationMs}ms`)
          .join(', ');
        const repeatSuffix = res.repeatSummary ? ` | ${formatRepeatSummaryLine(res.repeatSummary)}` : '';
        printed = `✅ verify (${res.mode}) passed in ${res.totalMs}ms [${parts}]${repeatSuffix}`;
        console.log(printed);
      } else {
        printed = res.failedStage?.output || '';
      }
      if (!parsed.noWriteReports) {
        recordCliTokenUsage(process.cwd(), { command: 'verify', subcommand: res.mode, stdoutText: printed, durationMs: res.totalMs, outcome: res.ok ? 'ok' : 'fail' });
        captureVerifyEvolveHook(process.cwd(), res);
      }
      process.exit(res.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error(`❌ verify error: ${err.message}`);
      process.exit(1);
    });
}
