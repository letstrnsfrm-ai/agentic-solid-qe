/**
 * Tier 8 — Day-2 Multi-Failure Batch Healing, Telemetry Ingestion & Gated Tri-Layer Oracle Drift E2E Proof
 * (`scripts/e2e/tier8-day2-batch-heal-and-oracle-drift.e2e.mjs`).
 *
 * Proves end-to-end via the real `cortex heal` CLI in a fresh `cortex init` workspace:
 *   1. `reports/.failure-telemetry.json` ingestion automatically triggers clustered batch mode
 *      for N failures -> K priority-ordered clusters within the <= 400-token compact budget
 *   2. `cortex heal --apply --all` heals auto-healable locator drift, logs 1 deduplicated defect
 *      for genuine 5xx app regressions, and parks Tri-Layer Oracle drift (`route-drift`) behind `GATE_OPTIONS`
 *   3. Explicit `--accept-contract-drift` patches the Builder's `expectedRoute()` cleanly without
 *      weakening or removing `expect()`
 *   4. Expired `.auth` (`HTTP 401`) short-circuits batch healing before touching downstream components
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';
import { estimateTokens } from '../lib/cli-output.mjs';
import { writeFailureTelemetry } from '../lib/heal-telemetry-ingest.mjs';

test('Tier 8 — Day-2 Batch Clustering, Gated Tri-Layer Oracle Drift & Auth Short-Circuit CLI E2E', async () => {
  await withTempWorkspace('asqe-e2e-t8-', async (tmpDir) => {
    // 1. Fresh adopter init
    const initRes = runCortex(['init', tmpDir, '--url', 'https://app.example.test', '--name', 'Day2 Portal'], tmpDir);
    assert.equal(initRes.status, 0, `cortex init failed:\n${initRes.combined}`);

    // Seed SOLID component, Builder, and 3 specs
    writeFixtureFile(
      tmpDir,
      'src/components/Nav.component.ts',
      `import type { Locator, Page } from '@playwright/test';
export class NavComponent {
  readonly createBtn: Locator;
  constructor(page: Page) {
    this.createBtn = page.getByRole('button', { name: 'New Project' });
  }
}
`
    );
    writeFixtureFile(
      tmpDir,
      'src/data/project.builder.ts',
      `export class ProjectBuilder {
  static expectedRoute(): RegExp {
    return /\\/projects\\/\\d+/;
  }
}
`
    );
    writeFixtureFile(
      tmpDir,
      'tests/projects/p1.spec.ts',
      `import { NavComponent } from '../../src/components/Nav.component';
import { ProjectBuilder } from '../../src/data/project.builder';
export const refs = [NavComponent, ProjectBuilder];
`
    );
    writeFixtureFile(
      tmpDir,
      'tests/projects/p2.spec.ts',
      `import { NavComponent } from '../../src/components/Nav.component';
export const refs = [NavComponent];
`
    );
    writeFixtureFile(
      tmpDir,
      'tests/tasks/t1.spec.ts',
      `export const taskSpec = true;\n`
    );
    writeFixtureFile(
      tmpDir,
      '.agent-browser/page-heal.yml',
      `- button "Create Project" [ref=e1]\n`
    );

    // 2. Write multi-failure telemetry (4 failures -> 3 root-cause clusters)
    writeFailureTelemetry(tmpDir, {
      runStatus: 'failed',
      failures: [
        {
          specPath: 'tests/projects/p1.spec.ts',
          testTitle: 'p1 creates project',
          errorText: "TimeoutError: locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'New Project' })",
          httpStatuses: [200],
        },
        {
          specPath: 'tests/projects/p2.spec.ts',
          testTitle: 'p2 opens create modal',
          errorText: "TimeoutError: locator.click: Timeout 10000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'New Project' })",
          httpStatuses: [200],
        },
        {
          specPath: 'tests/projects/p1.spec.ts',
          testTitle: 'p1 navigates to project detail',
          errorText: 'Error: expect(page).toHaveURL(expected) failed\nExpected pattern: /\\/projects\\/\\d+/\nReceived string: "https://app.example.test/boards/42"',
          httpStatuses: [200],
        },
        {
          specPath: 'tests/tasks/t1.spec.ts',
          testTitle: 't1 lists tasks',
          errorText: 'Error: HTTP 500 Internal Server Error on GET /api/v2/tasks',
          httpStatuses: [500],
        },
      ],
    });

    // 3. Compact dry-run auto-engages batch clustering & stays <= 400 tokens
    const dryRes = runCortex(['heal', '--compact'], tmpDir);
    assert.equal(dryRes.status, 0, `cortex heal --compact failed:\n${dryRes.combined}`);
    assert.match(dryRes.stdout, /mode=batch-dry-run/);
    assert.match(dryRes.stdout, /failures=4 \| clusters=3/);
    assert.match(dryRes.stdout, /GATE_OPTIONS/);
    assert.ok(estimateTokens(dryRes.stdout) <= 400, `Compact batch card exceeded 400 tokens: ${estimateTokens(dryRes.stdout)}`);

    // 4. --apply --all (without --accept-contract-drift) heals locator, logs 500 defect, parks route-drift
    const applyRes = runCortex(['heal', '--apply', '--all', '--json'], tmpDir);
    assert.equal(applyRes.status, 0, `cortex heal --apply --all failed:\n${applyRes.combined}`);
    const parsedApply = JSON.parse(applyRes.stdout);
    assert.equal(parsedApply.status, 'partial-waiting-gate');
    assert.equal(parsedApply.healedClusters, 1);
    assert.equal(parsedApply.defectClusters, 1);
    assert.equal(parsedApply.pendingGates.length, 1);
    assert.match(fs.readFileSync(path.join(tmpDir, 'src/components/Nav.component.ts'), 'utf8'), /Create Project/);
    // Builder MUST still be untouched before gate approval!
    assert.match(fs.readFileSync(path.join(tmpDir, 'src/data/project.builder.ts'), 'utf8'), /projects/);

    // 5. Explicit --accept-contract-drift on the gated cluster patches Builder cleanly
    const gateClusterId = parsedApply.pendingGates[0].clusterId;
    const acceptRes = runCortex(['heal', '--cluster', gateClusterId, '--apply', '--accept-contract-drift', '--json'], tmpDir);
    assert.equal(acceptRes.status, 0, `cortex heal --accept-contract-drift failed:\n${acceptRes.combined}`);
    const parsedAccept = JSON.parse(acceptRes.stdout);
    assert.equal(parsedAccept.healedClusters, 1);
    assert.match(fs.readFileSync(path.join(tmpDir, 'src/data/project.builder.ts'), 'utf8'), /boards/);

    // 6. Auth-drift short-circuit: 401 blocks batch apply before touching downstream components
    writeFailureTelemetry(tmpDir, {
      runStatus: 'failed',
      failures: [
        {
          specPath: 'tests/projects/p1.spec.ts',
          testTitle: 'p1 auth expired',
          errorText: 'HTTP 401 Unauthorized',
          httpStatuses: [401],
        },
        {
          specPath: 'tests/tasks/t1.spec.ts',
          testTitle: 't1 downstream timeout',
          errorText: "TimeoutError: waiting for getByRole('button', { name: 'Save' })",
          httpStatuses: [200],
        },
      ],
    });
    const authRes = runCortex(['heal', '--apply', '--all', '--json'], tmpDir);
    assert.equal(authRes.status, 0, `cortex heal auth short-circuit failed:\n${authRes.combined}`);
    const parsedAuth = JSON.parse(authRes.stdout);
    assert.equal(parsedAuth.status, 'auth-refresh-required');
    assert.equal(parsedAuth.authShortCircuit, true);
  });
});

test('Tier 8b — Fresh error-context priority, synonym heal, and adversarial agent-seat Assertion Guard rollback', async () => {
  await withTempWorkspace('asqe-e2e-t8b-', async (tmpDir) => {
    const initRes = runCortex(['init', tmpDir, '--url', 'https://app.example.test', '--name', 'Guard Portal'], tmpDir);
    assert.equal(initRes.status, 0, `cortex init failed:\n${initRes.combined}`);

    writeFixtureFile(
      tmpDir,
      'src/components/Editor.component.ts',
      `import type { Locator, Page } from '@playwright/test';
export class EditorComponent {
  constructor(private readonly page: Page) {}
  get saveButton(): Locator {
    return this.page.getByRole('button', { name: 'Save' });
  }
}
`
    );
    writeFixtureFile(tmpDir, '.agent-browser/stale.yml', '- button "Unrelated Menu" [ref=e9]\n');
    writeFixtureFile(
      tmpDir,
      'test-results/editor-save/error-context.md',
      `# Test info
- Location: tests/editor/save.spec.ts:9:3
# Error details
TimeoutError: locator.click: Timeout 10000ms exceeded.
Call log:
  - waiting for getByRole('button', { name: 'Save' })
# Page snapshot
\`\`\`yaml
- button "Store Changes" [ref=e1]
\`\`\`
`
    );
    const healRes = runCortex(['heal', '--apply', '--json'], tmpDir);
    assert.equal(healRes.status, 0, `cortex heal --apply failed:\n${healRes.combined}`);
    const parsedHeal = JSON.parse(healRes.stdout);
    assert.equal(parsedHeal.status, 'healed');
    assert.match(fs.readFileSync(path.join(tmpDir, 'src/components/Editor.component.ts'), 'utf8'), /Store Changes/);

    // Adversarial agent-seat weakening must be reverted byte-identically by the whole-tree guard
    const { runClosedLoopRecovery } = await import('../lib/dark-factory/closed-loop.mjs');
    const specRel = 'tests/editor/save.spec.ts';
    const origSpec = `import { test, expect } from '@playwright/test';\ntest('saves @oracle:ed-1', async ({ page }) => {\n  await expect(page.getByText('Saved')).toBeVisible();\n});\n`;
    writeFixtureFile(tmpDir, specRel, origSpec);
    const recovery = await runClosedLoopRecovery({
      rootDir: tmpDir,
      workOrder: { id: 'wo-adv', payload: { goalSlug: 'editor-save', routes: ['/editor'], oracles: [{ id: 'ed-1', type: 'ui' }] } },
      reuse: {},
      primaryRoute: '/editor',
      policy: { mode: 'dim', soakRuns: 1, assertionGuard: { blockWeakening: true } },
      verifyRunner: async () => ({
        solidPassed: true,
        typecheckPassed: true,
        needsCoverage: false,
        matchedSpecs: [specRel],
        repeatSummary: { totalRuns: 1, passedRuns: 0, failedRuns: 1, flakyCount: 0 },
        summary: 'Assertion failed',
      }),
      verifyResult: {
        solidPassed: true,
        typecheckPassed: true,
        needsCoverage: false,
        matchedSpecs: [specRel],
        repeatSummary: { totalRuns: 1, passedRuns: 0, failedRuns: 1, flakyCount: 0 },
        summary: 'Assertion failed',
      },
      healRunner: async () => ({ healed: false, classification: 'UNHEALED' }),
      agentSeatRunner: async () => {
        writeFixtureFile(tmpDir, specRel, `import { test } from '@playwright/test';\ntest('saves @oracle:ed-1', async () => {});\n`);
        writeFixtureFile(tmpDir, 'tests/editor/rogue.spec.ts', 'export const rogue = true;\n');
        return { ok: true, tokenUsed: 42 };
      },
      runReuseAdvisorImpl: () => ({}),
      evaluateSoakImpl: (rep) => ({ ok: (rep?.passedRuns || 0) >= 1 && (rep?.failedRuns || 0) === 0 }),
    });
    assert.ok(recovery.guardViolations.length > 0, 'Expected whole-tree guard violation');
    assert.equal(fs.readFileSync(path.join(tmpDir, specRel), 'utf8'), origSpec);
    assert.equal(fs.existsSync(path.join(tmpDir, 'tests/editor/rogue.spec.ts')), false);
  });
});
