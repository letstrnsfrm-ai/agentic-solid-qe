import path from 'node:path';

/**
 * Pit-of-Success starter scaffolds emitted by `cortex init`.
 * Keeps `scripts/sync-skills.mjs` under the script-size ratchet while ensuring every
 * initialized consumer project starts with:
 *   - Active NFR collectors + passive runtimeGuard ({ auto: true }) consuming NfrBudgetBuilder
 *   - Typed API Client (ApiClientContract) & State Seeder (StateSeederContract) wired into app.fixture.ts
 *   - Optional proxy/TLS env vars documented in .env.example
 */

export function buildStateSeederTemplate() {
  return `import type { StateSeederContract } from '@contracts/state-seeder.contract';
import type { AppApiClient } from '@shared/api/app-api.client';

export interface SeededStateInput {
  readonly endpoint?: string;
  readonly payload?: Record<string, unknown>;
  readonly teardownEndpoint?: string;
}

export interface SeededStateHandle {
  readonly id: string;
  readonly source: 'api' | 'fallback';
  readonly teardownEndpoint?: string;
  readonly metadata?: Record<string, unknown>;
}

/**
 * Composable Domain State Seeder (LSP — zero expect() calls).
 * Extend or compose specialized seeders (e.g., EmployeeSeeder, OrderSeeder) so specs
 * seed isolated records via API and automatically tear them down in fixture teardown.
 */
export class StateSeeder implements StateSeederContract<SeededStateInput, SeededStateHandle> {
  private readonly seededHandles: SeededStateHandle[] = [];

  constructor(private readonly api: AppApiClient) {}

  async seed(input?: SeededStateInput): Promise<SeededStateHandle> {
    if (input?.endpoint) {
      const res = input.payload
        ? await this.api.postJson<Record<string, unknown>>(input.endpoint, input.payload)
        : await this.api.getJson<Record<string, unknown>>(input.endpoint);
      const id = String((res.body as { id?: unknown } | null)?.id ?? 'live-state');
      const handle: SeededStateHandle = {
        id,
        source: res.ok ? 'api' : 'fallback',
        teardownEndpoint: input.teardownEndpoint?.replace(':id', encodeURIComponent(id)),
        metadata: res.body ?? undefined,
      };
      if (handle.teardownEndpoint) this.seededHandles.push(handle);
      return handle;
    }
    return { id: \`seed-\${Date.now()}\`, source: 'fallback' };
  }

  async teardown(handle: SeededStateHandle): Promise<void> {
    if (!handle.teardownEndpoint) return;
    await this.api.deleteJson(handle.teardownEndpoint);
  }

  async teardownAll(): Promise<void> {
    while (this.seededHandles.length > 0) {
      const handle = this.seededHandles.pop();
      if (handle) await this.teardown(handle);
    }
  }
}
`;
}

export function buildAppFixtureTemplate() {
  return `import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { AppApiClient } from '@shared/api/app-api.client';
import { StateSeeder } from '@seeders/state.seeder';
import { NfrBudgetBuilder } from '@data/nfr-budget.builder';
import { registerOverlayHandlers } from '@shared/ui/overlay-handler';
import { holdForExplore } from '@shared/ui/explore-handshake';
import {
  AccessibilityCollector,
  LayoutCollector,
  PerformanceCollector,
  SecurityHygieneCollector,
  attachRuntimeGuard,
} from '@shared/nfr';

/**
 * Segregated Fixture Contract (OCP & ISP).
 * Register Page and Component objects here (never call \`new *Page(page)\` inside specs).
 */
export interface AppFixtures {
  apiClient: AppApiClient;
  stateSeeder: StateSeeder;
  asPersona: (persona: 'admin' | 'standard' | 'anonymous' | (string & {})) => Promise<BrowserContext>;
  a11yCollector: AccessibilityCollector;
  perfCollector: PerformanceCollector;
  securityCollector: SecurityHygieneCollector;
  layoutCollector: LayoutCollector;
  runtimeGuard: void;
  explorePause: void;
}

const activeExploreContexts = new Map<string, { page: Page; context: BrowserContext; held: boolean }>();

export const test = base.extend<AppFixtures>({
  apiClient: async ({ request }, use) => {
    await use(new AppApiClient(request));
  },
  stateSeeder: async ({ apiClient }, use) => {
    const seeder = new StateSeeder(apiClient);
    try {
      await use(seeder);
    } finally {
      await seeder.teardownAll();
    }
  },
  asPersona: async ({ browser }, use) => {
    const opened: BrowserContext[] = [];
    try {
      await use(async (persona) => {
        const safeName = String(persona).replace(/[^a-zA-Z0-9_-]/g, '');
        if (!safeName || safeName === 'anonymous') {
          const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } });
          opened.push(ctx);
          return ctx;
        }
        const statePath = path.join('.auth', \`\${safeName}.json\`);
        if (!fs.existsSync(statePath)) {
          throw new Error(
            \`Missing storageState '\${statePath}' for persona '\${safeName}'. Run tests/auth.setup.ts (or /00-env-bootstrap) to mint it before calling asPersona('\${safeName}').\`
          );
        }
        const ctx = await browser.newContext({ storageState: statePath });
        opened.push(ctx);
        return ctx;
      });
    } finally {
      for (const ctx of opened) {
        await ctx.close().catch(() => undefined);
      }
    }
  },
  a11yCollector: async ({}, use) => {
    await use(new AccessibilityCollector());
  },
  perfCollector: async ({}, use) => {
    await use(new PerformanceCollector());
  },
  securityCollector: async ({}, use) => {
    await use(new SecurityHygieneCollector());
  },
  layoutCollector: async ({}, use) => {
    await use(new LayoutCollector());
  },
  runtimeGuard: [
    async ({ page }, use, testInfo) => {
      const guard = attachRuntimeGuard(page, NfrBudgetBuilder.runtimeGuard());
      let testError: unknown;
      try {
        await use();
      } catch (err) {
        testError = err;
        throw err;
      } finally {
        guard.detach();
        await guard.attachReport(testInfo);
        if (!testError) guard.assertClean();
      }
    },
    { auto: true },
  ],
  explorePause: [
    async ({ page, context }, use, testInfo) => {
      await registerOverlayHandlers(page);
      const state = { page, context, held: false };
      activeExploreContexts.set(testInfo.testId, state);
      try {
        await use();
        if (process.env.PW_PAUSE_FOR_EXPLORE === '1' && !process.env.CI && !state.held) {
          state.held = true;
          await holdForExplore(page, context);
        }
      } finally {
        activeExploreContexts.delete(testInfo.testId);
      }
    },
    { auto: true },
  ],
});

if (!process.env.CI && process.env.PW_PAUSE_FOR_EXPLORE === '1' && process.env.PW_EXPLORE_UNTIL_STEP) {
  const targetStep = process.env.PW_EXPLORE_UNTIL_STEP.toLowerCase();
  const originalStep = test.step.bind(test);
  test.step = (async <T>(title: string, body: () => Promise<T>, options?: { box?: boolean }): Promise<T> => {
    const result = await originalStep(title, body, options);
    if (title.toLowerCase().includes(targetStep)) {
      let active: { page: Page; context: BrowserContext; held: boolean } | undefined;
      try {
        active = activeExploreContexts.get(test.info().testId);
      } catch {
        /* outside test context */
      }
      if (active && !active.held) {
        active.held = true;
        await holdForExplore(active.page, active.context, { pausedAtStep: title });
      }
    }
    return result;
  }) as typeof test.step;
}

export { expect };
`;
}

export function buildEnvExampleTemplate(resolvedUrl) {
  return `# Agentic-SOLID-QE Environment & Persona Credentials Template
# Copy this file to .env (git-ignored by init) and supply values for your environment.
BASE_URL=${resolvedUrl}
TEST_USERNAME=test.user@example.com
TEST_PASSWORD=
# Optional multi-persona RBAC credentials (minted into .auth/admin.json & .auth/standard.json):
# ADMIN_USERNAME=admin@example.com
# ADMIN_PASSWORD=
# Set to 1 in CI to fail tests on uncaught page errors, console errors, or HTTP 5xx responses:
# ASQE_STRICT_RUNTIME_GUARD=1
# Optional sandbox / corporate proxy settings:
# PLAYWRIGHT_PROXY=http://127.0.0.1:18080
# IGNORE_HTTPS_ERRORS=1
`;
}

export function buildUniqueHelperTemplate() {
  return `import crypto from 'node:crypto';

/**
 * Generates a collision-free suffix for parallel and repeated test runs.
 * Use inside Data Builders (e.g. EmployeeBuilder, UserBuilder) so records never collide.
 */
export function uniqueSuffix(prefix = ''): string {
  const ts = Date.now().toString(36).slice(-5);
  const rand = crypto.randomBytes(2).toString('hex');
  return prefix ? \`\${prefix}-\${ts}\${rand}\` : \`\${ts}\${rand}\`;
}
`;
}

export function buildUserBuilderTemplate() {
  return `import { uniqueSuffix } from '@shared/unique';

export interface UserPersona {
  readonly role: 'standard' | 'admin' | 'unauthenticated' | string;
  readonly username: string;
  readonly password: string;
  readonly expectedErrorBanner?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(\`Missing required environment variable: \${name}. Set it in .env or CI secrets.\`);
  }
  return value;
}

/**
 * Typed Data Builder (DIP) centralizing persona credentials and synthetic user data.
 * Specs must reference UserBuilder methods rather than hardcoding magic strings.
 */
export class UserBuilder {
  static standardUser(): UserPersona {
    return {
      role: 'standard',
      username: process.env.TEST_USERNAME ?? 'test.user@example.com',
      password: requireEnv('TEST_PASSWORD'),
    };
  }

  static adminUser(): UserPersona {
    return {
      role: 'admin',
      username: process.env.ADMIN_USERNAME ?? process.env.TEST_USERNAME ?? 'admin@example.com',
      password: process.env.ADMIN_PASSWORD ?? requireEnv('TEST_PASSWORD'),
    };
  }

  static newUserPassword(): string {
    return \`Qe!\${uniqueSuffix()}9A\`;
  }
}
`;
}

export function buildAuthSetupTemplate() {
  return `import fs from 'node:fs';
import path from 'node:path';
import { test as setup } from '@playwright/test';

const loginPath = process.env.LOGIN_PATH ?? '/';

const AUTH_MAX_AGE_MS = Number(process.env.AUTH_STATE_MAX_AGE_MS ?? 20 * 60 * 1000);

function hasFreshAuthState(authFile: string): boolean {
  if (process.env.FORCE_AUTH_REFRESH === '1' || !fs.existsSync(authFile)) return false;
  try {
    const stat = fs.statSync(authFile);
    if (Date.now() - stat.mtimeMs > AUTH_MAX_AGE_MS) return false;
    const data = JSON.parse(fs.readFileSync(authFile, 'utf8')) as {
      cookies?: unknown[];
      origins?: Array<{ localStorage?: Array<{ name: string; value: string }> }>;
    };
    const hasCookies = Array.isArray(data.cookies) && data.cookies.length > 0;
    const hasToken = (data.origins ?? []).some((o) =>
      (o.localStorage ?? []).some((kv) => /token|auth|session|jwt/i.test(kv.name) && Boolean(kv.value))
    );
    return hasCookies || hasToken;
  } catch {
    return false;
  }
}

async function isCachedSessionValid(
  page: import('@playwright/test').Page,
  authFile: string
): Promise<boolean> {
  if (!hasFreshAuthState(authFile)) return false;
  if (process.env.AUTH_SKIP_LIVE_CHECK === '1') return true;
  const verifyUrl = process.env.AUTH_VERIFY_URL;
  const browser = page.context().browser();
  if (!browser) return true;
  const probeCtx = await browser.newContext({
    storageState: authFile,
    baseURL: process.env.BASE_URL,
  });
  try {
    if (verifyUrl) {
      const headers: Record<string, string> = {};
      const tokenKey = process.env.AUTH_TOKEN_KEY;
      const data = JSON.parse(fs.readFileSync(authFile, 'utf8')) as {
        cookies?: Array<{ name: string; value: string }>;
        origins?: Array<{ localStorage?: Array<{ name: string; value: string }> }>;
      };
      if (tokenKey) {
        const kv =
          (data.cookies ?? []).find((c) => c.name === tokenKey && c.value) ??
          (data.origins ?? []).flatMap((o) => o.localStorage ?? []).find((e) => e.name === tokenKey && e.value);
        if (kv) headers.Authorization = \`Bearer \${kv.value}\`;
      } else if (!Array.isArray(data.cookies) || data.cookies.length === 0) {
        const candidates = (data.origins ?? [])
          .flatMap((o) => o.localStorage ?? [])
          .filter((e) => /^(access_token|auth_token|jwt|token)$/i.test(e.name) && e.value);
        if (candidates.length === 1) headers.Authorization = \`Bearer \${candidates[0].value}\`;
      }
      const res = await probeCtx.request.get(verifyUrl, { headers, timeout: 5_000 });
      return res.status() !== 401 && res.status() !== 403;
    }
    const landingPath = process.env.AUTH_LANDING_PATH;
    if (!landingPath && process.env.AUTH_LIVE_CHECK !== '1') return true;
    const probePage = await probeCtx.newPage();
    const targetPath = landingPath ?? '/';
    await probePage.goto(targetPath, { waitUntil: 'domcontentloaded', timeout: 8_000 });
    const landedUrl = probePage.url();
    const hasPasswordInput = await probePage
      .locator('input[type="password"]')
      .first()
      .isVisible()
      .catch(() => false);
    if (hasPasswordInput) return false;
    if (/\\/(login|signin|sign-in|auth)(\\/|\\?|$)/i.test(landedUrl) && !/\\/(login|signin|sign-in|auth)(\\/|\\?|$)/i.test(targetPath)) {
      return false;
    }
    return true;
  } catch {
    return true;
  } finally {
    await probeCtx.close().catch(() => undefined);
  }
}

async function mintPersonaState(
  page: import('@playwright/test').Page,
  authFile: string,
  username: string,
  password: string
): Promise<void> {
  if (await isCachedSessionValid(page, authFile)) return;
  fs.mkdirSync(path.dirname(authFile), { recursive: true, mode: 0o700 });
  await page.goto(loginPath, { waitUntil: 'domcontentloaded' });

  const userInput = page
    .getByLabel(/username|email|login/i)
    .or(page.getByPlaceholder(/username|email|login/i))
    .or(page.locator('input[name="username"], input[name="login"], input[name="user"], input[type="email"]'))
    .first();
  const passInput = page
    .getByLabel(/password/i)
    .or(page.getByPlaceholder(/password/i))
    .or(page.locator('input[name="password"], input[type="password"]'))
    .first();
  const submitBtn = page
    .getByRole('button', { name: /log\\s*in|sign\\s*in|submit/i })
    .or(page.locator('button[type="submit"], input[type="submit"]'))
    .first();

  await userInput.waitFor({ state: 'visible', timeout: 8_000 }).catch(() => undefined);
  if ((await userInput.isVisible().catch(() => false)) && (await passInput.isVisible().catch(() => false))) {
    const preLoginUrl = page.url();
    await userInput.fill(username);
    await passInput.fill(password);
    await submitBtn.click();
    await Promise.race([
      passInput.waitFor({ state: 'hidden', timeout: 10_000 }),
      page.waitForURL((url) => url.href !== preLoginUrl, { timeout: 10_000 }),
    ]).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
  }

  const authDir = path.dirname(authFile);
  fs.mkdirSync(authDir, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(authDir, 0o700); } catch { /* non-POSIX */ }
  if (fs.lstatSync(authDir).isSymbolicLink()) throw new Error(\`Security Error: Refusing symlinked auth directory '\${authDir}'.\`);
  if (fs.existsSync(authFile) && fs.lstatSync(authFile).isSymbolicLink()) throw new Error(\`Security Error: Refusing symlinked auth file '\${authFile}'.\`);
  const state = await page.context().storageState();
  const tmpFile = \`\${authFile}.tmp.\${process.pid}.\${Date.now()}\`;
  try {
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2) + '\\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try { fs.chmodSync(tmpFile, 0o600); } catch { /* non-POSIX */ }
    fs.renameSync(tmpFile, authFile);
  } finally {
    try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch { /* ignore */ }
  }
}

setup.use({ trace: 'off', video: 'off', screenshot: 'off' });

/**
 * Global Persona Auth Setup (wired automatically by playwright.config.ts).
 * Mints .auth/standard.json (and .auth/admin.json when ADMIN_USERNAME/ADMIN_PASSWORD are set).
 */
setup('authenticate standard persona', async ({ page }) => {
  const username = process.env.TEST_USERNAME;
  const password = process.env.TEST_PASSWORD;
  if (!username || !password) {
    setup.skip(true, 'Set TEST_USERNAME and TEST_PASSWORD in .env or CI secrets to mint .auth/standard.json');
    return;
  }
  await mintPersonaState(page, '.auth/standard.json', username, password);
});

setup('authenticate admin persona (optional)', async ({ page }) => {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    setup.skip(true, 'Set ADMIN_USERNAME and ADMIN_PASSWORD to mint .auth/admin.json for RBAC tests');
    return;
  }
  await mintPersonaState(page, '.auth/admin.json', username, password);
});
`;
}

export function scaffoldStarterTemplates({ targetRoot, resolvedUrl, overwrite, writeFileSafe }) {
  writeFileSafe(
    path.join(targetRoot, 'src/shared/unique.ts'),
    buildUniqueHelperTemplate(),
    { overwrite }
  );
  writeFileSafe(
    path.join(targetRoot, 'src/data/user.builder.ts'),
    buildUserBuilderTemplate(),
    { overwrite }
  );
  writeFileSafe(
    path.join(targetRoot, 'src/seeders/state.seeder.ts'),
    buildStateSeederTemplate(),
    { overwrite }
  );
  writeFileSafe(
    path.join(targetRoot, 'src/fixtures/app.fixture.ts'),
    buildAppFixtureTemplate(),
    { overwrite }
  );
  writeFileSafe(
    path.join(targetRoot, 'tests/auth.setup.ts'),
    buildAuthSetupTemplate(),
    { overwrite }
  );
  writeFileSafe(
    path.join(targetRoot, '.env.example'),
    buildEnvExampleTemplate(resolvedUrl),
    { overwrite: false }
  );
}
