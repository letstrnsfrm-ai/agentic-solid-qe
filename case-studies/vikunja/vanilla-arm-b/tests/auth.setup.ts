import fs from 'node:fs';
import path from 'node:path';
import { test as setup, type Page } from '@playwright/test';

const loginPath = process.env.LOGIN_PATH ?? '/login';

async function saveSession(page: Page, authFile: string, username: string, password: string): Promise<void> {
  fs.mkdirSync(path.dirname(authFile), { recursive: true, mode: 0o700 });
  await page.goto(loginPath, { waitUntil: 'domcontentloaded' });

  const userInput = page.getByLabel(/username|email/i).or(page.locator('input[name="username"]')).first();
  const passInput = page.getByLabel(/password/i).or(page.locator('input[type="password"]')).first();
  const submitBtn = page.getByRole('button', { name: /log\s*in|sign\s*in|submit/i }).first();

  await userInput.waitFor({ state: 'visible', timeout: 8_000 });
  const preLoginUrl = page.url();
  await userInput.fill(username);
  await passInput.fill(password);
  await submitBtn.click();
  await Promise.race([
    passInput.waitFor({ state: 'hidden', timeout: 10_000 }),
    page.waitForURL((url) => url.href !== preLoginUrl, { timeout: 10_000 }),
  ]);
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);

  const state = await page.context().storageState();
  const hasCookies = state.cookies.length > 0;
  const hasToken = state.origins.some((o) =>
    o.localStorage.some((kv) => /token|auth|session|jwt/i.test(kv.name) && Boolean(kv.value))
  );
  if (page.url().includes('/login') || (!hasCookies && !hasToken)) {
    throw new Error(`Login did not produce an authenticated session for '${username}' (url=${page.url()}).`);
  }

  await page.context().storageState({ path: authFile });
  try {
    fs.chmodSync(authFile, 0o600);
  } catch {
    /* ignore non-POSIX chmod */
  }
}

setup('authenticate standard persona', async ({ page }) => {
  const username = process.env.TEST_USERNAME;
  const password = process.env.TEST_PASSWORD;
  if (!username || !password) {
    throw new Error(
      'Missing TEST_USERNAME or TEST_PASSWORD in .env. Required to mint .auth/standard.json for the chromium project.'
    );
  }
  await saveSession(page, '.auth/standard.json', username, password);
});

setup('authenticate admin persona (optional)', async ({ page }) => {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    setup.skip(true, 'Set ADMIN_USERNAME and ADMIN_PASSWORD for RBAC/team member tests');
    return;
  }
  await saveSession(page, '.auth/admin.json', username, password);
});
