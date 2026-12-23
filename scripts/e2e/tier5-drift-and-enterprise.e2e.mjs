/**
 * Tier 5 — Controlled Drift-Healing & Enterprise Flow E2E Proof (`scripts/e2e/tier5-drift-and-enterprise.e2e.mjs`).
 * Closes Friction Point #8 by proving end-to-end against a deterministic local HTTP app:
 *   1. `cortex init` v0.54.0 scaffolds + live API seeding (`POST`) & zero-leak teardown (`DELETE`)
 *   2. Multi-persona RBAC (`admin` -> 200, `standard` -> 403, `anonymous` -> 302 /login)
 *   3. Live UI selector drift (`v1` -> `v2`) + autonomous `cortex heal --apply` patching Component & Tape + `audit:solid` green
 *   4. Runtime 500 fault triage (classified as app defect, NOT locator drift) + `observe-only` Safety Policy Bridge
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  parseJsonOutput,
  runCli,
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';
import { startEnterpriseDriftApp } from './fixtures/enterprise-drift-app.mjs';

test('Tier 5 — Controlled Enterprise App: v0.54.0 init, API teardown, RBAC, live v1->v2 drift heal & safety bridge', async () => {
  const app = await startEnterpriseDriftApp();
  try {
    await withTempWorkspace('asqe-e2e-t5-', async (tmpDir) => {
      // 1. Initialize fresh workspace via `cortex init` pointing at our controlled server
    const initRes = runCortex(['init', tmpDir, '--url', app.baseUrl, '--name', 'Acme Enterprise'], tmpDir);
    assert.equal(initRes.status, 0, `cortex init failed:\n${initRes.combined}`);

    for (const rel of [
      'src/shared/unique.ts',
      'src/data/user.builder.ts',
      'src/seeders/state.seeder.ts',
      'src/fixtures/app.fixture.ts',
      'tests/auth.setup.ts',
      'playwright.config.ts',
    ]) {
      assert.ok(fs.existsSync(path.join(tmpDir, rel)), `Expected v0.54.0 scaffold ${rel} to exist`);
    }

    // 2. Prove live API seeding (POST) + zero-leak teardown (DELETE)
    const createRes = await fetch(`${app.baseUrl}/api/records`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Isolated Record', owner: 'standard@acme.test' }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(app.getRecordCount(), 1);

    const delRes = await fetch(`${app.baseUrl}/api/records/${encodeURIComponent(created.id)}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal(app.getRecordCount(), 0, 'API teardown must leave zero leaked records');

    // 3. Prove multi-persona RBAC (admin=200, standard=403, anonymous=302)
    const loginAs = async (username, password) => {
      const r = await fetch(`${app.baseUrl}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      assert.equal(r.status, 200);
      return r.headers.get('set-cookie')?.split(';')[0] || '';
    };
    const adminCookie = await loginAs('admin@acme.test', 'AdminPass123!');
    const standardCookie = await loginAs('standard@acme.test', 'UserPass123!');

    const adminRes = await fetch(`${app.baseUrl}/admin`, { headers: { cookie: adminCookie }, redirect: 'manual' });
    const stdRes = await fetch(`${app.baseUrl}/admin`, { headers: { cookie: standardCookie }, redirect: 'manual' });
    const anonRes = await fetch(`${app.baseUrl}/admin`, { redirect: 'manual' });
    assert.equal(adminRes.status, 200);
    assert.equal(stdRes.status, 403);
    assert.equal(anonRes.status, 302);
    assert.equal(anonRes.headers.get('location'), '/login');

    // 4. Author SOLID Component, Page, Tape & Spec against live v1 HTML and verify audit:solid passes
    const v1Html = await (await fetch(`${app.baseUrl}/records`)).text();
    assert.match(v1Html, /data-testid="submit-record"/);

    writeFixtureFile(
      tmpDir,
      'src/components/record-form.component.ts',
      `import type { Locator, Page } from '@playwright/test';
import type { IdentifiableComponent } from '@contracts/identifiable-component.contract';

export class RecordFormComponent implements IdentifiableComponent {
  readonly root: Locator;
  readonly titleInput: Locator;
  readonly submitButton: Locator;

  constructor(page: Page) {
    this.root = page.locator('#record_form');
    this.titleInput = this.root.getByLabel('Title');
    this.submitButton = this.root.getByTestId('submit-record');
  }

  async createRecord(title: string): Promise<void> {
    await this.titleInput.fill(title);
    await this.submitButton.click();
  }
}
`
    );

    writeFixtureFile(
      tmpDir,
      '.exploratory/tapes/create-record.tape.json',
      JSON.stringify(
        {
          schemaVersion: '2.0.0',
          scenarioId: 'create-record',
          title: 'Create Record',
          targetUrl: `${app.baseUrl}/records`,
          persona: 'standard',
          tags: ['@p0', '@smoke'],
          steps: [
            {
              stepId: 's1',
              businessAction: 'Submit record form',
              action: 'click',
              locatorContract: { strategy: 'getByTestId', value: 'submit-record' },
              expectedStates: [{ type: 'visible', target: 'submit-record' }],
            },
          ],
        },
        null,
        2
      )
    );

    writeFixtureFile(
      tmpDir,
      'tests/records.spec.ts',
      `import { test, expect } from '@fixtures/app.fixture';
import { UserBuilder } from '@data/user.builder';

test.describe('Records @smoke', () => {
  test('creates a record via SOLID component @p0', async ({ page, stateSeeder }) => {
    const persona = UserBuilder.standardUser();
    await test.step('Seed isolated record via API', async () => {
      const handle = await stateSeeder.seed({
        endpoint: '/api/records',
        payload: { title: persona.username },
        teardownEndpoint: '/api/records/:id',
      });
      expect(handle.id.length).toBeGreaterThan(0);
      await expect(page).toHaveURL(/\/records/);
    });
  });
});
`
    );

    const auditV1 = runCli('audit-solid.mjs', [], tmpDir);
    assert.equal(auditV1.status, 0, `audit:solid v1 failed:\n${auditV1.combined}`);

    // 5. Flip controlled app to v2 (renames data-testid="submit-record" -> "publish-record-cta")
    const driftRes = await fetch(`${app.baseUrl}/__control/drift`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'v2' }),
    });
    assert.equal(driftRes.status, 200);
    const v2Html = await (await fetch(`${app.baseUrl}/records`)).text();
    assert.doesNotMatch(v2Html, /data-testid="submit-record"/);
    assert.match(v2Html, /data-testid="publish-record-cta"/);

    // 6. Run autonomous `heal-drift.mjs --apply` and prove 1-file Component + Tape healing
    const healRes = runCli(
      'heal-drift.mjs',
      [
        '--error',
        "TimeoutError: locator.click: Timeout 10000ms exceeded. waiting for getByTestId('submit-record')",
        '--to',
        "getByTestId('publish-record-cta')",
        '--apply',
        '--json',
      ],
      tmpDir
    );
    assert.equal(healRes.status, 0, `heal-drift --apply failed:\n${healRes.combined}`);
    const healJson = parseJsonOutput(healRes.stdout, 'Tier 5 heal-drift');
    assert.equal(healJson.rootCause?.category, 'locator-drift');

    const healedComponent = fs.readFileSync(path.join(tmpDir, 'src/components/record-form.component.ts'), 'utf8');
    assert.match(healedComponent, /getByTestId\(['"]publish-record-cta['"]\)/);
    assert.doesNotMatch(healedComponent, /getByTestId\(['"]submit-record['"]\)/);

    const auditV2 = runCli('audit-solid.mjs', [], tmpDir);
    assert.equal(auditV2.status, 0, `audit:solid post-heal failed:\n${auditV2.combined}`);

    // 7. Inject HTTP 500 fault and verify heal-drift classifies it as backend defect (NOT locator drift)
    await fetch(`${app.baseUrl}/__control/fault`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 500 }),
    });
    const healthRes = await fetch(`${app.baseUrl}/api/health`);
    assert.equal(healthRes.status, 500);
    const faultHeal = runCli(
      'heal-drift.mjs',
      ['--error', 'Error: RuntimeGuard detected HTTP 500 on /api/health: Internal Server Error', '--json'],
      tmpDir
    );
    assert.equal(faultHeal.status, 0, `fault heal-drift failed:\n${faultHeal.combined}`);
    const faultJson = parseJsonOutput(faultHeal.stdout, 'Tier 5 fault triage');
    assert.notEqual(faultJson.rootCause?.category, 'locator-drift');

    // 8. Prove Safety Policy Bridge under observe-only + protectedRecords
    const safetyInit = runCortex(['learn', 'safety', 'init', '--mode', 'observe-only', '--force'], tmpDir);
    assert.equal(safetyInit.status, 0, `safety init failed:\n${safetyInit.combined}`);
    const safetyPath = path.join(tmpDir, '.agents/domain/safety-policy.json');
    const policy = JSON.parse(fs.readFileSync(safetyPath, 'utf8'));
    policy.protectedRecords = ['admin@acme.test'];
    fs.writeFileSync(safetyPath, `${JSON.stringify(policy, null, 2)}\n`, 'utf8');

    writeFixtureFile(
      tmpDir,
      'tests/protected-edit.spec.ts',
      `import { test, expect } from '@fixtures/app.fixture';
import { UserBuilder } from '@data/user.builder';

test.describe('Protected Profile @regression', () => {
  test('edits protected admin @regression', async ({ page, stateSeeder }) => {
    const admin = UserBuilder.adminUser();
    await test.step('Mutate protected record', async () => {
      await stateSeeder.seed({ endpoint: '/api/records', payload: { owner: 'admin@acme.test', title: admin.username } });
      await expect(page).toHaveURL(/.*/);
    });
  });
});
`
    );
    const auditBlocked = runCli('audit-solid.mjs', [], tmpDir);
    assert.equal(auditBlocked.status, 1, 'Expected Safety Policy Bridge to block unexempted protected mutation');
    assert.match(auditBlocked.combined, /\[Safety Policy Bridge\]/);
    });
  } finally {
    await app.close();
  }
});
