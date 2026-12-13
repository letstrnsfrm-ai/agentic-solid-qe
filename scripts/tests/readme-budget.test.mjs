import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditFrameworkReadmeBudget } from '../lib/audit-solid-rules.mjs';
import { TOKEN_BUDGETS } from '../lib/cli-output.mjs';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-readme-budget-'));
}

test('auditFrameworkReadmeBudget enforces <= 1500 tokens for agentic-solid-qe framework repo', () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'agentic-solid-qe', version: '0.58.0' }));
    fs.writeFileSync(path.join(dir, 'README.md'), '# Agentic-SOLID-QE\n\nConcise agent-native protocol.\n');
    assert.deepEqual(auditFrameworkReadmeBudget(dir, fs, path), []);

    const bloated = '# Agentic-SOLID-QE\n\n' + 'word '.repeat(TOKEN_BUDGETS.readmeMd + 200);
    fs.writeFileSync(path.join(dir, 'README.md'), bloated);
    const violations = auditFrameworkReadmeBudget(dir, fs, path);
    assert.equal(violations.length, 1);
    assert.match(violations[0], /\[NFR README Token Budget\]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auditFrameworkReadmeBudget ignores README.md in downstream user repositories', () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'my-enterprise-app', version: '1.0.0' }));
    const bloated = '# My Enterprise App\n\n' + 'word '.repeat(TOKEN_BUDGETS.readmeMd + 500);
    fs.writeFileSync(path.join(dir, 'README.md'), bloated);
    assert.deepEqual(auditFrameworkReadmeBudget(dir, fs, path), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
