import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  extractEditReadySignature,
  extractFixtureSignatures,
  formatCompactShardsLine,
  formatEditReadyItem,
  packSectionsProportionally,
} from '../lib/context-signatures.mjs';
import {
  formatCompactGateOptions,
  loadPickedGateOption,
  saveLastGateOptions,
} from '../lib/gate-options-compact.mjs';
import {
  deduplicateFailures,
  deduplicatePlaywrightFailureText,
  normalizeFailureSignature,
} from '../lib/verify-failure-dedup.mjs';
import {
  formatCompactTokenTelemetry,
  recordCliTokenUsage,
  renderTokenTelemetryMarkdown,
  summarizeCliTokenUsage,
} from '../lib/token-telemetry.mjs';
import { estimateTokens } from '../lib/cli-output.mjs';

test('v0.56.0 context-signatures extracts Edit-Ready TS params, builder keys, fixtures, and packs <= 400 tokens', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-ctx-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'src/pages'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/data'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'src/fixtures'), { recursive: true });

    const pageFile = path.join(tmpDir, 'src/pages/checkout.page.ts');
    fs.writeFileSync(
      pageFile,
      `export class CheckoutPage {\n  readonly form: CheckoutFormComponent;\n  readonly summary: CheckoutSummaryComponent;\n  async submitOrder(customer: CustomerInfo): Promise<MutationReceipt> {\n    return {} as any;\n  }\n}\n`
    );
    const builderFile = path.join(tmpDir, 'src/data/order.builder.ts');
    fs.writeFileSync(
      builderFile,
      `export class OrderBuilder {\n  static standard() {\n    return {\n      firstName: 'Ada',\n      postalCode: '94105',\n    };\n  }\n}\n`
    );
    fs.writeFileSync(
      path.join(tmpDir, 'src/fixtures/app.fixture.ts'),
      `export interface AppFixtures {\n  checkoutPage: CheckoutPage;\n  ordersApi: OrdersApiClient;\n}\n`
    );

    const pageSig = extractEditReadySignature(pageFile, tmpDir);
    assert.ok(pageSig.composedProps.includes('form:CheckoutForm'));
    assert.ok(pageSig.methodSignatures.some((m) => m.includes('submitOrder(customer:CustomerInfo)->MutationReceipt')));

    const bldrSig = extractEditReadySignature(builderFile, tmpDir);
    assert.deepEqual(bldrSig.builderKeys, ['firstName', 'postalCode']);
    assert.ok(formatEditReadyItem(bldrSig, { includeKeys: true }).includes('keys:{firstName,postalCode}'));

    const fx = extractFixtureSignatures(tmpDir);
    assert.deepEqual(fx, ['checkoutPage:CheckoutPage', 'ordersApi:OrdersApiClient']);

    const shardLine = formatCompactShardsLine([{ rel: '.agents/domain/shards/checkout.md', routes: ['/checkout', '/cart'] }]);
    assert.equal(shardLine, 'SHARDS | checkout.md[/checkout,/cart]');

    const packed = packSectionsProportionally(
      [
        { priority: 1, text: 'CONTEXT | route=/checkout' },
        { priority: 1, text: 'FIXTURES | checkoutPage, ordersApi' },
        { priority: 1, text: 'DATA | OrderBuilder(fn:standard(); keys:{firstName,postalCode})' },
        { priority: 2, text: 'TAPES | ' + 't'.repeat(2000) },
      ],
      400
    );
    assert.ok(packed.includes('FIXTURES |'), 'priority-1 FIXTURES must be preserved');
    assert.ok(packed.includes('DATA |'), 'priority-1 DATA must be preserved');
    assert.ok(estimateTokens(packed) <= 400, 'packed output must stay within <= 400 tokens');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.56.0 gate-options-compact compresses GATE_OPTIONS to top-3 and resolves --pick <n>', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-gate-'));
  try {
    const opts = Array.from({ length: 8 }, (_, i) => ({
      id: `opt-${i + 1}`,
      label: `Action ${i + 1} description`,
      command: `npx cortex orchestrate --verify --fast`,
    }));

    const compactLine = formatCompactGateOptions(opts, { allOptions: false });
    const fullLine = formatCompactGateOptions(opts, { allOptions: true });
    assert.ok(compactLine.includes('run: --pick <1-8> (+5 more via --all-options)'));
    assert.ok(
      estimateTokens(compactLine) < estimateTokens(fullLine) * 0.6,
      `compact GATE_OPTIONS (${estimateTokens(compactLine)} tok) must cut full output (${estimateTokens(fullLine)} tok) by >40%`
    );

    assert.equal(saveLastGateOptions(tmpDir, opts), true);
    const picked = loadPickedGateOption(tmpDir, 2);
    assert.equal(picked.id, 'opt-2');
    assert.equal(picked.command, 'npx cortex orchestrate --verify --fast');
    assert.throws(() => loadPickedGateOption(tmpDir, 99), /out of range/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v0.56.0 verify-failure-dedup collapses repeated root-cause failures into compact clusters', () => {
  const sigA = normalizeFailureSignature('TimeoutError: page.goto("/auth/login"): Timeout 15000ms exceeded at login.spec.ts:12:5');
  const sigB = normalizeFailureSignature('TimeoutError: page.goto("/auth/login"): Timeout 15022ms exceeded at login.spec.ts:44:9');
  assert.equal(sigA, sigB, 'identical timeout root causes must normalize to the same signature');

  const clusters = deduplicateFailures([
    { file: 'tests/auth.spec.ts', testTitle: 'valid login', error: 'TimeoutError: page.goto("/auth/login"): Timeout 15000ms exceeded' },
    { file: 'tests/auth.spec.ts', testTitle: 'brand logo', error: 'TimeoutError: page.goto("/auth/login"): Timeout 15010ms exceeded' },
    { file: 'tests/auth.spec.ts', testTitle: 'forgot link', error: 'TimeoutError: page.goto("/auth/login"): Timeout 15005ms exceeded' },
  ]);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].count, 3);

  const rawPw = [
    '  1) [chromium] › tests/auth.spec.ts:10:5 › valid login',
    '     TimeoutError: page.goto("/auth/login"): Timeout 15000ms exceeded',
    '  2) [chromium] › tests/auth.spec.ts:20:5 › brand logo',
    '     TimeoutError: page.goto("/auth/login"): Timeout 15012ms exceeded',
    '  3) [chromium] › tests/auth.spec.ts:30:5 › forgot link',
    '     TimeoutError: page.goto("/auth/login"): Timeout 15008ms exceeded',
  ].join('\n');
  const deduped = deduplicatePlaywrightFailureText(rawPw);
  assert.ok(deduped && deduped.includes('3 failure(s) collapsed into 1 distinct root cause(s)'));
  assert.ok(deduped.includes('[3x]'));
});

test('v0.56.0 token-telemetry records JSONL entries and summarizes ROI for status & CI markdown', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-tel-'));
  try {
    recordCliTokenUsage(tmpDir, { command: 'context', stdoutText: 'CONTEXT | route=/checkout\nFIXTURES | checkoutPage', durationMs: 42 });
    recordCliTokenUsage(tmpDir, { command: 'orchestrate', subcommand: 'compact', stdoutText: 'CORTEX | App | Stage 2', durationMs: 85 });

    const summary = summarizeCliTokenUsage(tmpDir);
    assert.equal(summary.calls, 2);
    assert.ok(summary.totalStdoutTokens > 0);
    assert.equal(summary.byCommand.context.calls, 1);
    assert.equal(summary.byCommand['orchestrate:compact'].calls, 1);

    const compactLine = formatCompactTokenTelemetry(summary);
    assert.ok(compactLine.startsWith('TOKENS | calls:2'));

    const md = renderTokenTelemetryMarkdown(summary);
    assert.ok(md.includes('CLI Token Efficiency Telemetry'));
    assert.ok(md.includes('`context`'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
