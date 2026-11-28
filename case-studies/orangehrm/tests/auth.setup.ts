import fs from 'node:fs';
import path from 'node:path';
import { test as setup } from '@playwright/test';

const authFile = '.auth/standard.json';

/**
 * Global Persona Auth Setup (wired automatically by playwright.config.ts).
 * Logs in as the Admin demo persona and mints .auth/standard.json so the
 * chromium project starts every spec already authenticated.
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
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.locator('h6.oxd-text', { hasText: 'Dashboard' }).waitFor({ timeout: 30000 });
  await page.context().storageState({ path: authFile });
  try {
    fs.chmodSync(authFile, 0o600);
  } catch {
    /* ignore chmod no-op on non-POSIX filesystems */
  }
});
