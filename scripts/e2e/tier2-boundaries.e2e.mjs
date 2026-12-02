import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  bootstrapWorkspace,
  makeMinimalTape,
  parseJsonOutput,
  runCli,
  runCortex,
  withTempWorkspace,
  writeFixtureFile,
} from './e2e-harness.mjs';

test('Tier 2 — Empty workspace: validate-tapes, analyze-coverage, orchestrate exit 0 cleanly', async () => {
  await withTempWorkspace('t2-empty-ws', (tmpDir) => {
    const val = runCli('validate-tapes.mjs', [], tmpDir);
    assert.equal(val.status, 0, `validate-tapes on empty ws failed:\n${val.combined}`);

    const cov = runCli('analyze-coverage.mjs', ['--json'], tmpDir);
    assert.equal(cov.status, 0, `analyze-coverage on empty ws failed:\n${cov.combined}`);
    const covJson = parseJsonOutput(cov.stdout, 'analyze-coverage empty ws');
    assert.equal(typeof covJson, 'object');

    const orch = runCli('orchestrate.mjs', ['--json'], tmpDir);
    assert.equal(orch.status, 0, `orchestrate on empty ws failed:\n${orch.combined}`);
    const orchJson = parseJsonOutput(orch.stdout, 'orchestrate empty ws');
    assert.equal(typeof orchJson, 'object');
  });
});

test('Tier 2 — Corrupted JSON tape: validate-tapes and compile-tape exit 1 cleanly', async () => {
  await withTempWorkspace('t2-corrupt-tape', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    writeFixtureFile(tmpDir, '.exploratory/tapes/broken-json.json', '{ "scenarioId": "broken-json", ');

    const val = runCli('validate-tapes.mjs', [], tmpDir);
    assert.equal(val.status, 1, `Expected validate-tapes exit 1 on corrupted JSON:\n${val.combined}`);

    const comp = runCli('compile-tape.mjs', ['broken-json', '--skip-map'], tmpDir);
    assert.equal(comp.status, 1, `Expected compile-tape exit 1 on corrupted JSON:\n${comp.combined}`);
  });
});

test('Tier 2 — Missing tape path: compile-tape exits 1 cleanly', async () => {
  await withTempWorkspace('t2-missing-tape', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const comp = runCli('compile-tape.mjs', ['does-not-exist-scenario', '--skip-map'], tmpDir);
    assert.equal(comp.status, 1, `Expected compile-tape exit 1 on missing tape:\n${comp.combined}`);
    assert.doesNotMatch(comp.combined, /TypeError:|ReferenceError:/);
  });
});

test('Tier 2 — Invalid charter values (e2e-migration, accessibility-audit) rejected by validate-tapes', async () => {
  await withTempWorkspace('t2-invalid-charter', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    for (const badCharter of ['e2e-migration', 'accessibility-audit']) {
      const scenarioId = `bad-charter-${badCharter.replace(/[^a-z0-9]/g, '-')}`;
      const tape = makeMinimalTape({ scenarioId, charter: badCharter });
      writeFixtureFile(tmpDir, `.exploratory/tapes/${scenarioId}.json`, tape);

      const val = runCli('validate-tapes.mjs', [], tmpDir);
      assert.equal(
        val.status,
        1,
        `Expected validate-tapes exit 1 for invalid charter '${badCharter}':\n${val.combined}`
      );
    }
  });
});

test('Tier 2 — Invalid --squad slugs rejected by audit-solid, analyze-coverage, orchestrate', async () => {
  await withTempWorkspace('t2-invalid-squad', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const badSlugs = ['../evil', 'UPPER_CASE'];
    const scripts = [
      ['audit-solid.mjs', []],
      ['analyze-coverage.mjs', ['--json']],
      ['orchestrate.mjs', ['--json']],
    ];

    for (const slug of badSlugs) {
      for (const [script, extra] of scripts) {
        const res = runCli(script, ['--squad', slug, ...extra], tmpDir);
        assert.equal(
          res.status,
          1,
          `Expected ${script} --squad ${slug} to exit 1, got ${res.status}:\n${res.combined}`
        );
      }
    }
  });
});

test('Tier 2 — Unsafe --to locator injection rejected by heal-drift', async () => {
  await withTempWorkspace('t2-unsafe-locator', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const payloads = [
      "this.page.evaluate('alert(1)')",
      "this.page.getByRole('button'); process.exit(1)",
    ];
    for (const payload of payloads) {
      const res = runCli(
        'heal-drift.mjs',
        ['--error', 'locator timeout', '--to', payload, '--json'],
        tmpDir
      );
      assert.equal(
        res.status,
        1,
        `Expected heal-drift to reject unsafe --to locator '${payload}':\n${res.combined}`
      );
    }
  });
});

test('Tier 2 — Unsafe --out paths rejected by report-cloud', async () => {
  await withTempWorkspace('t2-unsafe-out', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    for (const badOut of ['../escape.json', 'package.json']) {
      const res = runCli('report-cloud.mjs', ['--dry-run', '--out', badOut], tmpDir);
      assert.equal(
        res.status,
        1,
        `Expected report-cloud --out ${badOut} to exit 1:\n${res.combined}`
      );
      assert.match(res.combined, /Security Error/i);
    }
  });
});

test('Tier 2 — Invalid --focus mode rejected by orchestrate --autonomous start', async () => {
  await withTempWorkspace('t2-invalid-focus', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const res = runCli(
      'orchestrate.mjs',
      ['--autonomous', 'start', '--focus', 'invalid-mode', '--json'],
      tmpDir
    );
    assert.equal(
      res.status,
      1,
      `Expected orchestrate --autonomous start --focus invalid-mode to exit 1:\n${res.combined}`
    );
  });
});

test('Tier 2 — Corrupted reports/.coverage-state.json handled gracefully without crashing', async () => {
  await withTempWorkspace('t2-corrupt-cov-state', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    writeFixtureFile(tmpDir, 'reports/.coverage-state.json', '{ corrupted json :::');

    const mapRes = runCli('build-system-map.mjs', ['--json'], tmpDir);
    assert.equal(
      mapRes.status,
      0,
      `build-system-map should handle corrupted .coverage-state.json gracefully:\n${mapRes.combined}`
    );
    const mapJson = parseJsonOutput(mapRes.stdout, 'build-system-map corrupted state');
    assert.equal(typeof mapJson, 'object');

    const covRes = runCli('analyze-coverage.mjs', ['--json'], tmpDir);
    assert.equal(
      covRes.status,
      0,
      `analyze-coverage should handle corrupted .coverage-state.json gracefully:\n${covRes.combined}`
    );
    const covJson = parseJsonOutput(covRes.stdout, 'analyze-coverage corrupted state');
    assert.equal(typeof covJson, 'object');
  });
});

test('Tier 2 — Non-positive --repeat (0, -2) in verify-fast rejected cleanly with exit 1', async () => {
  await withTempWorkspace('t2-repeat-bounds', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    fs.rmSync(path.join(tmpDir, 'tsconfig.json'), { force: true });
    for (const val of ['0', '-2']) {
      const res = runCli(
        'verify-fast.mjs',
        ['--repeat', val, '--skip-tests', '--skip-map', '--json'],
        tmpDir
      );
      assert.equal(
        res.status,
        1,
        `Expected exit 1 for --repeat ${val}, got ${res.status}:\n${res.combined}`
      );
      assert.match(
        res.combined,
        /Invalid --repeat|positive integer/i,
        `Expected invalid --repeat diagnostic for --repeat ${val}:\n${res.combined}`
      );
      assert.doesNotMatch(
        res.combined,
        /UnhandledPromiseRejection|RangeError|TypeError:/,
        `Unexpected unhandled exception for --repeat ${val}:\n${res.combined}`
      );
    }
  });
});

test('Tier 2 — Destructive flags (--wipe, --delete) stripped at cortex subcommand boundary', async () => {
  await withTempWorkspace('t2-destructive-strip', (tmpDir) => {
    bootstrapWorkspace(tmpDir);
    const res = runCortex(['gaps', '--json', '--wipe', '--delete'], tmpDir);
    assert.equal(res.status, 0, `cortex gaps with stripped flags failed:\n${res.combined}`);
    assert.match(res.combined, /Stripped '--wipe'/i);
    assert.match(res.combined, /Stripped '--delete'/i);
    const data = parseJsonOutput(res.stdout, 'cortex gaps after destructive strip');
    assert.equal(typeof data, 'object');
  });
});
