import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const SYNC_SCRIPT = path.join(ROOT, 'scripts', 'sync-skills.mjs');

describe('v0.51.0 case-study regression fixes', () => {
  it('#85: init replaces default saucedemo.com fallback inside resolveSafeBaseUrl()', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-init-85-'));
    try {
      const targetUrl = 'https://example-erp.test/app';
      execFileSync(process.execPath, [SYNC_SCRIPT, 'init', tmp, '--url', targetUrl, '--name', 'ExampleERP'], {
        cwd: ROOT,
        stdio: 'pipe',
      });
      const pwConfig = fs.readFileSync(path.join(tmp, 'playwright.config.ts'), 'utf8');
      assert.match(pwConfig, /if \(!candidate\) return "https:\/\/example-erp\.test\/app";/);
      assert.doesNotMatch(pwConfig, /saucedemo\.com/);

      const updatedUrl = 'https://staging-erp.test';
      execFileSync(process.execPath, [SYNC_SCRIPT, 'init', tmp, '--url', updatedUrl], {
        cwd: ROOT,
        stdio: 'pipe',
      });
      const pwConfigUpdated = fs.readFileSync(path.join(tmp, 'playwright.config.ts'), 'utf8');
      assert.match(pwConfigUpdated, /if \(!candidate\) return "https:\/\/staging-erp\.test";/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#86: captureCheckpointStorageState captures HttpOnly cookies via state save and cleans up temp dir', async () => {
    const { captureCheckpointStorageState } = await import('../lib/explore-checkpoint.mjs');
    let savedPath = '';
    const mockRun = (_session, args) => {
      assert.equal(args[0], 'state');
      assert.equal(args[1], 'save');
      savedPath = args[2];
      fs.writeFileSync(
        savedPath,
        JSON.stringify({
          cookies: [{ name: 'orangehrm', value: 'sid123', domain: 'example.test', httpOnly: true }],
          origins: [],
        })
      );
      return '';
    };
    const res = captureCheckpointStorageState(mockRun, 'explore');
    assert.equal(res.cookies.length, 1);
    assert.equal(res.cookies[0].name, 'orangehrm');
    assert.equal(res.cookies[0].httpOnly, true);
    assert.equal(fs.existsSync(path.dirname(savedPath)), false, 'temp dir should be cleaned up');
  });

  it('#87: parseSnapshotRefs assigns unnamed roles their DOM-order nth across named + unnamed elements', async () => {
    const { parseSnapshotRefs } = await import('../explore-session.mjs');
    const snap = [
      '- textbox "Search" [ref=e34]',
      '- textbox [ref=e13]',
      '- textbox "Type for hints..." [ref=e26]',
      '- textbox [ref=e40]',
    ].join('\n');
    const map = parseSnapshotRefs(snap);
    assert.equal(map.get('@e34')?.nth, undefined);
    assert.equal(map.get('@e13')?.nth, 1);
    assert.equal(map.get('@e26')?.nth, undefined);
    assert.equal(map.get('@e40')?.nth, 3);
  });

  it('#88: finalizeDraftTape shifts expectedStates[].afterStepIndex by +1 when prepending synthetic goto', async () => {
    const { finalizeDraftTape } = await import('../explore-session.mjs');
    const tape = finalizeDraftTape(
      {
        schemaVersion: '1.0.0',
        scenarioId: 'pim-check',
        title: 'PIM check',
        charter: 'happy-path-baseline',
        baseUrl: 'https://example.test/web/index.php/pim/viewPimModule',
        tags: ['@p0'],
        persona: { role: 'primary', dataBuilderRef: 'UserBuilder.standardUser()' },
        semanticSteps: [
          {
            stepIndex: 1,
            intent: 'click Add Employee',
            businessStep: 'Open Add Employee',
            pageRoute: '/web/index.php/pim/viewEmployeeList',
            componentCandidate: 'PimSectionComponent',
            action: 'click',
            locatorContract: { strategy: 'getByRole', role: 'link', value: 'Add Employee' },
          },
        ],
        expectedStates: [
          {
            description: 'Heading visible',
            businessStep: 'Open Add Employee',
            targetComponent: 'PimSectionComponent',
            targetProperty: 'heading',
            assertionType: 'toBeVisible',
            expectedValueRef: 'true',
            afterStepIndex: 0,
          },
        ],
      },
      'pim-check'
    );
    assert.equal(tape.semanticSteps[0].action, 'goto');
    assert.equal(tape.semanticSteps[0].stepIndex, 1);
    assert.equal(tape.semanticSteps[1].stepIndex, 2);
    assert.equal(tape.expectedStates[0].afterStepIndex, 1, 'assertion should run AFTER synthetic goto (stepIndex 1)');
  });

  it('#89: init adds test:a11y, test:perf, test:security, and test:nfr to adopter package.json', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-init-89-'));
    try {
      execFileSync(process.execPath, [SYNC_SCRIPT, 'init', tmp, '--url', 'https://example.test'], {
        cwd: ROOT,
        stdio: 'pipe',
      });
      const pkg = JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8'));
      for (const key of ['test:a11y', 'test:perf', 'test:security', 'test:nfr']) {
        assert.equal(typeof pkg.scripts?.[key], 'string', `missing script ${key}`);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#91: audit:solid CI Tagging Rule accepts dedicated @a11y/@perf/@security/@nfr specs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-nfr-91-'));
    try {
      execFileSync(process.execPath, [SYNC_SCRIPT, 'init', tmp, '--url', 'https://example.test'], {
        cwd: ROOT,
        stdio: 'pipe',
      });
      fs.mkdirSync(path.join(tmp, 'tests', 'nfr'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'tests', 'nfr', 'a11y.spec.ts'),
        `import { test, expect } from '@fixtures/app.fixture';\nimport { NfrBudgetBuilder } from '@data/nfr-budget.builder';\ntest('a11y baseline @a11y @nfr', async ({ page, a11yCollector }) => {\n  await test.step('Audit page accessibility', async () => {\n    const r = await a11yCollector.audit(page, NfrBudgetBuilder.wcagAAFallbackDom());\n    expect(r.blockingViolations).toEqual([]);\n  });\n});\n`
      );
      execFileSync(process.execPath, [path.join(tmp, 'scripts', 'audit-solid.mjs')], { cwd: tmp, stdio: 'pipe' });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#95: cortex tape patch binds ontology entities/actions/transitions/invariants and deduplicates', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-tape-95-'));
    try {
      const tapesDir = path.join(tmp, '.exploratory', 'tapes');
      fs.mkdirSync(tapesDir, { recursive: true });
      const tapePath = path.join(tapesDir, 'admin-users.json');
      fs.writeFileSync(
        tapePath,
        JSON.stringify(
          {
            schemaVersion: '1.0.0',
            scenarioId: 'admin-users',
            title: 'Admin Users',
            recordedAt: '2026-11-29T00:00:00.000Z',
            charter: 'happy-path-baseline',
            baseUrl: 'https://example.test/admin/users',
            tags: ['@p0'],
            persona: { role: 'primary', dataBuilderRef: 'UserBuilder.standardUser()' },
            preconditions: [],
            networkContracts: [],
            semanticSteps: [
              {
                stepIndex: 1,
                intent: 'open admin users page',
                businessStep: 'Navigate to Admin Users',
                pageRoute: '/admin/users',
                componentCandidate: 'AdminUsersComponent',
                action: 'goto',
                locatorContract: { strategy: 'url', value: '/admin/users' },
              },
            ],
            expectedStates: [
              {
                description: 'Heading visible',
                businessStep: 'Verify Admin Users heading',
                targetComponent: 'AdminUsersComponent',
                targetProperty: 'heading',
                assertionType: 'toBeVisible',
                expectedValueRef: 'true',
                afterStepIndex: 1,
              },
            ],
          },
          null,
          2
        )
      );

      const tapeCli = path.join(ROOT, 'scripts', 'tape-cli.mjs');
      execFileSync(
        process.execPath,
        [
          tapeCli,
          'patch',
          'admin-users',
          '--bind-entity',
          'User',
          '--bind-entity',
          'User',
          '--bind-action',
          'adminUsersP0',
          '--bind-transition',
          'User:initial->active',
          '--bind-invariant',
          'inv-admin-users-p0',
        ],
        { cwd: tmp, stdio: 'pipe' }
      );

      const patched = JSON.parse(fs.readFileSync(tapePath, 'utf8'));
      assert.deepEqual(patched.ontology, {
        entities: ['User'],
        actions: ['adminUsersP0'],
        transitions: ['User:initial->active'],
        invariants: ['inv-admin-users-p0'],
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

