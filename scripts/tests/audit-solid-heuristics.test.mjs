#!/usr/bin/env node
/**
 * Modular engine tests for `audit:solid` scoped heuristics and reviewed suppressions:
 * 1. LSP Contract exemption for stateless/rootless helpers & StatelessHelperContract
 * 2. DIP Data Builder Rule scoped to data-creating/mutating specs (read-only specs pass)
 * 3. DIP Magic String Ban scoped to data contexts + `.audit-solid.json` allowLiterals
 * 4. Inline `// audit-solid-ignore [Rule]: <reason>` and `.audit-solid.json` suppressions
 *    with mandatory reason enforcement and non-suppressible safety gates
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  extractSpecMagicStringLiterals,
  isStatelessHelperComponent,
  specCreatesOrMutatesData,
} from '../lib/audit-solid-rules.mjs';
import {
  applySuppressions,
  collectInlineSuppressions,
  loadAuditConfig,
} from '../lib/audit-solid-suppressions.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const AUDIT_SCRIPT = path.join(REPO_ROOT, 'scripts/audit-solid.mjs');

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-audit-heuristics-'));
  writeFile(
    dir,
    '.agents/domain/domain-memory.md',
    '# Domain Memory\n\n## Shards\n- [auth](./shards/auth.md)\n'
  );
  writeFile(
    dir,
    '.agents/domain/shards/auth.md',
    '# Auth Shard\n**Last Verified:** 2026-11-01\n'
  );
  writeFile(
    dir,
    'src/contracts/identifiable-component.contract.ts',
    'import type { Locator } from "@playwright/test";\nexport interface IdentifiableComponent { readonly root: Locator; }\n'
  );
  writeFile(
    dir,
    'src/contracts/stateless-helper.contract.ts',
    'export interface StatelessHelperContract { readonly stateless: true; }\n'
  );
  writeFile(
    dir,
    'src/data/user.builder.ts',
    [
      'export class UserBuilder {',
      '  static admin() {',
      '    return { username: "Admin", employeeCode: "EMP-99887", errorMsg: "Invalid credentials provided" };',
      '  }',
      '}',
    ].join('\n')
  );
  return dir;
}

function writeFile(root, relPath, content) {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

function runAudit(cwd) {
  return spawnSync(process.execPath, [AUDIT_SCRIPT], {
    cwd,
    encoding: 'utf8',
  });
}

test('1. LSP Contract exempts stateless/pure-function helpers and supports StatelessHelperContract', () => {
  assert.equal(
    isStatelessHelperComponent('src/components/dropdown.helper.ts', 'export class DropdownHelper {}'),
    true
  );
  assert.equal(
    isStatelessHelperComponent(
      'src/components/select-dropdown.component.ts',
      'export async function selectOption(trigger: Locator, label: string) { await trigger.click(); }'
    ),
    true
  );
  assert.equal(
    isStatelessHelperComponent('src/components/login-form.component.ts', 'export class LoginFormComponent {}'),
    false
  );

  const dir = makeTempRepo();
  try {
    writeFile(
      dir,
      'src/components/dropdown.component.ts',
      'export async function selectDropdown(trigger: any, value: string) { return trigger && value; }\n'
    );
    writeFile(
      dir,
      'src/components/select-dropdown.component.ts',
      [
        'import type { StatelessHelperContract } from "@contracts/stateless-helper.contract";',
        'export class SelectDropdownHelper implements StatelessHelperContract {',
        '  readonly stateless = true as const;',
        '  async select(trigger: any, value: string) { return trigger && value; }',
        '}',
      ].join('\n')
    );
    writeFile(
      dir,
      'tests/smoke.spec.ts',
      [
        'import { test, expect } from "@fixtures/app.fixture";',
        'import { UserBuilder } from "@data/user.builder";',
        'test("@smoke uses helpers", async ({ dashboardPage }) => {',
        '  await test.step("Verify dashboard loads", async () => {',
        '    void UserBuilder.admin();',
        '    await expect(dashboardPage.heading).toBeVisible();',
        '  });',
        '});',
      ].join('\n')
    );

    const passRes = runAudit(dir);
    assert.equal(passRes.status, 0, `Expected stateless helpers to pass, got:\n${passRes.stderr}`);

    // Stateful component class without implements must still fail
    writeFile(
      dir,
      'src/components/bad-card.component.ts',
      'export class BadCardComponent { constructor(readonly page: any) {} }\n'
    );
    const failRes = runAudit(dir);
    assert.equal(failRes.status, 1, 'Expected stateful component without implements to fail');
    assert.match(failRes.stderr, /\[LSP Contract\] src\/components\/bad-card\.component\.ts/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('2. DIP Data Builder Rule allows read-only specs while still flagging data-creating specs', () => {
  const readOnlyBody = [
    'test("@smoke dashboard overview", async ({ sideNav, dashboardPage, leavePage }) => {',
    '  await test.step("Open dashboard and verify widgets", async () => {',
    '    await sideNav.goTo("Dashboard");',
    '    await leavePage.addStatusFilter("Taken");',
    '    await expect(dashboardPage.heading).toBeVisible();',
    '  });',
    '});',
  ].join('\n');
  assert.equal(specCreatesOrMutatesData(readOnlyBody), false);

  const mutatingBody = [
    'test("@regression add employee", async ({ pimPage }) => {',
    '  await test.step("Create employee record", async () => {',
    '    await pimPage.addEmployee({ firstName: "Jane", lastName: "Doe" });',
    '  });',
    '});',
  ].join('\n');
  assert.equal(specCreatesOrMutatesData(mutatingBody), true);

  const dir = makeTempRepo();
  try {
    writeFile(
      dir,
      'tests/dashboard.spec.ts',
      [
        'import { test, expect } from "@fixtures/app.fixture";',
        'test("@smoke dashboard loads", async ({ sideNav, dashboardPage, leavePage }) => {',
        '  await test.step("Navigate to dashboard", async () => {',
        '    await sideNav.goTo("Admin");',
        '    await leavePage.addStatusFilter("Taken");',
        '    await expect(dashboardPage.heading).toBeVisible();',
        '  });',
        '});',
      ].join('\n')
    );
    const readOnlyRes = runAudit(dir);
    assert.equal(readOnlyRes.status, 0, `Expected read-only spec to pass, got:\n${readOnlyRes.stderr}`);

    writeFile(
      dir,
      'tests/create-employee.spec.ts',
      [
        'import { test, expect } from "@fixtures/app.fixture";',
        'test("@regression creates employee", async ({ pimPage }) => {',
        '  await test.step("Submit new employee", async () => {',
        '    await pimPage.addEmployee({ firstName: "Jane", lastName: "Doe" });',
        '    await expect(pimPage.toast).toBeVisible();',
        '  });',
        '});',
      ].join('\n')
    );
    const mutatingRes = runAudit(dir);
    assert.equal(mutatingRes.status, 1, 'Expected mutating spec without builder to fail');
    assert.match(mutatingRes.stderr, /\[DIP Data Builder Rule\] tests\/create-employee\.spec\.ts/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('3. DIP Magic String Ban ignores nav/role/locator/short-label contexts but flags real data literals', () => {
  const safeBody = [
    'await test.step("Admin module check", async () => {',
    '  await sideNav.goTo("Admin");',
    '  await adminPage.selectUserRole("Admin");',
    '  await expect(page.getByRole("heading", { name: "Admin" })).toContainText("Admin");',
    '  expect(role).toBe("Admin");',
    '});',
  ].join('\n');
  const safeLits = extractSpecMagicStringLiterals(safeBody);
  assert.equal(safeLits.has('Admin'), false);

  const leakyBody = [
    'await loginPage.login("Admin", "EMP-99887");',
    'await expect(loginPage.error).toHaveText("Invalid credentials provided");',
  ].join('\n');
  const leakyLits = extractSpecMagicStringLiterals(leakyBody);
  assert.equal(leakyLits.has('Admin'), true);
  assert.equal(leakyLits.has('EMP-99887'), true);
  assert.equal(leakyLits.has('Invalid credentials provided'), true);

  const dir = makeTempRepo();
  try {
    writeFile(
      dir,
      'tests/admin-nav.spec.ts',
      [
        'import { test, expect } from "@fixtures/app.fixture";',
        'test("@smoke admin nav", async ({ sideNav, adminPage }) => {',
        '  await test.step("Verify Admin role filter", async () => {',
        '    await sideNav.goTo("Admin");',
        '    await adminPage.selectUserRole("Admin");',
        '    await expect(adminPage.badge).toHaveText("Admin");',
        '  });',
        '});',
      ].join('\n')
    );
    const navRes = runAudit(dir);
    assert.equal(navRes.status, 0, `Expected nav/role 'Admin' to pass, got:\n${navRes.stderr}`);

    // Real hardcoded builder data literal must still fail
    writeFile(
      dir,
      'tests/login-leak.spec.ts',
      [
        'import { test, expect } from "@fixtures/app.fixture";',
        'import { UserBuilder } from "@data/user.builder";',
        'test("@p0 login leak", async ({ loginPage }) => {',
        '  await test.step("Authenticate user", async () => {',
        '    void UserBuilder;',
        '    await loginPage.login("Admin", "EMP-99887");',
        '    await expect(loginPage.heading).toBeVisible();',
        '  });',
        '});',
      ].join('\n')
    );
    const leakRes = runAudit(dir);
    assert.equal(leakRes.status, 1, 'Expected hardcoded builder literals to fail');
    assert.match(leakRes.stderr, /\[DIP Magic String Ban\].*'EMP-99887'/);

    // .audit-solid.json allowLiterals exempts explicitly allowlisted literals
    writeFile(
      dir,
      '.audit-solid.json',
      JSON.stringify({ allowLiterals: ['Admin', 'EMP-99887'] }, null, 2)
    );
    const allowRes = runAudit(dir);
    assert.equal(allowRes.status, 0, `Expected allowLiterals to pass, got:\n${allowRes.stderr}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('4. Inline and .audit-solid.json suppressions work, require reasons, and protect non-suppressible gates', () => {
  const dir = makeTempRepo();
  try {
    // 4a. Inline suppression with valid reason passes and logs suppression count
    writeFile(
      dir,
      'src/components/custom-helper.component.ts',
      [
        '// audit-solid-ignore [LSP Contract]: Stateless wrapper around caller-supplied trigger locator',
        'export class CustomHelperComponent { async act(t: any) { return t; } }',
      ].join('\n')
    );
    writeFile(
      dir,
      'tests/smoke.spec.ts',
      [
        'import { test, expect } from "@fixtures/app.fixture";',
        'test("@smoke basic dashboard view", async ({ dashboardPage }) => {',
        '  await test.step("Verify dashboard", async () => {',
        '    await expect(dashboardPage.heading).toBeVisible();',
        '  });',
        '});',
      ].join('\n')
    );
    const inlinePass = runAudit(dir);
    assert.equal(inlinePass.status, 0, `Expected inline suppression to pass, got:\n${inlinePass.stderr}`);
    assert.match(inlinePass.stdout, /Suppressed 1 reviewed finding/);

    // 4b. Missing reason triggers [Invalid Suppression]
    writeFile(
      dir,
      'src/components/no-reason.component.ts',
      [
        '// audit-solid-ignore [LSP Contract]:',
        'export class NoReasonComponent {}',
      ].join('\n')
    );
    const noReasonRes = runAudit(dir);
    assert.equal(noReasonRes.status, 1, 'Expected missing reason to fail');
    assert.match(noReasonRes.stderr, /\[Invalid Suppression\]/);
    fs.unlinkSync(path.join(dir, 'src/components/no-reason.component.ts'));

    // 4c. Config suppression in .audit-solid.json suppresses a reviewed finding
    writeFile(
      dir,
      'src/components/config-suppressed.component.ts',
      'export class ConfigSuppressedComponent {}\n'
    );
    writeFile(
      dir,
      '.audit-solid.json',
      JSON.stringify(
        {
          suppressions: [
            {
              rule: 'LSP Contract',
              file: 'src/components/config-suppressed.component.ts',
              reason: 'Reviewed stateless utility class',
            },
            {
              rule: 'LSP Contract',
              file: 'src/components/nonexistent.component.ts',
              reason: 'Stale entry that should emit a warning',
            },
          ],
        },
        null,
        2
      )
    );
    const cfgPass = runAudit(dir);
    assert.equal(cfgPass.status, 0, `Expected config suppression to pass, got:\n${cfgPass.stderr}`);
    assert.match(cfgPass.stdout, /Suppressed 2 reviewed finding/);
    assert.match(cfgPass.stderr, /\[Stale Suppression Warning\].*nonexistent\.component\.ts/);

    // 4d. Non-suppressible gate (CI Focus Ban) CANNOT be suppressed
    writeFile(
      dir,
      'tests/focused.spec.ts',
      [
        '// audit-solid-ignore [CI Focus Ban]: trying to bypass safety gate',
        'import { test, expect } from "@fixtures/app.fixture";',
        'test.only("@smoke focused", async ({ dashboardPage }) => {',
        '  await test.step("Check page", async () => {',
        '    await expect(dashboardPage.heading).toBeVisible();',
        '  });',
        '});',
      ].join('\n')
    );
    const focusRes = runAudit(dir);
    assert.equal(focusRes.status, 1, 'Expected CI Focus Ban to remain non-suppressible');
    assert.match(focusRes.stderr, /\[CI Focus Ban\]/);
    assert.match(focusRes.stderr, /\[Non-Suppressible Gate\]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('5. loadAuditConfig & collectInlineSuppressions validate malformed config and wildcards', () => {
  const dir = makeTempRepo();
  try {
    writeFile(
      dir,
      '.audit-solid.json',
      JSON.stringify({
        suppressions: [{ rule: 'LSP Contract', file: '*', reason: 'Too broad' }],
      })
    );
    const cfg = loadAuditConfig(dir);
    assert.equal(cfg.suppressions.length, 0);
    assert.match(cfg.violations[0], /cannot use wildcard/);

    const file = writeFile(
      dir,
      'src/components/a.component.ts',
      '/* audit-solid-ignore [LSP Contract]: Reviewed block comment */\nexport class A {}\n'
    );
    const inline = collectInlineSuppressions(dir, [file]);
    assert.equal(inline.suppressions.length, 1);
    const res = applySuppressions(
      ['[LSP Contract] src/components/a.component.ts must implement a contract.'],
      inline.suppressions
    );
    assert.equal(res.remaining.length, 0);
    assert.equal(res.suppressed.length, 1);
    assert.equal(res.unused.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
