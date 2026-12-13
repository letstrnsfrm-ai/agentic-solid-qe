import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildAuthSetupTemplate } from '../lib/init-scaffolds.mjs';
import { formatContextPack } from '../context-pack.mjs';
import { auditSpecBusinessTitles } from '../lib/audit-duplicates-and-naming.mjs';
import { deriveDefectSlug } from '../heal-drift.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('P0 #1: init auth.setup.ts template validates cached sessions against live server (behavioral)', async () => {
  const tpl = buildAuthSetupTemplate();
  assert.ok(tpl.includes('hasFreshAuthState(authFile)'), 'preserves local mtime/cookie check');
  assert.ok(tpl.includes('isCachedSessionValid(page, authFile)'), 'adds live server session check');
  assert.ok(tpl.includes('AUTH_VERIFY_URL'), 'supports explicit API session healthcheck env var');

  // Extract and execute hasFreshAuthState + isCachedSessionValid with mocked Playwright objects
  const startIdx = tpl.indexOf('const AUTH_MAX_AGE_MS');
  const endIdx = tpl.indexOf('async function mintPersonaState');
  const rawTs = tpl.slice(startIdx, endIdx);
  const jsBody = rawTs
    .replace(/:\s*import\('@playwright\/test'\)\.Page/g, '')
    .replace(/:\s*Promise<boolean>/g, '')
    .replace(/:\s*boolean/g, '')
    .replace(/:\s*string/g, '')
    .replace(/:\s*Record<string,\s*string>/g, '')
    .replace(/\s+as\s+\{[\s\S]*?\};/g, ';');

  const tmpDir = fs.mkdtempSync(path.join('/tmp', 'asqe-auth-probe-'));
  const authFile = path.join(tmpDir, 'standard.json');
  fs.writeFileSync(
    authFile,
    JSON.stringify({ cookies: [{ name: 'session_id', value: 'abc123' }], origins: [] }),
    'utf8'
  );

  const runProbe = async (envOverrides, mockProbeCtx) => {
    const prevEnv = {};
    for (const [k, v] of Object.entries(envOverrides)) {
      prevEnv[k] = process.env[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try {
      const fn = new Function('fs', `${jsBody}\nreturn isCachedSessionValid;`)(fs);
      const mockPage = {
        context: () => ({
          browser: () => ({
            newContext: async () => mockProbeCtx,
          }),
        }),
      };
      return await fn(mockPage, authFile);
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  };

  try {
    // 1. AUTH_VERIFY_URL 200 -> valid (true)
    const okRes = await runProbe(
      { AUTH_VERIFY_URL: '/api/users/self', AUTH_SKIP_LIVE_CHECK: undefined, AUTH_TOKEN_KEY: undefined },
      { request: { get: async () => ({ status: () => 200 }) }, close: async () => {} }
    );
    assert.equal(okRes, true);

    // 2. AUTH_VERIFY_URL 401 -> stale (false)
    const staleRes = await runProbe(
      { AUTH_VERIFY_URL: '/api/users/self', AUTH_SKIP_LIVE_CHECK: undefined, AUTH_TOKEN_KEY: undefined },
      { request: { get: async () => ({ status: () => 401 }) }, close: async () => {} }
    );
    assert.equal(staleRes, false);

    // 3. Transient network error -> fail-open (true)
    const errRes = await runProbe(
      { AUTH_VERIFY_URL: '/api/users/self', AUTH_SKIP_LIVE_CHECK: undefined, AUTH_TOKEN_KEY: undefined },
      { request: { get: async () => { throw new Error('ECONNRESET'); } }, close: async () => {} }
    );
    assert.equal(errRes, true);

    // 4. AUTH_LANDING_PATH redirected to /login/ -> stale (false)
    const redirRes = await runProbe(
      { AUTH_VERIFY_URL: undefined, AUTH_LANDING_PATH: '/g/home', AUTH_SKIP_LIVE_CHECK: undefined },
      {
        newPage: async () => ({
          goto: async () => {},
          url: () => 'http://localhost:9926/login/',
          locator: () => ({ first: () => ({ isVisible: async () => false }) }),
        }),
        close: async () => {},
      }
    );
    assert.equal(redirRes, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P0 #2: AGENTS.md / copilot-instructions ban bulk SKILL.md reads and context-pack surfaces 1-call verify:fast', () => {
  const agentsMd = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
  const copilotMd = fs.readFileSync(path.join(ROOT, '.github/copilot-instructions.md'), 'utf8');
  assert.match(agentsMd, /Never bulk-read multiple `SKILL\.md`/);
  assert.match(copilotMd, /Never bulk-read multiple `SKILL\.md`/);

  const formatted = formatContextPack({
    scope: {},
    app: { baseUrl: 'http://localhost:9926', authSessions: ['standard'] },
    ontologySlice: null,
    learningLines: [],
    specInfo: { rel: 'tests/recipes.spec.ts', tags: ['@p0'], fixturesUsed: ['recipeCreatePage'], steps: [] },
    impact: null,
    reusePlan: null,
    tapeSummary: null,
    overrides: [],
    shards: [],
    fixtures: ['recipeCreatePage'],
    architecture: { pages: [], components: [], builders: [], apiClients: [], seeders: [], flows: [] },
    tapes: [],
    specs: ['tests/recipes.spec.ts'],
  });
  assert.match(formatted, /VERIFY \| npm run verify:fast -- --specs tests\/recipes\.spec\.ts/);
});

test('P1 #3 & #4: 03-drift-healer mandates --verify-affected and playwright.config.ts gates cross-browser via CROSS_BROWSER=1', () => {
  const healerSkill = fs.readFileSync(path.join(ROOT, '.agents/skills/03-drift-healer/SKILL.md'), 'utf8');
  assert.match(healerSkill, /--verify-affected/);
  assert.match(healerSkill, /affected specs only/i);

  const pwConfig = fs.readFileSync(path.join(ROOT, 'playwright.config.ts'), 'utf8');
  assert.match(pwConfig, /process\.env\.CROSS_BROWSER === '1'/);
  assert.match(pwConfig, /name:\s*'chromium'/);
});

test('P1 #5: Business Language Rule allows natural phrases while still blocking UI mechanics jargon', () => {
  const cleanSpec = `
    test.describe('Recipe management @recipes', () => {
      test('Fill recipe details and save with random button disabled @smoke', async () => {});
    });
  `;
  assert.deepEqual(auditSpecBusinessTitles('tests/recipes.spec.ts', cleanSpec), []);

  const noisySpec = `
    test.describe('Click login flow @p0', () => {
      test('Fill input field and check checkbox @smoke', async () => {});
    });
  `;
  const findings = auditSpecBusinessTitles('tests/login.spec.ts', noisySpec);
  assert.equal(findings.length, 2);
});

test('P2 #6: deriveDefectSlug names defects from failing API endpoint + HTTP status before falling back to spec name', () => {
  const apiSlug = deriveDefectSlug({
    errorText: 'POST http://localhost:9926/api/recipes failed with status 500 Internal Server Error',
    rootCause: { category: 'app-regression', summary: 'API failure' },
    specPath: 'tests/meal-planner.spec.ts',
  });
  assert.equal(apiSlug, 'api-recipes-500');

  const deleteSlug = deriveDefectSlug({
    errorText: 'DELETE /api/recipes/12345 returned 500',
    rootCause: { category: 'app-regression' },
    specPath: 'tests/day100-growth.spec.ts',
  });
  assert.equal(deleteSlug, 'api-recipes-500');

  const expectedVsActualSlug = deriveDefectSlug({
    errorText: 'POST /api/recipes expected 404, got 500',
    rootCause: { category: 'app-regression' },
    specPath: 'tests/recipes.spec.ts',
  });
  assert.equal(expectedVsActualSlug, 'api-recipes-500');

  const fallbackSlug = deriveDefectSlug({
    errorText: 'Expected total to equal $42.00',
    rootCause: { category: 'app-regression' },
    specPath: 'tests/checkout.spec.ts',
  });
  assert.equal(fallbackSlug, 'checkout');
});

test('P2 #7: README.md calibrates token-efficiency claims and links to Mealie A/B reports', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /BENCHMARK-100-REPORT\.md/);
  assert.match(readme, /BENCHMARK-REPORT\.md/);
  assert.match(readme, /break-even ~100 tests/);
});
