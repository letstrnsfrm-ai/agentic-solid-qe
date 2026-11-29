#!/usr/bin/env node
/**
 * Regression test suite for Issues #98, #99, #100, #101:
 *  - #98: --focus full continues at Stage 4 when actionable expansion options exist
 *  - #99: autonomous cycle fingerprint includes selected option id
 *  - #100: Stage 4 ranking prefers ontology-gap-explore over advisory stage3-handoff-split & skips step N/N no-op splits
 *  - #101: SPA hash-route awareness in ontology inference & baseline coverage attribution without tape.ontology
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  isObjectiveComplete,
  rankAndSelectGateOption,
  startAutonomousSession,
} from '../lib/autonomous-mode.mjs';
import { runAutonomousStep } from '../orchestrate.mjs';
import { analyzeCoverage } from '../analyze-coverage.mjs';
import {
  compileOntologyIndex,
  inferStarterOntology,
  validateOntology,
} from '../lib/ontology.mjs';

test('#98: isObjectiveComplete continues for --focus full when actionable Stage 4 expansion options exist', () => {
  const baseStage4Bp = {
    maturityStage: 'Stage 4 — Maintained & CI-Ready',
    healthSnapshot: {
      domainShards: 10,
      uncoveredShards: 0,
      uncompiledTapes: 0,
      failingTestArtifacts: 0,
      automatedSpecs: 61,
      ciConfigured: true,
    },
    queuePreview: { uncoveredShards: [] },
    nextAction: {
      priority: 7,
      skill: 'agentic-solid-qe',
      command: 'npx cortex orchestrate --verify',
      gatePayload: {
        gateId: 'stage4-expansion-advisory',
        options: [
          {
            id: 'ontology-gap-explore',
            label: "(Recommended) Cover [P0] ontology invariant 'inv-direct-quote-bind-p0' on DirectQuote",
            command: 'npx cortex orchestrate --explore start --scenario direct-quote-inv-direct-quote-bind-p0',
          },
          {
            id: 'verify-suite',
            label: 'Run full verification gate',
            command: 'npx cortex orchestrate --verify',
          },
        ],
      },
    },
  };

  // --focus full must NOT prematurely complete while ontology-gap-explore is unquarantined
  const fullRes = isObjectiveComplete(baseStage4Bp, {
    objectives: { focus: 'full' },
    quarantined: [],
  });
  assert.equal(fullRes.complete, false, 'Expected --focus full to continue when ontology-gap-explore is available');

  // --focus baseline still completes at Stage 4
  const baselineRes = isObjectiveComplete(baseStage4Bp, {
    objectives: { focus: 'baseline' },
    quarantined: [],
  });
  assert.equal(baselineRes.complete, true, 'Expected --focus baseline to complete once all shards are covered');

  // --focus full completes once all actionable expansion options are quarantined (only advisory/verify left)
  const allQuarRes = isObjectiveComplete(
    {
      ...baseStage4Bp,
      nextAction: {
        ...baseStage4Bp.nextAction,
        gatePayload: {
          ...baseStage4Bp.nextAction.gatePayload,
          options: [
            baseStage4Bp.nextAction.gatePayload.options[0],
            {
              id: 'stage3-handoff-split',
              advisory: true,
              label: "Segment 20-step tape 'direct-quote-bind-p0' at step 10 (api-seed)",
              command: 'npx cortex orchestrate --tape show direct-quote-bind-p0',
            },
            baseStage4Bp.nextAction.gatePayload.options[1],
          ],
        },
      },
    },
    {
      objectives: { focus: 'full' },
      quarantined: [{ key: 'agentic-solid-qe:ontology-gap-explore', reason: 'tried', category: 'repeated-failure' }],
    }
  );
  assert.equal(
    allQuarRes.complete,
    true,
    'Expected --focus full to complete when only quarantined or advisory/verify options remain'
  );
});

test('#100: rankAndSelectGateOption prefers ontology-gap-explore over read-only stage3-handoff-split & analyzeCoverage skips step N/N splits', () => {
  const stage4Bp = {
    maturityStage: 'Stage 4 — Maintained & CI-Ready',
    nextAction: {
      priority: 7,
      skill: 'agentic-solid-qe',
      command: 'npx cortex orchestrate --verify',
      gatePayload: {
        gateId: 'stage4-expansion-advisory',
        options: [
          {
            id: 'ontology-gap-explore',
            label: "(Recommended) Cover [P0] ontology invariant 'inv-aggregator-quote-variant-p1' on Quote",
            command: 'npx cortex orchestrate --explore start --scenario quote-inv-aggregator-quote-variant-p1',
          },
          {
            id: 'stage3-handoff-split',
            label: "Segment 20-step tape 'direct-quote-bind-p0' at step 10 (api-seed)",
            command: 'npx cortex orchestrate --tape show direct-quote-bind-p0',
          },
          {
            id: 'verify-suite',
            label: 'Run full verification gate',
            command: 'npx cortex orchestrate --verify',
          },
        ],
      },
    },
  };

  for (const focus of ['regression', 'full']) {
    const ranked = rankAndSelectGateOption(stage4Bp, {
      objectives: { focus, goal: 'Expand automation coverage' },
      quarantined: [],
    });
    assert.equal(
      ranked.chosen?.id,
      'ontology-gap-explore',
      `Expected focus='${focus}' to select ontology-gap-explore over read-only stage3-handoff-split`
    );
  }

  // analyzeCoverage must NOT emit a handoff split recommendation when suggestedSplitStep >= stepCount
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-issue100-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.agents/domain/shards'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.exploratory/tapes'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, '.agents/domain/domain-memory.md'),
      '# Domain Memory\n- **App Name:** SplitTestApp\n- **Base URL:** `https://example.com`\n',
      'utf8'
    );
    // 6-step tape whose only milestone is at step 5 -> would have produced step 6/6 no-op split
    const steps6 = Array.from({ length: 6 }, (_, idx) => ({
      stepIndex: idx + 1,
      intent: idx === 4 ? 'Submit final quote' : `Fill field ${idx + 1}`,
      businessStep: `Step ${idx + 1}`,
      pageRoute: '/quote',
      action: idx === 4 ? 'apiCall' : 'fill',
      componentCandidate: 'QuoteFormComponent',
      locatorContract: { strategy: 'getByRole', role: 'textbox', value: `Field ${idx + 1}` },
    }));
    fs.writeFileSync(
      path.join(tmpDir, '.exploratory/tapes/short-quote-p0.json'),
      JSON.stringify({
        schemaVersion: '1.0.0',
        scenarioId: 'short-quote-p0',
        title: 'Short quote bind',
        charter: 'happy-path-baseline',
        tags: ['@p0'],
        baseUrl: 'https://example.com',
        persona: { role: 'customer', dataBuilderRef: 'QuoteBuilder.default' },
        semanticSteps: steps6,
        networkContracts: [],
        expectedStates: [],
      }),
      'utf8'
    );
    // 20-step tape whose only milestone is at step 19 -> must NOT suggest step 20 of 20
    const steps20 = Array.from({ length: 20 }, (_, idx) => ({
      stepIndex: idx + 1,
      intent: idx === 18 ? 'Submit final quote' : `Fill field ${idx + 1}`,
      businessStep: `Step ${idx + 1}`,
      pageRoute: '/quote',
      action: idx === 18 ? 'apiCall' : 'fill',
      componentCandidate: 'QuoteFormComponent',
      locatorContract: { strategy: 'getByRole', role: 'textbox', value: `Field ${idx + 1}` },
    }));
    fs.writeFileSync(
      path.join(tmpDir, '.exploratory/tapes/direct-quote-bind-p0.json'),
      JSON.stringify({
        schemaVersion: '1.0.0',
        scenarioId: 'direct-quote-bind-p0',
        title: 'Direct quote bind',
        charter: 'happy-path-baseline',
        tags: ['@p0'],
        baseUrl: 'https://example.com',
        persona: { role: 'customer', dataBuilderRef: 'QuoteBuilder.default' },
        semanticSteps: steps20,
        networkContracts: [],
        expectedStates: [],
      }),
      'utf8'
    );
    const cov = analyzeCoverage(tmpDir, { writeGraph: false });
    assert.equal(
      cov.handoffRecommendations.some((h) => h.scenarioId === 'short-quote-p0'),
      false,
      'Expected no handoffRecommendation for 6-step tape with milestone only at step 5'
    );
    for (const rec of cov.handoffRecommendations) {
      assert.ok(
        rec.suggestedSplitStep < rec.stepCount,
        `Expected suggestedSplitStep (${rec.suggestedSplitStep}) < stepCount (${rec.stepCount}) for ${rec.scenarioId}`
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('#99: autonomous cycle fingerprint scopes by selected option id so untried options are never pre-quarantined', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-issue99-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.agents/domain/shards'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.exploratory/tapes'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.github/workflows'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/data'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, '.agents/domain/domain-memory.md'),
      '# Domain Memory\n- **App Name:** Stage2App\n- **Base URL:** `https://example.com`\n\n| Feature | Owner | Route | Shard |\n| :--- | :--- | :--- | :--- |\n| **Quote** | `@org/qe` | `/quote` | `.agents/domain/shards/quote.md` |\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.agents/domain/shards/quote.md'),
      '# Feature Shard: Quote (/quote)\n- **Owner Squad:** `@org/qe`\n- **Routes:** `/quote`\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.github/workflows/playwright-ci.yml'),
      'name: CI\non: [push]\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src/data/quote.builder.ts'),
      'export class QuoteBuilder { static default() { return {}; } }\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, '.exploratory/tapes/quote-p0.json'),
      JSON.stringify({
        schemaVersion: '1.0.0',
        scenarioId: 'quote-p0',
        title: 'Quote baseline',
        charter: 'happy-path-baseline',
        tags: ['@p0'],
        baseUrl: 'https://example.com',
        persona: { role: 'customer', dataBuilderRef: 'QuoteBuilder.default' },
        semanticSteps: [{ stepIndex: 1, intent: 'Open quote', pageRoute: '/quote', action: 'goto', locatorContract: { strategy: 'url', value: '/quote' } }],
        networkContracts: [],
        expectedStates: [{ description: 'Quote shown', assertionType: 'toBeVisible' }],
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'tests/quote-p0.spec.ts'),
      '// quote-p0\ntest("@p0 quote", async () => {});\n',
      'utf8'
    );
    // Ontology with an uncovered P0 invariant -> Stage 2 blueprint has BOTH ontology-gap-explore AND stage2-clone-negative
    fs.writeFileSync(
      path.join(tmpDir, '.agents/domain/ontology.json'),
      JSON.stringify({
        schemaVersion: '1.0.0',
        domain: 'stage2-app',
        entities: [{ id: 'Quote', name: 'Quote', states: ['initial', 'active'], transitions: [{ from: 'initial', to: 'active', viaAction: 'createQuote' }], routes: ['/quote'], components: [], dataBuilders: ['QuoteBuilder'] }],
        links: [],
        actions: [{ id: 'createQuote', name: 'Create Quote', actorPersonas: ['customer'], targetEntity: 'Quote', fromState: 'initial', toState: 'active', routes: ['/quote'], apiEndpoints: [], components: [] }],
        invariants: [{ id: 'inv-quote-premium-positive', description: 'Premium must always be positive', severity: 'p0', entity: 'Quote', action: 'createQuote' }],
      }),
      'utf8'
    );

    const t0 = 1_700_000_000_000;
    startAutonomousSession(tmpDir, {
      goal: 'Expand coverage',
      focus: 'regression',
      interval: '30m',
      maxCycles: 5,
      nowMs: t0,
    });

    // Cycle 1: delegates first ranked option (e.g. ontology-gap-explore)
    const c1 = await runAutonomousStep(tmpDir, { apply: true, skipTests: true, quiet: true, nowMs: t0 + 1000 });
    assert.equal(c1.action, 'delegate-to-agent');
    const firstOptId = c1.decision.chosenOptionId;
    assert.ok(c1.session.lastFingerprint.endsWith(`|${firstOptId}`), 'Expected fingerprint to include chosen option id');

    // Cycle 2 (state did not advance): quarantines firstOptId
    const c2 = await runAutonomousStep(tmpDir, { apply: true, skipTests: true, quiet: true, nowMs: t0 + 2000 });
    assert.equal(c2.action, 'quarantined');
    assert.equal(c2.decision.chosenOptionId, `agentic-solid-qe:${firstOptId}`);

    // Cycle 3: moves to the second untried option and DELEGATES it (must NOT immediately quarantine it!)
    const c3 = await runAutonomousStep(tmpDir, { apply: true, skipTests: true, quiet: true, nowMs: t0 + 3000 });
    assert.equal(
      c3.action,
      'delegate-to-agent',
      `Expected untried second option to be delegated instead of immediately quarantined (got action=${c3.action})`
    );
    assert.notEqual(c3.decision.chosenOptionId, firstOptId);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('#101: SPA hash-route inference avoids alphabetical collision and attributes baseline coverage without tape.ontology', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-issue101-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.agents/domain/shards'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.exploratory/tapes'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/data'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });

    fs.writeFileSync(
      path.join(tmpDir, '.agents/domain/domain-memory.md'),
      '# Domain Memory\n- **Application Name:** ShieldMutual UK Motor Insurance\n- **Base URL:** `https://shieldmutual.example.com`\n',
      'utf8'
    );

    const features = [
      { slug: 'auth-invalid-login-p1', cls: 'AuthInvalidLoginP1DataBuilder', route: '/#auth', tag: '@p1' },
      { slug: 'direct-quote-bind-p0', cls: 'DirectQuoteBindP0DataBuilder', route: '/#direct', tag: '@p0' },
      { slug: 'fnol-claims-p0', cls: 'FnolClaimsP0DataBuilder', route: '/#fnol', tag: '@p0' },
      { slug: 'underwriter-console-p0', cls: 'UnderwriterConsoleP0DataBuilder', route: '/#underwriter', tag: '@p0' },
    ];

    for (const f of features) {
      fs.writeFileSync(
        path.join(tmpDir, `.agents/domain/shards/${f.slug}.md`),
        `# Feature Shard: ${f.slug}\n- **Owner Squad:** \`@org/motor-squad\`\n- **Routes:** \`${f.route}\`\n`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, `src/data/${f.slug}.builder.ts`),
        `export class ${f.cls} { static default() { return {}; } }\n`,
        'utf8'
      );
      // Compiled tape WITHOUT explicit tape.ontology block, using SPA hash route
      fs.writeFileSync(
        path.join(tmpDir, `.exploratory/tapes/${f.slug}.json`),
        JSON.stringify({
          schemaVersion: '1.0.0',
          scenarioId: f.slug,
          title: `Verify ${f.slug}`,
          charter: 'happy-path-baseline',
          tags: [f.tag],
          baseUrl: 'https://shieldmutual.example.com',
          persona: { role: 'standard', dataBuilderRef: `${f.cls}.default()` },
          semanticSteps: [
            {
              stepIndex: 1,
              intent: `Open ${f.route}`,
              pageRoute: '/',
              action: 'goto',
              locatorContract: { strategy: 'url', value: `https://shieldmutual.example.com${f.route}` },
            },
          ],
          networkContracts: [],
          expectedStates: [{ description: `${f.slug} flow succeeds`, assertionType: 'toBeVisible' }],
        }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, `tests/${f.slug}.spec.ts`),
        `// ${f.slug}\ntest('${f.tag} ${f.slug}', async () => {});\n`,
        'utf8'
      );
    }

    const inferred = inferStarterOntology(tmpDir);
    const val = validateOntology(inferred, { rootDir: tmpDir, checkSrcSymbols: true });
    assert.equal(val.valid, true, `Inferred SPA ontology invalid: ${val.errors.join('; ')}`);

    // 1. Entities preserve distinct hash routes (not collapsed onto '/')
    const byEntId = Object.fromEntries(inferred.entities.map((e) => [e.id, e]));
    assert.deepEqual(byEntId.DirectQuoteBindP0Data.routes, ['/#direct']);
    assert.deepEqual(byEntId.FnolClaimsP0Data.routes, ['/#fnol']);
    assert.deepEqual(byEntId.UnderwriterConsoleP0Data.routes, ['/#underwriter']);

    // 2. Invariants & actions map to their own entities, NOT all to AuthInvalidLoginP1Data
    const byInvId = Object.fromEntries(inferred.invariants.map((i) => [i.id, i]));
    assert.equal(byInvId['inv-direct-quote-bind-p0'].entity, 'DirectQuoteBindP0Data');
    assert.equal(byInvId['inv-fnol-claims-p0'].entity, 'FnolClaimsP0Data');
    assert.equal(byInvId['inv-underwriter-console-p0'].entity, 'UnderwriterConsoleP0Data');
    assert.deepEqual(byInvId['inv-fnol-claims-p0'].enforcedBy.routes, ['/#fnol']);

    // 3. No bogus all-pairs '/' reference links
    assert.equal(inferred.links.length, 0);

    // 4. Baseline coverage attribution works without explicit tape.ontology
    // Add one genuinely uncovered manual P0 invariant to verify we don't over-attribute
    inferred.invariants.push({
      id: 'inv-manual-uncovered-rule',
      description: 'Underwriter referral limit must block quotes over 100k',
      severity: 'p0',
      entity: 'UnderwriterConsoleP0Data',
    });

    const compiled = compileOntologyIndex(tmpDir, inferred);
    assert.equal(compiled.summary.coveredEntities, 4);
    assert.equal(compiled.summary.coveredActions, 4);
    assert.equal(compiled.summary.coveredTransitions, 4);
    assert.equal(compiled.summary.coveredInvariants, 4);
    assert.equal(compiled.summary.uncoveredP0Invariants, 1);
    assert.deepEqual(
      compiled.coverage.invariants.uncovered.map((i) => i.id),
      ['inv-manual-uncovered-rule']
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
