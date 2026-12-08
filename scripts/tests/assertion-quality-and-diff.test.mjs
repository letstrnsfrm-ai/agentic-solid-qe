import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  auditSpecAssertionBlocking,
  auditSpecAssertionQuality,
  auditSpecTestIsolation,
} from '../lib/audit-assertion-quality.mjs';
import {
  analyzeSpecAssertionDiff,
  auditSpecAssertionWeakening,
} from '../lib/audit-assertion-diff.mjs';
import {
  NON_SUPPRESSIBLE_RULES,
  runAuditSuppressions,
  loadAuditConfig,
} from '../lib/audit-solid-suppressions.mjs';

test('auditSpecAssertionBlocking flags zero-assertion test() blocks and skips test.skip/setup', () => {
  const spec = `
    test('action only without assertion @smoke', async ({ checkoutPage }) => {
      await checkoutPage.open();
      await checkoutPage.submit();
    });

    test.skip('skipped placeholder @regression', async ({ checkoutPage }) => {
      await checkoutPage.open();
    });

    test('valid behavioral test @p0', async ({ checkoutPage }) => {
      await checkoutPage.open();
      await expect(checkoutPage.confirmation).toHaveText('Order confirmed');
    });
  `;
  const findings = auditSpecAssertionBlocking('tests/checkout.spec.ts', spec);
  assert.equal(findings.length, 1);
  assert.match(findings[0], /\[Zero-Assertion Test\] tests\/checkout\.spec\.ts:\d+/);
  assert.match(findings[0], /action only without assertion/);

  assert.deepEqual(auditSpecAssertionBlocking('tests/auth.setup.ts', spec), []);
});

test('auditSpecAssertionBlocking flags unawaited async web-first matchers while allowing awaited, Promise.all, and sync matchers', () => {
  const spec = `
    test('mixed assertions @p0', async ({ page, loginPage }) => {
      expect(loginPage.heading).toBeVisible();
      expect(page).toHaveURL(/dashboard/);
      await expect(loginPage.heading).toHaveText('Welcome');
      expect(42).toBe(42);
      await Promise.all([
        expect(loginPage.badge).toHaveCount(2),
      ]);
    });
  `;
  const findings = auditSpecAssertionBlocking('tests/login.spec.ts', spec);
  assert.equal(findings.length, 2);
  assert.match(findings[0], /\[Unawaited Assertion\].*toBeVisible/);
  assert.match(findings[1], /\[Unawaited Assertion\].*toHaveURL/);
});

test('auditSpecAssertionBlocking flags swallowed assertions via .catch() and try/catch without rethrow, but allows try/finally and rethrow', () => {
  const spec = `
    test('swallowed vs safe @regression', async ({ orderPage, seeder }) => {
      await expect(orderPage.banner).toBeVisible().catch(() => false);

      try {
        await expect(orderPage.total).toHaveText('$100');
      } catch (err) {
        console.log('ignored');
      }

      try {
        await expect(orderPage.status).toHaveText('Paid');
      } finally {
        await seeder.teardown();
      }

      try {
        await expect(orderPage.receipt).toContainText('REC-1');
      } catch (err) {
        throw err;
      }
    });
  `;
  const findings = auditSpecAssertionBlocking('tests/orders.spec.ts', spec);
  assert.equal(findings.length, 2);
  assert.match(findings[0], /\[Swallowed Assertion\].*\.catch/);
  assert.match(findings[1], /\[Swallowed Assertion\].*try\/catch/);
});

test('objective assertion bugs are non-suppressible while Assertion Weakening Guard is suppressible with a reason', () => {
  assert.equal(NON_SUPPRESSIBLE_RULES.has('zero-assertion test'), true);
  assert.equal(NON_SUPPRESSIBLE_RULES.has('unawaited assertion'), true);
  assert.equal(NON_SUPPRESSIBLE_RULES.has('swallowed assertion'), true);
  assert.equal(NON_SUPPRESSIBLE_RULES.has('assertion weakening guard'), false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-sup-assert-'));
  try {
    const specDir = path.join(tmpDir, 'tests');
    fs.mkdirSync(specDir, { recursive: true });
    const specFile = path.join(specDir, 'sample.spec.ts');
    fs.writeFileSync(
      specFile,
      [
        '// audit-solid-ignore [Zero-Assertion Test]: trying to hide missing expect',
        '// audit-solid-ignore [Assertion Weakening Guard]: consolidated duplicate assertions in refactor',
        'test("x", async () => {});',
      ].join('\n'),
      'utf8'
    );
    const config = loadAuditConfig(tmpDir);
    const res = runAuditSuppressions(
      tmpDir,
      config,
      [specFile],
      [
        '[Zero-Assertion Test] tests/sample.spec.ts:3 test("x") contains 0 assertions.',
        '[Assertion Weakening Guard] tests/sample.spec.ts reduced total `expect()` assertions from 3 to 2 vs HEAD.',
      ],
      []
    );
    assert.equal(res.violations.length, 1, 'Zero-Assertion Test must remain unsuppressed');
    assert.match(res.violations[0], /\[Zero-Assertion Test\]/);
    assert.equal(res.suppressed.length, 1, 'Assertion Weakening Guard should be suppressible');
    assert.match(res.suppressed[0].rule, /Assertion Weakening Guard/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('auditSpecAssertionQuality flags tautologies, wildcard regexes, non-retrying snapshots, conditional expects, and per-test visibility/existence-only tests', () => {
  const spec = `
    test('tautology and snapshot @regression', async ({ listPage, page }) => {
      expect(true).toBe(true);
      expect(await listPage.rows.count()).toBeGreaterThanOrEqual(0);
      await expect(page).toHaveURL(/.*/);
      expect(await listPage.title.isVisible()).toBe(true);
      if (await listPage.banner.isVisible()) {
        await expect(listPage.banner).toContainText('Saved');
      }
    });

    test('visibility only test @smoke', async ({ listPage }) => {
      await expect(listPage.header).toBeVisible();
      await expect(listPage.table).toBeVisible();
      await expect(listPage.footer).toBeVisible();
    });

    test('sole toBeDefined test @smoke', async ({ listPage }) => {
      const id = await listPage.firstId();
      expect(id).toBeDefined();
    });

    test('dogfooding clean: string token length check and 2-assertion empty-state check @regression', async ({ listPage }) => {
      const tokens = 'John Doe'.split(/\\s+/);
      await expect(listPage.firstName).toHaveValue(tokens[0]);
      if (tokens.length > 1) {
        await expect(listPage.lastName).toHaveValue(tokens[1]);
      }
    });

    test('dogfooding clean: 2-assertion empty state @regression', async ({ listPage }) => {
      await expect(listPage.header).toBeVisible();
      await expect(listPage.noRecords).toBeVisible();
    });
  `;
  const advisories = auditSpecAssertionQuality('tests/list.spec.ts', spec);
  assert.ok(advisories.some((a) => a.includes('tautological literal assertion')));
  assert.ok(advisories.some((a) => a.includes('toBeGreaterThanOrEqual(0)')));
  assert.ok(advisories.some((a) => a.includes('wildcard regex')));
  assert.ok(advisories.some((a) => a.includes('non-retrying')));
  assert.equal(advisories.filter((a) => a.includes('conditional `if (...)`')).length, 1);
  assert.equal(advisories.filter((a) => a.includes('only check visibility')).length, 1);
  assert.ok(advisories.some((a) => a.includes('toBeDefined')));
});

test('auditSpecTestIsolation flags undocumented serial mode and shared mutable let across tests', () => {
  const leaky = `
    test.describe.serial('coupled flow', () => {
      let createdId = '';

      test('step 1 @regression', async ({ apiPage }) => {
        createdId = await apiPage.create();
        await expect(apiPage.status).toHaveText('Created');
      });

      test('step 2 @regression', async ({ apiPage }) => {
        await apiPage.open(createdId);
        await expect(apiPage.status).toHaveText('Open');
      });
    });
  `;
  const findings = auditSpecTestIsolation('tests/coupled.spec.ts', leaky);
  assert.equal(findings.length, 2);
  assert.match(findings[0], /\[Test Isolation Advisory\].*serial/);
  assert.match(findings[1], /\[Test Isolation Advisory\].*let createdId/);

  const documented = `
    // @serial-reason: Legacy single-tenant hardware lock requires sequential execution
    test.describe.serial('documented serial', () => {
      test('isolated 1 @regression', async ({ appPage }) => {
        let localCount = 0;
        localCount += 1;
        expect(localCount).toBe(1);
      });
      test('isolated 2 @regression', async ({ appPage }) => {
        await expect(appPage.heading).toHaveText('Ready');
      });
    });
  `;
  assert.deepEqual(auditSpecTestIsolation('tests/documented.spec.ts', documented), []);
});

test('analyzeSpecAssertionDiff detects dropped assertions, soft downgrades, matcher downgrades, and newly guarded expects', () => {
  const before = `
    test('checkout @p0', async ({ checkoutPage }) => {
      await expect(checkoutPage.title).toHaveText('Order Confirmed');
      await expect(checkoutPage.items).toHaveCount(2);
    });
  `;

  // 1. Dropped assertion
  const dropped = `
    test('checkout @p0', async ({ checkoutPage }) => {
      await expect(checkoutPage.title).toHaveText('Order Confirmed');
    });
  `;
  assert.ok(
    analyzeSpecAssertionDiff('tests/checkout.spec.ts', before, dropped).some((v) =>
      v.includes('reduced total `expect()` assertions from 2 to 1')
    )
  );

  // 2. Hard -> soft downgrade
  const softened = `
    test('checkout @p0', async ({ checkoutPage }) => {
      await expect.soft(checkoutPage.title).toHaveText('Order Confirmed');
      await expect(checkoutPage.items).toHaveCount(2);
    });
  `;
  assert.ok(
    analyzeSpecAssertionDiff('tests/checkout.spec.ts', before, softened).some((v) =>
      v.includes('downgraded hard `expect()` assertion(s) to `expect.soft()`')
    )
  );

  // 3. Matcher strength downgrade (toHaveText -> toBeVisible)
  const downgraded = `
    test('checkout @p0', async ({ checkoutPage }) => {
      await expect(checkoutPage.title).toBeVisible();
      await expect(checkoutPage.items).toHaveCount(2);
    });
  `;
  assert.ok(
    analyzeSpecAssertionDiff('tests/checkout.spec.ts', before, downgraded).some((v) =>
      v.includes('downgraded assertion matcher strength')
    )
  );

  // 4. Newly wrapped in conditional if
  const wrapped = `
    test('checkout @p0', async ({ checkoutPage }) => {
      if (await checkoutPage.title.isVisible()) {
        await expect(checkoutPage.title).toHaveText('Order Confirmed');
      }
      await expect(checkoutPage.items).toHaveCount(2);
    });
  `;
  assert.ok(
    analyzeSpecAssertionDiff('tests/checkout.spec.ts', before, wrapped).some((v) =>
      v.includes('newly wrapped')
    )
  );

  // 5. Strengthening / adding assertions is clean
  const strengthened = `
    test('checkout @p0', async ({ checkoutPage }) => {
      await expect(checkoutPage.title).toHaveText('Order Confirmed');
      await expect(checkoutPage.items).toHaveCount(2);
      await expect(checkoutPage.total).toHaveText('$49.99');
    });
  `;
  assert.deepEqual(analyzeSpecAssertionDiff('tests/checkout.spec.ts', before, strengthened), []);
});

test('auditSpecAssertionWeakening inspects git HEAD diff for modified specs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-git-diff-'));
  try {
    const git = (args) =>
      spawnSync('git', args, {
        cwd: tmpDir,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 'Test',
          GIT_AUTHOR_EMAIL: 'test@example.com',
          GIT_COMMITTER_NAME: 'Test',
          GIT_COMMITTER_EMAIL: 'test@example.com',
        },
      });
    assert.equal(git(['init']).status, 0);
    const specFile = path.join(tmpDir, 'tests', 'cart.spec.ts');
    fs.mkdirSync(path.dirname(specFile), { recursive: true });
    fs.writeFileSync(
      specFile,
      `test('cart @p0', async ({ cartPage }) => {\n  await expect(cartPage.total).toHaveText('$20');\n});\n`,
      'utf8'
    );
    assert.equal(git(['add', '.']).status, 0);
    assert.equal(git(['commit', '-m', 'init']).status, 0);

    // Unmodified: 0 violations
    assert.deepEqual(auditSpecAssertionWeakening(tmpDir, [specFile]), []);

    // Weaken assertion in working tree
    fs.writeFileSync(
      specFile,
      `test('cart @p0', async ({ cartPage }) => {\n  await expect(cartPage.total).toBeVisible();\n});\n`,
      'utf8'
    );
    const findings = auditSpecAssertionWeakening(tmpDir, [specFile]);
    assert.equal(findings.length, 1);
    assert.match(findings[0], /\[Assertion Weakening Guard\] tests\/cart\.spec\.ts/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
