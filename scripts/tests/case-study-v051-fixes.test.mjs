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
});
