import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  buildAgentBrowserEnv,
  buildAgentBrowserNetworkFlags,
  resolveExploreProxyUrl,
  shouldIgnoreHttpsErrors,
} from '../lib/explore-proxy.mjs';
import { scaffoldDefectReport } from '../lib/triage-cli.mjs';
import { extractSpecMagicStringLiterals } from '../lib/audit-solid-rules.mjs';
import { assertSafePlaywrightLocatorExpr } from '../heal-drift.mjs';

test('explore-proxy forwards valid PLAYWRIGHT_PROXY & IGNORE_HTTPS_ERRORS and rejects malformed/unsafe URLs', () => {
  assert.deepEqual(buildAgentBrowserNetworkFlags({}), []);
  assert.deepEqual(
    buildAgentBrowserNetworkFlags({
      PLAYWRIGHT_PROXY: 'http://127.0.0.1:18080',
      IGNORE_HTTPS_ERRORS: '1',
    }),
    ['--proxy', 'http://127.0.0.1:18080', '--ignore-https-errors']
  );

  // CI blocks insecure TLS unless ALLOW_CI_INSECURE_TLS=1
  assert.equal(shouldIgnoreHttpsErrors({ CI: '1', IGNORE_HTTPS_ERRORS: '1' }), false);
  assert.equal(
    shouldIgnoreHttpsErrors({ CI: '1', IGNORE_HTTPS_ERRORS: '1', ALLOW_CI_INSECURE_TLS: '1' }),
    true
  );

  const env = buildAgentBrowserEnv({ PLAYWRIGHT_PROXY: 'http://127.0.0.1:18080' });
  assert.equal(env.HTTP_PROXY, 'http://127.0.0.1:18080');
  assert.equal(env.HTTPS_PROXY, 'http://127.0.0.1:18080');

  assert.throws(
    () => resolveExploreProxyUrl({ PLAYWRIGHT_PROXY: 'not-a-url' }),
    /Invalid PLAYWRIGHT_PROXY URL/
  );
  assert.throws(
    () => resolveExploreProxyUrl({ PLAYWRIGHT_PROXY: 'socks5://127.0.0.1:1080' }),
    /Invalid PLAYWRIGHT_PROXY protocol/
  );
});

test('triage-cli scaffolds structured defect reports and blocks path traversal', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-triage-'));
  try {
    const res = scaffoldDefectReport({
      rootDir: tmpDir,
      title: 'Recruitment Vacancy dropdown shows No Records Found despite API returning 2 vacancies',
      kind: 'ui-api-mismatch',
      spec: 'tests/recruitment/recruitment.spec.ts',
      expected: 'Dropdown lists published vacancies from API',
      actual: 'Dropdown shows No Records Found',
      evidence: 'GET /api/v2/recruitment/vacancies returned 2 items',
      dateStamp: '20261128',
    });

    assert.match(res.relPath, /^defects\/DEFECT-20261128-recruitment-vacancy-dropdown/);
    const content = fs.readFileSync(res.absPath, 'utf8');
    assert.match(content, /\*\*Category:\*\* `ui-api-mismatch`/);
    assert.match(content, /tests\/recruitment\/recruitment\.spec\.ts/);
    assert.match(content, /\/\/ See defects\/DEFECT-20261128-/);

    assert.throws(
      () => scaffoldDefectReport({ rootDir: tmpDir, title: 'Escape', outDir: '../outside' }),
      /Security Error/
    );

    // End-to-end CLI invocation via cortex triage --help
    const helpRes = spawnSync(process.execPath, ['scripts/sync-skills.mjs', 'triage', '--help'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    assert.equal(helpRes.status, 0, helpRes.stderr);
    assert.match(helpRes.stdout, /--scaffold-defect/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('extractSpecMagicStringLiterals strips bare UI-label arrays like ["Admin", "PIM", "Leave"]', () => {
  const specBody = `
    const expectedModules = ['Admin', 'PIM', 'Leave', 'Time', 'Recruitment'];
    for (const mod of expectedModules) {
      await expect(sideNav.item(mod)).toBeVisible();
    }
  `;
  const literals = extractSpecMagicStringLiterals(specBody);
  assert.equal(literals.has('Admin'), false, 'module array literal should be stripped');
  assert.equal(literals.has('PIM'), false);
});

test('assertSafePlaywrightLocatorExpr rejects regex/comment injection, duplicate flags, and invalid regex literals', () => {
  // Block/line comment confusion payloads must be rejected
  assert.throws(
    () => assertSafePlaywrightLocatorExpr("getByText(/*/, '*/); globalThis.__PWNED = true; //')"),
    /comment syntax not allowed in regex literal/
  );
  assert.throws(
    () => assertSafePlaywrightLocatorExpr('getByText(/*comment*/)'),
    /comment syntax not allowed in regex literal/
  );
  assert.throws(
    () => assertSafePlaywrightLocatorExpr('getByText(//)'),
    /comment syntax not allowed in regex literal/
  );

  // Duplicate regex flags and invalid regex syntax must be rejected
  assert.throws(
    () => assertSafePlaywrightLocatorExpr('getByText(/foo/ggg)'),
    /duplicate regex flag/
  );
  assert.throws(
    () => assertSafePlaywrightLocatorExpr('getByText(/(unclosed/)'),
    /invalid regex literal/
  );

  // Valid regex locators must remain accepted
  assert.equal(assertSafePlaywrightLocatorExpr('getByText(/submit/i)'), 'getByText(/submit/i)');
  assert.equal(assertSafePlaywrightLocatorExpr('getByText(/[a/b]/)'), 'getByText(/[a/b]/)');
  assert.equal(
    assertSafePlaywrightLocatorExpr("getByRole('button', { name: /sign in/im })"),
    "getByRole('button', { name: /sign in/im })"
  );
});
