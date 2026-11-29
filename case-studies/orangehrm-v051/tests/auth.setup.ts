import fs from 'node:fs';
import path from 'node:path';
import { test as setup, expect } from '@playwright/test';

const authFile = '.auth/standard.json';

/**
 * Global Persona Auth Setup (wired automatically by playwright.config.ts).
 * Authenticates the OrangeHRM Admin persona and persists storageState to .auth/standard.json.
 */
setup('authenticate standard persona', async ({ page }) => {
  const username = process.env.TEST_USERNAME;
  const password = process.env.TEST_PASSWORD;
  if (!username || !password) {
    setup.skip(true, 'Set TEST_USERNAME and TEST_PASSWORD in .env or CI secrets to mint .auth/standard.json');
    return;
  }

  fs.mkdirSync(path.dirname(authFile), { recursive: true, mode: 0o700 });
  await page.goto('/web/index.php/auth/login');
  await page.getByRole('textbox', { name: 'Username', exact: true }).fill(username);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Login', exact: true }).click();
  await expect(page).toHaveURL(/\/web\/index\.php\/dashboard\/index/);
  await page.context().storageState({ path: authFile });
  try {
    fs.chmodSync(authFile, 0o600);
  } catch {
    /* ignore chmod no-op on non-POSIX filesystems */
  }
});
