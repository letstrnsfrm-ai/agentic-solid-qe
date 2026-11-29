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
});
