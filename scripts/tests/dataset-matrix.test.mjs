import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateTapeObject } from '../validate-tapes.mjs';
import { summarizeTapeCompact } from '../context-pack.mjs';
import {
  addTapeDatasets,
  listTapeDatasets,
  parseCsvToDatasetRows,
  parseJsonToDatasetRows,
  removeTapeDataset,
} from '../lib/tape-dataset-cli.mjs';
import {
  applyDatasetsToBuilderCode,
  extractDatasetContext,
  resolveDatasetExpression,
} from '../lib/compile-dataset-helpers.mjs';
import { mergeCompiledTestIntoSpec } from '../lib/compile-spec-appender.mjs';
import { auditBuilderDatasetMatrixSize } from '../lib/audit-solid-rules.mjs';
import { analyzeTestDepth } from '../lib/test-depth-planner.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

function makeBaseTape(overrides = {}) {
  return {
    schemaVersion: '1.0.0',
    scenarioId: 'login-matrix-demo',
    title: 'Login Matrix Validation',
    charter: 'boundary-analysis',
    tags: ['@regression'],
    recordedAt: '2026-12-14T12:00:00Z',
    baseUrl: 'https://demo.example.com',
    persona: { role: 'standard', dataBuilderRef: 'UserBuilder.standardUser' },
    preconditions: ['Application is reachable'],
    semanticSteps: [
      {
        stepIndex: 1,
        intent: 'Open login page',
        businessStep: 'Open login page',
        action: 'goto',
        pageRoute: '/login',
        componentCandidate: 'LoginFormComponent',
        locatorContract: { strategy: 'url', value: '/login' },
      },
      {
        stepIndex: 2,
        intent: 'Enter username',
        businessStep: 'Submit credentials',
        action: 'fill',
        inputDataRef: 'dataset:username',
        componentCandidate: 'LoginFormComponent',
        locatorContract: { strategy: 'getByLabel', value: 'Username' },
      },
      {
        stepIndex: 3,
        intent: 'Enter password',
        businessStep: 'Submit credentials',
        action: 'fill',
        inputDataRef: 'dataset:password',
        componentCandidate: 'LoginFormComponent',
        locatorContract: { strategy: 'getByLabel', value: 'Password' },
      },
      {
        stepIndex: 4,
        intent: 'Submit login form',
        businessStep: 'Submit credentials',
        action: 'click',
        componentCandidate: 'LoginFormComponent',
        locatorContract: { strategy: 'getByRole', role: 'button', value: 'Sign in' },
      },
    ],
    networkContracts: [],
    expectedStates: [
      {
        description: 'Status message matches expected outcome',
        businessStep: 'Verify login outcome',
        assertionType: 'toContainText',
        targetComponent: 'LoginFormComponent',
        targetProperty: 'statusBanner',
        locatorContract: { strategy: 'getByRole', role: 'status', value: 'Login status' },
        expectedValueRef: 'dataset:expectedMessage',
      },
    ],
    datasets: [
      {
        name: 'Valid standard user',
        tags: ['@p0', '@smoke'],
        values: {
          username: 'alice',
          password: '<ENV:TEST_USER_PASSWORD>',
          expectedMessage: 'Welcome back',
          attempts: 1,
        },
      },
      {
        name: 'Locked account error',
        tags: ['@negative'],
        values: {
          username: 'locked_user',
          password: '<ENV:TEST_LOCKED_PASSWORD>',
          expectedMessage: 'Account is locked',
          attempts: 3,
        },
      },
    ],
    ...overrides,
  };
}

function createTempWorkspace(tape) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-dataset-matrix-'));
  fs.mkdirSync(path.join(dir, '.exploratory/tapes'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/fixtures'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src/data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src/fixtures/app.fixture.ts'),
    `import { test as base, expect } from '@playwright/test';\n\nexport interface AppFixtures {\n}\n\nexport const test = base.extend<AppFixtures>({\n});\n\nexport { expect };\n`,
    'utf8'
  );
  if (tape) {
    fs.writeFileSync(
      path.join(dir, '.exploratory/tapes', `${tape.scenarioId}.json`),
      `${JSON.stringify(tape, null, 2)}\n`,
      'utf8'
    );
  }
  return dir;
}

test('validateTapeObject accepts valid datasets with tags and dataset:<field> refs', () => {
  const tape = makeBaseTape();
  const errors = validateTapeObject(tape, 'login-matrix-demo.json');
  assert.deepEqual(errors, []);
});

test('validateTapeObject rejects duplicate dataset names, invalid tags, and missing dataset:<field>', () => {
  const dupTape = makeBaseTape({
    datasets: [
      { name: 'Same Row', values: { username: 'a', password: '<ENV:P>', expectedMessage: 'ok' } },
      { name: 'Same Row', tags: ['bad-tag'], values: { username: 'b', password: '<ENV:P>', expectedMessage: 'ok' } },
    ],
  });
  const dupErrors = validateTapeObject(dupTape, 'dup.json');
  assert.ok(dupErrors.some((e) => /Duplicate datasets\.name/.test(e)));
  assert.ok(dupErrors.some((e) => /datasets\.tags/.test(e)));

  const missingFieldTape = makeBaseTape({
    datasets: [{ name: 'Only user', values: { username: 'a' } }],
  });
  const mfErrors = validateTapeObject(missingFieldTape, 'missing-field.json');
  assert.ok(mfErrors.some((e) => /dataset:password/.test(e)));
  assert.ok(mfErrors.some((e) => /dataset:expectedMessage/.test(e)));
});

test('tape-dataset-cli supports list, add, upsert, remove, CSV/JSON import, and compact summary', () => {
  const tape = makeBaseTape();
  const dir = createTempWorkspace(tape);
  try {
    assert.equal(listTapeDatasets(dir, tape.scenarioId).datasets.length, 2);

    // Upsert existing + add new
    const addRes = addTapeDatasets(dir, tape.scenarioId, {
      rows: [
        { name: 'Valid standard user', tags: ['@p0'], values: { username: 'alice2', password: '<ENV:P1>', expectedMessage: 'Hi', attempts: 2 } },
        { name: 'Empty username', tags: ['@negative'], values: { username: '', password: '<ENV:P2>', expectedMessage: 'Required', attempts: 1 } },
      ],
    });
    assert.equal(addRes.added, 1);
    assert.equal(addRes.updated, 1);
    assert.equal(addRes.tape.datasets.length, 3);

    // Compact summary includes DATASETS line
    const summary = summarizeTapeCompact(addRes.tape);
    assert.match(summary, /DATASETS \(3\): Valid standard user, Locked account error, Empty username/);
    assert.match(summary, /keys=\[username, password, expectedMessage, attempts\]/);

    // Remove row
    const remRes = removeTapeDataset(dir, tape.scenarioId, { name: 'Empty username' });
    assert.equal(remRes.removed, 'Empty username');
    assert.equal(remRes.tape.datasets.length, 2);

    // CSV & JSON parsers preserve leading-zero strings & parse booleans/numbers/quoted commas
    const csvRows = parseCsvToDatasetRows(
      'name,tags,zip,retries,active,note\n"US, East","@p0 @smoke",01234,3,true,"hello, world"\n'
    );
    assert.equal(csvRows.length, 1);
    assert.equal(csvRows[0].name, 'US, East');
    assert.deepEqual(csvRows[0].tags, ['@p0', '@smoke']);
    assert.equal(csvRows[0].values.zip, '01234');
    assert.equal(csvRows[0].values.retries, 3);
    assert.equal(csvRows[0].values.active, true);
    assert.equal(csvRows[0].values.note, 'hello, world');

    const jsonRows = parseJsonToDatasetRows(JSON.stringify([{ name: 'Flat row', tags: '@negative', count: 5, ok: false }]));
    assert.equal(jsonRows[0].name, 'Flat row');
    assert.deepEqual(jsonRows[0].tags, ['@negative']);
    assert.deepEqual(jsonRows[0].values, { count: 5, ok: false });

    // CLI integration via subprocess (`tape-cli.mjs dataset ...`)
    const cliList = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/tape-cli.mjs'), 'dataset', 'list', tape.scenarioId, '--json'], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(cliList.status, 0, cliList.stderr);
    assert.equal(JSON.parse(cliList.stdout).datasets.length, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('compile-tape compiles explicit dataset:<field> tape into typed Builder.datasets() and parameterized spec', () => {
  const tape = makeBaseTape();
  const dir = createTempWorkspace(tape);
  try {
    const res = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts/compile-tape.mjs'), tape.scenarioId, '--apply', '--json'],
      { cwd: dir, encoding: 'utf8' }
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);

    const builderPath = path.join(dir, 'src/data/login-matrix-demo-data.builder.ts');
    const specPath = path.join(dir, 'tests/login-matrix-demo.spec.ts');
    assert.ok(fs.existsSync(builderPath), 'Expected synthesized dataset Data Builder');
    assert.ok(fs.existsSync(specPath), 'Expected synthesized parameterized spec');

    const builderCode = fs.readFileSync(builderPath, 'utf8');
    assert.match(builderCode, /export interface LoginMatrixDemoDatasetRow/);
    assert.match(builderCode, /static datasets\(\): LoginMatrixDemoDatasetEntry\[\]/);
    assert.match(builderCode, /process\.env\.TEST_USER_PASSWORD \|\| ''/);
    assert.match(builderCode, /tags: \["@p0","@smoke"\]/);

    const specCode = fs.readFileSync(specPath, 'utf8');
    assert.match(specCode, /for \(const scenario of LoginMatrixDemoDataBuilder\.datasets\(\)\)/);
    assert.match(specCode, /scenario\.data\.username/);
    assert.match(specCode, /scenario\.data\.password/);
    assert.match(specCode, /scenario\.data\.expectedMessage/);
    assert.match(specCode, /\$\{scenario\.name\}/);
    assert.match(specCode, /\$\{rowTags\}/);

    // test-depth-planner recognizes the parameterized matrix spec
    const depth = analyzeTestDepth([{ file: 'tests/login-matrix-demo.spec.ts', rawContent: specCode }]);
    assert.equal(depth.counts.dataDriven, 1);
    assert.equal(depth.counts.shallowVisibilityOnly, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dual binding matches Builder trailing field names and extends existing Data Builders cleanly', () => {
  const tape = makeBaseTape({
    scenarioId: 'builder-bound-matrix',
    semanticSteps: [
      {
        stepIndex: 1,
        intent: 'Open login',
        businessStep: 'Open login',
        action: 'goto',
        pageRoute: '/login',
        componentCandidate: 'LoginFormComponent',
        locatorContract: { strategy: 'url', value: '/login' },
      },
      {
        stepIndex: 2,
        intent: 'Fill username',
        businessStep: 'Enter credentials',
        action: 'fill',
        inputDataRef: 'AuthDataBuilder.defaultCreds().username',
        componentCandidate: 'LoginFormComponent',
        locatorContract: { strategy: 'getByLabel', value: 'Username' },
      },
    ],
    expectedStates: [
      {
        description: 'Banner text matches',
        businessStep: 'Verify banner',
        assertionType: 'toContainText',
        targetComponent: 'LoginFormComponent',
        targetProperty: 'statusBanner',
        locatorContract: { strategy: 'getByRole', role: 'status', value: 'Status' },
        expectedValueRef: 'AuthDataBuilder.defaultCreds().expectedMessage',
      },
    ],
    datasets: [
      { name: 'Admin', values: { username: 'admin', expectedMessage: 'Dashboard' } },
      { name: 'Guest', values: { username: 'guest', expectedMessage: 'Welcome' } },
    ],
  });

  const dir = createTempWorkspace(tape);
  try {
    // Pre-seed an existing AuthDataBuilder
    const existingBuilder = path.join(dir, 'src/data/auth-data.builder.ts');
    fs.writeFileSync(
      existingBuilder,
      `export class AuthDataBuilder {\n  static defaultCreds() {\n    return {\n      username: 'seed',\n      expectedMessage: 'Seed',\n    };\n  }\n}\n`,
      'utf8'
    );

    const res = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts/compile-tape.mjs'), tape.scenarioId, '--apply', '--json'],
      { cwd: dir, encoding: 'utf8' }
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);

    const updatedBuilder = fs.readFileSync(existingBuilder, 'utf8');
    assert.match(updatedBuilder, /static defaultCreds\(\)/, 'Existing method preserved');
    assert.match(updatedBuilder, /static datasets\(\): AuthDatasetEntry\[\]/, 'datasets() injected into existing Builder');

    const specCode = fs.readFileSync(path.join(dir, 'tests/builder-bound-matrix.spec.ts'), 'utf8');
    assert.match(specCode, /for \(const scenario of AuthDataBuilder\.datasets\(\)\)/);
    assert.match(specCode, /scenario\.data\.username/);
    assert.match(specCode, /scenario\.data\.expectedMessage/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('compile-spec-appender merges parameterized matrix loops cleanly into existing specs', () => {
  const existingSpec = `import { test, expect } from '@fixtures/app.fixture';\n\ntest.describe('Auth Suite [@smoke]', () => {\n  test('existing test @smoke', async ({ page }) => {\n    await expect(page).toHaveURL(/\\//);\n  });\n});\n`;
  const incomingMatrixSpec = `import { test, expect } from '@fixtures/app.fixture';\nimport { LoginDataBuilder } from '@data/login.builder';\n\ntest.describe('Matrix [@regression]', () => {\n  for (const scenario of LoginDataBuilder.datasets()) {\n    const rowTags = scenario.tags?.length ? \` \${scenario.tags.join(' ')}\` : '';\n    test(\`Login — \${scenario.name} @regression\${rowTags}\`, async ({ page }) => {\n      await expect(page).toHaveURL(/\\//);\n    });\n  }\n});\n`;

  const merged = mergeCompiledTestIntoSpec(existingSpec, incomingMatrixSpec, 'login-matrix');
  assert.equal(merged.appended, true);
  assert.match(merged.content, /import \{ LoginDataBuilder \} from '@data\/login\.builder';/);
  assert.match(merged.content, /for \(const scenario of LoginDataBuilder\.datasets\(\)\)/);
  assert.match(merged.content, /existing test @smoke/);
});

test('auditBuilderDatasetMatrixSize emits advisory only when static datasets() exceeds 25 rows', () => {
  const makeBuilder = (count) => {
    const rows = Array.from({ length: count }, (_, i) => `      { name: 'Row ${i + 1}', data: { x: ${i} } },`).join('\n');
    return `export class BigBuilder {\n  static datasets() {\n    return [\n${rows}\n    ];\n  }\n}\n`;
  };
  assert.deepEqual(auditBuilderDatasetMatrixSize('src/data/ok.builder.ts', makeBuilder(25)), []);
  const warnings = auditBuilderDatasetMatrixSize('src/data/big.builder.ts', makeBuilder(26));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Dataset Matrix Size Advisory/);
  assert.match(warnings[0], /26 dataset rows/);
});

test('applyDatasetsToBuilderCode updates existing static datasets() idempotently', () => {
  const tape = makeBaseTape();
  const ctx = extractDatasetContext(tape, tape.scenarioId);
  assert.ok(ctx);
  assert.equal(resolveDatasetExpression('dataset:attempts', null, ctx, { coerceToString: true }), 'String(scenario.data.attempts)');
  assert.equal(resolveDatasetExpression('dataset:attempts', null, ctx, { coerceToString: false }), 'scenario.data.attempts');

  const initial = `export class ${ctx.builderClass} {\n}\n`;
  const first = applyDatasetsToBuilderCode(initial, ctx.builderClass, ctx);
  assert.equal(first.changed, true);
  const second = applyDatasetsToBuilderCode(first.codeContent, ctx.builderClass, ctx);
  assert.equal(second.changed, false, 'Re-applying identical datasets should be idempotent');
});

test('E2E: compiled dataset-matrix spec passes tsc --noEmit and Playwright discovers 1 test per dataset row', () => {
  const tscBin = path.join(REPO_ROOT, 'node_modules/.bin/tsc');
  const pwBin = path.join(REPO_ROOT, 'node_modules/.bin/playwright');
  if (!fs.existsSync(tscBin) || !fs.existsSync(pwBin)) return;

  const tape = makeBaseTape();
  const dir = createTempWorkspace(tape);
  try {
    // Link node_modules and copy tsconfig.json + minimal playwright.config.ts for isolated E2E verification
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
    fs.copyFileSync(path.join(REPO_ROOT, 'tsconfig.json'), path.join(dir, 'tsconfig.json'));
    fs.mkdirSync(path.join(dir, 'src/contracts'), { recursive: true });
    for (const f of fs.readdirSync(path.join(REPO_ROOT, 'src/contracts'))) {
      fs.copyFileSync(path.join(REPO_ROOT, 'src/contracts', f), path.join(dir, 'src/contracts', f));
    }
    fs.writeFileSync(
      path.join(dir, 'playwright.config.ts'),
      `import { defineConfig } from '@playwright/test';\nexport default defineConfig({ testDir: './tests' });\n`,
      'utf8'
    );

    const comp = spawnSync(
      process.execPath,
      [path.join(REPO_ROOT, 'scripts/compile-tape.mjs'), tape.scenarioId, '--apply', '--json'],
      { cwd: dir, encoding: 'utf8' }
    );
    assert.equal(comp.status, 0, comp.stderr || comp.stdout);

    const tscRes = spawnSync(tscBin, ['--noEmit'], { cwd: dir, encoding: 'utf8' });
    assert.equal(tscRes.status, 0, `tsc --noEmit failed:\n${tscRes.stdout}\n${tscRes.stderr}`);

    const listRes = spawnSync(pwBin, ['test', '--list'], { cwd: dir, encoding: 'utf8' });
    assert.equal(listRes.status, 0, `playwright test --list failed:\n${listRes.stdout}\n${listRes.stderr}`);
    assert.match(listRes.stdout, /Valid standard user.*@p0 @smoke/);
    assert.match(listRes.stdout, /Locked account error.*@negative/);
    assert.match(listRes.stdout, /Total: 2 tests in 1 file/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

