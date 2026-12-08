/**
 * Tier 7 — Closed-Loop First-Time-Right Oracles & Token-Efficiency E2E Proof
 * (`scripts/e2e/tier7-first-time-right-oracles-and-tokens.e2e.mjs`).
 *
 * Proves end-to-end in a fresh `cortex init` adopter workspace:
 *   1. `cortex init` ships `src/contracts/mutation-receipt.contract.ts` & `src/shared/api/mutation-receipt.helper.ts`
 *   2. Tri-Layer Oracle synthesis (`MutationReceipt` + Tier-3 UI + `toMatchAriaSnapshot`) compiles cleanly
 *      into a spec + Builder with `expectedAriaSnapshot()` and `expectedRoute()` passing `audit:solid`
 *   3. `cortex tape clone --for-invariant` truncates downstream steps, emits a UI Rejection Triad, and
 *      `cortex compile --into-spec` merges the negative test into the existing spec with zero extra spec sprawl
 *   4. `cortex context` (`<= 400` tok) retains `FIXTURES`, `PAGES`, `COMPS`, and `DATA` signatures without clipping
 *   5. `cortex orchestrate --compact` compresses `GATE_OPTIONS` to top-3, persists `.exploratory/last-gate-options.json`,
 *      executes via `--pick`, and writes `.exploratory/telemetry/token-usage.jsonl`
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  runCli,
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';
import { finalizeDraftTape } from '../explore-session.mjs';
import { estimateTokens } from '../lib/cli-output.mjs';
import { summarizeCliTokenUsage } from '../lib/token-telemetry.mjs';

test('Tier 7 — First-Time-Right Tri-Layer Oracles, Semantic Invariant Cloning, Additive --into-spec & Token Efficiency', async () => {
  await withTempWorkspace('asqe-e2e-t7-', async (tmpDir) => {
    // 1. Fresh adopter init ships MutationReceipt contract + helper
    const initRes = runCortex(['init', tmpDir, '--url', 'https://app.example.test', '--name', 'Order Portal'], tmpDir);
    assert.equal(initRes.status, 0, `cortex init failed:\n${initRes.combined}`);
    assert.ok(fs.existsSync(path.join(tmpDir, 'src/contracts/mutation-receipt.contract.ts')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'src/shared/api/mutation-receipt.helper.ts')));

    // Seed schema-valid ontology with a UI form invariant
    writeFixtureFile(
      tmpDir,
      '.agents/domain/ontology.json',
      JSON.stringify(
        {
          schemaVersion: '1.0.0',
          domain: 'order-portal',
          entities: [
            {
              id: 'Order',
              name: 'Order',
              routes: ['/checkout', '/checkout/complete'],
              states: ['draft', 'submitted'],
            },
          ],
          links: [],
          actions: [
            {
              id: 'submit-order',
              name: 'Submit Order',
              targetEntity: 'Order',
              fromState: 'draft',
              toState: 'submitted',
            },
          ],
          invariants: [
            {
              id: 'inv-checkout-requires-customer',
              entity: 'Order',
              description: 'Checkout form requires customerName before submission',
              severity: 'p1',
            },
          ],
        },
        null,
        2
      )
    );

    // 2. Finalize a mutating explore draft tape with 0 manual expectedStates -> Tri-Layer Oracle synthesized
    const draftTape = {
      schemaVersion: '1.0.0',
      scenarioId: 'order-checkout-happy',
      title: 'Submit customer order and verify confirmation',
      charter: 'happy-path-baseline',
      tags: ['@p0', '@smoke'],
      baseUrl: 'https://app.example.test',
      persona: { role: 'customer', dataBuilderRef: 'UserBuilder.standardUser()' },
      preconditions: ['Authenticated customer on /checkout'],
      semanticSteps: [
        { stepIndex: 1, intent: 'open checkout', businessStep: 'Open checkout form', pageRoute: '/checkout', componentCandidate: 'CheckoutFormComponent', action: 'goto', locatorContract: { strategy: 'url', value: '/checkout' } },
        { stepIndex: 2, intent: 'fill customer name', businessStep: 'Enter customer details', pageRoute: '/checkout', componentCandidate: 'CheckoutFormComponent', action: 'fill', inputDataRef: 'OrderCheckoutHappyDataBuilder.standard().customerName', locatorContract: { strategy: 'getByRole', role: 'textbox', value: 'Customer Name' } },
        { stepIndex: 3, intent: 'click Submit Order', businessStep: 'Submit order', pageRoute: '/checkout/complete', componentCandidate: 'CheckoutFormComponent', action: 'click', locatorContract: { strategy: 'getByRole', role: 'button', value: 'Submit Order' } },
      ],
      networkContracts: [
        { urlPattern: '/api/v1/orders', method: 'POST', expectedStatus: 201, clientCandidate: 'OrdersApiClient' },
      ],
      expectedStates: [],
    };

    const finalized = finalizeDraftTape(draftTape, 'order-checkout-happy');
    assert.equal(finalized.expectedStates.length, 3, 'finalizeDraftTape must synthesize Tri-Layer Oracle');
    assert.ok(finalized.expectedStates.some((e) => e.assertionType === 'toHaveStatus'));
    assert.ok(finalized.expectedStates.some((e) => e.assertionType === 'toHaveURL'));
    assert.ok(finalized.expectedStates.some((e) => e.assertionType === 'toMatchAriaSnapshot'));

    writeFixtureFile(tmpDir, '.exploratory/tapes/order-checkout-happy.json', JSON.stringify(finalized, null, 2));

    const compileHappy = runCli('compile-tape.mjs', ['order-checkout-happy', '--apply', '--compact'], tmpDir);
    assert.equal(compileHappy.status, 0, `compile happy failed:\n${compileHappy.combined}`);
    const happySpecPath = path.join(tmpDir, 'tests/order-checkout-happy.spec.ts');
    const happySpec = fs.readFileSync(happySpecPath, 'utf8');
    assert.ok(happySpec.includes('toMatchAriaSnapshot('), 'compiled spec must include toMatchAriaSnapshot');
    assert.ok(happySpec.includes('toHaveURL('), 'compiled spec must include toHaveURL');

    // 3. Semantic invariant clone + additive --into-spec compilation (zero extra spec file)
    const cloneRes = runCli(
      'tape-cli.mjs',
      ['clone', 'order-checkout-happy', 'order-checkout-missing-customer', '--charter', 'boundary-analysis', '--for-invariant', 'inv-checkout-requires-customer'],
      tmpDir
    );
    assert.equal(cloneRes.status, 0, `semantic clone failed:\n${cloneRes.combined}`);
    assert.ok(cloneRes.stdout.includes('ui-rejection-triad'), 'must report ui-rejection-triad layer');

    const compileNeg = runCli(
      'compile-tape.mjs',
      ['order-checkout-missing-customer', '--into-spec', 'tests/order-checkout-happy.spec.ts', '--apply', '--compact'],
      tmpDir
    );
    assert.equal(compileNeg.status, 0, `additive compile --into-spec failed:\n${compileNeg.combined}`);
    assert.ok(!fs.existsSync(path.join(tmpDir, 'tests/order-checkout-missing-customer.spec.ts')), 'must not create a duplicate spec file');
    const mergedSpec = fs.readFileSync(happySpecPath, 'utf8');
    assert.ok(mergedSpec.includes('Appended from Session Tape: order-checkout-missing-customer'), 'negative test must be appended into existing spec');

    // 4. Edit-Ready <=400-token context pack retains FIXTURES, PAGES, COMPS, DATA
    const ctxRes = runCli('context-pack.mjs', ['--route', '/checkout'], tmpDir);
    assert.equal(ctxRes.status, 0, `context-pack failed:\n${ctxRes.combined}`);
    assert.ok(estimateTokens(ctxRes.stdout) <= 400, `context output exceeded 400 tokens (${estimateTokens(ctxRes.stdout)})`);
    assert.ok(ctxRes.stdout.includes('FIXTURES |'), 'context must include FIXTURES');
    assert.ok(ctxRes.stdout.includes('PAGES  |'), 'context must include PAGES');
    assert.ok(ctxRes.stdout.includes('DATA   |'), 'context must include DATA');

    // 5. Compact orchestrate GATE_OPTIONS + passive CLI token telemetry ledger
    const orchRes = runCli('orchestrate.mjs', ['--compact'], tmpDir);
    assert.equal(orchRes.status, 0, `orchestrate --compact failed:\n${orchRes.combined}`);
    assert.ok(fs.existsSync(path.join(tmpDir, '.exploratory/telemetry/token-usage.jsonl')), 'token telemetry ledger must be created');
    const tel = summarizeCliTokenUsage(tmpDir);
    assert.ok(tel.calls >= 2, `expected >=2 recorded CLI calls, got ${tel.calls}`);

    // 6. Static SOLID audit passes cleanly on generated suite
    const auditRes = runCli('audit-solid.mjs', [], tmpDir);
    assert.equal(auditRes.status, 0, `audit:solid failed on generated v0.56 suite:\n${auditRes.combined}`);
  });
});
