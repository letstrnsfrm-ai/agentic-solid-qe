#!/usr/bin/env node
/**
 * Unit & integration tests for the Spec-First Reuse Engine & Coverage-Aware Token Efficiency:
 *   - 3-tier Reuse Ladder: FRESH_EXPLORE -> RESUME_EXPLORE -> SPEC_REUSE
 *   - Context Pack REUSE + enriched SPECS + metadata-noise stripping within <=400 tok
 *   - Ontology gate options preferring tape clone / spec extension over fresh exploration
 *   - Coverage maturity transitions (explore-first -> hybrid-resume -> spec-reuse-first)
 *   - Smart --explore start checkpoint/auth injection & REUSE_HINT on covered routes
 *   - `cortex reuse` and `cortex orchestrate --reuse` CLI wiring
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  scanSpecCatalog,
  computeReusePlan,
  formatReusePlanLines,
  computeCoverageReuseSummary,
  prepareSmartExploreArgs,
  getExploreStartReuseHint,
} from '../lib/spec-reuse-index.mjs';
import { buildContextPack, formatContextPack } from '../context-pack.mjs';
import { analyzeCoverage, formatCompactCoverage } from '../analyze-coverage.mjs';
import { buildOrchestrationBlueprint } from '../orchestrate.mjs';
import { estimateTokens } from '../lib/cli-output.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

function writeFile(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function makeTempRepo(prefix = 'asqe-reuse-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  writeFile(
    dir,
    '.agents/domain/domain-memory.md',
    '# Domain Memory\n- **Application Name:** AcmeApp\n- **Base URL:** `https://app.acme.test`\n'
  );
  return dir;
}

test('3-tier Reuse Ladder transitions FRESH_EXPLORE -> RESUME_EXPLORE -> SPEC_REUSE as coverage grows', () => {
  const dir = makeTempRepo('asqe-ladder-');
  try {
    // Tier 3: Greenfield repo -> FRESH_EXPLORE
    const p0 = computeReusePlan(dir, { route: '/claims', baseUrl: 'https://app.acme.test' });
    assert.equal(p0.tier, 'FRESH_EXPLORE');
    assert.match(p0.recommendedCommand, /cortex explore start --url https:\/\/app\.acme\.test\/claims/);

    // Tier 2a: Auth session exists -> RESUME_EXPLORE with --auth
    writeFile(dir, '.auth/customer.json', JSON.stringify({ cookies: [], origins: [] }));
    const pAuth = computeReusePlan(dir, { route: '/claims', baseUrl: 'https://app.acme.test' });
    assert.equal(pAuth.tier, 'RESUME_EXPLORE');
    assert.match(pAuth.recommendedCommand, /--auth \.auth\/customer\.json/);

    // Tier 2b: Prerequisite login spec exists -> RESUME_EXPLORE with --from-spec & --until-step
    writeFile(
      dir,
      'tests/auth-login.spec.ts',
      `import { test } from '@fixtures/app.fixture';
test('@p0 @smoke Login baseline', async ({ loginPage }) => {
  await test.step('Authenticate customer persona', async () => {
    await loginPage.open();
  });
});\n`
    );
    const pPrereq = computeReusePlan(dir, { route: '/claims', baseUrl: 'https://app.acme.test' });
    assert.equal(pPrereq.tier, 'RESUME_EXPLORE');
    assert.match(pPrereq.recommendedCommand, /--from-spec tests\/auth-login\.spec\.ts/);
    assert.match(pPrereq.recommendedCommand, /--until-step "Authenticate customer persona"/);

    // Tier 2c: Matching checkpoint exists -> RESUME_EXPLORE with --checkpoint
    writeFile(
      dir,
      '.exploratory/checkpoints/claims-ready.json',
      JSON.stringify({ url: 'https://app.acme.test/claims', savedAt: '2026-11-30T00:00:00Z' })
    );
    const pCk = computeReusePlan(dir, { route: '/claims', baseUrl: 'https://app.acme.test' });
    assert.equal(pCk.tier, 'RESUME_EXPLORE');
    assert.match(pCk.recommendedCommand, /--checkpoint claims-ready/);

    // Tier 1: Covering spec + SOLID fixtures + Tape exist -> SPEC_REUSE (zero explore!)
    writeFile(
      dir,
      '.exploratory/tapes/claims-fnol-p0.json',
      JSON.stringify({
        schemaVersion: '1.0.0',
        scenarioId: 'claims-fnol-p0',
        title: 'Submit FNOL claim',
        charter: 'happy-path-baseline',
        tags: ['@p0', '@smoke'],
        baseUrl: 'https://app.acme.test',
        persona: { role: 'customer', dataBuilderRef: 'ClaimsBuilder.default' },
        semanticSteps: [
          { stepIndex: 1, intent: 'Open claims', pageRoute: '/claims', action: 'goto', locatorContract: { strategy: 'url', value: '/claims' } },
        ],
        networkContracts: [],
        expectedStates: [{ description: 'Claim visible', assertionType: 'toBeVisible' }],
      })
    );
    writeFile(
      dir,
      'tests/claims-fnol-p0.spec.ts',
      `// Compiled from Session Tape: claims-fnol-p0
import { test } from '@fixtures/app.fixture';
import { ClaimsBuilder } from '@data/claims.builder';
test('@p0 @smoke Submit FNOL claim', async ({ loginPage, claimsPortalPage }) => {
  await test.step('Open claims portal', async () => {
    await claimsPortalPage.open();
  });
  await test.step('Submit FNOL claim form', async () => {
    await claimsPortalPage.submit(ClaimsBuilder.default());
  });
});\n`
    );

    const pReuse = computeReusePlan(dir, { route: '/claims', baseUrl: 'https://app.acme.test' });
    assert.equal(pReuse.tier, 'SPEC_REUSE');
    assert.equal(pReuse.bestSpec?.rel, 'tests/claims-fnol-p0.spec.ts');
    assert.equal(pReuse.bestTape?.scenarioId, 'claims-fnol-p0');
    assert.match(pReuse.recommendedCommand, /--tape clone claims-fnol-p0/);
    assert.match(pReuse.exploreFallbackCommand, /--from-spec tests\/claims-fnol-p0\.spec\.ts/);

    // Bare --url explore hint detects already-covered route
    const hint = getExploreStartReuseHint(dir, { currentUrl: 'https://app.acme.test/claims', scenarioId: 'claims-neg' });
    assert.ok(hint, 'Expected REUSE_HINT for already-covered route');
    assert.equal(hint.tier, 'SPEC_REUSE');
    assert.match(hint.message, /REUSE_HINT \| Route '\/claims' is already covered by tests\/claims-fnol-p0\.spec\.ts/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('prepareSmartExploreArgs auto-injects checkpoint or auth and respects --fresh override', () => {
  const dir = makeTempRepo('asqe-smart-explore-');
  try {
    writeFile(
      dir,
      '.agents/domain/shards/billing.md',
      '# Billing Shard (`/billing`)\n- **Owner Squad:** `@acme/billing`\n- **Routes:** `/billing`\n- Invoice settlement flow.\n'
    );
    writeFile(dir, '.auth/billing-user.json', JSON.stringify({ cookies: [] }));
    const bp = { targetApp: { baseUrl: 'https://app.acme.test' }, queuePreview: { uncoveredShards: ['.agents/domain/shards/billing.md'] } };

    // Auto-injects --auth when no checkpoint exists
    const args1 = [];
    prepareSmartExploreArgs(dir, args1, { targetShard: 'billing', bp });
    assert.ok(args1.includes('--url'));
    assert.ok(args1.includes('--auth'));
    assert.equal(args1[args1.indexOf('--auth') + 1], '.auth/billing-user.json');

    // Auto-injects --checkpoint when matching checkpoint exists
    writeFile(dir, '.exploratory/checkpoints/billing-state.json', JSON.stringify({ url: 'https://app.acme.test/billing' }));
    const args2 = [];
    prepareSmartExploreArgs(dir, args2, { targetShard: 'billing', bp });
    assert.ok(args2.includes('--checkpoint'));
    assert.equal(args2[args2.indexOf('--checkpoint') + 1], 'billing-state');

    // --fresh forces bare --url without checkpoint or auth
    const args3 = ['--fresh'];
    prepareSmartExploreArgs(dir, args3, { targetShard: 'billing', bp });
    assert.ok(!args3.includes('--fresh'));
    assert.ok(!args3.includes('--checkpoint'));
    assert.ok(!args3.includes('--auth'));
    assert.ok(args3.includes('--url'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Context Pack surfaces REUSE + enriched SPECS within <=400 tokens and strips shard metadata boilerplate', () => {
  const pack = buildContextPack(REPO_ROOT, { route: '/checkout' });
  assert.equal(pack.reusePlan?.tier, 'SPEC_REUSE');
  assert.equal(pack.reusePlan?.bestSpec?.rel, 'tests/e2e-checkout.spec.ts');
  assert.equal(pack.reusePlan?.bestTape?.scenarioId, 'saucedemo-e2e-checkout');

  const formatted = formatContextPack(pack, { maxTokens: 400 });
  assert.match(formatted, /^REUSE  \| SPEC_REUSE \(no explore\)/m);
  assert.match(formatted, /^DO     \| npx cortex orchestrate --tape clone saucedemo-e2e-checkout/m);
  assert.match(formatted, /^SPECS  \| tests\/e2e-checkout\.spec\.ts\(1t fx:/m);
  assert.ok(!formatted.includes('**Owner Squad:**'), 'Expected boilerplate shard metadata bullets to be stripped');
  assert.ok(estimateTokens(formatted) <= 410, `Expected formatted pack <= 410 tok, got ${estimateTokens(formatted)}`);

  const reuseLines = formatReusePlanLines(pack.reusePlan);
  assert.ok(reuseLines.length >= 2);
});

test('Orchestrator ontology gate options prefer SPEC_REUSE tape clone over fresh --explore start when entity is covered', () => {
  const bp = buildOrchestrationBlueprint(REPO_ROOT);
  const opts = bp.nextAction?.gatePayload?.options || [];
  const ontOpt = opts.find((o) => o.id === 'ontology-gap-reuse');
  assert.ok(ontOpt, `Expected ontology-gap-reuse option in Stage 2 blueprint, got: ${JSON.stringify(opts.map((o) => o.id))}`);
  assert.match(ontOpt.command, /--tape clone saucedemo-e2e-checkout/);
  assert.match(ontOpt.label, /zero explore/i);
});

test('analyzeCoverage & formatCompactCoverage report coverage reuse maturity transitions', () => {
  assert.equal(computeCoverageReuseSummary({ shardsCount: 4, uncoveredCount: 4, specsCount: 0, componentsCount: 0 }).mode, 'explore-first');
  assert.equal(computeCoverageReuseSummary({ shardsCount: 4, uncoveredCount: 3, specsCount: 1, componentsCount: 2 }).mode, 'hybrid-resume');
  assert.equal(computeCoverageReuseSummary({ shardsCount: 4, uncoveredCount: 1, specsCount: 3, componentsCount: 5 }).mode, 'spec-reuse-first');

  const cov = analyzeCoverage(REPO_ROOT, { summary: true, writeGraph: false });
  assert.equal(cov.reuseReadiness?.mode, 'spec-reuse-first');
  assert.equal(cov.reuseReadiness?.reusePreferred, true);
  const compact = formatCompactCoverage(cov);
  assert.match(compact, /^REUSE  \| mode=spec-reuse-first/m);
});

test('scanSpecCatalog extracts test titles, steps, fixtures, and linked tape IDs cleanly', () => {
  const catalog = scanSpecCatalog(REPO_ROOT);
  assert.ok(catalog.length >= 2);
  const checkout = catalog.find((s) => s.rel === 'tests/e2e-checkout.spec.ts');
  assert.ok(checkout);
  assert.ok(checkout.fixtures.includes('checkoutPage'));
  assert.ok(checkout.steps.length >= 3);
  assert.ok(checkout.linkedTapeIds.includes('saucedemo-e2e-checkout'));
});

test('CLI integration: npx cortex reuse and orchestrate --reuse return compact plan and JSON', () => {
  const cli = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/sync-skills.mjs'), 'reuse', '--route', '/checkout'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /REUSE  \| SPEC_REUSE/);
  assert.ok(estimateTokens(cli.stdout) <= 250, `Expected compact reuse CLI <= 250 tok, got ${estimateTokens(cli.stdout)}`);

  const cliJson = spawnSync(
    process.execPath,
    [path.join(REPO_ROOT, 'scripts/orchestrate.mjs'), '--reuse', '--entity', 'Order', '--json'],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  assert.equal(cliJson.status, 0, cliJson.stderr);
  const parsed = JSON.parse(cliJson.stdout);
  assert.equal(parsed.tier, 'SPEC_REUSE');
  assert.equal(parsed.bestSpec?.rel, 'tests/e2e-checkout.spec.ts');
});
