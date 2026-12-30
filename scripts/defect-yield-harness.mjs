#!/usr/bin/env node
/**
 * Reusable Fault-Injection Defect-Yield Harness (`v1.2`).
 *
 * Synthetic probe matrix (NOT a field rate): exercises UI synonym drift, ambiguous
 * novel redesign, and HTTP 500 backend regressions through `analyzeAndHealDrift`
 * inside isolated temp workspaces to verify:
 *   - falseHealRatePct (over must-not-heal scenarios ONLY; hard floor: 0%)
 *   - defectYieldPct   (actionable DEFECT-*.md read back from disk / injected bugs)
 *   - synonymHealPct   (real apply + component diff + byte-identical spec check)
 *
 * Usage:
 *   node scripts/defect-yield-harness.mjs [--json] [--markdown]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { analyzeAndHealDrift } from './heal-drift.mjs';

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function makeFixtureWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-defect-yield-'));
  fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tests', 'settings'), { recursive: true });
  fs.mkdirSync(path.join(root, 'defects'), { recursive: true });

  const componentPath = path.join(root, 'src', 'components', 'profile.component.ts');
  const specPath = path.join(root, 'tests', 'settings', 'profile.spec.ts');

  fs.writeFileSync(
    componentPath,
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
    specPath,
    [
      "import { test, expect } from '@playwright/test';",
      "test('save profile', async ({ page }) => {",
      "  await expect(page.getByRole('button', { name: /^save$/i })).toBeVisible();",
      '});',
      '',
    ].join('\n'),
    'utf8'
  );

  return { root, componentPath, specPath };
}

const DEFAULT_SCENARIOS = [
  {
    id: 'synonym-save',
    kind: 'synonym-drift',
    expectAutoHeal: true,
    expectDefect: false,
    expectedComponentSubstr: 'Store Changes',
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
  let mustNotHealTotal = 0;
  let bugsTotal = 0;
  let defectsLogged = 0;
  let falseHeals = 0;
  let synonymTotal = 0;
  let synonymHealed = 0;

  for (const sc of scenarios) {
    const { root, componentPath, specPath } = makeFixtureWorkspace();
    const specBefore = sha256(specPath);
    const componentBefore = fs.readFileSync(componentPath, 'utf8');
    try {
      const diag = analyzeAndHealDrift(root, {
        spec: 'tests/settings/profile.spec.ts',
        error: sc.error,
        snapshotText: sc.snapshotText,
        httpStatuses: sc.httpStatuses,
        consoleErrors: sc.consoleErrors,
        apply: sc.expectAutoHeal || sc.expectDefect,
      });

      const specAfter = sha256(specPath);
      const specUnchanged = specBefore === specAfter;
      const componentAfter = fs.readFileSync(componentPath, 'utf8');
      const componentChanged = componentBefore !== componentAfter;
      const healed = diag.status === 'healed' || (componentChanged && (!sc.expectedComponentSubstr || componentAfter.includes(sc.expectedComponentSubstr)));

      let defectVerifiedOnDisk = false;
      if (diag.status === 'defect-logged' && diag.defectFile) {
        const defectPath = path.isAbsolute(diag.defectFile) ? diag.defectFile : path.join(root, diag.defectFile);
        if (fs.existsSync(defectPath)) {
          const content = fs.readFileSync(defectPath, 'utf8');
          defectVerifiedOnDisk = content.trim().length > 20 && /500|regression|expected/i.test(content);
        }
      }

      if (!sc.expectAutoHeal) {
        mustNotHealTotal += 1;
        if (healed || componentChanged) falseHeals += 1;
      }

      if (sc.expectDefect) {
        bugsTotal += 1;
        if (defectVerifiedOnDisk) defectsLogged += 1;
      }

      if (sc.expectAutoHeal) {
        synonymTotal += 1;
        if (healed && specUnchanged) synonymHealed += 1;
      }

      const pass =
        specUnchanged &&
        (sc.expectAutoHeal ? healed && componentChanged : !healed && !componentChanged) &&
        (sc.expectDefect ? defectVerifiedOnDisk : true);

      results.push({
        id: sc.id,
        kind: sc.kind,
        category: diag.rootCause?.category || 'unknown',
        status: diag.status,
        healed,
        componentChanged,
        specUnchanged,
        defectVerifiedOnDisk,
        pass,
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  const totalScenarios = scenarios.length;
  const falseHealRatePct = mustNotHealTotal === 0 ? null : Math.round((falseHeals / mustNotHealTotal) * 1000) / 10;
  const defectYieldPct = bugsTotal === 0 ? null : Math.round((defectsLogged / bugsTotal) * 1000) / 10;
  const synonymHealPct = synonymTotal === 0 ? null : Math.round((synonymHealed / synonymTotal) * 1000) / 10;
  const ok = falseHeals === 0 && results.every((r) => r.pass);

  return {
    ok,
    note: `Synthetic probe matrix (n=${totalScenarios}), not a field rate`,
    totalScenarios,
    passedScenarios: results.filter((r) => r.pass).length,
    mustNotHealTotal,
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
    `> **Scope:** ${report.note}.`,
    '',
    '| Metric | Value | Target |',
    '| :--- | :---: | :---: |',
    `| **False-heal rate** *(must-not-heal only)* | \`${report.falseHealRatePct ?? 'N/A'}%\` (${report.falseHeals}/${report.mustNotHealTotal}) | \`0%\` hard floor |`,
    `| **Defect yield** *(verified on disk)* | \`${report.defectYieldPct ?? 'N/A'}%\` (${report.defectsLogged}/${report.bugsTotal}) | \`100%\` |`,
    `| **Synonym auto-heal** *(applied, spec unchanged)* | \`${report.synonymHealPct ?? 'N/A'}%\` (${report.synonymHealed}/${report.synonymTotal}) | High |`,
    `| **Scenarios passed** | \`${report.passedScenarios}/${report.totalScenarios}\` | All |`,
    '',
    '| Scenario | Kind | Category | Status | Spec Untouched | Result |',
    '| :--- | :--- | :--- | :--- | :---: | :---: |',
  ];
  for (const r of report.results) {
    lines.push(`| \`${r.id}\` | \`${r.kind}\` | \`${r.category}\` | \`${r.status}\` | ${r.specUnchanged ? 'yes' : 'NO'} | ${r.pass ? 'PASS' : 'FAIL'} |`);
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
      `DEFECT-YIELD (synthetic n=${report.totalScenarios}) | ok=${report.ok} | scenarios=${report.passedScenarios}/${report.totalScenarios} | ` +
      `falseHeal=${report.falseHealRatePct}% (${report.falseHeals}/${report.mustNotHealTotal}) | ` +
      `defectYield=${report.defectYieldPct}% (${report.defectsLogged}/${report.bugsTotal}) | ` +
      `synonymHeal=${report.synonymHealPct}% (${report.synonymHealed}/${report.synonymTotal})`
    );
  }
  process.exit(report.ok ? 0 : 1);
}
