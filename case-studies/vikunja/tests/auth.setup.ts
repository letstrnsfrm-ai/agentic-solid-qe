import fs from 'node:fs';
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

async function mintPersonaState(
  page: import('@playwright/test').Page,
  authFile: string,
  username: string,
  password: string
): Promise<void> {
  if (hasFreshAuthState(authFile)) return;
  fs.mkdirSync(path.dirname(authFile), { recursive: true, mode: 0o700 });
  await page.goto(loginPath, { waitUntil: 'domcontentloaded' });

  const userInput = page
    .getByLabel(/username|email/i)
    .or(page.getByPlaceholder(/username|email/i))
    .or(page.locator('input[name="username"], input[type="email"]'))
    .first();
  const passInput = page
    .getByLabel(/password/i)
    .or(page.getByPlaceholder(/password/i))
    .or(page.locator('input[name="password"], input[type="password"]'))
    .first();
  const submitBtn = page
    .getByRole('button', { name: /log\s*in|sign\s*in|submit/i })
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

  await page.context().storageState({ path: authFile });
  try {
    fs.chmodSync(authFile, 0o600);
  } catch {
    /* ignore chmod no-op on non-POSIX filesystems */
  }
}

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
