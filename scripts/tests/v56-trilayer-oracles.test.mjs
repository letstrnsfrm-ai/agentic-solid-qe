import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildAriaSnapshotTemplate,
  parameterizeAriaSnapshot,
  synthesizeTriLayerExpectedStates,
} from '../lib/oracle-synthesizer.mjs';
import {
  buildExtraOracleBuilderMethods,
  compileAriaSnapshotAssertion,
  compileStatusAssertion,
} from '../lib/compile-oracle-helpers.mjs';
import {
  applySemanticInvariantClone,
  classifyInvariantLayer,
} from '../lib/tape-semantic-clone.mjs';
import { resolveEntityBuilder } from '../lib/builder-resolver.mjs';
import {
  mergeCompiledTestIntoSpec,
  resolveTargetSpecWithRollover,
} from '../lib/compile-spec-appender.mjs';

test('v0.56.0 Tri-Layer Oracle synthesizer emits correlated MutationReceipt + Tier-3 UI + ARIA snapshot', () => {
  const tape = {
    scenarioId: 'checkout-bind-order',
    semanticSteps: [
      { stepIndex: 1, action: 'goto', pageRoute: '/checkout', componentCandidate: 'CheckoutFormComponent', locatorContract: { strategy: 'url', value: '/checkout' } },
      { stepIndex: 2, action: 'fill', pageRoute: '/checkout', componentCandidate: 'CheckoutFormComponent', inputDataRef: 'OrderBuilder.standard().customerName', locatorContract: { strategy: 'getByRole', role: 'textbox', value: 'Customer Name' } },
      { stepIndex: 3, action: 'click', pageRoute: '/checkout/complete', componentCandidate: 'CheckoutSummaryComponent', intent: 'click Submit Order', locatorContract: { strategy: 'getByRole', role: 'button', value: 'Submit Order' } },
    ],
    networkContracts: [
      { urlPattern: '/api/v1/orders', method: 'POST', expectedStatus: 201, clientCandidate: 'OrdersApiClient' },
    ],
    expectedStates: [],
  };

  const states = synthesizeTriLayerExpectedStates(tape);
  assert.equal(states.length, 3, 'should synthesize all 3 layers on a 3-step mutating flow');
  const statusState = states.find((s) => s.assertionType === 'toHaveStatus');
  assert.ok(statusState && statusState.targetProperty === 'mutationReceipt');
  assert.ok(statusState.expectedValueRef.includes('expectedStatus201()'));
  assert.ok(states.some((s) => s.assertionType === 'toHaveURL'));
  assert.ok(states.some((s) => s.assertionType === 'toMatchAriaSnapshot'));

  const ariaParam = parameterizeAriaSnapshot('- heading "Order ORD-90421" [ref=e4]\n- text "Total $1,240.00 on 2026-12-08"');
  assert.ok(!ariaParam.includes('[ref=e4]'), 'must strip ephemeral refs');
  assert.ok(ariaParam.includes('/ORD-[\\w-]+/'), 'must parameterize order IDs');
  assert.ok(ariaParam.includes('/\\$[\\d,]+(?:\\.\\d{2})?/'), 'must parameterize currency');
  assert.ok(ariaParam.includes('/\\d{4}-\\d{2}-\\d{2}'), 'must parameterize ISO dates');

  const tpl = buildAriaSnapshotTemplate(tape);
  assert.ok(tpl.includes('Submit Order'), 'fallback ARIA template should include role/name');
});

test('v0.56.0 compile-oracle-helpers compiles toMatchAriaSnapshot, correlated receipt status, and Builder methods', () => {
  assert.equal(
    compileAriaSnapshotAssertion('checkoutPage.summary.root', 'OrderBuilder.expectedAriaSnapshot()'),
    'await expect(checkoutPage.summary.root).toMatchAriaSnapshot(OrderBuilder.expectedAriaSnapshot());'
  );
  assert.equal(
    compileStatusAssertion(
      { targetProperty: 'mutationReceipt', expectedValueRef: '201' },
      { apiFix: 'ordersApi', endpointArg: '"/api/v1/orders"', receiptVarName: 'mutationReceiptStep3' }
    ),
    'expect(mutationReceiptStep3.status).toBe(201);'
  );

  const extra = buildExtraOracleBuilderMethods(
    {
      semanticSteps: [{ stepIndex: 1, pageRoute: '/checkout/complete', locatorContract: { strategy: 'getByRole', role: 'heading', value: 'Thank you' } }],
      expectedStates: [
        { expectedValueRef: 'OrderBuilder.expectedRoute()' },
        { expectedValueRef: 'OrderBuilder.expectedAriaSnapshot()' },
      ],
    },
    'OrderBuilder'
  );
  assert.equal(extra.length, 2);
  assert.ok(extra[0].includes('static expectedRoute()'));
  assert.ok(extra[1].includes('static expectedAriaSnapshot()'));
});

test('v0.56.0 tape-semantic-clone routes UI vs API invariants, truncates steps, and binds ontology', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-semclone-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.agents/domain'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, '.agents/domain/ontology.json'),
      JSON.stringify({
        entities: [
          {
            name: 'Order',
            invariants: [
              { id: 'inv-checkout-requires-customer-info', rule: 'Checkout form requires firstName and postalCode' },
              { id: 'inv-rbac-broker-403', rule: 'Broker role receives 403 Forbidden on admin endpoint' },
            ],
          },
        ],
      })
    );

    assert.equal(classifyInvariantLayer({ id: 'inv-checkout-requires-customer-info', rule: 'form required' }), 'ui-rejection-triad');
    assert.equal(classifyInvariantLayer({ id: 'inv-rbac-broker-403', rule: '403 Forbidden RBAC' }), 'api-negative');

    const uiTape = {
      scenarioId: 'order-missing-info',
      charter: 'boundary-analysis',
      semanticSteps: [
        { stepIndex: 1, action: 'goto', pageRoute: '/checkout', componentCandidate: 'CheckoutFormComponent', locatorContract: { strategy: 'url', value: '/checkout' } },
        { stepIndex: 2, action: 'fill', pageRoute: '/checkout', componentCandidate: 'CheckoutFormComponent', inputDataRef: 'OrderBuilder.standard().firstName', locatorContract: { strategy: 'getByRole', role: 'textbox', value: 'First Name' } },
        { stepIndex: 3, action: 'click', pageRoute: '/checkout', componentCandidate: 'CheckoutFormComponent', intent: 'click Continue', locatorContract: { strategy: 'getByRole', role: 'button', value: 'Continue' } },
        { stepIndex: 4, action: 'click', pageRoute: '/checkout-complete', componentCandidate: 'SummaryComponent', intent: 'click Finish', locatorContract: { strategy: 'getByRole', role: 'button', value: 'Finish' } },
      ],
      expectedStates: [{ description: 'old', assertionType: 'toBeVisible', targetComponent: 'SummaryComponent', targetProperty: 'root', expectedValueRef: 'true' }],
    };

    const uiRes = applySemanticInvariantClone(tmpDir, uiTape, { forInvariant: 'inv-checkout-requires-customer-info' });
    assert.equal(uiRes.layer, 'ui-rejection-triad');
    assert.equal(uiRes.truncatedFrom, 4);
    assert.equal(uiRes.truncatedTo, 3, 'should truncate downstream step 4');
    assert.equal(uiTape.expectedStates.length, 2, 'should emit errorBanner + stay-on-route triad');
    assert.equal(uiTape.expectedStates[0].assertionType, 'toContainText');
    assert.equal(uiTape.expectedStates[1].assertionType, 'toHaveURL');
    assert.deepEqual(uiTape.ontology.invariants, ['inv-checkout-requires-customer-info']);

    const apiTape = JSON.parse(JSON.stringify(uiTape));
    const apiRes = applySemanticInvariantClone(tmpDir, apiTape, { forInvariant: 'inv-rbac-broker-403', atStep: 2 });
    assert.equal(apiRes.layer, 'api-negative');
    assert.equal(apiRes.truncatedTo, 2);
    assert.equal(apiTape.expectedStates[0].assertionType, 'toHaveStatus');
    assert.ok(apiTape.expectedStates[0].expectedValueRef.includes('expectedStatus403()'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.56.0 builder-resolver reuses existing Entity Data Builders and compile-spec-appender merges & rolls over at 10 tests', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-bldr-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/data'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src/data/checkout.builder.ts'),
      `export class CheckoutBuilder {\n  static standard() {\n    return {\n      firstName: 'Ada',\n      postalCode: '94105',\n    };\n  }\n}\n`
    );

    const hit = resolveEntityBuilder(tmpDir, { propName: 'postalCode', pageRoute: '/checkout' });
    assert.ok(hit && hit.reused);
    assert.equal(hit.ref, 'CheckoutBuilder.standard().postalCode');

    const baseSpec = `import { test, expect } from '@fixtures/app.fixture';\nimport { UserBuilder } from '@data/user.builder';\n\ntest.describe('Checkout Suite', () => {\n  test('happy checkout @p0', async ({ checkoutPage }) => {\n    expect(checkoutPage).toBeDefined();\n  });\n});\n`;
    const incomingSpec = `import { test, expect } from '@fixtures/app.fixture';\nimport { CheckoutBuilder } from '@data/checkout.builder';\n\ntest.describe('Variant', () => {\n  test('missing postal code @p1', async ({ checkoutPage }) => {\n    await expect(checkoutPage.form.errorBanner).toContainText(CheckoutBuilder.standard().postalCode);\n  });\n});\n`;

    const merged = mergeCompiledTestIntoSpec(baseSpec, incomingSpec, 'checkout-missing-postal');
    assert.equal(merged.appended, true);
    assert.ok(merged.content.includes("import { CheckoutBuilder } from '@data/checkout.builder';"));
    assert.ok(merged.content.includes('missing postal code @p1'));
    assert.ok(merged.content.includes('Appended from Session Tape: checkout-missing-postal'));

    // Idempotency check
    const second = mergeCompiledTestIntoSpec(merged.content, incomingSpec, 'checkout-missing-postal');
    assert.equal(second.appended, false);

    // 10-test rollover check
    const tenTests = Array.from({ length: 10 }, (_, i) => `  test('t${i}', async () => { expect(${i}).toBe(${i}); });`).join('\n');
    fs.writeFileSync(path.join(tmpDir, 'tests/checkout.spec.ts'), `test.describe('full', () => {\n${tenTests}\n});\n`);
    const rollover = resolveTargetSpecWithRollover(tmpDir, 'tests/checkout.spec.ts');
    assert.equal(rollover.rolledOver, true);
    assert.equal(rollover.relPath, 'tests/checkout-part2.spec.ts');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
