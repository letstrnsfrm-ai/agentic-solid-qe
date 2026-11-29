import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Captures full browser storage state (including HttpOnly cookies) via
 * `agent-browser state save` into a private 0o700 temp directory (#86).
 */
export function captureCheckpointStorageState(runAgentBrowser, session) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asqe-ck-save-'));
  const tmpFile = path.join(tmpDir, 'state.json');
  try {
    try {
      fs.chmodSync(tmpDir, 0o700);
    } catch {
      /* non-POSIX */
    }
    runAgentBrowser(session, ['state', 'save', tmpFile], { allowFail: true });
    if (!fs.existsSync(tmpFile)) return { cookies: [], origins: [] };
    const parsed = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
    return {
      cookies: Array.isArray(parsed?.cookies) ? parsed.cookies : [],
      origins: Array.isArray(parsed?.origins) ? parsed.origins : [],
    };
  } catch {
    return { cookies: [], origins: [] };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
