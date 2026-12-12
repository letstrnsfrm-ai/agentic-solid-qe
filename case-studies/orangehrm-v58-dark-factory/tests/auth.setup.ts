import fs from 'node:fs';
import path from 'node:path';
import { test as setup, expect } from '@playwright/test';

/**
 * Mints .auth/standard.json for the demo Admin persona.
 * Credentials come from TEST_USERNAME / TEST_PASSWORD in the process
 * environment only (see scratch/with-demo-env.mjs) — never from a file.
 * Always re-mints: each run's auth evidence should be a real login.
 */
setup('authenticate demo admin persona', async ({ page }) => {
  const username = process.env.TEST_USERNAME;
  const password = process.env.TEST_PASSWORD;
  if (!username || !password) {
    throw new Error(
      'TEST_USERNAME/TEST_PASSWORD not set. Run via: node scratch/with-demo-env.mjs npx playwright test --project=chromium',
    );
  }
  await page.goto('/web/index.php/auth/login');
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('h6.oxd-text', { hasText: 'Dashboard' }).first()).toBeVisible({
    timeout: 30_000,
  });
  fs.mkdirSync(path.dirname('.auth/standard.json'), { recursive: true, mode: 0o700 });
  await page.context().storageState({ path: '.auth/standard.json' });
  fs.chmodSync('.auth/standard.json', 0o600);
});
