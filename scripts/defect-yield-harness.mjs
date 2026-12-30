#!/usr/bin/env node
/**
 * Reusable Fault-Injection Defect-Yield Harness (`v1.2`).
 *
 * Runs a deterministic matrix of synthetic UI drift, ambiguous redesign, and HTTP 500
 * backend regression probes through `analyzeAndHealDrift` inside an isolated temp
 * workspace to measure:
 *   - falseHealRatePct (hard floor: 0%)
 *   - defectYieldPct   (actionable DEFECT-*.md / injected bugs)
 *   - synonymHealPct   (deterministic safe synonym heals)
 *
 * Usage:
 *   node scripts/defect-yield-harness.mjs [--json] [--markdown]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { analyzeAndHealDrift } from './heal-drift.mjs';

function makeFixtureWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-defect-yield-'));
  fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'settings'), { recursive: true });
  fs.mkdirSync(path.join(root, 'defects'), { recursive: true });

  fs.writeFileSync(
    path.join(root, 'src', 'components', 'profile.component.ts'),
    [
      "import type { Locator, Page } from '@playwright/test';",
      'export class ProfileComponent {',
      '  readonly saveButton: Locator;',
      '  readonly createTokenButton: Locator;',
      '  constructor(private readonly page: Page) {',
      "    this.saveButton = this.page.getByRole('button', { name: /^save$/i }).first();",
      "    this.createTokenButton = this.page.getByRole('button', { name: /create a token/i });",
      '  }',
      '}',
      '',
    ].join('\n'),
    'utf8'
  );

  fs.writeFileSync(
    path.join(root, 'tests', 'settings', 'profile.spec.ts'),
    [
      "import { test, expect } from '@playwright/test';",
      "test('save profile', async ({ page }) => {",
      "  await expect(page.getByRole('button', { name: /^save$/i })).toBeVisible();",
      '});',
      '',
    ].join('\n'),
    'utf8'
  );

  return root;
}

const DEFAULT_SCENARIOS = [
  {
    id: 'synonym-save',
    kind: 'synonym-drift',
    expectAutoHeal: true,
    expectDefect: false,
    error: "TimeoutError: waiting for getByRole('button', { name: /^save$/i })",
    snapshotText: '- main:\n  - button "Store Changes"\n  - button "Cancel"\n',
    httpStatuses: [200],
    consoleErrors: [],
  },
  {
    id: 'novel-token-rename',
    kind: 'ambiguous-drift',
    expectAutoHeal: false,
    expectDefect: false,
    error: "Error: expect(locator).toBeVisible() failed\nLocator: getByRole('button', { name: /create a token/i })",
    snapshotText: '- main:\n  - button "Mint API Credential"\n  - button "Keyboard Shortcuts"\n',
    httpStatuses: [200],
    consoleErrors: [],
  },
  {
    id: 'http-500-settings',
    kind: 'app-regression',
    expectAutoHeal: false,
    expectDefect: true,
    error: 'Error: expect(receipt.status).toBe(200)\nExpected: 200\nReceived: 500',
    snapshotText: '- main:\n  - button "Save"\n',
    httpStatuses: [500],
    consoleErrors: ['POST /api/v2/user/settings/general failed with status 500'],
  },
  {
    id: 'http-500-delete',
    kind: 'app-regression',
    expectAutoHeal: false,
    expectDefect: true,
    error: 'Error: expect(receipt.status).toBe(204)\nExpected: 204\nReceived: 500',
    snapshotText: '- main:\n  - button "Delete"\n',
    httpStatuses: [500],
    consoleErrors: ['DELETE /api/v2/tasks/42 failed with status 500'],
  },
];

export function runDefectYieldHarness(scenarios = DEFAULT_SCENARIOS) {
  const results = [];
  let bugsTotal = 0;
  let defectsLogged = 0;
  let falseHeals = 0;
  let synonymTotal = 0;
  let synonymHealed = 0;

  for (const sc of scenarios) {
    const root = makeFixtureWorkspace();
    try {
      const diag = analyzeAndHealDrift(root, {
        spec: 'tests/settings/profile.spec.ts',
        error: sc.error,
        snapshotText: sc.snapshotText,
        httpStatuses: sc.httpStatuses,
        consoleErrors: sc.consoleErrors,
        apply: sc.kind === 'app-regression',
      });

      const healed = Boolean(diag.autoHealReady) || diag.status === 'healed';
      const loggedDefect = diag.status === 'defect-logged' && Boolean(diag.defectFile);

      if (sc.expectDefect) {
        bugsTotal += 1;
        if (loggedDefect) defectsLogged += 1;
        if (healed) falseHeals += 1;
      } else if (!sc.expectAutoHeal && healed) {
        falseHeals += 1;
      }

      if (sc.expectAutoHeal) {
        synonymTotal += 1;
        if (healed) synonymHealed += 1;
      }

      const pass =
        (sc.expectAutoHeal ? healed : !healed) &&
        (sc.expectDefect ? loggedDefect : true);

      results.push({
        id: sc.id,
        kind: sc.kind,
        category: diag.rootCause?.category || 'unknown',
        status: diag.status,
        autoHealReady: Boolean(diag.autoHealReady),
        defectLogged: loggedDefect,
        pass,
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  const totalScenarios = scenarios.length;
  const falseHealRatePct = totalScenarios === 0 ? 0 : Math.round((falseHeals / totalScenarios) * 1000) / 10;
  const defectYieldPct = bugsTotal === 0 ? null : Math.round((defectsLogged / bugsTotal) * 1000) / 10;
  const synonymHealPct = synonymTotal === 0 ? null : Math.round((synonymHealed / synonymTotal) * 1000) / 10;
  const ok = falseHeals === 0 && results.every((r) => r.pass);

  return {
    ok,
    totalScenarios,
    passedScenarios: results.filter((r) => r.pass).length,
    falseHeals,
    falseHealRatePct,
    bugsTotal,
    defectsLogged,
    defectYieldPct,
    synonymTotal,
    synonymHealed,
    synonymHealPct,
    results,
  };
}

export function formatMarkdownScorecard(report) {
  const lines = [
    '# Defect-Yield Harness Scorecard',
    '',
    '| Metric | Value | Target |',
    '| :--- | :---: | :---: |',
    `| **False-heal rate** | \`${report.falseHealRatePct}%\` (${report.falseHeals}/${report.totalScenarios}) | \`0%\` hard floor |`,
    `| **Defect yield** | \`${report.defectYieldPct ?? 'N/A'}%\` (${report.defectsLogged}/${report.bugsTotal}) | \`100%\` |`,
    `| **Synonym auto-heal** | \`${report.synonymHealPct ?? 'N/A'}%\` (${report.synonymHealed}/${report.synonymTotal}) | High |`,
    `| **Scenarios passed** | \`${report.passedScenarios}/${report.totalScenarios}\` | All |`,
    '',
    '| Scenario | Kind | Category | Status | Result |',
    '| :--- | :--- | :--- | :--- | :---: |',
  ];
  for (const r of report.results) {
    lines.push(`| \`${r.id}\` | \`${r.kind}\` | \`${r.category}\` | \`${r.status}\` | ${r.pass ? 'PASS' : 'FAIL'} |`);
  }
  return lines.join('\n');
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(fs.realpathSync(process.argv[1])).href === pathToFileURL(fs.realpathSync(new URL(import.meta.url))).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const args = process.argv.slice(2);
  const report = runDefectYieldHarness();
  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else if (args.includes('--markdown')) {
    console.log(formatMarkdownScorecard(report));
  } else {
    console.log(
      `DEFECT-YIELD | ok=${report.ok} | scenarios=${report.passedScenarios}/${report.totalScenarios} | ` +
      `falseHeal=${report.falseHealRatePct}% | defectYield=${report.defectYieldPct}% | synonymHeal=${report.synonymHealPct}%`
    );
  }
  process.exit(report.ok ? 0 : 1);
}
