import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { formatSafeBrowserArgs, isSafeSpecPath } from '../lib/audit-safety-helpers.mjs';
import {
  loadPickedGateOption,
  resolveDeterministicGateScript,
} from '../lib/gate-options-compact.mjs';
import {
  applyLegacyMigrationPlan,
  loadMigrationManifest,
} from '../legacy-test-migrator.mjs';

test('formatSafeBrowserArgs masks fill/type values, eval payloads, and URL secrets', () => {
  assert.equal(formatSafeBrowserArgs(['fill', '@e2', 'SuperSecretPassword!']), 'fill @e2 [REDACTED]');
  assert.equal(formatSafeBrowserArgs(['type', '@e3', 'tok_live_12345']), 'type @e3 [REDACTED]');
  assert.equal(
    formatSafeBrowserArgs(['eval', '() => localStorage.getItem("jwt")']),
    'eval <eval>'
  );
  assert.equal(
    formatSafeBrowserArgs(['open', 'https://user:pass@app.example.com/login?token=abc123&ok=1']),
    'open https://[REDACTED]@app.example.com/login?token=[REDACTED]&ok=1'
  );
  assert.equal(formatSafeBrowserArgs(['click', '@e1']), 'click @e1');
});

test('isSafeSpecPath rejects .. traversal and accepts valid specs', () => {
  assert.equal(isSafeSpecPath('tests/checkout.spec.ts'), true);
  assert.equal(isSafeSpecPath('tests/smoke/login.spec.ts'), true);
  assert.equal(isSafeSpecPath('tests/../evil.spec.ts'), false);
  assert.equal(isSafeSpecPath('tests/a/../../evil.spec.ts'), false);
});

test('resolveDeterministicGateScript blocks --flag=value forbidden flags and loadPickedGateOption rejects symlinks', () => {
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--loop', '--explore=start']), null);
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--loop', '--pick=1']), null);
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--loop', '--resume-gate=abc']), null);
  assert.equal(resolveDeterministicGateScript('orchestrate', ['--loop']), 'orchestrate.mjs');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-gate-sym-'));
  try {
    const ext = path.join(tmpDir, 'ext.json');
    fs.writeFileSync(ext, JSON.stringify({ options: [{ label: 'hi', command: 'npx cortex audit' }] }));
    fs.mkdirSync(path.join(tmpDir, '.exploratory'), { recursive: true });
    fs.symlinkSync(ext, path.join(tmpDir, '.exploratory/last-gate-options.json'));
    assert.throws(() => loadPickedGateOption(tmpDir, 1), /symlink/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('loadMigrationManifest throws on corrupt JSON and applyLegacyMigrationPlan rejects escaping scenarioId/scaffold paths without partial tape writes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-mig-sec-'));
  try {
    // ENOENT returns null cleanly
    assert.equal(loadMigrationManifest(tmpDir), null);

    // Corrupt JSON throws instead of silently returning null and wiping progress
    const manPath = path.join(tmpDir, '.agents/domain/migration-manifest.json');
    fs.mkdirSync(path.dirname(manPath), { recursive: true });
    fs.writeFileSync(manPath, '{not-valid-json', 'utf8');
    assert.throws(() => loadMigrationManifest(tmpDir));

    // Invalid scenarioId containing .. rejected
    assert.throws(
      () =>
        applyLegacyMigrationPlan(tmpDir, {
          draftTape: { scenarioId: '../escape' },
          scaffoldedFiles: [],
          legacyTest: { id: 't1', language: 'java', file: 'A.java', testMethod: 'testA', kind: 'ui', wave: 1, complexity: 'low' },
        }),
      /Invalid scenarioId/i
    );

    // Scaffold file outside src/ rejected with NO partial Session Tape written
    assert.throws(
      () =>
        applyLegacyMigrationPlan(tmpDir, {
          draftTape: { scenarioId: 'valid-slug' },
          scaffoldedFiles: [{ path: 'outside.ts', content: 'export const x = 1;\n' }],
          legacyTest: { id: 't1', language: 'java', file: 'A.java', testMethod: 'testA', kind: 'ui', wave: 1, complexity: 'low' },
        }),
      /escapes|outside|symlink/i
    );
    assert.equal(fs.existsSync(path.join(tmpDir, '.exploratory/tapes/valid-slug.json')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
