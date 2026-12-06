import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditSpecSafetyBridge } from '../lib/audit-safety-bridge.mjs';
import { specCreatesOrMutatesData } from '../lib/audit-solid-rules.mjs';
import { analyzeComponentLocators } from '../lib/audit-locator-advisory.mjs';
import { loadAuditConfig, runAuditSuppressions } from '../lib/audit-solid-suppressions.mjs';
import { validateSafetyPolicy, createDefaultSafetyPolicy } from '../lib/domain-learning/safety-policy.mjs';
import { addHypothesis, resolveHypothesis } from '../lib/domain-learning/hypotheses-store.mjs';
import { scaffoldStarterTemplates } from '../lib/init-scaffolds.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function writeFile(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

test('#3: sync-skills.mjs carries .audit-solid.json in includeDemo copy list', () => {
  const syncSrc = fs.readFileSync(path.resolve('scripts/sync-skills.mjs'), 'utf8');
  assert.match(syncSrc, /\['src',\s*'tests',\s*'\.exploratory\/tapes',\s*'defects',\s*'\.audit-solid\.json'\]/);
});

test('#4: auditSpecSafetyBridge reconciles observe-only safety-policy.json with mutating specs', () => {
  const tmp = makeTempDir('asqe-safety-bridge-');
  try {
    const policy = {
      ...createDefaultSafetyPolicy({ mode: 'observe-only', protectedRecords: ['Admin'] }),
      specExemptions: [
        {
          file: 'tests/myinfo/exempted.spec.ts',
          reason: 'Reverts middle name in finally block',
          requiresRevert: true,
        },
      ],
    };
    assert.equal(validateSafetyPolicy(policy).valid, true);
    writeFile(tmp, '.agents/domain/safety-policy.json', JSON.stringify(policy, null, 2));

    const mutatingProtected = `
      test('edits Admin profile @regression', async ({ myInfoPage }) => {
        await myInfoPage.savePersonalDetails('Admin');
      });
    `;
    const blocked = auditSpecSafetyBridge(tmp, 'tests/myinfo/myinfo.spec.ts', mutatingProtected);
    assert.equal(blocked.violations.length, 1);
    assert.match(blocked.violations[0], /\[Safety Policy Bridge\].*protected record 'Admin'/);

    const mutatingGeneral = `
      test('creates order @regression', async ({ checkoutPage }) => {
        await checkoutPage.completeCheckout(order);
      });
    `;
    const warned = auditSpecSafetyBridge(tmp, 'tests/e2e-checkout.spec.ts', mutatingGeneral);
    assert.deepEqual(warned.violations, []);
    assert.equal(warned.warnings.length, 1);
    assert.match(warned.warnings[0], /\[Safety Policy Bridge\].*observe-only/);

    const exceptionWithoutRevert = `
      // @safety-exception: Harmless temp middle name edit
      test('edits profile @regression', async ({ myInfoPage }) => {
        await myInfoPage.savePersonalDetails('Tmp');
      });
    `;
    const missingRevert = auditSpecSafetyBridge(tmp, 'tests/myinfo/myinfo.spec.ts', exceptionWithoutRevert);
    assert.equal(missingRevert.violations.length, 1);
    assert.match(missingRevert.violations[0], /no `try\/finally` revert or `teardown`/);

    const exceptionWithRevert = `
      // @safety-exception: Harmless temp middle name edit with immediate revert
      test('edits Admin profile @regression', async ({ myInfoPage }) => {
        try {
          await myInfoPage.savePersonalDetails('Admin');
        } finally {
          await myInfoPage.savePersonalDetails('Original');
        }
      });
    `;
    assert.deepEqual(
      auditSpecSafetyBridge(tmp, 'tests/myinfo/myinfo.spec.ts', exceptionWithRevert),
      { violations: [], warnings: [] }
    );

    // Spec listed in safety-policy.json specExemptions with finally revert passes
    assert.deepEqual(
      auditSpecSafetyBridge(tmp, 'tests/myinfo/exempted.spec.ts', `try { await p.save('x'); } finally { await p.revert(); }`),
      { violations: [], warnings: [] }
    );

    // Auth-only & read-only specs always pass cleanly under observe-only
    assert.deepEqual(
      auditSpecSafetyBridge(tmp, 'tests/auth/login.spec.ts', `await loginPage.login(user.name, user.pass);`),
      { violations: [], warnings: [] }
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('#5: hypotheses-store coerces free-text --source to human and resolves unambiguous ID prefixes', () => {
  const tmp = makeTempDir('asqe-hyp-ergonomics-');
  try {
    const added1 = addHypothesis(tmp, {
      kind: 'invariant',
      claim: 'Add User empty submit displays exactly 5 Required messages and 1 mismatch',
      question: 'Confirm exact empty-submit validation count?',
      source: 'orangehrm-live-probe-2026-12-05',
      entity: 'SystemUser',
    });
    assert.equal(added1.ok, true);
    assert.equal(added1.hypothesis.source, 'human');
    assert.deepEqual(added1.sourceCoerced, { from: 'orangehrm-live-probe-2026-12-05', to: 'human' });
    assert.ok(added1.hypothesis.evidence.some((e) => e.includes('orangehrm-live-probe-2026-12-05')));

    const added2 = addHypothesis(tmp, {
      kind: 'invariant',
      claim: 'Add User duplicate username displays Already exists error',
      question: 'Confirm duplicate username validation?',
      source: 'probe',
      entity: 'SystemUser',
    });
    assert.equal(added2.ok, true);

    // Ambiguous short prefix fails cleanly with matching IDs listed
    const sharedPrefix = added1.hypothesis.id.slice(0, 16);
    const ambig = resolveHypothesis(tmp, { id: sharedPrefix, decision: 'confirm' });
    assert.equal(ambig.ok, false);
    assert.match(ambig.errors[0], /Ambiguous hypothesis prefix/);

    // Unambiguous prefix resolves the exact hypothesis
    const uniquePrefix = added1.hypothesis.id.slice(0, 44);
    const resolved = resolveHypothesis(tmp, { id: uniquePrefix, decision: 'confirm', note: 'Verified live' });
    assert.equal(resolved.ok, true, JSON.stringify(resolved));
    assert.equal(resolved.hypothesis.id, added1.hypothesis.id);
    assert.equal(resolved.hypothesis.status, 'confirmed');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('#6: allowedCssPrefixes silences allowlisted CSS classes and runAuditSuppressions suppresses advisory warnings cleanly', () => {
  const tmp = makeTempDir('asqe-loc-noise-');
  try {
    writeFile(
      tmp,
      '.audit-solid.json',
      JSON.stringify({
        allowedCssPrefixes: ['.oxd-'],
        suppressions: [
          {
            rule: 'Locator Strength Advisory',
            file: 'src/pages/legacy.page.ts',
            reason: 'Legacy third-party widget without ARIA roles',
          },
        ],
      })
    );
    const cfg = loadAuditConfig(tmp);
    assert.deepEqual(cfg.violations, []);
    assert.deepEqual(cfg.allowedCssPrefixes, ['.oxd-']);

    const pageCode = `
      export class PimPage {
        constructor(page: any) {
          this.heading = page.locator('h6.oxd-text--h6');
          this.badClass = page.locator('.custom-unlisted');
          this.badXpath = page.locator('//div[@id="x"]');
          this.badNth = page.getByRole('row').nth(2);
        }
      }
    `;
    const findings = analyzeComponentLocators('src/pages/pim.page.ts', pageCode, undefined, {
      allowedCssPrefixes: cfg.allowedCssPrefixes,
    });
    // .oxd-text--h6 is allowlisted, while .custom-unlisted, XPath, and .nth(2) are still flagged
    assert.equal(findings.length, 3);
    assert.ok(findings.every((f) => !f.selector.includes('oxd-text')));

    // Warning suppression via .audit-solid.json silences warning with 0 stale warnings
    const legacyFile = writeFile(tmp, 'src/pages/legacy.page.ts', `export class LegacyPage {}`);
    const sup = runAuditSuppressions(
      tmp,
      cfg,
      [legacyFile],
      [],
      [`[Locator Strength Advisory] src/pages/legacy.page.ts:4 uses brittle CSS class selector in .locator('.legacy-btn').`]
    );
    assert.deepEqual(sup.warnings, []);
    assert.equal(sup.suppressed.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('#7: scaffoldStarterTemplates emits unique.ts, enriched UserBuilder, and working env-driven auth.setup.ts', () => {
  const tmp = makeTempDir('asqe-init-v54-');
  try {
    scaffoldStarterTemplates({
      targetRoot: tmp,
      resolvedUrl: 'https://demo.example.com',
      overwrite: true,
      writeFileSafe: (filePath, content) => {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        fs.writeFileSync(filePath, content, 'utf8');
      },
    });

    const unique = fs.readFileSync(path.join(tmp, 'src/shared/unique.ts'), 'utf8');
    const userBuilder = fs.readFileSync(path.join(tmp, 'src/data/user.builder.ts'), 'utf8');
    const authSetup = fs.readFileSync(path.join(tmp, 'tests/auth.setup.ts'), 'utf8');

    assert.match(unique, /export function uniqueSuffix\(/);
    assert.match(userBuilder, /static standardUser\(\)/);
    assert.match(userBuilder, /static adminUser\(\)/);
    assert.match(userBuilder, /static newUserPassword\(\)/);
    assert.match(authSetup, /mintPersonaState/);
    assert.match(authSetup, /\.auth\/standard\.json/);
    assert.match(authSetup, /\.auth\/admin\.json/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
